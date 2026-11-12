import { orbitRadii, ringCountFor, slotFor } from './arena-slots';

describe('slotFor', () => {
  it('gives seven distinct ids seven distinct slots on seven rings', () => {
    const slots = new Map<string, number>();
    const got = ['a', 'b', 'c', 'd', 'e', 'f', 'g'].map((id) => slotFor(slots, id, 7));
    expect(got).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(new Set(got).size).toBe(7);
  });

  it('keeps an id on the slot it first got', () => {
    const slots = new Map<string, number>();
    slotFor(slots, 'a', 5);
    const b = slotFor(slots, 'b', 5);
    slotFor(slots, 'c', 5);
    expect(slotFor(slots, 'b', 5)).toBe(b);
    expect(slotFor(slots, 'a', 5)).toBe(0);
  });

  it('wraps only beyond the ring count', () => {
    const slots = new Map<string, number>();
    const got = ['a', 'b', 'c', 'd'].map((id) => slotFor(slots, id, 3));
    expect(got).toEqual([0, 1, 2, 0]);
  });
});

describe('orbitRadii', () => {
  it('returns the original five radii for five rings', () => {
    expect(orbitRadii(5)).toEqual([222, 268, 316, 366, 418]);
  });

  it('is strictly increasing between 222 and 418 for larger fields', () => {
    const r = orbitRadii(8);
    expect(r).toHaveLength(8);
    expect(r[0]).toBe(222);
    expect(r[7]).toBe(418);
    for (let i = 1; i < r.length; i++) expect(r[i]).toBeGreaterThan(r[i - 1]);
  });

  it('handles the degenerate counts', () => {
    expect(orbitRadii(1)).toEqual([222]);
    expect(orbitRadii(0)).toEqual([]);
  });
});

describe('ringCountFor', () => {
  it('never draws fewer than five rings', () => {
    for (const n of [0, 3, 4, 5]) expect(ringCountFor(n)).toBe(5);
    expect(orbitRadii(ringCountFor(3))).toEqual([222, 268, 316, 366, 418]);
  });

  it('gives a larger field a ring each', () => {
    expect(ringCountFor(7)).toBe(7);
  });
});
