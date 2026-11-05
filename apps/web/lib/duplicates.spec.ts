import { countByKey, libraryKey, mcqTitleFrom } from './duplicates';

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
