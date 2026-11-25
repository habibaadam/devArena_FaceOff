import { Injectable, NotFoundException } from '@nestjs/common';
import { CompetitionState, ParticipationMode, RoundState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { integrityPenaltySql, teamPenaltySql } from '../integrity/penalty-sql';
import { prefersTeamBoard } from './team-focus';

export interface TeamLeaderboardRow {
  rank: number;
  teamId: string;
  name: string;
  avatarUrl: string | null;
  memberCount: number;
  finalScore: number;
  completedChallenges: number;
  totalTimeMs: number;
  lastScoredAt: Date | null;
  /// The strongest single member's own total. A tie-break, and shown on the
  /// team card so a star is visible without being paid for twice.
  bestMemberScore: number;
}

export interface LeaderboardRow {
  rank: number;
  userId: string;
  displayName: string;
  country: string | null;
  finalScore: number;
  completedChallenges: number;
  totalTimeMs: number;
  lastScoredAt: Date | null;
}

interface RawRow {
  rank: bigint;
  user_id: string;
  display_name: string;
  country: string | null;
  final_score: string;
  completed: bigint;
  total_time_ms: bigint;
  last_scored_at: Date | null;
}

const CACHE_TTL_MS = 2000;

/// What the two boards select about the competition itself.
///
/// The round modes ride along on the query that was already being made, so
/// knowing which board to lead with costs no extra round trip per poll — and
/// these endpoints are polled every 3 seconds by everyone watching. A
/// competition holds a handful of rounds, so this is a handful of enum values.
const COMPETITION_SELECT = {
  id: true,
  name: true,
  state: true,
  // DRAFT rounds excluded. A draft is not published, so it must not decide
  // which board everyone sees: with rounds now defaulting to TEAM, creating one
  // and leaving it unsaved flipped the headline of a running competition for
  // every viewer who had not clicked the toggle.
  //
  // Deliberately not PARTICIPANT_ROUND_STATES from competitions.service.ts --
  // that list omits PAUSED and FINALIZED, so a paused team round would stop
  // counting halfway through the competition it defines.
  rounds: {
    where: { state: { not: RoundState.DRAFT } },
    select: { participationMode: true },
  },
} as const;

/// Splits the selected competition into the payload's own `competition` object
/// and the `teamBased` flag, so the round modes never leak into the response.
function describeCompetition(competition: {
  id: string;
  name: string;
  state: CompetitionState;
  rounds: { participationMode: ParticipationMode }[];
}) {
  return {
    competition: { id: competition.id, name: competition.name, state: competition.state },
    teamBased: prefersTeamBoard({
      teamRounds: competition.rounds.filter(
        (round) => round.participationMode !== ParticipationMode.INDIVIDUAL,
      ).length,
      totalRounds: competition.rounds.length,
    }),
  };
}

/// Competitions whose team standings are settled, and so must not gain a row
/// because somebody formed a team afterwards.
export const FINISHED_STATES: CompetitionState[] = [
  CompetitionState.COMPLETED,
  CompetitionState.ARCHIVED,
];

@Injectable()
export class LeaderboardService {
  // In-process rather than Redis: the app runs as a single instance, so this is
  // correct, and it keeps the Upstash command budget for BullMQ. At ~25 people
  // polling every 3s this collapses roughly 8 req/s into one query every 2s.
  private readonly cache = new Map<string, { at: number; rows: LeaderboardRow[] }>();
  private readonly teamCache = new Map<string, { at: number; rows: TeamLeaderboardRow[] }>();

  constructor(private readonly prisma: PrismaService) {}

  async forCompetition(competitionId: string): Promise<{
    competition: { id: string; name: string; state: CompetitionState };
    /// Whether this competition's team standings are the headline. Carried on
    /// both payloads so a client can open the right board without first asking
    /// what kind of competition it is.
    teamBased: boolean;
    rows: LeaderboardRow[];
    generatedAt: Date;
  }> {
    const competition = await this.prisma.competition.findFirst({
      where: { id: competitionId, state: { not: CompetitionState.DRAFT } },
      select: COMPETITION_SELECT,
    });

    if (!competition) throw new NotFoundException('Competition not found');

    return {
      ...describeCompetition(competition),
      rows: await this.rankedRows(competitionId),
      generatedAt: new Date(),
    };
  }

  /// Team standings for a competition. Only teams are ranked here; the
  /// individual board remains available separately, which is what a HYBRID
  /// competition needs.
  async teamsForCompetition(competitionId: string): Promise<{
    competition: { id: string; name: string; state: CompetitionState };
    teamBased: boolean;
    rows: TeamLeaderboardRow[];
    generatedAt: Date;
  }> {
    const competition = await this.prisma.competition.findFirst({
      where: { id: competitionId, state: { not: CompetitionState.DRAFT } },
      select: COMPETITION_SELECT,
    });

    if (!competition) throw new NotFoundException('Competition not found');

    return {
      ...describeCompetition(competition),
      rows: await this.rankedTeamRows(competitionId, FINISHED_STATES.includes(competition.state)),
      generatedAt: new Date(),
    };
  }

  invalidate(competitionId: string): void {
    this.cache.delete(competitionId);
    this.teamCache.delete(competitionId);
  }

  private async rankedRows(competitionId: string): Promise<LeaderboardRow[]> {
    const cached = this.cache.get(competitionId);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return cached.rows;
    }

    const rows = await this.query(competitionId);
    this.cache.set(competitionId, { at: Date.now(), rows });
    return rows;
  }

  /// Ranking is computed in one statement so every participant is ordered by the
  /// same snapshot of the data. Tie-breaks are applied in the documented order:
  /// score desc, challenges completed desc, total time asc, earliest to reach
  /// that score asc. RANK() (not ROW_NUMBER) so genuinely tied participants share
  /// a position rather than being separated arbitrarily.
  ///
  /// Enrolled participants with no score events are included at zero via the LEFT
  /// JOIN, so the board shows the whole field rather than only those who scored.
  private async query(competitionId: string): Promise<LeaderboardRow[]> {
    const raw = await this.prisma.$queryRaw<RawRow[]>`
      -- One row per (person, round), floored at zero.
      --
      -- The floor is the rule the round rules promise a participant: "Your
      -- round score will not go below zero." Negative marking makes a wrong
      -- answer return a negative rawScore, and weightedContribution carries
      -- the sign through, so without this a bad round subtracts from rounds
      -- already banked. In a mixed round it was worse: MCQ penalties ate the
      -- coding points earned beside them.
      --
      -- Floored per ROUND rather than per event. Clamping each event would
      -- delete the penalty altogether, which is the opposite of what negative
      -- marking is for -- a wrong answer should still cost within its own
      -- round. It just cannot reach outside it.
      WITH ${integrityPenaltySql(competitionId)},
      per_round AS (
        SELECT
          se."userId"                                            AS user_id,
          se."roundId"                                           AS round_id,
          -- Strikes come off the round before the floor, so they cannot reach
          -- into rounds already banked. A round with none subtracts zero.
          GREATEST(0, SUM(se."weightedScore") - COALESCE(MAX(ip.penalty), 0)) AS round_score,
          COUNT(se.id) FILTER (WHERE se."rawScore" > 0)          AS completed,
          COALESCE(SUM(se."timeToSolveMs"), 0)                   AS total_time_ms,
          MAX(se."updatedAt")                                    AS last_scored_at
        FROM score_events se
        LEFT JOIN integrity_penalty ip
          ON ip.user_id = se."userId" AND ip.round_id = se."roundId"
        WHERE se."competitionId" = ${competitionId}::uuid
        GROUP BY se."userId", se."roundId"
      ),
      aggregated AS (
        SELECT
          cp."userId"                                            AS user_id,
          COALESCE(SUM(pr.round_score), 0)                       AS final_score,
          COALESCE(SUM(pr.completed), 0)::bigint                 AS completed,
          COALESCE(SUM(pr.total_time_ms), 0)::bigint             AS total_time_ms,
          MAX(pr.last_scored_at)                                 AS last_scored_at
        FROM competition_participants cp
        -- Still a LEFT JOIN, so somebody enrolled who has not scored shows at
        -- zero rather than vanishing from the field.
        LEFT JOIN per_round pr ON pr.user_id = cp."userId"
        WHERE cp."competitionId" = ${competitionId}::uuid
        GROUP BY cp."userId"
      )
      SELECT
        RANK() OVER (
          ORDER BY
            a.final_score     DESC,
            a.completed       DESC,
            a.total_time_ms   ASC,
            a.last_scored_at  ASC NULLS LAST
        ) AS rank,
        a.user_id,
        p."displayName" AS display_name,
        p.country,
        a.final_score,
        a.completed,
        a.total_time_ms,
        a.last_scored_at
      FROM aggregated a
      JOIN profiles p ON p."userId" = a.user_id
      ORDER BY rank ASC, display_name ASC
    `;

    return raw.map((row) => ({
      rank: Number(row.rank),
      userId: row.user_id,
      displayName: row.display_name,
      country: row.country,
      finalScore: Number(row.final_score),
      completedChallenges: Number(row.completed),
      totalTimeMs: Number(row.total_time_ms),
      lastScoredAt: row.last_scored_at,
    }));
  }

  private async rankedTeamRows(
    competitionId: string,
    finished: boolean,
  ): Promise<TeamLeaderboardRow[]> {
    const cached = this.teamCache.get(competitionId);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return cached.rows;
    }

    const rows = await this.queryTeams(competitionId, finished);
    this.teamCache.set(competitionId, { at: Date.now(), rows });
    return rows;
  }

  /// Mirrors the individual query: one statement, RANK() rather than
  /// ROW_NUMBER() so genuine ties share a position, and the same documented
  /// tie-break chain. Teams with no score yet appear at zero via the LEFT JOIN
  /// rather than vanishing from the board.
  ///
  /// A team's score is its BEST result on each challenge, summed — not the sum
  /// of everything every member did.
  ///
  /// It was the plain sum, which paid teams for duplicating work: three
  /// teammates answering the same question gave the team three times the
  /// points, a team's total was not bounded by 1.0 so a three-person team could
  /// read as "300% of the competition", and a team that divided three
  /// challenges one each scored a third of what the same team scored by all
  /// doing all three. That taxed the coordination this feature exists to
  /// reward.
  ///
  /// `ScoreEvent` still records every member's own work, so the individual
  /// board is unaffected and there is an audit trail of who did what. Only the
  /// team aggregation changed.
  ///
  /// Which teams appear is derived from enrolment rather than read off the team,
  /// because a team belongs to the platform rather than to a competition.
  private async queryTeams(
    competitionId: string,
    finished: boolean,
  ): Promise<TeamLeaderboardRow[]> {
    const raw = await this.prisma.$queryRaw<
      {
        rank: bigint;
        team_id: string;
        name: string;
        avatar_url: string | null;
        member_count: bigint;
        final_score: string;
        completed: bigint;
        total_time_ms: bigint;
        last_scored_at: Date | null;
        best_member_score: string;
      }[]
    >`
      -- One row per (team, ROUND, challenge): the best any member managed.
      --
      -- roundId is part of the key, not just the challenge. The same challenge
      -- may be attached to two rounds of one competition -- nothing forbids it,
      -- the library is deliberately shared, and setChallenges makes no
      -- cross-round check -- and each attachment is a separate scoring
      -- opportunity. Keyed on the challenge alone, a team that solved it in
      -- both rounds was paid once while every individual was paid twice, so the
      -- two boards disagreed. Worse, weightedScore is normalised against its
      -- own round's weight, so collapsing the rows kept one weight and silently
      -- discarded the other.
      --
      -- DISTINCT ON rather than a GROUP BY with MAX, so the score, the time and
      -- the timestamp all come from the winning row. Taking MAX of each column
      -- independently would pair the best score with somebody else's time.
      WITH ${integrityPenaltySql(competitionId)},
      best AS (
        SELECT DISTINCT ON (se."teamId", se."roundId", se."challengeId")
          se."teamId"        AS team_id,
          se."roundId"       AS round_id,
          se."challengeId"   AS challenge_id,
          se."weightedScore" AS weighted_score,
          se."rawScore"      AS raw_score,
          se."timeToSolveMs" AS time_to_solve_ms,
          se."updatedAt"     AS updated_at
        FROM score_events se
        WHERE se."competitionId" = ${competitionId}::uuid
          AND se."teamId" IS NOT NULL
        ORDER BY se."teamId", se."roundId", se."challengeId",
                 se."weightedScore" DESC,
                 -- Ties broken by speed, then by the earlier record, so the
                 -- winning row is deterministic.
                 se."timeToSolveMs" ASC NULLS LAST,
                 se."updatedAt" ASC
      ),
      -- The team's work in one round, floored at zero -- the same promise the
      -- individual board keeps, for the same reason: a round of negative
      -- marking must not reach back into rounds already banked.
      ${teamPenaltySql(competitionId)},
      per_round AS (
        SELECT
          b.team_id,
          b.round_id,
          GREATEST(0, SUM(b.weighted_score) - COALESCE(tp.penalty, 0)) AS round_score,
          -- DISTINCT challenges comes free: best is already one row each.
          --
          -- Filtered on the RAW score, matching the individual board and the
          -- matchup card. Weighted was a third definition of "solved" that
          -- disagreed with both whenever a round's weight was 0: the team
          -- solved the challenge, the weight simply paid nothing for it.
          COUNT(b.challenge_id) FILTER (WHERE b.raw_score > 0)      AS completed,
          -- The WINNING attempt's time, not every member's added together. A
          -- team that divided the work used to lose the time tie-break to one
          -- that duplicated it, because three people's times summed to more
          -- than one person's.
          COALESCE(SUM(b.time_to_solve_ms), 0)                      AS total_time_ms,
          MAX(b.updated_at)                                         AS updated_at
        FROM best b
        LEFT JOIN team_penalty tp
          ON tp.team_id = b.team_id AND tp.round_id = b.round_id
        GROUP BY b.team_id, b.round_id, tp.penalty
      ),
      -- Each member's own round totals, floored the same way, so the tie-break
      -- below cannot be won by a member whose negative round was allowed to
      -- subtract from their good ones.
      member_round AS (
        SELECT
          se."teamId"                          AS team_id,
          se."userId"                          AS user_id,
          GREATEST(0, SUM(se."weightedScore") - COALESCE(MAX(ip.penalty), 0)) AS round_score
        FROM score_events se
        LEFT JOIN integrity_penalty ip
          ON ip.user_id = se."userId" AND ip.round_id = se."roundId"
        WHERE se."competitionId" = ${competitionId}::uuid
          AND se."teamId" IS NOT NULL
        GROUP BY se."teamId", se."userId", se."roundId"
      ),
      aggregated AS (
        SELECT
          t.id                                                   AS team_id,
          t.name                                                 AS name,
          t."avatarUrl"                                          AS avatar_url,
          -- Members ENROLLED IN THIS COMPETITION, not the team's full size.
          -- A team carries across competitions, so one member entering a new
          -- one brings the team in; counting all of them would show a team of
          -- five against the score of the one person actually competing here.
          (
            SELECT count(*)
            FROM team_members m
            JOIN competition_participants cp
              ON cp."userId" = m."userId"
             AND cp."competitionId" = ${competitionId}::uuid
            WHERE m."teamId" = t.id
          )                                                      AS member_count,
          -- What the rounds earned, plus whatever an organizer has added or taken
          -- off this team (score_adjustments, in percentage points, so /100 to
          -- match a round's units). Applied last and floored at zero: a
          -- correction cannot drive a standing negative, and it is a record
          -- beside the score events rather than an edit of them.
          GREATEST(
            0,
            COALESCE(SUM(pr.round_score), 0) + COALESCE((
              SELECT SUM(sa.points)
              FROM score_adjustments sa
              WHERE sa."teamId" = t.id
                AND sa."competitionId" = ${competitionId}::uuid
            ), 0) / 100
          )                                                      AS final_score,
          COALESCE(SUM(pr.completed), 0)::bigint                 AS completed,
          COALESCE(SUM(pr.total_time_ms), 0)::bigint             AS total_time_ms,
          MAX(pr.updated_at)                                     AS last_scored_at,
          -- The strongest single member's own total, for the tie-break below.
          --
          -- Individual excellence sits HERE rather than in the score. Mixing it
          -- into the score means averaging or maxing over members, and under
          -- division of labour every member's own total is necessarily low --
          -- so any such formula taxes the coordination mixed rounds exist to
          -- reward. As a tie-break it separates teams that genuinely achieved
          -- the same amount, and costs a team that divided the work nothing.
          COALESCE((
            SELECT MAX(per_member.total)
            FROM (
              SELECT SUM(mr.round_score) AS total
              FROM member_round mr
              WHERE mr.team_id = t.id
              GROUP BY mr.user_id
            ) AS per_member
          ), 0)                                                  AS best_member_score
        FROM teams t
        LEFT JOIN per_round pr ON pr.team_id = t.id
        -- Teams taking part, which is no longer a column on the team.
        --
        -- A score recorded here always counts, which is what makes a published
        -- standing stable: membership can change after a competition ends --
        -- somebody who competed alone leaving their solo team to join a real
        -- one next season -- and dropping a team when its last member left
        -- would be rewriting history.
        --
        -- Current membership counts only while the competition is still
        -- running. A team is derived from its members' enrolment now, and a
        -- team formed this month has members who entered competitions last
        -- year, so counting membership in a finished competition would invent
        -- rows in standings that never held them. For a finished competition
        -- the teams that competed are the teams that recorded something.
        --
        -- The honest limit: a team that entered a finished competition and
        -- never submitted anything has no row here, where it used to show at
        -- zero. Nothing records that it entered -- teams.competitionId was the
        -- only thing that did -- so the two cases are indistinguishable from
        -- the data. Chosen over the alternative because inventing a row for a
        -- team that had nothing to do with a competition is worse than omitting
        -- one that contributed nothing to it. A CompetitionTeam table written
        -- at the moment a team first takes part is what would answer it
        -- properly, and Phase 2 is already due to rewrite this query.
        WHERE EXISTS (
          SELECT 1 FROM score_events s
          WHERE s."teamId" = t.id AND s."competitionId" = ${competitionId}::uuid
        )
        OR (
          ${!finished}
          AND EXISTS (
            SELECT 1
            FROM team_members m
            JOIN competition_participants cp
              ON cp."userId" = m."userId"
             AND cp."competitionId" = ${competitionId}::uuid
            WHERE m."teamId" = t.id
          )
        )
        GROUP BY t.id, t.name, t."avatarUrl"
      )
      SELECT
        RANK() OVER (
          ORDER BY
            a.final_score       DESC,
            a.completed         DESC,
            -- Excellence, after what the team actually achieved and before the
            -- clock. Two teams that covered the same ground are separated by
            -- their strongest member.
            a.best_member_score DESC,
            a.total_time_ms     ASC,
            a.last_scored_at    ASC NULLS LAST
        ) AS rank,
        a.team_id,
        a.name,
        a.avatar_url,
        a.member_count,
        a.final_score,
        a.completed,
        a.total_time_ms,
        a.last_scored_at,
        a.best_member_score
      FROM aggregated a
      ORDER BY rank ASC, name ASC
    `;

    return raw.map((row) => ({
      rank: Number(row.rank),
      teamId: row.team_id,
      name: row.name,
      // A team logo is the one thing on an audience screen that reads from the
      // back of a room; the query had it joined and then threw it away.
      avatarUrl: row.avatar_url,
      memberCount: Number(row.member_count),
      finalScore: Number(row.final_score),
      completedChallenges: Number(row.completed),
      totalTimeMs: Number(row.total_time_ms),
      lastScoredAt: row.last_scored_at,
      bestMemberScore: Number(row.best_member_score),
    }));
  }
}
