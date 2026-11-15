import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { ParticipationMode } from '@prisma/client';
import { teamPenalty, weightedPenalty } from '../integrity/integrity';
import { PrismaService } from '../prisma/prisma.service';
import { teamsInCompetition } from '../teams/team-scope';
import { validatePairings } from './matchup-validation';
import type { SetMatchupsDto } from './dto/matchup.dto';

const TEAM_SELECT = { id: true, name: true, avatarUrl: true } as const;

export interface MatchupSide {
  teamId: string;
  name: string;
  avatarUrl: string | null;
  members: number;
  score: number;
  solved: number;
}

export interface MatchupView {
  id: string;
  roundId: string | null;
  orderIndex: number;
  a: MatchupSide;
  b: MatchupSide;
}

@Injectable()
export class MatchupsService {
  constructor(private readonly prisma: PrismaService) {}

  /// Every fixture for a competition, optionally narrowed to one round.
  ///
  /// Scores are **derived, never stored**: a team's score is its best result on
  /// each challenge, summed — the same definition the team leaderboard uses, so
  /// a fixture and the board can never disagree about who is ahead. One grouped
  /// query covers every team in every fixture rather than two per fixture.
  /// Strikes cost each team `teamId:roundId` this much, in weighted score. Only
  /// rounds that check for strikes and score teams are read, the same rule the
  /// team leaderboard applies in SQL; waived events do not count.
  private async integrityPenalties(
    competitionId: string,
    teamIds: string[],
    roundIds: (string | null | undefined)[],
  ): Promise<Map<string, number>> {
    const out = new Map<string, number>();
    const ids = [...new Set(roundIds.filter((id): id is string => Boolean(id)))];
    if (ids.length === 0) return out;

    const rounds = await this.prisma.round.findMany({
      where: {
        id: { in: ids },
        integrityPenaltyPercent: { not: null },
        participationMode: { not: ParticipationMode.INDIVIDUAL },
      },
      select: {
        id: true,
        weight: true,
        integrityPenaltyPercent: true,
        integrityFreeWarnings: true,
      },
    });
    if (rounds.length === 0) return out;

    // The team stamped on each event when it was recorded, never today's
    // membership, so a published score cannot move because someone later left.
    const counts = await this.prisma.integrityEvent.groupBy({
      by: ['teamId', 'userId', 'roundId'],
      where: {
        competitionId,
        roundId: { in: rounds.map((r) => r.id) },
        teamId: { in: teamIds },
        waivedAt: null,
      },
      _count: { _all: true },
    });

    const roundBy = new Map(rounds.map((r) => [r.id, r]));
    const members = new Map<string, number[]>();
    for (const c of counts) {
      const round = c.teamId ? roundBy.get(c.roundId) : undefined;
      if (!c.teamId || !round) continue;
      const key = `${c.teamId}:${round.id}`;
      const list = members.get(key) ?? [];
      list.push(
        weightedPenalty(
          c._count._all,
          round.integrityFreeWarnings,
          round.integrityPenaltyPercent,
          round.weight.toNumber(),
        ),
      );
      members.set(key, list);
    }
    for (const [key, list] of members) {
      const round = roundBy.get(key.slice(key.indexOf(':') + 1));
      if (round) out.set(key, teamPenalty(list, round.weight.toNumber()));
    }
    return out;
  }

