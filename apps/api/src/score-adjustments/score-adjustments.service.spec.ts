import { BadRequestException, NotFoundException } from '@nestjs/common';
import { CompetitionState } from '@prisma/client';
import { ScoreAdjustmentsService } from './score-adjustments.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { LeaderboardService } from '../leaderboard/leaderboard.service';

function build(opts: { state?: CompetitionState; team?: boolean; existing?: object | null } = {}) {
  const { state = CompetitionState.LIVE, team = true, existing = null } = opts;
  const prisma = {
    competition: {
      findUnique: jest.fn().mockResolvedValue({ id: 'c1', state }),
    },
    team: {
      findUnique: jest.fn().mockResolvedValue(team ? { id: 't1', name: 'Codeweavers' } : null),
    },
    scoreAdjustment: {
      create: jest.fn().mockImplementation(({ data }) => Promise.resolve({ id: 'a1', ...data })),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn().mockResolvedValue(existing),
      delete: jest.fn().mockResolvedValue({}),
    },
  } as unknown as PrismaService;
  const audit = { record: jest.fn().mockResolvedValue(undefined) };
  const leaderboard = { invalidate: jest.fn() };
  const service = new ScoreAdjustmentsService(
    prisma,
    audit as unknown as AuditService,
    leaderboard as unknown as LeaderboardService,
  );
  return { service, prisma, audit, leaderboard };
}

const dto = { teamId: 't1', points: -0.5, reason: 'Started before it was announced' };

describe('ScoreAdjustmentsService.create', () => {
  it('records the adjustment with who made it', async () => {
    const { service, prisma } = build();

    await service.create('org1', 'c1', dto);

    expect(prisma.scoreAdjustment.create).toHaveBeenCalledWith({
      data: {
        competitionId: 'c1',
        teamId: 't1',
        points: -0.5,
        reason: 'Started before it was announced',
        createdById: 'org1',
      },
    });
  });

  it('writes an audit entry and refreshes the standings', async () => {
    const { service, audit, leaderboard } = build();

    await service.create('org1', 'c1', dto);

    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({
        actorId: 'org1',
        action: 'score_adjustment.create',
        entityType: 'ScoreAdjustment',
      }),
    );
    // Without this the board keeps showing the old number until its cache expires.
    expect(leaderboard.invalidate).toHaveBeenCalledWith('c1');
  });

  it('refuses zero, which changes nothing and would only clutter the history', async () => {
    const { service, prisma } = build();

    await expect(service.create('org1', 'c1', { ...dto, points: 0 })).rejects.toThrow(
      BadRequestException,
    );
    expect(prisma.scoreAdjustment.create).not.toHaveBeenCalled();
  });

  it('refuses a number past the table limit of 25 either way', async () => {
    const { service } = build();

    await expect(service.create('org1', 'c1', { ...dto, points: 25.5 })).rejects.toThrow(/25/);
    await expect(service.create('org1', 'c1', { ...dto, points: -26 })).rejects.toThrow(/25/);
  });

  it('accepts exactly 25 and -25', async () => {
    const { service } = build();
    await expect(service.create('org1', 'c1', { ...dto, points: 25 })).resolves.toBeDefined();
    await expect(service.create('org1', 'c1', { ...dto, points: -25 })).resolves.toBeDefined();
  });

  it('refuses a reason that is only whitespace', async () => {
    const { service } = build();
    await expect(service.create('org1', 'c1', { ...dto, reason: '   ' })).rejects.toThrow(
      /reason/i,
    );
  });

  it('refuses an archived competition', async () => {
    const { service, prisma } = build({ state: CompetitionState.ARCHIVED });

    await expect(service.create('org1', 'c1', dto)).rejects.toThrow(BadRequestException);
    expect(prisma.scoreAdjustment.create).not.toHaveBeenCalled();
  });

  it('refuses a team that does not exist', async () => {
    const { service } = build({ team: false });
    await expect(service.create('org1', 'c1', dto)).rejects.toThrow(NotFoundException);
  });

  it('refuses a competition that does not exist', async () => {
    const { service, prisma } = build();
    (prisma.competition.findUnique as jest.Mock).mockResolvedValue(null);
    await expect(service.create('org1', 'c1', dto)).rejects.toThrow(NotFoundException);
  });
});

describe('ScoreAdjustmentsService.list', () => {
  it('returns the history newest first with the team name', async () => {
    const { service, prisma } = build();

    await service.list('c1');

    expect(prisma.scoreAdjustment.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { competitionId: 'c1' },
        orderBy: { createdAt: 'desc' },
        include: { team: { select: { id: true, name: true } } },
      }),
    );
  });
});

describe('ScoreAdjustmentsService.remove', () => {
  const row = { id: 'a1', competitionId: 'c1', teamId: 't1', points: -0.5, reason: 'x' };

  it('deletes the row, audits it and refreshes the standings', async () => {
    const { service, prisma, audit, leaderboard } = build({ existing: row });

    await service.remove('org1', 'a1');

    expect(prisma.scoreAdjustment.delete).toHaveBeenCalledWith({ where: { id: 'a1' } });
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ action: 'score_adjustment.delete', entityId: 'a1' }),
    );
    expect(leaderboard.invalidate).toHaveBeenCalledWith('c1');
  });

  it('says so when there is nothing to undo', async () => {
    const { service, prisma } = build({ existing: null });

    await expect(service.remove('org1', 'a1')).rejects.toThrow(NotFoundException);
    expect(prisma.scoreAdjustment.delete).not.toHaveBeenCalled();
  });
});
