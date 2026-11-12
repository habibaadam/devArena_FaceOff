import type { StageItem, TeamRow } from './public-api';
import {
  STREAM_REFETCH_GAP_MS,
  STREAM_REFETCH_MS,
  STREAM_STALE_MS,
  makeTrailingRunner,
  makeWatchdog,
  nextMoments,
  nextReconnectMs,
  parseStreamMessage,
  partitionFresh,
  stageError,
  streamUrl,
} from './stage-stream';

const item: StageItem = {
  id: 'a1',
  at: '2026-01-01T00:00:00.000Z',
  kind: 'solve',
  who: 'Ada',
  team: null,
  round: 'R1',
};

describe('nextReconnectMs', () => {
  it('doubles from one second and caps at thirty', () => {
    expect([0, 1, 2, 3, 4].map(nextReconnectMs)).toEqual([1000, 2000, 4000, 8000, 16000]);
    expect(nextReconnectMs(5)).toBe(30000);
    expect(nextReconnectMs(50)).toBe(30000);
    expect(nextReconnectMs(5000)).toBe(30000);
  });

  it('treats negative and fractional attempts as the nearest valid one', () => {
    expect(nextReconnectMs(-3)).toBe(1000);
    expect(nextReconnectMs(1.9)).toBe(2000);
    expect(nextReconnectMs(Number.NaN)).toBe(1000);
  });
});

describe('parseStreamMessage', () => {
  it('returns pings and valid activity', () => {
    expect(parseStreamMessage('{"type":"ping"}')).toEqual({ type: 'ping' });
    expect(parseStreamMessage(JSON.stringify({ type: 'activity', item }))).toEqual({
      type: 'activity',
      item,
    });
  });

  it('returns null for garbage without throwing', () => {
    for (const bad of ['', 'nope', '{', 'null', '42', '[]', '"x"', '{}', '{"type":"other"}']) {
      expect(parseStreamMessage(bad)).toBeNull();
    }
  });

  it('rejects activity with a malformed item', () => {
    const wrap = (i: unknown) => JSON.stringify({ type: 'activity', item: i });
    expect(parseStreamMessage(wrap(null))).toBeNull();
    expect(parseStreamMessage(wrap({ ...item, id: 1 }))).toBeNull();
    expect(parseStreamMessage(wrap({ ...item, at: undefined }))).toBeNull();
    expect(parseStreamMessage(wrap({ ...item, kind: 'dance' }))).toBeNull();
    expect(parseStreamMessage(wrap({ ...item, who: 5 }))).toBeNull();
    expect(parseStreamMessage('{"type":"activity"}')).toBeNull();
  });
});

describe('streamUrl', () => {
  it('builds the stream path and encodes the slug', () => {
    expect(streamUrl('spring-open', 'https://api.x')).toBe(
      'https://api.x/api/public/competitions/spring-open/stream',
    );
    expect(streamUrl('a b/c', '')).toBe('/api/public/competitions/a%20b%2Fc/stream');
  });
});

const team = (teamId: string, rank: number, finalScore: number): TeamRow => ({
  rank,
  teamId,
  name: teamId,
  avatarUrl: null,
  memberCount: 1,
  finalScore,
  completedChallenges: 0,
});

describe('nextMoments', () => {
  it('yields nothing and keeps seq on the first load', () => {
    const r = nextMoments([], [team('a', 1, 10)], item, 3);
    expect(r).toEqual({ seq: 3, list: [] });
  });

  it('bumps seq when a lead change happens', () => {
    const prev = [team('a', 1, 10), team('b', 2, 8)];
    const next = [team('b', 1, 12), team('a', 2, 10)];
    const r = nextMoments(prev, next, null, 3);
    expect(r.seq).toBe(4);
    expect(r.list.length).toBeGreaterThan(0);
  });

  it('keeps seq when nothing happened', () => {
    const t = [team('a', 1, 10), team('b', 2, 8)];
    expect(nextMoments(t, t, null, 7)).toEqual({ seq: 7, list: [] });
  });
});

