import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { RoundState } from '@prisma/client';
import { IntegrityService } from './integrity.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuditService } from '../audit/audit.service';
import type { LeaderboardService } from '../leaderboard/leaderboard.service';

interface Setup {
  state?: RoundState;
  percent?: number | null;
  free?: number;
  enrolled?: boolean;
  counted?: number;
  /// A timed round has attempts; with none running nothing should be recorded.
  timed?: boolean;
  attemptRunning?: boolean;
}

function build({
  state = RoundState.LIVE,
  percent = 2,
  free = 1,
  enrolled = true,
  counted = 0,
  timed = true,
  attemptRunning = true,
}: Setup = {}) {
  const prisma = {
    round: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'round-1',
        competitionId: 'comp-1',
        state,
        integrityPenaltyPercent: percent,
        integrityFreeWarnings: free,
        mcqDurationSeconds: timed ? 1800 : null,
        codingDurationSeconds: null,
        debuggingDurationSeconds: null,
      }),
    },
    roundAttempt: {
      findFirst: jest.fn().mockResolvedValue(attemptRunning ? { id: 'attempt-1' } : null),
    },
    teamMember: { findUnique: jest.fn().mockResolvedValue({ teamId: 'team-1' }) },
    competitionParticipant: {
      findUnique: jest.fn().mockResolvedValue(enrolled ? { id: 'cp-1' } : null),
    },
    integrityEvent: {
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
      count: jest.fn().mockResolvedValue(counted),
      findMany: jest.fn().mockResolvedValue([]),
      findUnique: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
    },
  } as unknown as PrismaService;

  const audit = { record: jest.fn().mockResolvedValue(undefined) } as unknown as AuditService;
  const leaderboard = { invalidate: jest.fn() } as unknown as LeaderboardService;

  return { service: new IntegrityService(prisma, audit, leaderboard), prisma, audit, leaderboard };
}

const now = () => new Date().toISOString();
const event = (over: Record<string, unknown> = {}) => ({
  clientEventId: 'evt-0001',
  type: 'TAB_HIDDEN' as const,
  occurredAt: now(),
  awayMs: 5000,
  ...over,
});

