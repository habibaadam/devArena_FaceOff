import {
  along,
  detectPass,
  laneIndexFor,
  lanesFor,
  lapFraction,
  stadiumPath,
  towerLayout,
  trackGeometry,
} from './race-track';

const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);
const t = (id: string, score?: number) => ({ id, name: id.toUpperCase(), score });

describe('trackGeometry', () => {
  it('fills at least 90% of a 1000 unit wide scene with 22 unit lanes at 7 teams', () => {
    const g = trackGeometry(7);
    expect(g.laneWidth).toBeGreaterThanOrEqual(21);
    expect(g.laneWidth).toBeLessThanOrEqual(23);
    expect(g.width).toBeGreaterThanOrEqual(900);
    expect(g.width).toBeLessThanOrEqual(1000);
    expect(g.height).toBeLessThanOrEqual(480);
    expect(g.outerR - g.innerR).toBeCloseTo(7 * g.laneWidth, 5);
  });

  it('stays inside the box up to 12 teams', () => {
    for (let n = 1; n <= 12; n++) {
      const g = trackGeometry(n);
      expect(g.straight).toBeGreaterThanOrEqual(0);
      expect(g.height).toBeLessThanOrEqual(480);
      expect(g.width).toBeGreaterThanOrEqual(900);
    }
  });

  it('honours overrides', () => {
    const g = trackGeometry(3, { straight: 100, innerRadius: 50, laneWidth: 20 });
    expect(g).toMatchObject({ straight: 100, innerR: 50, laneWidth: 20, outerR: 110 });
    expect(g.width).toBe(2 * (100 + 110));
  });
});

describe('along', () => {
  const g = trackGeometry(7);
  const lane = (i: number) => g.innerR + (i + 0.5) * g.laneWidth;

  it('f=0 and f=1 are the same point, on the start line, for every lane', () => {
    for (let i = 0; i < 7; i++) {
      const a = along(g, lane(i), 0);
      const b = along(g, lane(i), 1);
      expect(dist(a, b)).toBeLessThan(1e-6);
      expect(a.x).toBeCloseTo(g.cx, 6);
      expect(a.y).toBeCloseTo(g.cy + lane(i), 6);
    }
  });

  it('wraps and accepts negative fractions', () => {
    const a = along(g, lane(2), 0.3);
    expect(dist(a, along(g, lane(2), 1.3))).toBeLessThan(1e-6);
    expect(dist(a, along(g, lane(2), -0.7))).toBeLessThan(1e-6);
  });

  it('is continuous across every straight and curve join', () => {
    for (const r of [lane(0), lane(6)]) {
      const perimeter = 4 * g.straight + 2 * Math.PI * r;
      const bound = (0.001 * perimeter) * 1.0001;
      for (let f = 0; f < 1; f += 0.001) {
        expect(dist(along(g, r, f), along(g, r, f + 0.001))).toBeLessThanOrEqual(bound);
      }
    }
  });
});

describe('stadiumPath', () => {
  it('is a closed path at the requested radius', () => {
    const g = trackGeometry(3);
    const d = stadiumPath(g, g.outerR);
    expect(d.startsWith('M')).toBe(true);
    expect(d.trim().endsWith('Z')).toBe(true);
    expect(d).not.toMatch(/NaN/);
  });
});

describe('lapFraction', () => {
  it('gives the leader the front, others their share', () => {
    expect(lapFraction(100, 100)).toBeCloseTo(0.96, 10);
    expect(lapFraction(50, 100)).toBeCloseTo(0.48, 10);
    expect(lapFraction(100, 100, 0.9)).toBeCloseTo(0.9, 10);
  });
  it('is 0 for a zero-score team and for everyone when the lead is 0', () => {
    expect(lapFraction(0, 100)).toBe(0);
    expect(lapFraction(0, 0)).toBe(0);
    expect(lapFraction(5, 0)).toBe(0);
  });
  it('never goes negative or past the front', () => {
    expect(lapFraction(-4, 100)).toBe(0);
    expect(lapFraction(140, 100)).toBeCloseTo(0.96, 10);
  });
});

