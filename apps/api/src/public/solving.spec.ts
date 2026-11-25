import { buildSolving, type SolvingInput } from './solving';

const NOW = new Date('2026-11-28T10:30:00Z');
const at = (secondsAgo: number) => new Date(NOW.getTime() - secondsAgo * 1000);

const problem = {
  id: 'p1',
  title: 'Sliding Window Rate Limiter',
  statement: 'A server lets one client make at most K requests.',
  inputFormat: 'K W',
  outputFormat: 'allow or deny',
  constraints: 'K <= 1000',
  sample: { input: '3 10', output: 'allow' },
  totalTests: 8,
};

function input(over: Partial<SolvingInput> = {}): SolvingInput {
  return {
    part: 'CODING',
    problems: [problem],
    teams: [
      { id: 't1', name: 'Codeweavers', avatarUrl: null },
      { id: 't2', name: 'Amani', avatarUrl: null },
      { id: 't3', name: 'Binary Battalions', avatarUrl: null },
    ],
    stats: [],
    submissions: [],
    starts: [],
    now: NOW,
    ...over,
  };
}

const cell = (out: ReturnType<typeof buildSolving>, team: string, problemId = 'p1') =>
  out.teams.find((t) => t.teamId === team)!.problems.find((p) => p.problemId === problemId)!;

describe('buildSolving', () => {
  it('lists every team, including one that has not started', () => {
    const out = buildSolving(input());

    expect(out.teams.map((t) => t.name)).toEqual(['Codeweavers', 'Amani', 'Binary Battalions']);
    expect(cell(out, 't3')).toMatchObject({ passed: 0, attempts: 0, lastRunSecondsAgo: null, solved: false });
  });

  it('takes the best run across a team, not the latest', () => {
    const out = buildSolving(
      input({
        stats: [
          { teamId: 't1', challengeId: 'p1', bestPassed: 2, runs: 3, lastRunAt: at(30) },
          { teamId: 't1', challengeId: 'p1', bestPassed: 5, runs: 2, lastRunAt: at(90) },
        ],
      }),
    );

    expect(cell(out, 't1')).toMatchObject({ passed: 5, attempts: 5, lastRunSecondsAgo: 30 });
  });

  it('lets a graded submission outrank a run, and counts it as an attempt', () => {
    const out = buildSolving(
      input({
        stats: [{ teamId: 't1', challengeId: 'p1', bestPassed: 2, runs: 1, lastRunAt: at(120) }],
        submissions: [{ teamId: 't1', challengeId: 'p1', passedTests: 6, totalTests: 8, submittedAt: at(20) }],
      }),
    );

    expect(cell(out, 't1')).toMatchObject({ passed: 6, attempts: 2, lastRunSecondsAgo: 20, solved: false });
  });

  it('marks a team solved only when a submission passes every test', () => {
    const out = buildSolving(
      input({
        submissions: [{ teamId: 't2', challengeId: 'p1', passedTests: 8, totalTests: 8, submittedAt: at(5) }],
      }),
    );
    expect(cell(out, 't2')).toMatchObject({ passed: 8, solved: true });
  });

  it('never reports more passing than the problem has tests', () => {
    const out = buildSolving(
      input({ stats: [{ teamId: 't1', challengeId: 'p1', bestPassed: 99, runs: 1, lastRunAt: at(1) }] }),
    );
    expect(cell(out, 't1').passed).toBe(8);
  });

  it('measures time used from the earliest start in the team', () => {
    const out = buildSolving(
      input({
        starts: [
          { teamId: 't1', startedAt: at(27 * 60) },
          { teamId: 't1', startedAt: at(12 * 60) },
        ],
      }),
    );
    expect(out.teams.find((t) => t.teamId === 't1')!.minutesUsed).toBe(27);
    expect(out.teams.find((t) => t.teamId === 't3')!.minutesUsed).toBeNull();
  });

  it('ignores rows for challenges that are not in the open part', () => {
    const out = buildSolving(
      input({ stats: [{ teamId: 't1', challengeId: 'other', bestPassed: 4, runs: 1, lastRunAt: at(1) }] }),
    );
    expect(cell(out, 't1').passed).toBe(0);
  });

  it('carries a problem for each challenge, with its sample and test count', () => {
    const out = buildSolving(input());
    expect(out.problems).toEqual([problem]);
  });

  describe('what it must never contain', () => {
    it('has no code, no person and no answer text anywhere in the payload', () => {
      const out = buildSolving(
        input({
          stats: [{ teamId: 't1', challengeId: 'p1', bestPassed: 3, runs: 1, lastRunAt: at(3) }],
          submissions: [{ teamId: 't1', challengeId: 'p1', passedTests: 4, totalTests: 8, submittedAt: at(2) }],
          starts: [{ teamId: 't1', startedAt: at(600) }],
        }),
      );
      const text = JSON.stringify(out);

      for (const forbidden of ['userId', 'sourceCode', 'code', 'stdout', 'output":"x', 'compile', 'hidden']) {
        // `output` is allowed as the sample's expected output key; the rest are not.
        if (forbidden.startsWith('output')) continue;
        expect(text).not.toContain(forbidden);
      }
    });
  });
});

import { pickPart } from './solving';

describe('pickPart', () => {
  it('follows the open part when the organizer opens them one at a time', () => {
    expect(pickPart({ partsOrdered: true, openSegments: ['DEBUGGING'] }, ['CODING', 'DEBUGGING'])).toBe('DEBUGGING');
  });

  it('prefers coding when several parts are open, then debugging', () => {
    expect(pickPart({ partsOrdered: true, openSegments: ['MCQ', 'CODING', 'DEBUGGING'] }, ['MCQ', 'CODING', 'DEBUGGING'])).toBe('CODING');
    expect(pickPart({ partsOrdered: true, openSegments: ['MCQ', 'DEBUGGING'] }, ['MCQ', 'CODING', 'DEBUGGING'])).toBe('DEBUGGING');
  });

  it('shows nothing for a part that is closed even though the round holds it', () => {
    expect(pickPart({ partsOrdered: true, openSegments: ['MCQ'] }, ['MCQ', 'CODING'])).toBeNull();
  });

  it('shows nothing while a question set is the open part, since it has no problem to show', () => {
    expect(pickPart({ partsOrdered: true, openSegments: ['MCQ'] }, ['MCQ', 'CODING'])).toBeNull();
  });

  it('shows nothing while no part is open yet', () => {
    expect(pickPart({ partsOrdered: true, openSegments: [] }, ['CODING'])).toBeNull();
  });

  it('prefers coding, then debugging, when parts are not ordered', () => {
    expect(pickPart({ partsOrdered: false, openSegments: [] }, ['MCQ', 'DEBUGGING', 'CODING'])).toBe('CODING');
    expect(pickPart({ partsOrdered: false, openSegments: [] }, ['MCQ', 'DEBUGGING'])).toBe('DEBUGGING');
  });

  it('is null for a round with only questions', () => {
    expect(pickPart({ partsOrdered: false, openSegments: [] }, ['MCQ'])).toBeNull();
  });
});
