import { StageBus, type StageEvent } from './stage-bus';
import { toStageItem } from './stage-item';

const item = (id: string) => ({
  id,
  at: '2026-01-01T10:00:00.000Z',
  kind: 'join' as const,
  who: 'Ama',
  team: { name: 'Team A', avatarUrl: null },
  round: '',
});

describe('StageBus', () => {
  it('never delivers one competition’s events to a subscriber of another', () => {
    const bus = new StageBus();
    const a: StageEvent[] = [];
    const b: StageEvent[] = [];
    bus.stream('A').subscribe((e) => a.push(e));
    bus.stream('B').subscribe((e) => b.push(e));

    bus.publish('A', { type: 'activity', item: item('x1') });

    expect(a).toEqual([{ type: 'activity', item: item('x1') }]);
    expect(b).toEqual([]);
  });

  it('stops delivering once unsubscribed', () => {
    const bus = new StageBus();
    const seen: StageEvent[] = [];
    const sub = bus.stream('A').subscribe((e) => seen.push(e));

    sub.unsubscribe();
    bus.publish('A', { type: 'activity', item: item('x1') });

    expect(seen).toEqual([]);
  });

  it('reports subscribers only while a stream is open, and forgets the last one', () => {
    const bus = new StageBus();
    expect(bus.hasSubscribers('A')).toBe(false);

    const first = bus.stream('A').subscribe();
    const second = bus.stream('A').subscribe();
    expect(bus.hasSubscribers('A')).toBe(true);
    expect(bus.hasSubscribers('B')).toBe(false);

    first.unsubscribe();
    expect(bus.hasSubscribers('A')).toBe(true);
    second.unsubscribe();
    expect(bus.hasSubscribers('A')).toBe(false);

    // A second unsubscribe must not drive the count negative.
    second.unsubscribe();
    const third = bus.stream('A').subscribe();
    expect(bus.hasSubscribers('A')).toBe(true);
    third.unsubscribe();
    expect(bus.hasSubscribers('A')).toBe(false);
  });

  it('carries an MCQ item without points or challenge', () => {
    const bus = new StageBus();
    const seen: StageEvent[] = [];
    bus.stream('A').subscribe((e) => seen.push(e));

    const mcq = toStageItem(
      {
        id: 's1',
        updatedAt: new Date('2026-01-01T10:00:00Z'),
        rawScore: 1,
        source: 'MCQ',
        challengeId: 'q1',
        user: { profile: { displayName: 'Ama' } },
        team: null,
        round: { name: 'Round 1' },
      },
      new Map([['q1', 'Secret question']]),
    );
    bus.publish('A', { type: 'activity', item: mcq });

    const [event] = seen;
    expect(event.type).toBe('activity');
    if (event.type !== 'activity') throw new Error('unreachable');
    expect(event.item).not.toHaveProperty('points');
    expect(event.item).not.toHaveProperty('challenge');
  });

  it('ends the streams of a closed competition only', () => {
    const bus = new StageBus();
    const done: string[] = [];
    bus.closing('A').subscribe({ next: () => done.push('A'), complete: () => done.push('A-complete') });
    bus.closing('B').subscribe(() => done.push('B'));

    bus.close('A');

    expect(done).toEqual(['A', 'A-complete']);
  });

  it('ends every stream on shutdown', () => {
    const bus = new StageBus();
    const done: string[] = [];
    bus.closing('A').subscribe(() => done.push('A'));
    bus.closing('B').subscribe(() => done.push('B'));

    bus.onModuleDestroy();

    expect(done).toEqual(['A', 'B']);
  });
});
