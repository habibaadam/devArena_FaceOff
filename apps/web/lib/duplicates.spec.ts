import { alreadyInLibrary, countByKey, libraryKey, mcqTitleFrom } from './duplicates';

describe('libraryKey', () => {
  it('ignores case and surrounding space', () => {
    expect(libraryKey('MCQ', '  Which Git command?  ')).toBe(
      libraryKey('MCQ', 'which git command?'),
    );
  });

  it('collapses runs of whitespace', () => {
    // PDF extraction leaves double spaces behind, so two imports of one
    // document can differ by nothing a reader would see.
    expect(libraryKey('MCQ', 'Which  Git\ncommand?')).toBe(libraryKey('MCQ', 'Which Git command?'));
  });

  it('keeps kinds apart', () => {
    // A coding problem and a question may legitimately share a title.
    expect(libraryKey('MCQ', 'Reverse a list')).not.toBe(libraryKey('CODING', 'Reverse a list'));
  });
});

describe('mcqTitleFrom', () => {
  it('truncates the way the importer does', () => {
    const prompt = 'x'.repeat(200);

    // Must match the create call, or a question filed under one title is looked
    // up under another and the duplicate check silently passes.
    expect(mcqTitleFrom(prompt)).toHaveLength(120);
  });

  it('leaves a short prompt alone', () => {
    expect(mcqTitleFrom('Which Git command?')).toBe('Which Git command?');
  });
});

describe('countByKey', () => {
  it('counts copies across differing whitespace and case', () => {
    const counts = countByKey([
      { type: 'MCQ', title: 'Which Git command?' },
      { type: 'MCQ', title: 'which  git command?' },
      { type: 'MCQ', title: 'Something else' },
      { type: 'CODING', title: 'Which Git command?' },
    ]);

    expect(counts.get(libraryKey('MCQ', 'Which Git command?'))).toBe(2);
    expect(counts.get(libraryKey('MCQ', 'Something else'))).toBe(1);
    expect(counts.get(libraryKey('CODING', 'Which Git command?'))).toBe(1);
  });

  it('is empty for no rows', () => {
    expect(countByKey([]).size).toBe(0);
  });
});

describe('libraryKey across challenge types', () => {
  // Pins the behaviour the coding importer's "already here" check depends on.
  // That check hardcoded the type as 'CODING', so once debugging questions
  // import through the same screen, a debugging question would be reported as
  // already in the library whenever a coding challenge shared its title -- and
  // silently skipped.
  it('a debugging and a coding challenge with the same title are different entries', () => {
    expect(libraryKey('DEBUGGING', 'Same')).not.toBe(libraryKey('CODING', 'Same'));
  });

  it('counts the two types separately', () => {
    const counts = countByKey([
      { type: 'CODING', title: 'Reserve stock' },
      { type: 'DEBUGGING', title: 'Reserve stock' },
    ]);
    expect(counts.get(libraryKey('CODING', 'Reserve stock'))).toBe(1);
    expect(counts.get(libraryKey('DEBUGGING', 'Reserve stock'))).toBe(1);
  });
});

describe('alreadyInLibrary', () => {
  const counts = countByKey([
    { type: 'CODING', title: 'Reserve stock' },
    { type: 'DEBUGGING', title: 'Discount tiers' },
  ]);

  it('finds a coding draft that is already there', () => {
    expect(alreadyInLibrary(counts, { debugging: false, title: 'Reserve stock' })).toBe(true);
  });

  it('finds a debugging draft that is already there', () => {
    expect(alreadyInLibrary(counts, { debugging: true, title: 'Discount tiers' })).toBe(true);
  });

  // The defect this replaces: the call site keyed every draft as 'CODING', so a
  // debugging question sharing a coding challenge's title was reported as a
  // duplicate and skipped without ever being created.
  it('does not treat a debugging draft as a duplicate of a coding challenge', () => {
    expect(alreadyInLibrary(counts, { debugging: true, title: 'Reserve stock' })).toBe(false);
  });

  it('does not treat a coding draft as a duplicate of a debugging challenge', () => {
    expect(alreadyInLibrary(counts, { debugging: false, title: 'Discount tiers' })).toBe(false);
  });

  it('is false for a draft with no title', () => {
    expect(alreadyInLibrary(counts, { debugging: false, title: null })).toBe(false);
    expect(alreadyInLibrary(counts, { debugging: false, title: undefined })).toBe(false);
  });
});
