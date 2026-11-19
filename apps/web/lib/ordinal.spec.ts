import { ordinal } from './ordinal';

describe('ordinal', () => {
  it.each([
    [1, '1st'],
    [2, '2nd'],
    [3, '3rd'],
    [4, '4th'],
    [10, '10th'],
    [21, '21st'],
    [22, '22nd'],
    [23, '23rd'],
    [101, '101st'],
  ])('writes %i as %s', (n, expected) => {
    expect(ordinal(n)).toBe(expected);
  });

  it.each([11, 12, 13, 111, 112, 113])('uses th for the teens, as in %i', (n) => {
    expect(ordinal(n)).toBe(`${n}th`);
  });
});
