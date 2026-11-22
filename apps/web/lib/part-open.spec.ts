import { isPartOpen, nextPartsToOpen } from './part-open';

describe('isPartOpen', () => {
  it('treats every part as open when the round does not run parts one at a time', () => {
    const round = { partsOrdered: false, activeSegment: null };
    expect(isPartOpen(round, 'MCQ')).toBe(true);
    expect(isPartOpen(round, 'DEBUGGING')).toBe(true);
  });

  it('treats a round from before the field existed as ungated', () => {
    // An older API response carries neither field.
    expect(isPartOpen({}, 'CODING')).toBe(true);
  });

  it('opens only the named part', () => {
    const round = { partsOrdered: true, activeSegment: 'CODING' as const };
    expect(isPartOpen(round, 'CODING')).toBe(true);
    expect(isPartOpen(round, 'MCQ')).toBe(false);
  });

  it('holds everything back while nothing is open', () => {
    expect(isPartOpen({ partsOrdered: true, activeSegment: null }, 'MCQ')).toBe(false);
  });
});

describe('nextPartsToOpen', () => {
  const counts = { MCQ: 10, CODING: 2, DEBUGGING: 0 };

  it('lists the kinds the round holds, in running order, except the open one', () => {
    expect(
      nextPartsToOpen({ partsOrdered: true, activeSegment: 'MCQ' }, counts),
    ).toEqual(['CODING']);
  });

  it('lists every held kind while nothing is open', () => {
    expect(
      nextPartsToOpen({ partsOrdered: true, activeSegment: null }, counts),
    ).toEqual(['MCQ', 'CODING']);
  });

  it('offers nothing for a round that does not run parts one at a time', () => {
    expect(nextPartsToOpen({ partsOrdered: false, activeSegment: null }, counts)).toEqual([]);
  });

  it('offers nothing when the counts have not loaded', () => {
    expect(nextPartsToOpen({ partsOrdered: true, activeSegment: null }, undefined)).toEqual([]);
  });
});
