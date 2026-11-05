import { Category, Difficulty, Language } from '@prisma/client';
import { joinCodingImport } from './coding-import';
import { parseSidecar } from './coding-sidecar';
import type { CodingDraft } from './coding-parser';

const draft = (over: Partial<CodingDraft> = {}): CodingDraft => ({
  index: 0,
  id: 'q1',
  title: 'Charge a payment once',
  category: 'BACKEND_ENGINEERING',
  difficulty: 'EASY',
  points: 20,
  languages: ['PYTHON'],
  statement: 'Pennywise runs card payments for a few hundred small shops.',
  inputFormat: 'Line 1: N',
  outputFormat: 'One line per request',
  constraints: null,
  warnings: [],
  ...over,
});

const entry = (over: Record<string, unknown> = {}) => ({
  id: 'q1',
  starterCode: { PYTHON: 'import sys\n' },
  referenceSolution: { PYTHON: 'import sys\nprint(1)\n' },
  testCases: [
    { stdin: '1\n', expectedOutput: 'CHARGED a 1', isHidden: false },
    { stdin: '2\n', expectedOutput: 'CHARGED b 2', isHidden: true },
  ],
  ...over,
});

const join = (d: CodingDraft[], e: Record<string, unknown>[]) =>
  joinCodingImport(d, e as never, 0);

describe('joinCodingImport', () => {
  it('pairs the two halves and resolves the enums', () => {
    const { questions, summary } = join([draft()], [entry()]);

    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({
      id: 'q1',
      category: Category.BACKEND_ENGINEERING,
      difficulty: Difficulty.EASY,
      languages: [Language.PYTHON],
      debugging: false,
      warnings: [],
    });
    expect(summary).toMatchObject({ found: 1, ready: 1, needingAttention: 0 });
  });

  it('matches ids case-insensitively', () => {
    const { questions } = join([draft({ id: 'Q1' })], [entry({ id: 'q1' })]);
    expect(questions[0].warnings).toEqual([]);
    expect(questions[0].code).not.toBeNull();
  });

  it('flags a PDF question with no sidecar entry', () => {
    const { questions } = join([draft()], [entry({ id: 'other' })]);
    const mine = questions.find((q) => q.id === 'q1');

    expect(mine?.warnings).toContain('NO_SIDECAR_ENTRY');
    expect(mine?.code).toBeNull();
  });

  it('keeps an orphan sidecar entry rather than dropping it', () => {
    const { questions } = join([], [entry({ id: 'stray' })]);

    // An author who mistyped one id should see both halves, not lose one.
    expect(questions).toHaveLength(1);
    expect(questions[0]).toMatchObject({ id: 'stray', prose: null });
    expect(questions[0].warnings).toContain('ORPHAN_SIDECAR_ENTRY');
  });

  it('flags a category or difficulty that is not an enum member', () => {
    const { questions } = join([draft({ category: 'Backend', difficulty: 'Simple' })], [entry()]);

    // Exact matching, unlike the MCQ importer: the format states the literal
    // enum name, so "Backend" is a mistake to report rather than resolve.
    expect(questions[0].warnings).toEqual(
      expect.arrayContaining(['UNKNOWN_CATEGORY', 'UNKNOWN_DIFFICULTY']),
    );
    expect(questions[0].category).toBeNull();
  });

  describe('language coverage', () => {
    it('flags a declared language with no starter code', () => {
      const { questions } = join([draft({ languages: ['PYTHON', 'JAVASCRIPT'] })], [entry()]);
      expect(questions[0].warnings).toContain('LANGUAGE_WITHOUT_STARTER');
      expect(questions[0].warnings).toContain('LANGUAGE_WITHOUT_SOLUTION');
    });

    it('flags code supplied for a language the round will not offer', () => {
      const { questions } = join(
        [draft({ languages: ['PYTHON'] })],
        [entry({ starterCode: { PYTHON: 'x', GO: 'y' } })],
      );
      expect(questions[0].warnings).toContain('STARTER_WITHOUT_LANGUAGE');
    });

    it('says each thing once, however many languages are missing', () => {
      const { questions } = join(
        [draft({ languages: ['PYTHON', 'JAVASCRIPT', 'GO'] })],
        [entry({ starterCode: {}, referenceSolution: {} })],
      );
      const starter = questions[0].warnings.filter((w) => w === 'LANGUAGE_WITHOUT_STARTER');
      expect(starter).toHaveLength(1);
    });
  });

  describe('test cases', () => {
    it('flags a question with no visible case, which the API would refuse', () => {
      const { questions } = join(
        [draft()],
        [entry({ testCases: [{ stdin: '', expectedOutput: 'x', isHidden: true }] })],
      );
      expect(questions[0].warnings).toContain('NO_VISIBLE_TEST');
    });

    it('flags a question with no hidden case', () => {
      const { questions } = join(
        [draft()],
        [entry({ testCases: [{ stdin: '', expectedOutput: 'x', isHidden: false }] })],
      );
      expect(questions[0].warnings).toContain('NO_HIDDEN_TEST');
    });

    it('flags trailing whitespace in an expected value', () => {
      const { questions } = join(
        [draft()],
        [entry({ testCases: [
          { stdin: '', expectedOutput: 'CHARGED a 1   ', isHidden: false },
          { stdin: '', expectedOutput: 'ok', isHidden: true },
        ] })],
      );
      expect(questions[0].warnings).toContain('TRAILING_WHITESPACE');
    });

    it('does not flag a plain trailing newline, which the judge forgives', () => {
      const { questions } = join(
        [draft()],
        [entry({ testCases: [
          { stdin: '', expectedOutput: 'CHARGED a 1\n', isHidden: false },
          { stdin: '', expectedOutput: 'ok', isHidden: true },
        ] })],
      );
      expect(questions[0].warnings).not.toContain('TRAILING_WHITESPACE');
    });
  });

  it('suspects non-determinism in code or expected output', () => {
    const { questions } = join(
      [draft()],
      [entry({ referenceSolution: { PYTHON: 'import random\nprint(random.random())' } })],
    );
    expect(questions[0].warnings).toContain('NONDETERMINISM_SUSPECTED');
  });

  describe('required fields', () => {
    it('flags a coding question missing its output format', () => {
      const { questions } = join([draft({ outputFormat: null })], [entry()]);
      expect(questions[0].warnings).toContain('MISSING_FIELD');
    });

    it('does not require an output format of a debugging question', () => {
      // A bug report and its failing output ARE the contract. There is no input
      // or output format to state, which is why this check could not live in
      // the parser: only the sidecar says the question is a debugging one.
      const { questions } = join(
        [draft({ inputFormat: null, outputFormat: null })],
        [entry({
          bugReport: 'Rate-limited clients never recover after the window.',
          failingTestOutput: 'DENY c1 1\nDENY c1 2',
        })],
      );
      expect(questions[0].debugging).toBe(true);
      expect(questions[0].warnings).not.toContain('MISSING_FIELD');
    });

    it('flags a debugging question with no failing output', () => {
      const { questions } = join(
        [draft({ inputFormat: null, outputFormat: null })],
        [entry({ bugReport: 'Clients never recover after the window closes.' })],
      );
      expect(questions[0].warnings).toContain('MISSING_FIELD');
    });

    it('flags a question with no declared languages', () => {
      const { questions } = join([draft({ languages: [] })], [entry()]);
      expect(questions[0].warnings).toContain('MISSING_FIELD');
    });
  });

  it('recognises a debugging question by its bug report', () => {
    const { questions } = join(
      [draft()],
      [entry({ bugReport: 'Rate-limited clients never recover after the window.' })],
    );
    expect(questions[0].debugging).toBe(true);
  });

  it('carries the parser warnings through', () => {
    const { questions } = join([draft({ warnings: ['CODE_BLOCK_IN_PDF'] })], [entry()]);
    expect(questions[0].warnings).toContain('CODE_BLOCK_IN_PDF');
  });
});

