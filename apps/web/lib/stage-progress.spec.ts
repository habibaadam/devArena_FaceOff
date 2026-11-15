import { barFraction, participationText } from './stage-progress';

describe('barFraction', () => {
  it('is the share answered', () => {
    expect(barFraction(10, 40)).toBeCloseTo(0.25);
  });

  it('is zero when there is no total, never a division by zero', () => {
    expect(barFraction(5, 0)).toBe(0);
    expect(barFraction(5, null)).toBe(0);
  });

  it('never goes past full or below empty', () => {
    expect(barFraction(50, 40)).toBe(1);
    expect(barFraction(-3, 40)).toBe(0);
  });
});

describe('participationText', () => {
  it('names the parts that have people in them', () => {
    expect(participationText({ mcq: 12, coding: 0, debugging: 4 })).toBe('12 on the questions, 4 on the bug hunt');
  });

  it('says so when nobody is working', () => {
    expect(participationText({ mcq: 0, coding: 0, debugging: 0 })).toBe('Nobody is working right now');
  });

  it('uses the singular for one person', () => {
    expect(participationText({ mcq: 0, coding: 1, debugging: 0 })).toBe('1 on the coding problem');
  });
});
