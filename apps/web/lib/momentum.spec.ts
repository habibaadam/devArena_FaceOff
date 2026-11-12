import type { HistoryPoint, TeamRow } from './public-api';
import { FLAT_EPSILON, momentumRows } from './momentum';

const NOW = Date.parse('2026-01-01T01:00:00.000Z');
const MIN = 60_000;

const team = (teamId: string, rank: number, finalScore: number): TeamRow => ({
  rank,
  teamId,
  name: teamId,
  avatarUrl: null,
  memberCount: 3,
  finalScore,
  completedChallenges: 0,
});

const point = (minAgo: number, scores: Record<string, number>): HistoryPoint => ({
  at: new Date(NOW - minAgo * MIN).toISOString(),
  scores,
});

const coords = (r: { spark: { x: number; y: number }[] }) => r.spark.flatMap((p) => [p.x, p.y]);

describe('momentumRows', () => {
  it('gives flat rows with no gain and finite coordinates when there is no history', () => {
    const rows = momentumRows([team('a', 1, 50), team('b', 2, 20)], [], NOW);
    for (const r of rows) {
      expect(r.gain).toBe(0);
      expect(r.tone).toBe('flat');
      expect(r.rankAgo).toBe(r.rank);
      expect(r.spark).toHaveLength(2);
      expect(coords(r).every(Number.isFinite)).toBe(true);
      expect(r.line).not.toContain('NaN');
      expect(r.area).not.toContain('NaN');
      expect(r.spark[0].y).toBe(r.spark[1].y);
    }
  });

  it('computes gain against the live score, using the point at now - gainMs', () => {
    const history = [point(30, { a: 0 }), point(10, { a: 40 }), point(1, { a: 45 })];
    const [row] = momentumRows([team('a', 1, 52)], history, NOW);
    expect(row.gain).toBe(12);
  });

  it('uses the oldest point when none is old enough', () => {
    const [row] = momentumRows([team('a', 1, 30)], [point(3, { a: 20 })], NOW);
    expect(row.gain).toBe(10);
  });

  it('marks only the top gainer hot, others with a real gain up', () => {
    const history = [point(10, { a: 0.2, b: 0.2, c: 0.2, d: 0.2 })];
    const rows = momentumRows(
      [team('a', 1, 0.3), team('b', 2, 0.27), team('c', 3, 0.2), team('d', 4, 0.2001)],
      history,
      NOW,
    );
    expect(rows.map((r) => r.tone)).toEqual(['hot', 'up', 'flat', 'flat']);
  });

  it('marks every team tied for the top gain hot', () => {
    const history = [point(10, { a: 0.1, b: 0.1, c: 0.1 })];
    const rows = momentumRows([team('a', 1, 0.25), team('b', 2, 0.25), team('c', 3, 0.15)], history, NOW);
    expect(rows.map((r) => r.tone)).toEqual(['hot', 'hot', 'up']);
  });

  it('treats a gain below 0.05 percentage points as flat, even for the top gainer', () => {
    expect(FLAT_EPSILON).toBeGreaterThan(0);
    const history = [point(10, { a: 0.4, b: 0.4 })];
    const rows = momentumRows([team('a', 1, 0.40049), team('b', 2, 0.4)], history, NOW);
    expect(rows.map((r) => r.tone)).toEqual(['flat', 'flat']);
    const real = momentumRows([team('a', 1, 0.4005)], history, NOW);
    expect(real[0].tone).toBe('hot');
  });

  it('clamps a negative raw gain to 0 and calls it flat', () => {
    const [row] = momentumRows([team('a', 1, 0.3)], [point(10, { a: 0.5 })], NOW);
    expect(row.gain).toBe(0);
    expect(row.tone).toBe('flat');
  });

  it('draws a 0.02 change on the 0..1 scale as a visible slope, and no change as flat', () => {
    const moved = momentumRows([team('a', 1, 0.5)], [point(5, { a: 0.48 })], NOW)[0];
    // lead 0.5 -> min range 0.04, so 0.48..0.5 is widened to 0.47..0.51 (half the box).
    expect(moved.spark[0].y).toBeCloseTo(36 - 0.25 * 32, 5);
    expect(moved.spark[1].y).toBeCloseTo(36 - 0.75 * 32, 5);
    expect(moved.spark[0].y - moved.spark[1].y).toBeLessThan(32);
    expect(moved.spark[0].y - moved.spark[1].y).toBeGreaterThan(10);
    const still = momentumRows([team('a', 1, 0.5)], [point(5, { a: 0.5 })], NOW)[0];
    expect(still.spark.map((p) => p.y)).toEqual([20, 20]);
  });

  it('scales the minimum range with the leader, with a floor of 0.01', () => {
    // Leader at 1.0 -> min range 0.08, so a 0.02 change fills a quarter of the box.
    const big = momentumRows([team('a', 1, 1), team('b', 2, 0.5)], [point(5, { b: 0.48 })], NOW)[1];
    expect(big.spark[0].y - big.spark[1].y).toBeCloseTo(0.25 * 32, 5);
    // Leader at 0.05 -> 0.004 would be tiny, so the floor 0.01 applies: a 0.005 change is half the box.
    const small = momentumRows([team('a', 1, 0.05)], [point(5, { a: 0.045 })], NOW)[0];
    expect(small.spark[0].y - small.spark[1].y).toBeCloseTo(0.5 * 32, 5);
  });

  it('keeps an all-zero field flat mid-box with finite coordinates', () => {
    const rows = momentumRows([team('a', 1, 0), team('b', 2, 0)], [point(5, { a: 0, b: 0 })], NOW);
    for (const r of rows) {
      expect(r.spark.map((p) => p.y)).toEqual([20, 20]);
      expect(coords(r).every(Number.isFinite)).toBe(true);
      expect(r.tone).toBe('flat');
    }
  });

  it('reports the rank from the earlier snapshot', () => {
    const history = [point(10, { a: 10, b: 30 })];
    const rows = momentumRows([team('a', 1, 60), team('b', 2, 35)], history, NOW);
    expect(rows[0].rankAgo).toBe(2);
    expect(rows[1].rankAgo).toBe(1);
  });

  it('ends the spark on the live score even when history disagrees', () => {
    const history = [point(20, { a: 0 }), point(5, { a: 10 }), point(1, { a: 100 })];
    const [row] = momentumRows([team('a', 1, 20)], history, NOW);
    const last = row.spark[row.spark.length - 1];
    // Range is 0..100 (the stale point still shapes the box), live 20 sits at 20% height.
    expect(last.y).toBeCloseTo(36 - 0.2 * 32, 5);
    expect(row.spark.map((p) => p.y).every((y) => y >= 4 && y <= 36)).toBe(true);
    // 10..20 is already wider than 8% of the leader (1.6), so it is not widened.
    const live = momentumRows([team('a', 1, 20)], [point(5, { a: 10 })], NOW)[0];
    expect(live.spark[live.spark.length - 1].y).toBeCloseTo(4, 5);
  });

  it('widens a flat series to a line mid-box', () => {
    const [row] = momentumRows([team('a', 1, 7)], [point(5, { a: 7 }), point(2, { a: 7 })], NOW);
    expect(row.spark.every((p) => p.y === 20)).toBe(true);
    expect(row.spark[0].x).toBe(3);
    expect(row.spark[row.spark.length - 1].x).toBe(95);
  });

  it('builds a line and a closed area', () => {
    const [row] = momentumRows([team('a', 1, 9)], [point(5, { a: 1 })], NOW);
    expect(row.line.startsWith('M')).toBe(true);
    expect(row.area.startsWith(row.line)).toBe(true);
    expect(row.area.endsWith('Z')).toBe(true);
  });

  it('handles a one-team field', () => {
    const rows = momentumRows([team('a', 1, 0)], [point(10, { a: 0 }), point(1, { a: 0 })], NOW);
    expect(rows).toHaveLength(1);
    expect(coords(rows[0]).every(Number.isFinite)).toBe(true);
    expect(rows[0].rankAgo).toBe(1);
  });

  it('keeps input order, and breaks rank ties by it', () => {
    const history = [point(10, { a: 5, b: 5, c: 5 })];
    const rows = momentumRows([team('c', 1, 9), team('a', 2, 9), team('b', 3, 9)], history, NOW);
    expect(rows.map((r) => r.teamId)).toEqual(['c', 'a', 'b']);
    expect(rows.map((r) => r.rankAgo)).toEqual([1, 2, 3]);
  });

  it('ignores history older than the window', () => {
    const rows = momentumRows(
      [team('a', 1, 10)],
      [point(90, { a: 1000 }), point(5, { a: 10 })],
      NOW,
      { windowMs: 40 * MIN },
    );
    expect(rows[0].spark).toHaveLength(2);
  });
});