describe('makeTrailingRunner', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('turns a burst into one call', () => {
    const fn = jest.fn();
    const r = makeTrailingRunner(fn, 750);
    for (let i = 0; i < 50; i++) {
      r.run();
      jest.advanceTimersByTime(10);
    }
    jest.advanceTimersByTime(750);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('fires ms after the first call, not after the last', () => {
    const fn = jest.fn();
    const r = makeTrailingRunner(fn, 750);
    r.run();
    jest.advanceTimersByTime(700);
    r.run();
    jest.advanceTimersByTime(49);
    expect(fn).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('starts a new window after firing', () => {
    const fn = jest.fn();
    const r = makeTrailingRunner(fn, 750);
    r.run();
    jest.advanceTimersByTime(750);
    r.run();
    jest.advanceTimersByTime(750);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('cancel drops the pending call, and is a no-op when idle', () => {
    const fn = jest.fn();
    const r = makeTrailingRunner(fn, 750);
    expect(() => r.cancel()).not.toThrow();
    r.run();
    r.cancel();
    jest.advanceTimersByTime(2000);
    expect(fn).not.toHaveBeenCalled();
    r.run();
    jest.advanceTimersByTime(750);
    expect(fn).toHaveBeenCalledTimes(1);
  });
});

describe('partitionFresh', () => {
  const at = (id: string): StageItem => ({ ...item, id });

  it('returns nothing on the initial load but marks every id seen', () => {
    const seen = new Set<string>();
    expect(partitionFresh(seen, [at('a'), at('b')], true)).toEqual([]);
    expect([...seen]).toEqual(['a', 'b']);
  });

  it('returns only the items not seen before on a later batch', () => {
    const seen = new Set<string>(['a']);
    expect(partitionFresh(seen, [at('a'), at('b')], false).map((i) => i.id)).toEqual(['b']);
    expect(seen.has('b')).toBe(true);
  });

  it('never returns the same id twice (stream, then poll)', () => {
    const seen = new Set<string>();
    expect(partitionFresh(seen, [at('x')], false).map((i) => i.id)).toEqual(['x']);
    expect(partitionFresh(seen, [at('x'), at('y')], false).map((i) => i.id)).toEqual(['y']);
  });

  it('a stream item before the initial load is fresh once; the load only seeds the rest', () => {
    const seen = new Set<string>();
    const returned = [
      ...partitionFresh(seen, [at('s')], false),
      ...partitionFresh(seen, [at('h1'), at('s'), at('h2')], true),
    ];
    expect(returned.map((i) => i.id)).toEqual(['s']);
    expect(seen.has('h1') && seen.has('h2')).toBe(true);
    expect(partitionFresh(seen, [at('h1'), at('h2'), at('s')], false)).toEqual([]);
  });

  it('keeps input order and dedupes within one batch', () => {
    const seen = new Set<string>();
    const out = partitionFresh(seen, [at('c'), at('a'), at('c'), at('b')], false);
    expect(out.map((i) => i.id)).toEqual(['c', 'a', 'b']);
  });
});

describe('makeTrailingRunner with a minimum gap', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('fires the first burst after the window, then spaces the next one from the first fire', () => {
    const fn = jest.fn();
    const r = makeTrailingRunner(fn, STREAM_REFETCH_MS, STREAM_REFETCH_GAP_MS);

    r.run();
    jest.advanceTimersByTime(STREAM_REFETCH_MS - 1);
    expect(fn).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);

    r.run();
    jest.advanceTimersByTime(STREAM_REFETCH_GAP_MS - 1);
    expect(fn).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('behaves as before once it has been idle for longer than the gap', () => {
    const fn = jest.fn();
    const r = makeTrailingRunner(fn, STREAM_REFETCH_MS, STREAM_REFETCH_GAP_MS);

    r.run();
    jest.advanceTimersByTime(STREAM_REFETCH_MS);
    jest.advanceTimersByTime(STREAM_REFETCH_GAP_MS * 2);

    r.run();
    jest.advanceTimersByTime(STREAM_REFETCH_MS - 1);
    expect(fn).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(2);
  });

  it('has no gap by default', () => {
    const fn = jest.fn();
    const r = makeTrailingRunner(fn, 750);

    r.run();
    jest.advanceTimersByTime(750);
    r.run();
    jest.advanceTimersByTime(750);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe('makeWatchdog', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('fires once after ms of silence', () => {
    const fn = jest.fn();
    const w = makeWatchdog(fn, STREAM_STALE_MS);
    w.kick();
    jest.advanceTimersByTime(STREAM_STALE_MS - 1);
    expect(fn).not.toHaveBeenCalled();
    jest.advanceTimersByTime(1);
    expect(fn).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(STREAM_STALE_MS * 3);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('is postponed by a kick before the deadline', () => {
    const fn = jest.fn();
    const w = makeWatchdog(fn, 1000);
    w.kick();
    jest.advanceTimersByTime(900);
    w.kick();
    jest.advanceTimersByTime(900);
    expect(fn).not.toHaveBeenCalled();
    jest.advanceTimersByTime(100);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('never fires once cancelled', () => {
    const fn = jest.fn();
    const w = makeWatchdog(fn, 1000);
    w.kick();
    w.cancel();
    jest.advanceTimersByTime(5000);
    expect(fn).not.toHaveBeenCalled();
  });

  it('re-arms on a kick after it has fired', () => {
    const fn = jest.fn();
    const w = makeWatchdog(fn, 1000);
    w.kick();
    jest.advanceTimersByTime(1000);
    w.kick();
    jest.advanceTimersByTime(1000);
    expect(fn).toHaveBeenCalledTimes(2);
  });
});

describe('stageError', () => {
  it('is an error when nothing has loaded yet', () => {
    expect(stageError(true, false, '500')).toBe(true);
  });

  it('is an error for a real 404, even with data', () => {
    expect(stageError(true, true, '404')).toBe(true);
  });

  it('keeps the stage through a transient failure', () => {
    expect(stageError(true, true, '429')).toBe(false);
    // useStage feeds stageError the live query only, so a failing history fetch
    // (a 500 on an endpoint with no data yet) never reaches it.
    expect(stageError(false, false, '500')).toBe(false);
    expect(stageError(true, true, 'Failed to fetch')).toBe(false);
  });

  it('is no error when the query is fine', () => {
    expect(stageError(false, true)).toBe(false);
    expect(stageError(false, false)).toBe(false);
  });
});
