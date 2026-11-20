import { reflowProse, tidyGrammar } from './reflow-prose';

describe('reflowProse', () => {
  it('joins a paragraph that was hard-wrapped into one line', () => {
    const wrapped =
      'Our busiest tile is a cache miss several times an hour, which should be\n' +
      'impossible: it is requested more often than anything else, so it should never be\n' +
      'the one thrown out.';

    expect(reflowProse(wrapped)).toBe(
      'Our busiest tile is a cache miss several times an hour, which should be impossible: it is requested more often than anything else, so it should never be the one thrown out.',
    );
  });

  it('keeps the blank line between paragraphs', () => {
    const text = 'First line of one\nparagraph.\n\nSecond paragraph\nacross two lines.';

    expect(reflowProse(text)).toBe(
      'First line of one paragraph.\n\nSecond paragraph across two lines.',
    );
  });

  it('keeps each list item on its own line and joins an item that wrapped', () => {
    const text = '1. An opening bracket must be closed by the matching\nclosing bracket.\n2. Brackets close in reverse order.\n- a bullet\n- another bullet';

    expect(reflowProse(text)).toBe(
      '1. An opening bracket must be closed by the matching closing bracket.\n2. Brackets close in reverse order.\n- a bullet\n- another bullet',
    );
  });

  it('keeps a lead-in line apart from the list it introduces', () => {
    expect(reflowProse('Rules, in this order:\n1. First\n2. Second')).toBe(
      'Rules, in this order:\n1. First\n2. Second',
    );
  });

  it('leaves indented lines as written and does not join prose onto them', () => {
    const text = 'For example:\n    total = 10\n    size = 3\nThen the answer is 4.';

    expect(reflowProse(text)).toBe('For example:\n    total = 10\n    size = 3\nThen the answer is 4.');
  });

  it('handles windows line endings and trailing spaces', () => {
    expect(reflowProse('one two  \r\nthree\r\n\r\nfour')).toBe('one two three\n\nfour');
  });

  it('returns text with no line breaks unchanged, and an empty string as empty', () => {
    expect(reflowProse('Just one line.')).toBe('Just one line.');
    expect(reflowProse('')).toBe('');
  });
});

describe('reflowProse on text the importer doubled', () => {
  it('collapses a run of blank lines between paragraphs to one blank line', () => {
    expect(reflowProse('First paragraph.\n\n\n\nSecond paragraph.')).toBe(
      'First paragraph.\n\nSecond paragraph.',
    );
  });

  it('tightens a numbered list whose items were separated by blank lines, with its lead-in', () => {
    const doubled =
      'For each request, in this order:\n\n1. A client seen for the first time starts full.\n\n2. Work out how many whole intervals have passed.\n\n3. Move the refill clock.';

    expect(reflowProse(doubled)).toBe(
      'For each request, in this order:\n1. A client seen for the first time starts full.\n2. Work out how many whole intervals have passed.\n3. Move the refill clock.',
    );
  });

  it('keeps the blank line between the end of a list and the paragraph after it', () => {
    expect(reflowProse('1. One.\n\n2. Two.\n\nStore it back.')).toBe(
      '1. One.\n2. Two.\n\nStore it back.',
    );
  });

  it('does not attach a list to a paragraph that does not introduce it', () => {
    expect(reflowProse('A plain paragraph.\n\n- a bullet')).toBe('A plain paragraph.\n\n- a bullet');
  });
});

describe('tidyGrammar', () => {
  it('halves doubled line breaks so each line of a format sits under the last', () => {
    expect(tidyGrammar('Line 1: T - the threshold\n\nLine 2: N - the entries\n\nNext N lines: id|text')).toBe(
      'Line 1: T - the threshold\nLine 2: N - the entries\nNext N lines: id|text',
    );
  });

  it('keeps one blank line where there were two', () => {
    expect(tidyGrammar('a\n\n\n\nb')).toBe('a\n\nb');
  });

  it('trims the ends and leaves single line breaks alone', () => {
    expect(tidyGrammar('\n  one\ntwo  \n')).toBe('one\ntwo');
  });
});