  async list(competitionId: string, roundId?: string | null): Promise<MatchupView[]> {
    const matchups = await this.prisma.matchup.findMany({
      where: { competitionId, ...(roundId === undefined ? {} : { roundId }) },
      orderBy: { orderIndex: 'asc' },
      select: {
        id: true,
        roundId: true,
        orderIndex: true,
        teamA: { select: TEAM_SELECT },
        teamB: { select: TEAM_SELECT },
      },
    });
    if (matchups.length === 0) return [];

    const teamIds = [
      ...new Set(matchups.flatMap((m) => [m.teamA.id, m.teamB.id])),
    ];

    // A team's BEST result on each challenge of each round, floored per round
    // and then summed — the same rule the team leaderboard uses, so a fixture
    // and the board can never disagree about who is ahead.
    //
    // It was a plain `_sum` over every member's events, which paid a team three
    // times for three members answering the same question. `groupBy` cannot
    // express "max per challenge, then sum", so the rows come back per
    // (team, round, challenge) and are reduced here.
    //
    // `roundId` is in the key because the same challenge may be attached to two
    // rounds of one competition, and each attachment is its own scoring
    // opportunity whose `weightedScore` is normalised against its own round's
    // weight. Keyed on the challenge alone, the two collapsed into one and one
    // round's weight was silently discarded.
    const [bests, members] = await Promise.all([
      this.prisma.scoreEvent.groupBy({
        by: ['teamId', 'roundId', 'challengeId'],
        where: {
          competitionId,
          teamId: { in: teamIds },
          ...(roundId ? { roundId } : {}),
        },
        _max: { weightedScore: true },
      }),
      // Members ENROLLED IN THIS COMPETITION, matching the leaderboard. A team
      // carries across competitions now, so its platform-wide size would show
      // a team of five against the score of the one person competing here —
      // and the fixture card and the board would print different sizes for the
      // same team.
      this.prisma.teamMember.groupBy({
        by: ['teamId'],
        where: {
          teamId: { in: teamIds },
          user: { participations: { some: { competitionId } } },
        },
        _count: { _all: true },
      }),
    ]);

    // A challenge counts as solved once the team scored anything on it. Counted
    // distinctly, because a re-graded submission upserts rather than inserts.
    const solvedRows = await this.prisma.scoreEvent.findMany({
      where: {
        competitionId,
        teamId: { in: teamIds },
        rawScore: { gt: 0 },
        ...(roundId ? { roundId } : {}),
      },
      select: { teamId: true, roundId: true, challengeId: true },
    });

    const scoreBy = new Map<string, number>();
    // Summed per round first, so a round that negative marking took below zero
    // is floored there rather than subtracting from rounds already banked —
    // the rule the round rules promise a participant.
    const perRound = new Map<string, number>();
    for (const row of bests) {
      if (!row.teamId) continue;
      const key = `${row.teamId}:${row.roundId}`;
      perRound.set(key, (perRound.get(key) ?? 0) + Number(row._max.weightedScore ?? 0));
    }
    // What members lost to strikes, per team and round. Empty unless a round
    // checks for them, so every earlier round is scored exactly as before.
    const penalties = await this.integrityPenalties(
      competitionId,
      teamIds,
      bests.map((b) => b.roundId),
    );
    for (const [key, roundScore] of perRound) {
      const teamId = key.slice(0, key.indexOf(':'));
      scoreBy.set(
        teamId,
        (scoreBy.get(teamId) ?? 0) + Math.max(0, roundScore - (penalties.get(key) ?? 0)),
      );
    }
    const memberBy = new Map(members.map((m) => [m.teamId, m._count._all]));
    const solvedBy = new Map<string, Set<string>>();
    for (const row of solvedRows) {
      if (!row.teamId) continue;
      const set = solvedBy.get(row.teamId) ?? new Set<string>();
      // Keyed with the round, so a challenge solved in two rounds counts twice
      // — which is what the board now counts too.
      set.add(`${row.roundId}:${row.challengeId}`);
      solvedBy.set(row.teamId, set);
    }

    const side = (team: { id: string; name: string; avatarUrl: string | null }): MatchupSide => ({
      teamId: team.id,
      name: team.name,
      avatarUrl: team.avatarUrl,
      members: memberBy.get(team.id) ?? 0,
      score: Math.round((scoreBy.get(team.id) ?? 0) * 100) / 100,
      solved: solvedBy.get(team.id)?.size ?? 0,
    });

    return matchups.map((m) => ({
      id: m.id,
      roundId: m.roundId,
      orderIndex: m.orderIndex,
      a: side(m.teamA),
      b: side(m.teamB),
    }));
  }

  /// The one fixture a participant is in, or null. Null is an ordinary outcome,
  /// not an error: with an odd number of teams somebody is unpaired every round.
  async forParticipant(
    competitionId: string,
    userId: string,
    roundId?: string | null,
  ): Promise<MatchupView | null> {
    // Their team, full stop. It used to be "their team in this competition",
    // which a team carrying across competitions makes meaningless.
    const membership = await this.prisma.teamMember.findUnique({
      where: { userId },
      select: { teamId: true },
    });
    if (!membership) return null;

    const all = await this.list(competitionId, roundId);
    return (
      all.find(
        (m) => m.a.teamId === membership.teamId || m.b.teamId === membership.teamId,
      ) ?? null
    );
  }

  /// Replaces the whole card for a round in one transaction.
  async set(competitionId: string, dto: SetMatchupsDto): Promise<MatchupView[]> {
    const roundId = dto.roundId ?? null;

    if (roundId) {
      const round = await this.prisma.round.findFirst({
        where: { id: roundId, competitionId },
        select: { id: true },
      });
      if (!round) throw new NotFoundException('That round is not in this competition');
    }

    // The teams taking part, which is now derived from member enrolment rather
    // than read off the team. Still the right set to validate pairings against:
    // a fixture between two teams, one of which nobody entered, is not a
    // fixture.
    const teams = await this.prisma.team.findMany({
      where: teamsInCompetition(competitionId),
      select: { id: true },
    });

    const verdict = validatePairings({
      competitionTeamIds: teams.map((t) => t.id),
      pairs: dto.pairs,
    });
    if (!verdict.ok) throw new BadRequestException(verdict.error ?? 'Those pairings are not valid');

    await this.prisma.$transaction([
      this.prisma.matchup.deleteMany({ where: { competitionId, roundId } }),
      this.prisma.matchup.createMany({
        data: dto.pairs.map((p, i) => ({
          competitionId,
          roundId,
          teamAId: p.teamAId,
          teamBId: p.teamBId,
          orderIndex: i,
        })),
      }),
    ]);

    return this.list(competitionId, roundId);
  }
}