describe('IntegrityService.record', () => {
  it('counts a repeated clientEventId once', async () => {
    const { service, prisma } = build();

    await service.record('user-1', 'round-1', [event(), event()]);

    const call = (prisma.integrityEvent.createMany as jest.Mock).mock.calls[0][0];
    expect(call.data).toHaveLength(1);
    expect(call.skipDuplicates).toBe(true);
  });

  it('refuses a round that is not checking for it', async () => {
    const { service } = build({ percent: null });

    await expect(service.record('user-1', 'round-1', [event()])).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('refuses a round that is not live', async () => {
    const { service } = build({ state: RoundState.COMPLETED });

    await expect(service.record('user-1', 'round-1', [event()])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('refuses someone who is not in the competition', async () => {
    const { service } = build({ enrolled: false });

    await expect(service.record('user-1', 'round-1', [event()])).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  it('does not store a flicker that is too short to count', async () => {
    const { service, prisma } = build();

    await service.record('user-1', 'round-1', [
      event({ clientEventId: 'evt-short', awayMs: 800 }),
      event({ clientEventId: 'evt-long', awayMs: 4000 }),
    ]);

    const rows = (prisma.integrityEvent.createMany as jest.Mock).mock.calls[0][0].data;
    expect(rows.map((r: { clientEventId: string }) => r.clientEventId)).toEqual(['evt-long']);
  });

  it('keeps an absence that began more than thirty minutes ago', async () => {
    const { service, prisma } = build();
    const old = new Date(Date.now() - 45 * 60_000).toISOString();

    await service.record('user-1', 'round-1', [event({ occurredAt: old, awayMs: 45 * 60_000 })]);

    expect(prisma.integrityEvent.createMany).toHaveBeenCalled();
  });

  it('keeps an event from a device clock that runs fast, stored at the server time', async () => {
    const { service, prisma } = build();
    const before = Date.now();
    const future = new Date(Date.now() + 10 * 60_000).toISOString();

    await service.record('user-1', 'round-1', [event({ occurredAt: future })]);

    const row = (prisma.integrityEvent.createMany as jest.Mock).mock.calls[0][0].data[0];
    expect(row.occurredAt.getTime()).toBeGreaterThanOrEqual(before);
    expect(row.occurredAt.getTime()).toBeLessThanOrEqual(Date.now());
  });

  it('stamps the team the participant is on, so a later move cannot shift the penalty', async () => {
    const { service, prisma } = build();

    await service.record('user-1', 'round-1', [event()]);

    const row = (prisma.integrityEvent.createMany as jest.Mock).mock.calls[0][0].data[0];
    expect(row.teamId).toBe('team-1');
  });

  it('records nothing once no part of a timed round is running for them', async () => {
    const { service, prisma } = build({ attemptRunning: false, counted: 2 });

    const result = await service.record('user-1', 'round-1', [event()]);

    expect(prisma.integrityEvent.createMany).not.toHaveBeenCalled();
    expect(result.recorded).toBe(false);
  });

  it('still records on a round that has no timed part', async () => {
    const { service, prisma } = build({ timed: false, attemptRunning: false });

    const result = await service.record('user-1', 'round-1', [event()]);

    expect(prisma.integrityEvent.createMany).toHaveBeenCalled();
    expect(result.recorded).toBe(true);
  });

  it('reports strikes after the free warning and the penalty they cost', async () => {
    const { service } = build({ counted: 4, free: 1, percent: 2 });

    const result = await service.record('user-1', 'round-1', [event()]);

    expect(result).toEqual({ counted: 4, strikes: 3, penaltyPercent: 6, recorded: true });
  });

  it('caps the penalty at ten percent', async () => {
    const { service } = build({ counted: 40, free: 1, percent: 2 });

    const result = await service.record('user-1', 'round-1', [event()]);

    expect(result.penaltyPercent).toBe(10);
  });

  it('does not count waived events', async () => {
    const { service, prisma } = build();

    await service.record('user-1', 'round-1', [event()]);

    const where = (prisma.integrityEvent.count as jest.Mock).mock.calls[0][0].where;
    expect(where).toMatchObject({ userId: 'user-1', roundId: 'round-1', waivedAt: null });
  });
});

describe('IntegrityService.waive', () => {
  const stored = (over: Record<string, unknown> = {}) => ({
    id: 'evt-1',
    userId: 'user-1',
    roundId: 'round-1',
    competitionId: 'comp-1',
    waivedAt: null,
    round: { state: RoundState.LIVE },
    ...over,
  });

  it('waives the event, records who did it and refreshes the standings', async () => {
    const { service, prisma, audit, leaderboard } = build();
    (prisma.integrityEvent.findUnique as jest.Mock).mockResolvedValue(stored());

    await service.waive('evt-1', 'organizer-1');

    const update = (prisma.integrityEvent.update as jest.Mock).mock.calls[0][0];
    expect(update.data.waivedById).toBe('organizer-1');
    expect(update.data.waivedAt).toBeInstanceOf(Date);
    expect(audit.record).toHaveBeenCalledWith(
      expect.objectContaining({ actorId: 'organizer-1', action: 'integrity.waive' }),
    );
    expect(leaderboard.invalidate).toHaveBeenCalledWith('comp-1');
  });

  it('does nothing the second time', async () => {
    const { service, prisma, audit } = build();
    (prisma.integrityEvent.findUnique as jest.Mock).mockResolvedValue(
      stored({ waivedAt: new Date() }),
    );

    await service.waive('evt-1', 'organizer-1');

    expect(prisma.integrityEvent.update).not.toHaveBeenCalled();
    expect(audit.record).not.toHaveBeenCalled();
  });

  it('will not change the standings of a finalized round', async () => {
    const { service, prisma } = build();
    (prisma.integrityEvent.findUnique as jest.Mock).mockResolvedValue(
      stored({ round: { state: RoundState.FINALIZED } }),
    );

    await expect(service.waive('evt-1', 'organizer-1')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('says so when the event does not exist', async () => {
    const { service, prisma } = build();
    (prisma.integrityEvent.findUnique as jest.Mock).mockResolvedValue(null);

    await expect(service.waive('nope', 'organizer-1')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('IntegrityService.summaryForRound', () => {
  it('groups by participant and leaves waived events out of the strikes', async () => {
    const { service, prisma } = build({ free: 1, percent: 2 });
    const row = (id: string, userId: string, waived: boolean) => ({
      id,
      userId,
      type: 'TAB_HIDDEN',
      occurredAt: new Date('2026-11-21T10:00:00Z'),
      awayMs: 5000,
      waivedAt: waived ? new Date() : null,
      user: { profile: { displayName: userId === 'u1' ? 'Ama' : 'Ben' } },
    });
    (prisma.integrityEvent.findMany as jest.Mock).mockResolvedValue([
      row('e1', 'u1', false),
      row('e2', 'u1', false),
      row('e3', 'u1', true),
      row('e4', 'u2', false),
    ]);

    const summary = await service.summaryForRound('round-1');

    const ama = summary.participants.find((p) => p.userId === 'u1')!;
    expect(ama).toMatchObject({ name: 'Ama', counted: 2, waived: 1, strikes: 1, penaltyPercent: 2 });
    const ben = summary.participants.find((p) => p.userId === 'u2')!;
    expect(ben).toMatchObject({ counted: 1, strikes: 0, penaltyPercent: 0 });
  });
});
