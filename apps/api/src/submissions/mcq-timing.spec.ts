import { capLateScore, isLate, LATE_GRACE_MS, lateCapPoints } from './mcq-timing';

const at = (s: number) => new Date(Date.UTC(2026, 10, 21, 10, 0, s));

describe('lateCapPoints', () => {
  it('is the percent of the points', () => {
    expect(lateCapPoints(20, 50)).toBe(10);
  });

  it('clamps a percent above 100 or below 0', () => {
    expect(lateCapPoints(20, 150)).toBe(20);
    expect(lateCapPoints(20, -10)).toBe(0);
  });
});

describe('isLate', () => {
  it('is never late on an untimed round', () => {
    expect(isLate(at(0), at(9999), null)).toBe(false);
    expect(isLate(null, at(9999), null)).toBe(false);
  });

  it('is on time inside the allowance', () => {
    expect(isLate(at(0), at(39), 40)).toBe(false);
  });

  it('counts the boundary second as on time', () => {
    expect(isLate(at(0), at(40), 40)).toBe(false);
  });

  it('forgives network delay up to the grace, so an honest answer is not late', () => {
    expect(isLate(at(0), at(41), 40)).toBe(false);
    expect(isLate(at(0), new Date(at(0).getTime() + 40_000 + LATE_GRACE_MS), 40)).toBe(false);
  });

  it('is late once the allowance and the grace have passed', () => {
    expect(isLate(at(0), at(42), 40)).toBe(true);
  });

  it('is late on a timed round when the question was never opened', () => {
    expect(isLate(null, at(1), 40)).toBe(true);
  });
});

describe('capLateScore', () => {
  it('caps a late positive score at the percent of the points', () => {
    expect(capLateScore(20, 20, 50)).toBe(10);
  });

  it('leaves a score already under the cap alone', () => {
    expect(capLateScore(4, 20, 50)).toBe(4);
  });

  it('does not soften a wrong answer', () => {
    expect(capLateScore(-5, 20, 50)).toBe(-5);
  });

  it('leaves zero as zero, never negative zero', () => {
    expect(Object.is(capLateScore(0, 20, 50), 0)).toBe(true);
  });
});
