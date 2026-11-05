import { parseCodingQuestions } from './coding-parser';

/// Fixtures are written the way the delivery format tells an author to write
/// them, so these tests fail if the parser and docs/coding-question-import-format.md
/// drift apart.

const ONE = `
=== QUESTION q1 ===
TITLE: Charge a payment once, however many times it arrives
CATEGORY: BACKEND_ENGINEERING
DIFFICULTY: EASY
POINTS: 20
LANGUAGES: PYTHON, JAVASCRIPT

STATEMENT:
Pennywise runs card payments for a few hundred small shops.

Rules, in this order:
1. If the amount in cents is less than 1, reject it: REJECTED <key> BAD_AMOUNT
2. Otherwise, record the charge: CHARGED <key> <amount>

INPUT FORMAT:
Line 1: N, the number of requests (1 <= N <= 200)
Next N lines: key|customer|amountCents

OUTPUT FORMAT:
One line per request, then a summary line:
LEDGER <keys> <cents>

CONSTRAINTS:
1 <= N <= 200.

=== END QUESTION q1 ===
`;

describe('parseCodingQuestions', () => {
  it('reads every field of a well-formed question', () => {
    const { questions } = parseCodingQuestions(ONE);

    expect(questions).toHaveLength(1);
    const q = questions[0];
    expect(q).toMatchObject({
      index: 0,
      id: 'q1',
      title: 'Charge a payment once, however many times it arrives',
      category: 'BACKEND_ENGINEERING',
      difficulty: 'EASY',
      points: 20,
      languages: ['PYTHON', 'JAVASCRIPT'],
      constraints: '1 <= N <= 200.',
      warnings: [],
    });
  });

  it('keeps the structure of a block field', () => {
    const { questions } = parseCodingQuestions(ONE);
    const statement = questions[0].statement ?? '';

    // Paragraph breaks and list items carry meaning and must survive. The
    // platform renders statements with whitespace preserved.
    expect(statement).toContain('Rules, in this order:');
    expect(statement).toContain('1. If the amount in cents is less than 1');
    expect(statement.split('\n').length).toBeGreaterThan(3);
  });

  it('does not swallow an ALL-CAPS line inside a block', () => {
    // "REJECTED <key> BAD_AMOUNT" follows a colon and looks like a marker to a
    // naive pattern. Losing it would silently corrupt the contract.
    const { questions } = parseCodingQuestions(ONE);
    expect(questions[0].statement).toContain('REJECTED <key> BAD_AMOUNT');
    expect(questions[0].outputFormat).toContain('LEDGER <keys> <cents>');
  });

  it('parses several questions and numbers them in document order', () => {
    const two = ONE + ONE.replace(/q1/g, 'q2').replace('EASY', 'MEDIUM');
    const { questions } = parseCodingQuestions(two);

    expect(questions.map((q) => q.id)).toEqual(['q1', 'q2']);
    expect(questions.map((q) => q.index)).toEqual([0, 1]);
    expect(questions[1].difficulty).toBe('MEDIUM');
  });

  describe('warnings', () => {
    it('leaves a missing field as a null, without deciding it is required', () => {
      // Which fields are required depends on whether the question is debugging,
      // and only the join knows that. The parser reports what it read.
      const { questions } = parseCodingQuestions(ONE.replace(/^POINTS: 20$/m, ''));
      expect(questions[0].points).toBeNull();
      expect(questions[0].warnings).not.toContain('MISSING_FIELD');
    });

    it('flags points that are not a usable number', () => {
      const { questions } = parseCodingQuestions(ONE.replace('POINTS: 20', 'POINTS: lots'));
      expect(questions[0].warnings).toContain('BAD_POINTS');
    });

    it('flags a code block, which the format forbids', () => {
      const withCode = ONE.replace(
        'CONSTRAINTS:',
        'CONSTRAINTS:\n```python\nprint(1)\n```\n',
      );
      expect(parseCodingQuestions(withCode).questions[0].warnings).toContain('CODE_BLOCK_IN_PDF');
    });

    it('flags a block that was never closed', () => {
      const unclosed = ONE.replace('=== END QUESTION q1 ===', '');
      const { questions } = parseCodingQuestions(unclosed);

      // Still returned, not discarded: an organizer can see what was read.
      expect(questions).toHaveLength(1);
      expect(questions[0].warnings).toContain('UNCLOSED_QUESTION');
      expect(questions[0].title).toBe('Charge a payment once, however many times it arrives');
    });

    it('flags an end marker naming a different id', () => {
      const mismatched = ONE.replace('=== END QUESTION q1 ===', '=== END QUESTION q9 ===');
      expect(parseCodingQuestions(mismatched).questions[0].warnings).toContain(
        'MISMATCHED_END_ID',
      );
    });

    it('flags every block sharing an id, not only the later one', () => {
      const { questions } = parseCodingQuestions(ONE + ONE);
      expect(questions).toHaveLength(2);
      for (const q of questions) {
        expect(q.warnings).toContain('DUPLICATE_QUESTION_ID');
      }
    });

    it('flags a statement too short for the API to accept', () => {
      const short = ONE.replace(
        /STATEMENT:\n[\s\S]*?\nINPUT FORMAT:/,
        'STATEMENT:\nToo short\n\nINPUT FORMAT:',
      );
      expect(parseCodingQuestions(short).questions[0].warnings).toContain('SHORT_STATEMENT');
    });
  });

  describe('damage a word processor does', () => {
    it('survives curly quotes, en dashes and non-breaking spaces', () => {
      const mangled = ONE.replace('Pennywise runs', '“Pennywise” — runs')
        .replace('POINTS: 20', 'POINTS: 20');

      const { questions } = parseCodingQuestions(mangled);
      expect(questions[0].points).toBe(20);
      expect(questions[0].statement).toContain('"Pennywise" - runs');
    });

    it('survives CRLF line endings', () => {
      const { questions } = parseCodingQuestions(ONE.replace(/\n/g, '\r\n'));
      expect(questions[0].id).toBe('q1');
      expect(questions[0].warnings).toEqual([]);
    });

    it('ignores page numbers between questions', () => {
      const paginated = ONE.replace('INPUT FORMAT:', 'Page 2 of 7\nINPUT FORMAT:');
      const { questions } = parseCodingQuestions(paginated);
      expect(questions[0].inputFormat).toContain('Line 1: N');
      expect(questions[0].warnings).toEqual([]);
    });

    it('tolerates extra equals signs and loose spacing around markers', () => {
      const loose = ONE.replace('=== QUESTION q1 ===', '=====  QUESTION   q1  =====');
      expect(parseCodingQuestions(loose).questions[0].id).toBe('q1');
    });
  });

  describe('a document the parser cannot read', () => {
    it('returns nothing and counts what it skipped', () => {
      const prose = 'Here are the questions for week two.\nThe first one is about payments.';
      const result = parseCodingQuestions(prose);

      expect(result.questions).toEqual([]);
      // The count is what tells the review screen to say "no markers found"
      // rather than showing an empty, unexplained list.
      expect(result.skippedLines).toBe(2);
    });

    it('returns nothing for an empty document', () => {
      expect(parseCodingQuestions('')).toEqual({ questions: [], skippedLines: 0 });
    });
  });
});
