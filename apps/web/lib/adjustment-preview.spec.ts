import { ordinal, previewAdjustment, parsePoints } from './adjustment-preview';

const rows = [
  { teamId: 'a', name: 'Codeweavers', finalScore: 0.574 },
  { teamId: 'b', name: 'Amani', finalScore: 0.572 },
  { teamId: 'c', name: 'Own Lane Technologies', finalScore: 0.544 },
  { teamId: 'd', name: 'Star-Nova', finalScore: 0.539 },
];

describe('previewAdjustment', () => {
  it('moves the score by the points, which are percentage points', () => {
    const p = previewAdjustment(rows, 'a', -0.5);
    expect(p!.before).toBeCloseTo(0.574);
    expect(p!.after).toBeCloseTo(0.569);
  });

  it('reports the rank before and after', () => {
    // -1.5 drops Own Lane (54.4) to 52.9, below Star-Nova (53.9).
    const p = previewAdjustment(rows, 'c', -1.5);
    expect(p!.rankBefore).toBe(3);
    expect(p!.rankAfter).toBe(4);
  });

  it('floors the score at zero, as the standings do', () => {
    const p = previewAdjustment([{ teamId: 'x', name: 'X', finalScore: 0.004 }], 'x', -5);
    expect(p!.after).toBe(0);
  });

  it('ranks tied teams together, as the board does', () => {
    const tied = [
      { teamId: 'a', name: 'A', finalScore: 0.5 },
      { teamId: 'b', name: 'B', finalScore: 0.4 },
    ];
    expect(previewAdjustment(tied, 'b', 10)!.rankAfter).toBe(1);
    expect(previewAdjustment(tied, 'b', 10)!.rankBefore).toBe(2);
  });

  it('returns null for a team that is not on the board', () => {
    expect(previewAdjustment(rows, 'nope', -1)).toBeNull();
  });
});

describe('parsePoints', () => {
  it('reads a signed decimal', () => {
    expect(parsePoints('-0.5')).toBe(-0.5);
    expect(parsePoints('+1.25')).toBe(1.25);
  });

  it('accepts a comma as the decimal mark', () => {
    expect(parsePoints('-1,5')).toBe(-1.5);
  });

  it.each(['', '-', 'abc', '0', '26', '-25.5', '1.2345'])('rejects %p', (text) => {
    expect(parsePoints(text)).toBeNull();
  });

  it('accepts the limits exactly', () => {
    expect(parsePoints('25')).toBe(25);
    expect(parsePoints('-25')).toBe(-25);
  });
});

describe('ordinal', () => {
  it.each([
    [1, '1st'], [2, '2nd'], [3, '3rd'], [4, '4th'],
    [11, '11th'], [12, '12th'], [13, '13th'],
    [21, '21st'], [22, '22nd'], [23, '23rd'],
    [101, '101st'], [111, '111th'],
  ])('%p is %p', (n, text) => {
    expect(ordinal(n)).toBe(text);
  });
});
