import { isPartOpen, partControls } from './part-open';

describe('isPartOpen', () => {
  it('treats every part as open when the round does not run parts one at a time', () => {
    const round = { partsOrdered: false, openSegments: [] };
    expect(isPartOpen(round, 'MCQ')).toBe(true);
    expect(isPartOpen(round, 'DEBUGGING')).toBe(true);
  });

  it('treats a round from before the field existed as ungated', () => {
    // An older API response carries neither field.
    expect(isPartOpen({}, 'CODING')).toBe(true);
  });

  it('opens only the parts in the list', () => {
    const round = { partsOrdered: true, openSegments: ['CODING' as const] };
    expect(isPartOpen(round, 'CODING')).toBe(true);
    expect(isPartOpen(round, 'MCQ')).toBe(false);
  });

  it('keeps several parts open together', () => {
    const round = { partsOrdered: true, openSegments: ['MCQ' as const, 'CODING' as const] };
    expect(isPartOpen(round, 'MCQ')).toBe(true);
    expect(isPartOpen(round, 'CODING')).toBe(true);
    expect(isPartOpen(round, 'DEBUGGING')).toBe(false);
  });

  it('holds everything back while nothing is open', () => {
    expect(isPartOpen({ partsOrdered: true, openSegments: [] }, 'MCQ')).toBe(false);
  });
});

describe('partControls', () => {
  const counts = { MCQ: 10, CODING: 2, DEBUGGING: 0 };

  it('lists each part the round holds, in running order, with whether it is open', () => {
    expect(
      partControls({ partsOrdered: true, openSegments: ['MCQ'] }, counts),
    ).toEqual([
      { kind: 'MCQ', open: true },
      { kind: 'CODING', open: false },
    ]);
  });

  it('shows every part as closed while nothing is open', () => {
    expect(partControls({ partsOrdered: true, openSegments: [] }, counts)).toEqual([
      { kind: 'MCQ', open: false },
      { kind: 'CODING', open: false },
    ]);
  });

  it('shows several open parts at once', () => {
    expect(
      partControls({ partsOrdered: true, openSegments: ['MCQ', 'CODING'] }, counts).map((c) => c.open),
    ).toEqual([true, true]);
  });

  it('offers nothing for a round that does not run parts one at a time', () => {
    expect(partControls({ partsOrdered: false, openSegments: [] }, counts)).toEqual([]);
  });

  it('offers nothing when the counts have not loaded', () => {
    expect(partControls({ partsOrdered: true, openSegments: [] }, undefined)).toEqual([]);
  });
});
