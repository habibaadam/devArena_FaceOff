import { detailSections, type OrganizerChallenge } from './challenge-detail';

const debugging = (over: Partial<OrganizerChallenge> = {}): OrganizerChallenge => ({
  id: 'c1',
  type: 'DEBUGGING',
  title: 'A parcel on the band limit is charged the next band up',
  debuggingChallenge: {
    bugReport: 'A 500 gram parcel is charged 550 when the sign says 300.',
    failingTestOutput: 'FAIL sample case 2\n  expected: PARCEL 500 300',
    brokenCode: { PYTHON: 'if grams < 500:', GO: 'if grams < 500 {' },
    contextFiles: { 'RULES.md': '# Price list' },
    cpuTimeLimit: 2,
    memoryLimitKb: 128000,
    testCases: [
      { id: 't1', stdin: '1\n100\n', expectedOutput: 'PARCEL 100 300', isHidden: false, weight: 1 },
      { id: 't2', stdin: '1\n500\n', expectedOutput: 'PARCEL 500 300', isHidden: true, weight: 2 },
    ],
  },
  ...over,
});

const labels = (c: OrganizerChallenge) => detailSections(c).map((s) => s.label);

describe('detailSections for a bug hunt', () => {
  it('leads with the evidence, in the order a participant meets it', () => {
    expect(labels(debugging())).toEqual([
      'Bug report',
      'Failing output',
      'Exhibits',
      'Broken code',
      'Test cases',
      'Limits',
    ]);
  });

  it('puts the failing output and the code in monospace, and the report in prose', () => {
    const sections = detailSections(debugging());
    expect(sections.find((s) => s.label === 'Bug report')?.mono).toBeFalsy();
    expect(sections.find((s) => s.label === 'Failing output')?.mono).toBe(true);
    expect(sections.find((s) => s.label === 'Broken code')?.mono).toBe(true);
  });

  it('names each exhibit and each language', () => {
    const sections = detailSections(debugging());
    expect(sections.find((s) => s.label === 'Exhibits')?.parts?.map((p) => p.name)).toEqual([
      'RULES.md',
    ]);
    // Sorted, so the same question always reads the same way.
    expect(sections.find((s) => s.label === 'Broken code')?.parts?.map((p) => p.name)).toEqual([
      'GO',
      'PYTHON',
    ]);
  });

  it('omits exhibits when the question has none', () => {
    const c = debugging();
    c.debuggingChallenge!.contextFiles = {};
    expect(labels(c)).not.toContain('Exhibits');
  });

  // The reason this view exists: the library asks the organizer to publish and
  // to delete on the strength of a title, and a hidden case is the half of a
  // question nobody can see anywhere else.
  it('marks which test cases are hidden, and their weight', () => {
    const cases = detailSections(debugging()).find((s) => s.label === 'Test cases')?.parts;
    expect(cases?.map((p) => p.name)).toEqual(['1 · visible', '2 · hidden · weight 2']);
  });
});

describe('detailSections for a coding problem', () => {
  const coding = (): OrganizerChallenge => ({
    id: 'c2',
    type: 'CODING',
    title: 'Reserve stock',
    codingChallenge: {
      statement: 'Reserve stock for an order.',
      inputFormat: 'Line 1: N',
      outputFormat: 'One line per order',
      constraints: null,
      starterCode: { PYTHON: 'import sys' },
      cpuTimeLimit: 2,
      memoryLimitKb: 128000,
      testCases: [
        { id: 't1', stdin: '1\n', expectedOutput: 'OK', isHidden: false, weight: 1 },
      ],
    },
  });

  it('yields the prose a participant reads, and omits what is absent', () => {
    expect(labels(coding())).toEqual([
      'Statement',
      'Input format',
      'Output format',
      'Starter code',
      'Test cases',
      'Limits',
    ]);
  });
});

describe('detailSections for a question', () => {
  const mcq = (): OrganizerChallenge => ({
    id: 'c3',
    type: 'MCQ',
    title: 'Which Git command shows the commit history?',
    mcqQuestion: {
      prompt: 'Which Git command shows the commit history?',
      codeSnippet: null,
      explanation: 'git log lists commits newest first.',
      options: [
        { id: 'o1', label: 'A', text: 'git diff', isCorrect: false },
        { id: 'o2', label: 'B', text: 'git log', isCorrect: true },
      ],
    },
  });

  // A wrong answer key is the one import failure that looks like success, and
  // the library never showed the key at all.
  it('marks the correct option', () => {
    const options = detailSections(mcq()).find((s) => s.label === 'Options')?.parts;
    expect(options?.map((p) => p.name)).toEqual(['A', 'B · correct']);
  });

  it('omits the code snippet when there is none', () => {
    expect(labels(mcq())).toEqual(['Prompt', 'Options', 'Explanation']);
  });
});

describe('detailSections when the detail row is missing', () => {
  // `Challenge.type` is a plain column: nothing in the database forces a
  // CODING row to have a codingChallenge. Throwing here would take the whole
  // library page down for one bad row.
  it('says so rather than throwing', () => {
    const sections = detailSections({ id: 'c4', type: 'CODING', title: 'Orphan' });
    expect(sections).toHaveLength(1);
    expect(sections[0].body).toMatch(/no .*detail|not been stored|missing/i);
  });
});

describe('detailSections omits empty sections', () => {
  // starterCode is nullable in the schema, and brokenCode can arrive as {}.
  // An empty parts array is truthy, so the panel rendered a bare "BROKEN CODE"
  // heading with nothing beneath it, which reads as the import having lost the
  // code rather than as there being none.
  it('drops Broken code when a bug hunt has none', () => {
    const c = debugging();
    c.debuggingChallenge!.brokenCode = {};
    expect(labels(c)).not.toContain('Broken code');
  });

  it('drops Starter code when a coding problem has none', () => {
    const c: OrganizerChallenge = {
      id: 'c9',
      type: 'CODING',
      title: 'No starter',
      codingChallenge: {
        statement: 'Do the thing.',
        inputFormat: null,
        outputFormat: null,
        constraints: null,
        starterCode: null,
        cpuTimeLimit: 2,
        memoryLimitKb: 128000,
        testCases: [{ id: 't', stdin: '1', expectedOutput: '1', isHidden: false, weight: 1 }],
      },
    };
    expect(labels(c)).not.toContain('Starter code');
  });

  it('drops Test cases when there are none', () => {
    const c = debugging();
    c.debuggingChallenge!.testCases = [];
    expect(labels(c)).not.toContain('Test cases');
  });

  // The type subtlety the interface deliberately admits: cpuTimeLimit is a
  // Decimal(5,2), which Prisma serialises to a string over the wire.
  it('renders the limits when cpuTimeLimit arrives as a string', () => {
    const c = debugging();
    c.debuggingChallenge!.cpuTimeLimit = '2.00';
    const limits = detailSections(c).find((s) => s.label === 'Limits');
    expect(limits?.body).toContain('2.00');
  });
});
