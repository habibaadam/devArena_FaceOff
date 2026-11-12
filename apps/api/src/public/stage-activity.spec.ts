import { Logger } from '@nestjs/common';
import { StageActivity } from './stage-activity';
import { StageBus, type StageEvent } from './stage-bus';
import { toStageItem, type StageItem } from './stage-item';
import type { ActivityBuilder } from './activity-builder';

const flush = () => new Promise((resolve) => setImmediate(resolve));

const joinItem: StageItem = {
  id: 'participant-1',
  at: '2026-01-01T10:00:00.000Z',
  kind: 'join',
  who: 'Ama',
  team: { name: 'Team A', avatarUrl: null },
  round: '',
};

function setup(builder: Partial<Record<keyof ActivityBuilder, jest.Mock>> = {}) {
  const bus = new StageBus();
  const publish = jest.spyOn(bus, 'publish');
  const fake = {
    fromScore: builder.fromScore ?? jest.fn().mockResolvedValue(null),
    presence: builder.presence ?? jest.fn().mockResolvedValue(joinItem),
  };
  const activity = new StageActivity(bus, fake as unknown as ActivityBuilder);
  return { bus, publish, fake, activity };
}

describe('StageActivity', () => {
  beforeEach(() => jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined));
  afterEach(() => jest.restoreAllMocks());

  it('does no work at all when nobody is watching', async () => {
    const { activity, fake, publish } = setup();

    activity.scored('comp-1', 'score-1');
    activity.joined('comp-1', 'user-1', 'participant-1');
    activity.started('comp-1', 'user-1', 'attempt-1', 'round-1', 'MCQ');
    await flush();

    expect(fake.fromScore).not.toHaveBeenCalled();
    expect(fake.presence).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
  });

  it('publishes exactly one activity event to a watcher', async () => {
    const { activity, bus, fake } = setup();
    const seen: StageEvent[] = [];
    bus.stream('comp-1').subscribe((e) => seen.push(e));

    activity.joined('comp-1', 'user-1', 'participant-1');
    await flush();

    expect(fake.presence).toHaveBeenCalledWith({
      kind: 'join',
      id: 'participant-1',
      competitionId: 'comp-1',
      userId: 'user-1',
    });
    expect(seen).toEqual([{ type: 'activity', item: joinItem }]);
  });

  it('passes the segment and attempt id through for a start', async () => {
    const { activity, bus, fake } = setup();
    bus.stream('comp-1').subscribe();

    activity.started('comp-1', 'user-1', 'attempt-1', 'round-1', 'CODING');
    await flush();

    expect(fake.presence).toHaveBeenCalledWith({
      kind: 'start',
      id: 'attempt-1',
      competitionId: 'comp-1',
      userId: 'user-1',
      roundId: 'round-1',
      segment: 'CODING',
    });
  });

  it('publishes nothing when the builder finds nothing to say', async () => {
    const { activity, bus, publish } = setup({ presence: jest.fn().mockResolvedValue(null) });
    bus.stream('comp-1').subscribe();

    activity.joined('comp-1', 'user-1', 'participant-1');
    await flush();

    expect(publish).not.toHaveBeenCalled();
  });

  it('swallows a failing builder without throwing or leaving a rejection', async () => {
    const unhandled = jest.fn();
    process.on('unhandledRejection', unhandled);
    const { activity, bus, publish } = setup({
      fromScore: jest.fn().mockRejectedValue(new Error('db down')),
    });
    bus.stream('comp-1').subscribe();

    expect(() => activity.scored('comp-1', 'score-1')).not.toThrow();
    await flush();
    await flush();
    process.off('unhandledRejection', unhandled);

    expect(unhandled).not.toHaveBeenCalled();
    expect(publish).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalled();
  });

  it('publishes an MCQ-derived item without points or challenge', async () => {
    const mcq = toStageItem(
      {
        id: 'score-1',
        updatedAt: new Date('2026-01-01T10:00:00Z'),
        rawScore: 1,
        source: 'MCQ',
        challengeId: 'q1',
        user: { profile: { displayName: 'Ama' } },
        team: { name: 'Team A', avatarUrl: null },
        round: { name: 'Round 1' },
      },
      new Map(),
    );
    const { activity, bus } = setup({ fromScore: jest.fn().mockResolvedValue(mcq) });
    const seen: StageEvent[] = [];
    bus.stream('comp-1').subscribe((e) => seen.push(e));

    activity.scored('comp-1', 'score-1');
    await flush();

    expect(seen).toHaveLength(1);
    const [event] = seen;
    if (event.type !== 'activity') throw new Error('expected an activity event');
    expect(event.item).not.toHaveProperty('points');
    expect(event.item).not.toHaveProperty('challenge');
  });

  it('swallows a builder that throws synchronously, without publishing', async () => {
    const { activity, bus, publish } = setup({
      presence: jest.fn().mockImplementation(() => {
        throw new Error('boom');
      }),
    });
    bus.stream('comp-1').subscribe();

    expect(() => activity.joined('comp-1', 'user-1', 'participant-1')).not.toThrow();
    await flush();

    expect(publish).not.toHaveBeenCalled();
    expect(Logger.prototype.warn).toHaveBeenCalled();
  });

  it('closes the competition\'s streams when it is unpublished', () => {
    const { activity, bus } = setup();
    const close = jest.spyOn(bus, 'close');

    activity.unpublished('comp-1');

    expect(close).toHaveBeenCalledWith('comp-1');
  });
});
