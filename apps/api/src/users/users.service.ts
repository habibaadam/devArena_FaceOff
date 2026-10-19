import { Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import type { UpdateProfileDto } from './dto/update-profile.dto';
import { CompetitionState, RoundState } from '@prisma/client';

// Selecting explicitly rather than excluding: a field added to the model later
// cannot leak by default.
const PROFILE_SELECT = {
  id: true,
  email: true,
  role: true,
  emailVerified: true,
  createdAt: true,
  profile: {
    select: {
      displayName: true,
      bio: true,
      country: true,
      githubUrl: true,
      avatarUrl: true,
    },
  },
} as const;

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async findMe(userId: string) {
    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: PROFILE_SELECT,
    });

    if (!user) throw new NotFoundException('User not found');

    return user;
  }

  async updateMe(userId: string, dto: UpdateProfileDto) {
    await this.prisma.profile.update({
      where: { userId },
      data: dto,
    });

    return this.findMe(userId);
  }

  async getStats(userId: string) {
  const user = await this.prisma.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });

  if (!user) {
    throw new NotFoundException('User not found');
  }

  const [competitionsEntered, scoreEvents, completedRounds, participations] =
    await Promise.all([
      this.prisma.competitionParticipant.count({
        where: { userId },
      }),

      this.prisma.scoreEvent.findMany({
        where: { userId, rawScore: { gt: 0 } },
        select: {
          challengeId: true,
          competitionId: true,
        },
        distinct: ['challengeId', 'competitionId'],
      }),

      this.prisma.round.findMany({
        where: {
          state: {
            in: [RoundState.COMPLETED, RoundState.FINALIZED],
          },
          scoreEvents: { some: { userId } },
        },
        select: { id: true },
        distinct: ['id'],
      }),

      this.prisma.competitionParticipant.findMany({
        where: { userId },
        select: {
          competitionId: true,
          competition: {
            select: {
              name: true,
              state: true,
            },
          },
        },
      }),
    ]);

  let bestPlacing: {
    rank: number;
    outOf: number;
    competitionName: string;
  } | null = null;

  for (const participation of participations) {
    if (participation.competition.state === CompetitionState.DRAFT) {
      continue;
    }

    const rows = await this.prisma.$queryRaw<
      { rank: bigint; total: bigint }[]
    >`
      WITH aggregated AS (
        SELECT
          cp."userId" AS user_id,
          COALESCE(SUM(se."weightedScore"), 0) AS final_score,
          COUNT(se.id) FILTER (
            WHERE se."rawScore" > 0
          ) AS completed,
          COALESCE(SUM(se."timeToSolveMs"), 0) AS total_time_ms,
          MAX(se."createdAt") AS last_scored_at
        FROM competition_participants cp
        LEFT JOIN score_events se
          ON se."userId" = cp."userId"
         AND se."competitionId" = cp."competitionId"
        WHERE cp."competitionId" = ${participation.competitionId}::uuid
        GROUP BY cp."userId"
      ),
      ranked AS (
        SELECT
          RANK() OVER (
            ORDER BY
              final_score DESC,
              completed DESC,
              total_time_ms ASC,
              last_scored_at ASC NULLS LAST
          ) AS rank,
          COUNT(*) OVER () AS total,
          user_id
        FROM aggregated
      )
      SELECT rank, total
      FROM ranked
      WHERE user_id = ${userId}::uuid
    `;

    const standing = rows[0];

    if (!standing) {
      continue;
    }

    const candidate = {
      rank: Number(standing.rank),
      outOf: Number(standing.total),
      competitionName: participation.competition.name,
    };

    if (!bestPlacing || candidate.rank < bestPlacing.rank) {
      bestPlacing = candidate;
    }
  }

  return {
    competitionsEntered,
    challengesSolved: scoreEvents.length,
    roundsCompleted: completedRounds.length,
    bestPlacing,
  };
}
}