describe('detectPass', () => {
  it('reports a new leader', () => {
    const prev = [t('a', 10), t('b', 8), t('c', 5)];
    const next = [t('b', 12), t('a', 10), t('c', 5)];
    expect(detectPass(prev, next)).toEqual({ kind: 'lead', who: 'B', passed: 'A' });
  });
  it('reports a plain overtake below the lead', () => {
    const prev = [t('a', 10), t('b', 8), t('c', 5)];
    const next = [t('a', 10), t('c', 9), t('b', 8)];
    expect(detectPass(prev, next)).toEqual({ kind: 'pass', who: 'C', passed: 'B' });
  });
  it('reports nothing when the order is unchanged', () => {
    const o = [t('a', 10), t('b', 8)];
    expect(detectPass(o, o)).toBeNull();
  });
  it('reports nothing when a tie is merely re-ordered', () => {
    expect(detectPass([t('a', 10), t('b', 10)], [t('b', 10), t('a', 10)])).toBeNull();
    expect(detectPass([t('a'), t('b')], [t('a'), t('b')])).toBeNull();
  });
  it('lets the lead change win over a simultaneous overtake', () => {
    const prev = [t('a', 10), t('b', 8), t('c', 5), t('d', 4)];
    const next = [t('b', 12), t('a', 10), t('d', 6), t('c', 5)];
    expect(detectPass(prev, next)).toMatchObject({ kind: 'lead', who: 'B' });
  });
  it('ignores empty input, new teams and a vanished leader', () => {
    expect(detectPass([], [t('a', 1)])).toBeNull();
    expect(detectPass([t('a', 1)], [])).toBeNull();
    expect(detectPass([t('a', 5), t('b', 4)], [t('b', 4), t('z', 3)])).toBeNull();
  });
  it('works from order alone when no scores are given', () => {
    expect(detectPass([{ id: 'a', name: 'A' }, { id: 'b', name: 'B' }], [{ id: 'b', name: 'B' }, { id: 'a', name: 'A' }])).toEqual({
      kind: 'lead',
      who: 'B',
      passed: 'A',
    });
  });
});

describe('laneIndexFor', () => {
  it('hands 7 ids 7 distinct lanes, stable across calls', () => {
    const slots = new Map<string, number>();
    const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    const first = ids.map((id) => laneIndexFor(id, slots));
    expect(new Set(first).size).toBe(7);
    expect([...ids].reverse().map((id) => laneIndexFor(id, slots)).reverse()).toEqual(first);
  });
});

describe('lanesFor', () => {
  const ids = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];

  it('gives 7 ids 7 distinct lanes', () => {
    const lanes = lanesFor(ids, new Map());
    expect(new Set(lanes.values()).size).toBe(7);
  });

  it('stays compact and unique after a low-slot id leaves', () => {
    const slots = new Map<string, number>();
    lanesFor(ids, slots);
    const rest = ids.filter((id) => id !== 'b');
    const lanes = lanesFor(rest, slots);
    expect([...lanes.values()].sort()).toEqual([0, 1, 2, 3, 4, 5]);
    expect(lanes.get('a')).toBe(0);
    expect(lanes.get('c')).toBe(1);
    expect(lanes.get('g')).toBe(5);
  });

  it('is stable across calls and independent of input order', () => {
    const slots = new Map<string, number>();
    const first = lanesFor(ids, slots);
    const again = lanesFor([...ids].reverse(), slots);
    expect([...again.entries()].sort()).toEqual([...first.entries()].sort());
  });
});

describe('towerLayout', () => {
  it('uses one column up to 6 teams and two beyond, with rows that fit', () => {
    expect(towerLayout(6, 160)).toMatchObject({ cols: 1, rows: 6 });
    expect(towerLayout(7, 160)).toMatchObject({ cols: 2, rows: 4 });
    const l = towerLayout(12, 160);
    expect(l).toMatchObject({ cols: 2, rows: 6 });
    expect(l.pitch * l.rows).toBeLessThanOrEqual(160);
    expect(l.pitch).toBeGreaterThanOrEqual(22);
  });
  it('handles no teams', () => {
    expect(towerLayout(0, 160).rows).toBe(0);
  });
});
