import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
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
  /// Scores are **derived, never stored**: a team's score is the sum of its
  /// members' weighted scores, which is the same definition the team
  /// leaderboard uses. One grouped query covers every team in every fixture
  /// rather than two queries per fixture.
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

    const [totals, members] = await Promise.all([
      this.prisma.scoreEvent.groupBy({
        by: ['teamId'],
        where: {
          competitionId,
          teamId: { in: teamIds },
          ...(roundId ? { roundId } : {}),
        },
        _sum: { weightedScore: true },
      }),
      this.prisma.teamMember.groupBy({
        by: ['teamId'],
        where: { teamId: { in: teamIds } },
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
      select: { teamId: true, challengeId: true },
    });

    const scoreBy = new Map(
      totals.map((t) => [t.teamId as string, Number(t._sum.weightedScore ?? 0)]),
    );
    const memberBy = new Map(members.map((m) => [m.teamId, m._count._all]));
    const solvedBy = new Map<string, Set<string>>();
    for (const row of solvedRows) {
      if (!row.teamId) continue;
      const set = solvedBy.get(row.teamId) ?? new Set<string>();
      set.add(row.challengeId);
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
