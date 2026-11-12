import type { StageItem, TeamRow } from './public-api';
import {
  BIG_JUMP_RATIO,
  MOMENT_WEIGHTS,
  coalesceMoments,
  detectMoments,
  mergeFeed,
  mergePresence,
  rankDeltas,
  type Moment,
} from './stage-model';

const team = (id: string, rank: number, score = 0.1, solved = 1): TeamRow => ({
  rank,
  teamId: id,
  name: id.toUpperCase(),
  avatarUrl: null,
  memberCount: 2,
  finalScore: score,
  completedChallenges: solved,
});

const item = (id: string, kind: StageItem['kind'], at: string, teamName: string | null = 'A'): StageItem => ({
  id,
  at,
  kind,
  who: 'Sam',
  team: teamName ? { name: teamName, avatarUrl: null } : null,
  round: 'R1',
});

describe('rankDeltas', () => {
  it('is positive for a team that moved up, negative down, and omits unchanged and new teams', () => {
    const prev = [team('a', 1), team('b', 2), team('c', 3)];
    const next = [team('b', 1), team('a', 2), team('c', 3), team('d', 4)];
    expect(rankDeltas(prev, next)).toEqual({ b: 1, a: -1 });
  });
});

describe('detectMoments', () => {
  it('produces nothing on first load', () => {
    expect(detectMoments([], [team('a', 1), team('b', 2)], null)).toEqual([]);
  });

  it('reports a lead change with weight 3 and no duplicate overtake for the same team', () => {
    const prev = [team('a', 1, 0.5), team('b', 2, 0.49)];
    const next = [team('b', 1, 0.51), team('a', 2, 0.5)];
    const m = detectMoments(prev, next, null);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ kind: 'lead-change', teamId: 'b', text: 'B takes first', weight: 3 });
  });

  it('treats a tie for first as neither lead change nor overtake', () => {
    const prev = [team('a', 1, 0.5), team('b', 2, 0.49)];
    const next = [team('a', 1, 0.5), team('b', 1, 0.5)];
    const kinds = detectMoments(prev, next, null).map((m) => m.kind);
    expect(kinds).not.toContain('lead-change');
    expect(kinds).not.toContain('overtake');
  });

  it('names the passed team in an overtake', () => {
    const prev = [team('a', 1, 0.5), team('b', 2, 0.4), team('c', 3, 0.39)];
    const next = [team('a', 1, 0.5), team('c', 2, 0.41), team('b', 3, 0.4)];
    const m = detectMoments(prev, next, null);
    expect(m).toEqual([{ kind: 'overtake', teamId: 'c', text: 'C passes B', weight: 2 }]);
  });

  it('does not report an overtake when only a tie is reached', () => {
    const prev = [team('a', 1, 0.5), team('b', 2, 0.49)];
    const next = [team('a', 1, 0.5), team('b', 1, 0.5)];
    expect(detectMoments(prev, next, null)).toEqual([]);
  });

  it('reports first-solve only for a 0 to positive completed count', () => {
    const ev = item('1', 'solve', '2026-01-01T00:00:00Z', 'A');
    const prev = [team('a', 1, 0, 0), team('b', 2, 0, 0)];
    const next = [team('a', 1, 0.1, 1), team('b', 2, 0, 0)];
    const m = detectMoments(prev, next, ev);
    expect(m.find((x) => x.kind === 'first-solve')).toMatchObject({ teamId: 'a', text: 'Sam puts A on the board', weight: 1 });

    const had = [team('a', 1, 0.1, 1)];
    const more = [team('a', 1, 0.2, 2)];
    expect(detectMoments(had, more, ev).some((x) => x.kind === 'first-solve')).toBe(false);
    expect(detectMoments(prev, next, { ...ev, kind: 'answer' }).some((x) => x.kind === 'first-solve')).toBe(false);
  });

  it('applies the big-jump threshold inclusively', () => {
    const lead = 0.8;
    const at = lead * BIG_JUMP_RATIO;
    const prev = [team('a', 1, lead), team('b', 2, 0.1)];
    const under = [team('a', 1, lead), team('b', 2, 0.1 + at - 0.001)];
    const exact = [team('a', 1, lead), team('b', 2, 0.1 + at)];
    expect(detectMoments(prev, under, null)).toEqual([]);
    const m = detectMoments(prev, exact, null);
    expect(m).toHaveLength(1);
    expect(m[0]).toMatchObject({ kind: 'big-jump', teamId: 'b', weight: 2 });
    expect(m[0].text).toBe('B +12%');
  });

  it('exposes the weights', () => {
    expect(MOMENT_WEIGHTS).toEqual({ 'lead-change': 3, overtake: 2, 'big-jump': 2, 'first-solve': 1 });
  });
});

describe('mergeFeed / mergePresence', () => {
  it('dedupes by id, ignores join/start, orders newest first and caps', () => {
    const feed = [item('1', 'solve', '2026-01-01T00:00:01Z')];
    const incoming = [
      item('1', 'solve', '2026-01-01T00:00:09Z'),
      item('2', 'answer', '2026-01-01T00:00:05Z'),
      item('3', 'join', '2026-01-01T00:00:06Z'),
      item('4', 'start', '2026-01-01T00:00:07Z'),
    ];
    const out = mergeFeed(feed, incoming);
    expect(out.map((i) => i.id)).toEqual(['2', '1']);
    expect(out[1].at).toBe('2026-01-01T00:00:01Z');
    const many = Array.from({ length: 40 }, (_, i) => item(`x${i}`, 'solve', new Date(i * 1000).toISOString()));
    const capped = mergeFeed([], many);
    expect(capped).toHaveLength(30);
    expect(capped[0].id).toBe('x39');
  });

  it('keeps input order for equal times, incoming first', () => {
    const t = '2026-01-01T00:00:00Z';
    expect(mergeFeed([item('old', 'solve', t)], [item('new', 'solve', t)]).map((i) => i.id)).toEqual(['new', 'old']);
  });

  it('mirrors for presence: only join/start, cap 5', () => {
    const incoming = [
      item('1', 'solve', '2026-01-01T00:00:01Z'),
      item('2', 'join', '2026-01-01T00:00:02Z'),
      item('3', 'start', '2026-01-01T00:00:03Z'),
      item('2', 'join', '2026-01-01T00:00:09Z'),
    ];
    expect(mergePresence([], incoming).map((i) => i.id)).toEqual(['3', '2']);
    const many = Array.from({ length: 9 }, (_, i) => item(`j${i}`, 'join', new Date(i * 1000).toISOString()));
    expect(mergePresence([], many)).toHaveLength(5);
  });
});

describe('coalesceMoments', () => {
  const mk = (i: number, weight: number): Moment => ({ kind: 'overtake', teamId: `t${i}`, text: `m${i}`, weight });

  it('keeps only the highest weight out of 50', () => {
    const ms = Array.from({ length: 50 }, (_, i) => mk(i, i === 37 ? 3 : 1));
    expect(coalesceMoments(ms)).toEqual([ms[37]]);
  });

  it('keeps three when asked and is stable within a weight', () => {
    const ms = [mk(0, 1), mk(1, 2), mk(2, 2), mk(3, 2), mk(4, 3)];
    expect(coalesceMoments(ms, 3).map((m) => m.text)).toEqual(['m4', 'm1', 'm2']);
  });
});
