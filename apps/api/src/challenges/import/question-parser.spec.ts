import { parseQuestions } from './question-parser';

const CLEAN = `
1. What is the time complexity of binary search on a sorted array?
A. O(1)
B. O(log n)
C. O(n)
D. O(n log n)
Answer: B
Explanation: Each comparison halves the remaining search space.
Category: Algorithms
Difficulty: Easy
Points: 10

2. Which HTTP status code indicates a resource was created?
A. 200 OK
B. 201 Created
C. 204 No Content
D. 302 Found
Answer: B
`;

describe('parseQuestions — the documented format', () => {
  const { questions } = parseQuestions(CLEAN);

  it('finds every question', () => {
    expect(questions).toHaveLength(2);
  });

  it('reads the prompt without the numbering', () => {
    expect(questions[0].prompt).toBe(
      'What is the time complexity of binary search on a sorted array?',
    );
  });

  it('reads four options with their labels', () => {
    expect(questions[0].options).toEqual([
      { label: 'A', text: 'O(1)' },
      { label: 'B', text: 'O(log n)' },
      { label: 'C', text: 'O(n)' },
      { label: 'D', text: 'O(n log n)' },
    ]);
  });

  it('resolves the answer key to an option index and marks its origin', () => {
    expect(questions[0].correctIndex).toBe(1);
    expect(questions[0].answerFromDocument).toBe(true);
  });

  it('reads the optional metadata', () => {
    expect(questions[0]).toMatchObject({
      explanation: 'Each comparison halves the remaining search space.',
      category: 'Algorithms',
      difficulty: 'Easy',
      points: 10,
    });
  });

  it('leaves metadata null when the document omits it', () => {
    expect(questions[1].explanation).toBeNull();
    expect(questions[1].points).toBeNull();
  });

  it('raises no warnings on a well-formed question', () => {
    expect(questions[0].warnings).toEqual([]);
  });
});

describe('parseQuestions — accepted variations', () => {
  it('accepts Q1) and (A) style labelling', () => {
    const { questions } = parseQuestions(`
Q1) Which keyword declares a constant in JavaScript?
(A) var
(B) let
(C) const
(D) static
Ans: C
`);
    expect(questions[0].prompt).toContain('Which keyword');
    expect(questions[0].options).toHaveLength(4);
    expect(questions[0].correctIndex).toBe(2);
  });

  it('accepts "Question 1:" and "Correct:"', () => {
    const { questions } = parseQuestions(`
Question 1: What does SQL stand for?
A. Structured Query Language
B. Simple Query Logic
C. Sequential Query Language
D. Standard Question Layout
Correct: A
`);
    expect(questions[0].correctIndex).toBe(0);
  });

  it('reads options that run together on one line', () => {
    const { questions } = parseQuestions(`
1. Which is a prime number?
A. 4  B. 6  C. 7  D. 9
Answer: C
`);
    expect(questions[0].options.map((o) => o.text)).toEqual(['4', '6', '7', '9']);
    expect(questions[0].correctIndex).toBe(2);
  });

  it('joins a prompt that wraps across lines', () => {
    const { questions } = parseQuestions(`
1. Which data structure follows
   last-in, first-out ordering?
A. Queue
B. Stack
C. Heap
D. Graph
`);
    expect(questions[0].prompt).toBe(
      'Which data structure follows last-in, first-out ordering?',
    );
  });

  it('joins an option that wraps across lines', () => {
    const { questions } = parseQuestions(`
1. What does an index improve?
A. The speed of reads at
   the cost of slower writes
B. Nothing at all
C. Only disk usage
D. Only write speed
`);
    expect(questions[0].options[0].text).toBe(
      'The speed of reads at the cost of slower writes',
    );
  });

  it('survives curly quotes and en dashes from a word processor', () => {
    const { questions } = parseQuestions(`
1. What does the “this” keyword refer to — in a method call?
A. The global object
B. The receiver
C. Nothing
D. The prototype
`);
    expect(questions[0].prompt).toContain('"this"');
    expect(questions[0].options).toHaveLength(4);
  });
});

