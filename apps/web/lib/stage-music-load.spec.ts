import { BASE_BPM, HIT_SECONDS, STEPS, planBar, tempoAt, type Hit } from './stage-music-load';

const kinds = (hits: Hit[]) => hits.reduce<Record<string, number>>((n, h) => ({ ...n, [h.kind]: (n[h.kind] ?? 0) + 1 }), {});

describe('the Under Load score plan', () => {
  it('gets busier with every intensity', () => {
    const counts = [0, 1, 2, 3].map((level) => planBar(9, level as 0 | 1 | 2 | 3, true).hits.length);

    expect(counts[0]).toBeLessThan(counts[1]);
    expect(counts[1]).toBeLessThan(counts[2]);
    expect(counts[2]).toBeLessThan(counts[3]);
  });

  it('is only a shaker and a single bass note when calm', () => {
    expect(kinds(planBar(9, 0, true).hits)).toEqual({ shaker: 8, bass: 1 });
  });

  it('adds drums and a pushing bass from Rising, and the mallet and woodblock from Heavy', () => {
    const rising = kinds(planBar(9, 1, true).hits);
    const heavy = kinds(planBar(9, 2, true).hits);

    expect(rising).toMatchObject({ taiko: 3, bass: 5 });
    expect(rising.mallet).toBeUndefined();
    expect(heavy).toMatchObject({ mallet: 5, rim: 3 });
  });

  it('answers with falling toms every eighth bar, and keeps the mallet quiet for it', () => {
    const fill = planBar(7, 3, true);
    const toms = fill.hits.filter((h) => h.kind === 'tom');

    expect(fill.moment).toBe('fill');
    expect(toms).toHaveLength(5);
    expect(toms.map((h) => h.hz)).toEqual([...toms.map((h) => h.hz as number)].sort((a, b) => b - a));
    expect(fill.hits.some((h) => h.kind === 'mallet')).toBe(false);
  });

  it('does not fill when calm or rising, only from Heavy', () => {
    expect(planBar(7, 1, true).moment).toBe('groove');
    expect(planBar(7, 2, true).moment).toBe('fill');
  });

  it('thins right out every sixteenth bar to two drum hits', () => {
    const thin = planBar(15, 3, true);

    expect(thin.moment).toBe('thin');
    expect(kinds(thin.hits)).toEqual({ taiko: 2 });
  });

  it('is the same plan every time for the same bar', () => {
    expect(planBar(21, 2, true)).toEqual(planBar(21, 2, true));
  });

  it('keeps every hit inside the bar and every value finite', () => {
    for (let bar = 0; bar < 64; bar++) {
      for (const level of [0, 1, 2, 3] as const) {
        for (const h of planBar(bar, level, true).hits) {
          expect(h.step).toBeGreaterThanOrEqual(0);
          expect(h.step).toBeLessThan(STEPS);
          expect(Number.isFinite(h.vel) && h.vel > 0).toBe(true);
          expect(Math.abs(h.pan)).toBeLessThanOrEqual(1);
        }
      }
    }
  });

  it('never asks for a sound that lasts a second or more', () => {
    expect(Math.max(...Object.values(HIT_SECONDS))).toBeLessThan(1);
  });

  it('tightens from the base tempo a little over 32 bars, and holds still when not asked to', () => {
    expect(tempoAt(0, true)).toBe(BASE_BPM);
    expect(tempoAt(31, true)).toBeGreaterThan(tempoAt(0, true));
    expect(tempoAt(31, true) - BASE_BPM).toBeLessThanOrEqual(6);
    expect(tempoAt(31, false)).toBe(BASE_BPM);
  });
});
