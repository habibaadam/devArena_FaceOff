import { NotFoundException } from '@nestjs/common';
import { RoundState } from '@prisma/client';
import { PublicService } from './public.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { LeaderboardService } from '../leaderboard/leaderboard.service';
import type { MatchupsService } from '../matchups/matchups.service';

const COMPETITION = { id: 'comp-1', slug: 'face-off', name: 'Face-Off', description: null, state: 'LIVE' };

function build({ publicCompetition = true, liveRound = true } = {}) {
  const scoreFindMany = jest.fn().mockImplementation((args: { where: { source: string } }) =>
    Promise.resolve(
      args.where.source === 'MCQ'
        ? [
            { teamId: 't1', challengeId: 'q1' },
            { teamId: 't1', challengeId: 'q2' },
          ]
        : [{ teamId: 't1', challengeId: 'c1', rawScore: 5, maxRawScore: 20 }],
    ),
  );
  const prisma = {
    competition: { findFirst: jest.fn().mockResolvedValue(publicCompetition ? COMPETITION : null) },
    round: {
      findFirst: jest.fn().mockResolvedValue(liveRound ? { id: 'round-1', state: RoundState.LIVE } : null),
    },
    roundChallenge: { count: jest.fn().mockResolvedValue(40) },
    challenge: { findMany: jest.fn().mockResolvedValue([{ id: 'c1', type: 'CODING' }]) },
    scoreEvent: { findMany: scoreFindMany },
    roundAttempt: {
      findMany: jest.fn().mockResolvedValue([{ userId: 'u1', segment: 'MCQ' }]),
    },
  } as unknown as PrismaService;

  const leaderboard = {
    teamsForCompetition: jest.fn().mockResolvedValue({
      rows: [{ teamId: 't1', name: 'Nexus', avatarUrl: null }],
    }),
  } as unknown as LeaderboardService;

  const service = new PublicService(prisma, leaderboard, {} as unknown as MatchupsService);
  return { service, prisma, scoreFindMany };
}

describe('PublicService.progress', () => {
  it('404s a competition that is not public', async () => {
    const { service } = build({ publicCompetition: false });

    await expect(service.progress('nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('is empty when no round is running', async () => {
    const { service } = build({ liveRound: false });

    expect(await service.progress('face-off')).toEqual({
      round: null,
      teams: [],
      participation: { mcq: 0, coding: 0, debugging: 0 },
    });
  });

  it('reports counts for the live round', async () => {
    const { service } = build();

    const result = await service.progress('face-off');

    expect(result.teams[0]).toMatchObject({ team: 'Nexus', answered: 2, of: 40, coding: 0.25 });
    expect(result.participation.mcq).toBe(1);
  });

  it('asks for MCQ events without selecting a score, and never for correctness', async () => {
    const { service, scoreFindMany } = build();

    await service.progress('face-off');

    const mcq = scoreFindMany.mock.calls
      .map((c) => c[0])
      .find((a: { where: { source: string } }) => a.where.source === 'MCQ');
    expect(Object.keys(mcq.select).sort()).toEqual(['challengeId', 'teamId']);
  });

  it('serves a repeat call from a short cache', async () => {
    const { service, prisma } = build();

    await service.progress('face-off');
    await service.progress('face-off');

    expect(prisma.round.findFirst).toHaveBeenCalledTimes(1);
  });
});
