import { Logger } from '@nestjs/common';
import { CompetitionState } from '@prisma/client';
import { StageActivity, JOIN_MEMORY_CAP, JOIN_TTL_MS } from './stage-activity';
import { StageBus, type StageEvent } from './stage-bus';
import { StagePresence } from './stage-presence';
import type { ActivityBuilder } from './activity-builder';
import type { StageItem } from './stage-item';
import type { PrismaService } from '../prisma/prisma.service';

const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((resolve) => setImmediate(resolve));
};

const item = (id: string): StageItem => ({
  id,
  at: '2026-01-01T10:00:00.000Z',
  kind: 'join',
  who: 'Ama',
  team: { name: 'Team A', avatarUrl: null },
  round: '',
});

const enrolments = [
  { id: 'p-live-1', competitionId: 'live-1', userId: 'user-1', state: CompetitionState.LIVE },
  { id: 'p-live-2', competitionId: 'live-2', userId: 'user-1', state: CompetitionState.LIVE },
  { id: 'p-reg', competitionId: 'reg-1', userId: 'user-2', state: CompetitionState.REGISTRATION },
];

function setup(watching: string[] = ['live-1', 'live-2', 'reg-1']) {
  const bus = new StageBus();
  const seen: Array<{ competitionId: string; ev: StageEvent }> = [];
  for (const id of watching) bus.stream(id).subscribe((ev) => seen.push({ competitionId: id, ev }));

  const builder = {
    fromScore: jest.fn(),
    presence: jest.fn().mockImplementation(async (a: { id: string }) => item(a.id)),
  };
  const activity = new StageActivity(bus, builder as unknown as ActivityBuilder);

  const prisma = {
    competitionParticipant: {
      findMany: jest.fn().mockImplementation(
        async ({ where }: { where: { userId: string; competition: { state: string } } }) =>
          enrolments
            .filter((e) => e.userId === where.userId && e.state === where.competition.state)
            .map(({ id, competitionId }) => ({ id, competitionId })),
      ),
      findUnique: jest.fn().mockImplementation(
        async ({ where }: { where: { competitionId_userId: { competitionId: string; userId: string } } }) => {
          const { competitionId, userId } = where.competitionId_userId;
          const e = enrolments.find((r) => r.competitionId === competitionId && r.userId === userId);
          return e ? { id: e.id, competition: { state: e.state } } : null;
        },
      ),
    },
  };
  const presence = new StagePresence(prisma as unknown as PrismaService, bus, activity);
  return { bus, seen, builder, activity, prisma, presence };
}

const joins = (seen: Array<{ competitionId: string; ev: StageEvent }>) =>
  seen.map(({ competitionId, ev }) => `${competitionId}:${ev.type === 'activity' ? ev.item.id : ''}`);

describe('StagePresence', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('announces a join on login for every LIVE competition the user is enrolled in', async () => {
    const { presence, seen, builder } = setup();
    presence.loggedIn('user-1');
    await flush();

    expect(joins(seen).sort()).toEqual(['live-1:p-live-1', 'live-2:p-live-2']);
    expect(builder.presence).toHaveBeenCalledWith({
      kind: 'join',
      id: 'p-live-1',
      competitionId: 'live-1',
      userId: 'user-1',
    });
  });

  it('announces nothing for a second login inside the window', async () => {
    const { presence, seen } = setup();
    presence.loggedIn('user-1');
    await flush();
    presence.loggedIn('user-1');
    await flush();

    expect(seen).toHaveLength(2);
  });

  it('announces again once the window has passed', async () => {
    const { presence, seen } = setup(['live-1']);
    const now = jest.spyOn(Date, 'now').mockReturnValue(1_000);
    presence.loggedIn('user-1');
    await flush();
    now.mockReturnValue(1_000 + JOIN_TTL_MS + 1);
    presence.loggedIn('user-1');
    await flush();

    expect(seen).toHaveLength(2);
  });

  it('announces nothing for a user enrolled only in a competition that is not LIVE', async () => {
    const { presence, seen, prisma } = setup();
    presence.loggedIn('user-2');
    await flush();

    expect(prisma.competitionParticipant.findMany).toHaveBeenCalled();
    expect(seen).toEqual([]);
  });

  it('does not query at all while no stage is being watched', async () => {
    const { presence, prisma } = setup([]);
    presence.loggedIn('user-1');
    presence.openedRound('live-1', 'user-1');
    await flush();

    expect(prisma.competitionParticipant.findMany).not.toHaveBeenCalled();
    expect(prisma.competitionParticipant.findUnique).not.toHaveBeenCalled();
  });

  it('announces once when a participant opens a round, then nothing', async () => {
    const { presence, seen, prisma } = setup();
    presence.openedRound('live-1', 'user-1');
    await flush();
    presence.openedRound('live-1', 'user-1');
    await flush();

    expect(joins(seen)).toEqual(['live-1:p-live-1']);
    // The repeat is answered from memory, not the database (the page polls).
    expect(prisma.competitionParticipant.findUnique).toHaveBeenCalledTimes(1);
  });

  it('announces nothing when a non-participant opens a round', async () => {
    const { presence, seen } = setup();
    presence.openedRound('live-1', 'stranger');
    await flush();

    expect(seen).toEqual([]);
  });

  it('announces nothing when the round belongs to a competition that is not LIVE', async () => {
    const { presence, seen } = setup();
    presence.openedRound('reg-1', 'user-2');
    await flush();

    expect(seen).toEqual([]);
  });

  it('shares one key across enrolment, login and opening a round', async () => {
    const { presence, activity, seen } = setup(['live-1']);
    activity.joined('live-1', 'user-1', 'p-live-1'); // the enrolment path
    await flush();
    presence.loggedIn('user-1');
    presence.openedRound('live-1', 'user-1');
    await flush();

    expect(seen).toHaveLength(1);
  });

  it('never throws or leaves a rejection when the lookup or the announcement fails', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    const { presence, prisma, activity } = setup();
    prisma.competitionParticipant.findMany.mockRejectedValue(new Error('db down'));
    jest.spyOn(activity, 'joined').mockImplementation(() => {
      throw new Error('boom');
    });

    expect(() => presence.loggedIn('user-1')).not.toThrow();
    expect(() => presence.openedRound('live-1', 'user-1')).not.toThrow();
    await flush();
    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalledTimes(2);
  });
});

describe('StageActivity join memory', () => {
  it('stays bounded, evicting the oldest first', () => {
    const bus = new StageBus();
    bus.stream('c').subscribe();
    const builder = { fromScore: jest.fn(), presence: jest.fn().mockResolvedValue(null) };
    const activity = new StageActivity(bus, builder as unknown as ActivityBuilder);

    for (let i = 0; i <= JOIN_MEMORY_CAP; i++) activity.joined('c', `u${i}`, `p${i}`);

    const map = (activity as unknown as { announcedJoins: Map<string, number> }).announcedJoins;
    expect(map.size).toBe(JOIN_MEMORY_CAP);
    expect(activity.joinedRecently('c', 'u0')).toBe(false);
    expect(activity.joinedRecently('c', `u${JOIN_MEMORY_CAP}`)).toBe(true);
  });
});
