import { CompetitionState, Prisma } from '@prisma/client';
import { TeamsService } from './teams.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';

function build(adjustments: { points: Prisma.Decimal }[]) {
  const prisma = {
    team: {
      findUnique: jest.fn().mockResolvedValue({
        id: 't1',
        members: [{ userId: 'u1', user: { profile: { displayName: 'Ama', avatarUrl: null } } }],
      }),
    },
    competition: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 'c1', name: 'Face-Off', state: CompetitionState.LIVE }]),
    },
    scoreEvent: { findMany: jest.fn().mockResolvedValue([]) },
    scoreAdjustment: { findMany: jest.fn().mockResolvedValue(adjustments) },
  } as unknown as PrismaService;
  return {
    service: new TeamsService(prisma, {} as unknown as NotificationsService),
    prisma,
  };
}

describe('TeamsService.contribution organizer adjustments', () => {
  it('reports the net of the organizer adjustments so member rows add up to the board', async () => {
    const { service, prisma } = build([
      { points: new Prisma.Decimal(-0.5) },
      { points: new Prisma.Decimal(-1) },
      { points: new Prisma.Decimal(0.25) },
    ]);

    const result = await service.contribution('t1', 'u1', 'c1');

    expect(result.organizerAdjustment).toBeCloseTo(-1.25);
    expect(prisma.scoreAdjustment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: { teamId: 't1', competitionId: 'c1' } }),
    );
  });

  it('reports zero when there are none', async () => {
    const { service } = build([]);
    const result = await service.contribution('t1', 'u1', 'c1');
    expect(result.organizerAdjustment).toBe(0);
  });
});