describe('parseQuestions — flagging what needs a human', () => {
  it('flags a question with the wrong number of options', () => {
    const { questions } = parseQuestions(`
1. Which of these is a database?
A. Postgres
B. Redis
C. MySQL
`);
    expect(questions[0].warnings).toContain('WRONG_OPTION_COUNT');
  });

  it('flags a missing answer key rather than guessing one', () => {
    const { questions } = parseQuestions(`
1. Which protocol underpins the web?
A. FTP
B. HTTP
C. SMTP
D. SSH
`);
    expect(questions[0].correctIndex).toBeNull();
    expect(questions[0].warnings).toContain('NO_ANSWER_KEY');
  });

  it('discards an answer key pointing past the options it found', () => {
    // A key of D with only three options means something was lost in
    // extraction; keeping it would silently mis-key the question.
    const { questions } = parseQuestions(`
1. Which of these is a version control system?
A. Git
B. Docker
C. Nginx
Answer: D
`);
    expect(questions[0].correctIndex).toBeNull();
    expect(questions[0].warnings).toContain('ANSWER_OUT_OF_RANGE');
  });

  it('flags a suspiciously short prompt', () => {
    const { questions } = parseQuestions(`
1. Why?
A. One
B. Two
C. Three
D. Four
`);
    expect(questions[0].warnings).toContain('SHORT_PROMPT');
  });

  it('flags a duplicated question, keeping both for review', () => {
    const { questions } = parseQuestions(`
1. What is the capital of Ghana?
A. Accra
B. Kumasi
C. Tamale
D. Takoradi

2. What is the capital of Ghana?
A. Accra
B. Kumasi
C. Tamale
D. Takoradi
`);
    expect(questions).toHaveLength(2);
    expect(questions[0].warnings).not.toContain('DUPLICATE_PROMPT');
    expect(questions[1].warnings).toContain('DUPLICATE_PROMPT');
  });
});

describe('parseQuestions — malformed input', () => {
  it('returns nothing for text with no questions, without throwing', () => {
    const { questions, skippedLineCount } = parseQuestions(
      'This is just a paragraph of prose with no questions in it at all.',
    );
    expect(questions).toEqual([]);
    expect(skippedLineCount).toBeGreaterThan(0);
  });

  it('handles empty input', () => {
    expect(parseQuestions('').questions).toEqual([]);
  });

  it('reports unattributed text, which is what a lost numbering looks like', () => {
    // Word's automatic list numbering is not extracted, so the questions arrive
    // unnumbered. Nothing anchors a question, and every line is skipped — this
    // count is what lets the UI explain why an import found nothing.
    const { questions, skippedLineCount } = parseQuestions(`
What is the time complexity of binary search?
A. O(1)
B. O(log n)
C. O(n)
D. O(n log n)
`);
    expect(questions).toEqual([]);
    expect(skippedLineCount).toBeGreaterThan(0);
  });

  it('strips page numbers that fall between questions', () => {
    const { questions } = parseQuestions(`
1. Which is a compiled language?
A. Python
B. Go
C. Ruby
D. PHP
Page 2 of 5
2. Which is interpreted?
A. C
B. Rust
C. Python
D. Go
`);
    expect(questions).toHaveLength(2);
    expect(questions[0].options).toHaveLength(4);
  });

  it('does not mistake a year in a prompt for a new question', () => {
    const { questions } = parseQuestions(`
1. Which standard was published in
2015. and introduced let and const?
A. ES5
B. ES2015
C. ES2017
D. ES2020
`);
    expect(questions).toHaveLength(1);
  });
});