describe('parseSidecar', () => {
  const good = { formatVersion: 1, questions: [entry()] };
  const buf = (value: unknown) => Buffer.from(JSON.stringify(value), 'utf8');

  it('accepts a well-formed sidecar', () => {
    const result = parseSidecar(buf(good));
    expect(result.ok).toBe(true);
  });

  it('strips a byte-order mark, which a Windows editor adds silently', () => {
    const withBom = Buffer.from('﻿' + JSON.stringify(good), 'utf8');
    expect(parseSidecar(withBom).ok).toBe(true);
  });

  it('reports a parse failure in a sentence rather than throwing', () => {
    const result = parseSidecar(Buffer.from('{ "formatVersion": 1,', 'utf8'));
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.reason).toContain('does not parse');
  });

  it('names where a schema violation is', () => {
    const result = parseSidecar(buf({ formatVersion: 1, questions: [entry({ id: '' })] }));
    expect(result).toMatchObject({ ok: false });
    if (!result.ok) expect(result.reason).toContain('questions.0.id');
  });

  it('refuses a language key that is not a Prisma Language', () => {
    const result = parseSidecar(buf({
      formatVersion: 1,
      questions: [entry({ starterCode: { PYTHN: 'oops' } })],
    }));
    // ValidateLanguageMap would refuse this at create time; catching it here
    // means the organizer sees it on the review screen instead.
    expect(result.ok).toBe(false);
  });

  it('refuses a wrong format version', () => {
    expect(parseSidecar(buf({ ...good, formatVersion: 2 })).ok).toBe(false);
  });

  it('refuses more than 50 test cases, matching the create DTO', () => {
    const many = Array.from({ length: 51 }, () => ({
      stdin: '', expectedOutput: 'x', isHidden: true,
    }));
    expect(parseSidecar(buf({ formatVersion: 1, questions: [entry({ testCases: many })] })).ok)
      .toBe(false);
  });
});
