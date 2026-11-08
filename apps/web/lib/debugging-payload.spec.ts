import { challengeRoute, codingBody, debuggingBody, type ImportDraft } from './debugging-payload';

const codingDraft = (): ImportDraft => ({
  index: 0,
  id: 'q1',
  prose: {
    title: 'Add a book to a catalogue',
    points: 20,
    statement: 'The statement.',
    inputFormat: 'Line 1: N',
    outputFormat: 'One line per entry',
    constraints: '0 <= N <= 200',
  },
  code: {
    starterCode: { PYTHON: 'import sys\n' },
    referenceSolution: { PYTHON: 'import sys\nprint(1)\n' },
    limits: { cpuTimeLimit: 2, memoryLimitKb: 128000 },
    testCases: [
      { stdin: '1\n', expectedOutput: 'ADDED', isHidden: false, weight: 1 },
      { stdin: '2\n', expectedOutput: 'UPDATED', isHidden: true },
    ],
  },
  category: 'APIS',
  difficulty: 'EASY',
  languages: ['PYTHON'],
  debugging: false,
});

const debuggingDraft = (): ImportDraft => ({
  ...codingDraft(),
  id: 'dbg-1',
  debugging: true,
  code: {
    ...codingDraft().code!,
    bugReport: 'A basket worth exactly the tier amount is charged full price.',
    failingTestOutput: 'FAIL sample case 1\n  expected 4750\n  got 5000',
  },
});

describe('challengeRoute', () => {
  it('routes a coding draft to /challenges/coding', () => {
    expect(challengeRoute(codingDraft())).toBe('/challenges/coding');
  });

  it('routes a debugging draft to /challenges/debugging', () => {
    expect(challengeRoute(debuggingDraft())).toBe('/challenges/debugging');
  });
});

describe('debuggingBody', () => {
  it('maps starterCode onto brokenCode', () => {
    // The sidecar has no brokenCode key: the spec puts the broken source in
    // starterCode. This re-keying is why the helper exists.
    const body = debuggingBody(debuggingDraft(), undefined);
    expect(body.brokenCode).toEqual({ PYTHON: 'import sys\n' });
    expect(body).not.toHaveProperty('starterCode');
  });

  it('drops statement inputFormat and outputFormat', () => {
    // DebuggingChallenge has no column for any of them; sending them would be
    // rejected by the DTO's whitelist.
    const body = debuggingBody(debuggingDraft(), undefined);
    expect(body).not.toHaveProperty('statement');
    expect(body).not.toHaveProperty('inputFormat');
    expect(body).not.toHaveProperty('outputFormat');
    expect(body).not.toHaveProperty('constraints');
  });

  it('omits contextFiles when empty rather than sending {}', () => {
    const absent = debuggingBody(debuggingDraft(), undefined);
    expect(absent).not.toHaveProperty('contextFiles');

    const draft = debuggingDraft();
    draft.code!.contextFiles = {};
    expect(debuggingBody(draft, undefined)).not.toHaveProperty('contextFiles');

    draft.code!.contextFiles = { 'RULES.md': 'The rules.' };
    expect(debuggingBody(draft, undefined).contextFiles).toEqual({ 'RULES.md': 'The rules.' });
  });

  it('carries the evidence, the limits and the test cases', () => {
    const body = debuggingBody(debuggingDraft(), 'comp-1');
    expect(body).toMatchObject({
      title: 'Add a book to a catalogue',
      category: 'APIS',
      difficulty: 'EASY',
      points: 20,
      competitionId: 'comp-1',
      bugReport: 'A basket worth exactly the tier amount is charged full price.',
      failingTestOutput: 'FAIL sample case 1\n  expected 4750\n  got 5000',
      cpuTimeLimit: 2,
      memoryLimitKb: 128000,
    });
    expect(body.testCases).toEqual([
      { stdin: '1\n', expectedOutput: 'ADDED', isHidden: false, weight: 1 },
      { stdin: '2\n', expectedOutput: 'UPDATED', isHidden: true },
    ]);
  });
});

describe('codingBody', () => {
  it('is unchanged from the inline literal', () => {
    // Captured from the object literal this function replaces
    // (import-coding/page.tsx, the create mutation). Asserting the whole object
    // rather than a subset is the point: the extraction must be
    // behaviour-preserving on the path a live import already uses, so an added
    // or dropped key has to fail here.
    expect(codingBody(codingDraft(), 'comp-1')).toEqual({
      title: 'Add a book to a catalogue',
      category: 'APIS',
      difficulty: 'EASY',
      points: 20,
      competitionId: 'comp-1',
      statement: 'The statement.',
      inputFormat: 'Line 1: N',
      outputFormat: 'One line per entry',
      constraints: '0 <= N <= 200',
      starterCode: { PYTHON: 'import sys\n' },
      cpuTimeLimit: 2,
      memoryLimitKb: 128000,
      testCases: [
        { stdin: '1\n', expectedOutput: 'ADDED', isHidden: false, weight: 1 },
        { stdin: '2\n', expectedOutput: 'UPDATED', isHidden: true },
      ],
    });
  });

  it('omits competitionId, the optional prose and starterCode when absent', () => {
    const draft = codingDraft();
    draft.prose = { title: 'T', points: 10, statement: 'S', inputFormat: null, outputFormat: null, constraints: null };
    draft.code!.starterCode = {};
    const body = codingBody(draft, '');
    expect(body).not.toHaveProperty('competitionId');
    expect(body).not.toHaveProperty('inputFormat');
    expect(body).not.toHaveProperty('outputFormat');
    expect(body).not.toHaveProperty('constraints');
    expect(body).not.toHaveProperty('starterCode');
  });
});