/// Damage a PDF extractor does, taken verbatim from a submitted question bank.
///
/// Seven of its thirty questions imported wrong. A PDF breaks lines where the
/// text box ends rather than where the author pressed return, so labels arrive
/// welded to whatever preceded them.
describe('parseQuestions — PDF line wrapping', () => {
  it('recovers an option A welded to the end of the stem', () => {
    // The exact shape from the document: "...repository?A. git" / "status".
    const { questions } = parseQuestions(
      [
        '1. Which Git command shows the commit history of the current repository?A. git',
        'status',
        'B. git log',
        'C. git diff',
        'D. git branch',
        'Answer: B',
      ].join('\n'),
    );

    const [q] = questions;
    expect(q.prompt).toBe('Which Git command shows the commit history of the current repository?');
    expect(q.options.map((o) => o.label)).toEqual(['A', 'B', 'C', 'D']);
    expect(q.options[0].text).toBe('git status');
    expect(q.warnings).not.toContain('WRONG_OPTION_COUNT');
  });

  it('keys the answer by label, not by position in A-D', () => {
    // The dangerous one. The key used to be LABELS.indexOf(letter), so with
    // option A swallowed the options were [B,C,D] and "Answer: B" resolved to
    // index 1 — keying the question to C. A misaligned key grades everybody
    // wrongly and looks like a working import.
    const { questions } = parseQuestions(
      [
        '1. Which Git command shows the commit history of the current repository?A. git',
        'status',
        'B. git log',
        'C. git diff',
        'D. git branch',
        'Answer: B',
      ].join('\n'),
    );

    const [q] = questions;
    expect(q.options[q.correctIndex!].text).toBe('git log');
  });

  it('refuses a key naming an option that is not there', () => {
    const { questions } = parseQuestions(
      ['1. A question long enough to pass', 'A. one', 'B. two', 'Answer: D'].join('\n'),
    );

    // Guessing would be worse than no key.
    expect(questions[0].correctIndex).toBeNull();
    expect(questions[0].warnings).toContain('ANSWER_OUT_OF_RANGE');
  });

  it('reads a field label welded to the end of the previous line', () => {
    // "...developers' copiesAnswer:" / "D" — the key was invisible, and the
    // question imported with no answer at all.
    const { questions } = parseQuestions(
      [
        '4. A developer rebases commits already pushed to a shared branch. The risk?',
        'A. The remote becomes read-only',
        'B. Git deletes every tag',
        'C. The working directory locks',
        "D. The rewritten history can diverge from other developers' copiesAnswer:",
        'D',
      ].join('\n'),
    );

    const [q] = questions;
    expect(q.options).toHaveLength(4);
    expect(q.options[3].text).toBe(
      "The rewritten history can diverge from other developers' copies",
    );
    expect(q.correctIndex).toBe(3);
    expect(q.answerFromDocument).toBe(true);
  });

  it('continues a wrapped explanation instead of appending it to an option', () => {
    const { questions } = parseQuestions(
      [
        '1. Which Git command shows the commit history?',
        'A. git status',
        'B. git log',
        'C. git diff',
        'D. git branch',
        'Answer: B',
        "Explanation: git log displays the repository's commit history, normally starting",
        'with the most recent commits.',
      ].join('\n'),
    );

    const [q] = questions;
    // It used to read "git branch with the most recent commits."
    expect(q.options[3].text).toBe('git branch');
    expect(q.explanation).toBe(
      "git log displays the repository's commit history, normally starting with the most recent commits.",
    );
  });

  it('continues a wrapped category', () => {
    const { questions } = parseQuestions(
      [
        '1. A question long enough to pass the floor',
        'A. one',
        'B. two',
        'C. three',
        'D. four',
        'Answer: A',
        'Category: Version',
        'Control',
      ].join('\n'),
    );

    expect(questions[0].category).toBe('Version Control');
  });

  it('drops a decorated page footer rather than reading it as a field value', () => {
    // "-- 12 of 12 --" survived the page-furniture filter and became part of
    // the category, giving "Databases -- 12 of 12 --".
    const { questions } = parseQuestions(
      [
        '1. A question long enough to pass the floor',
        'A. one',
        'B. two',
        'C. three',
        'D. four',
        'Answer: A',
        'Category: Databases',
        '-- 12 of 12 --',
      ].join('\n'),
    );

    expect(questions[0].category).toBe('Databases');
  });

  it('leaves a stem that merely mentions a letter alone', () => {
    // The recovery only fires when the label is genuinely missing from the
    // options, so prose containing "A." keeps it.
    const { questions } = parseQuestions(
      [
        '1. In the diagram, which of A. B. or C. is the entry point?',
        'A. the first',
        'B. the second',
        'C. the third',
        'D. none',
        'Answer: A',
      ].join('\n'),
    );

    const [q] = questions;
    expect(q.prompt).toBe('In the diagram, which of A. B. or C. is the entry point?');
    expect(q.options).toHaveLength(4);
  });

  // The re-flow used to split any word ending in a keyword. These three were
  // reproduced against the real regex before the guard was added:
  //   "The tool scans. It then reports"  ->  "The tool sc" + "ans. It then..."
  it.each([
    ['The tool scans. It then reports the result', 'scans.'],
    ['What this means: the branch has diverged', 'means:'],
    ['It spans-two files in the same commit', 'spans-'],
    ['The script cleans. Then it exits', 'cleans.'],
  ])('keeps %# intact: a word that merely ends in a keyword', (stem, fragment) => {
    const { questions } = parseQuestions(
      ['1. ' + stem, 'A. first', 'B. second', 'C. third', 'D. fourth', 'Answer: B'].join('\n'),
    );

    const [q] = questions;
    // The whole word survives, unsplit and unspaced.
    expect(q.prompt).toContain(fragment);
    expect(q.prompt).toBe(stem);
    expect(q.options).toHaveLength(4);
    expect(q.correctIndex).toBe(1);
  });

  it('still re-flows a genuine welded label, which keeps its capital', () => {
    // The case the re-flow exists for: a label stuck to the end of option D
    // with its value on the next line. The capital is what separates it from
    // the mid-word splits above.
    const { questions } = parseQuestions(
      [
        '1. A developer rebases commits already pushed.',
        'A. nothing happens',
        'B. history is rewritten',
        'C. the remote is deleted',
        "D. collaborators' copiesAnswer:",
        'B',
      ].join('\n'),
    );

    const [q] = questions;
    expect(q.options).toHaveLength(4);
    expect(q.options[3].text).toBe("collaborators' copies");
    expect(q.correctIndex).toBe(1);
    expect(q.warnings).not.toContain('NO_ANSWER_KEY');
  });

  it('warns when two options share a letter', () => {
    // [B, C, C, D]: four options, so the count check passes, but a key resolved
    // by label would take the first C and might take the wrong text.
    const { questions } = parseQuestions(
      [
        '1. Which command shows the log?',
        'B. git log',
        'C. git diff',
        'C. git status',
        'D. git branch',
        'Answer: C',
      ].join('\n'),
    );

    const [q] = questions;
    expect(q.warnings).toContain('DUPLICATE_OPTION_LABEL');
  });
});
