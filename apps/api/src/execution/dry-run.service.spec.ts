import { ExecutionOutcome, Language } from '@prisma/client';
import { DryRunService } from './dry-run.service';
import { Judge0Client, Judge0RequestError } from './judge0.client';
import { JUDGE0_STATUS, LANGUAGE_IDS } from './judge0.status';

/// DryRunService takes only a Judge0Client. That is the design, not an
/// oversight: with no PrismaService in the constructor it is structurally
/// incapable of writing a Submission, SubmissionResult or ScoreEvent row, which
/// is the invariant both of its callers depend on. If a later change adds Prisma
/// here, that invariant becomes a promise rather than a fact.

const result = (statusId: number, over: Partial<Record<string, unknown>> = {}) => ({
  token: 't',
  statusId,
  stdout: null,
  stderr: null,
  compileOutput: null,
  timeSeconds: null,
  memoryKb: null,
  ...over,
});

function makeJudge0(results: unknown[] | Error) {
  const submitBatch = jest.fn();
  const awaitBatch = jest.fn();

  if (results instanceof Error) {
    submitBatch.mockRejectedValue(results);
  } else {
    submitBatch.mockResolvedValue(results.map((_, i) => `token-${i}`));
    awaitBatch.mockResolvedValue(results);
  }

  return {
    judge0: { submitBatch, awaitBatch } as unknown as Judge0Client,
    submitBatch,
    awaitBatch,
  };
}

const CASES = [
  { stdin: '1\n', expectedOutput: 'one' },
  { stdin: '2\n', expectedOutput: 'two' },
];

describe('DryRunService.run', () => {
  it('reports per-case verdicts', async () => {
    const { judge0 } = makeJudge0([
      result(JUDGE0_STATUS.ACCEPTED, { stdout: 'one', timeSeconds: 0.01 }),
      result(JUDGE0_STATUS.WRONG_ANSWER, { stdout: 'nope' }),
    ]);

    const out = await new DryRunService(judge0).run({
      language: Language.PYTHON,
      sourceCode: 'print(1)',
      testCases: CASES,
    });

    expect(out).toEqual({
      available: true,
      results: [
        expect.objectContaining({
          index: 0,
          passed: true,
          outcome: ExecutionOutcome.ACCEPTED,
          stdout: 'one',
        }),
        expect.objectContaining({
          index: 1,
          passed: false,
          outcome: ExecutionOutcome.WRONG_ANSWER,
          stdout: 'nope',
        }),
      ],
    });
  });

  it('treats only ACCEPTED as a pass', async () => {
    const { judge0 } = makeJudge0([
      result(JUDGE0_STATUS.TIME_LIMIT_EXCEEDED),
      result(JUDGE0_STATUS.COMPILATION_ERROR, { compileOutput: 'syntax' }),
      result(JUDGE0_STATUS.RUNTIME_ERROR_NZEC, { stderr: 'NotImplementedError' }),
    ]);

    const out = await new DryRunService(judge0).run({
      language: Language.PYTHON,
      sourceCode: 'x',
      testCases: [...CASES, { stdin: '', expectedOutput: '' }],
    });

    expect(out.available).toBe(true);
    if (!out.available) return;
    expect(out.results.every((r) => r.passed === false)).toBe(true);
    expect(out.results.map((r) => r.outcome)).toEqual([
      ExecutionOutcome.TIME_LIMIT_EXCEEDED,
      ExecutionOutcome.COMPILATION_ERROR,
      ExecutionOutcome.RUNTIME_ERROR,
    ]);
    // The scaffold-must-fail acceptance criterion depends on this reaching the
    // caller: a stub raising NotImplementedError has to be distinguishable from
    // a wrong answer.
    expect(out.results[2].stderr).toContain('NotImplementedError');
  });

  it('submits the pinned language id', async () => {
    const { judge0, submitBatch } = makeJudge0([result(JUDGE0_STATUS.ACCEPTED)]);

    await new DryRunService(judge0).run({
      language: Language.JAVASCRIPT,
      sourceCode: 'console.log(1)',
      testCases: [CASES[0]],
    });

    expect(submitBatch).toHaveBeenCalledWith([
      expect.objectContaining({ languageId: LANGUAGE_IDS[Language.JAVASCRIPT] }),
    ]);
  });

  it('sends one spec per case, same source, different stdin', async () => {
    const { judge0, submitBatch } = makeJudge0([
      result(JUDGE0_STATUS.ACCEPTED),
      result(JUDGE0_STATUS.ACCEPTED),
    ]);

    await new DryRunService(judge0).run({
      language: Language.PYTHON,
      sourceCode: 'src',
      testCases: CASES,
    });

    const specs = submitBatch.mock.calls[0][0];
    expect(specs).toHaveLength(2);
    expect(specs.map((s: { stdin: string }) => s.stdin)).toEqual(['1\n', '2\n']);
    expect(new Set(specs.map((s: { sourceCode: string }) => s.sourceCode))).toEqual(
      new Set(['src']),
    );
  });

  it('applies the given limits, and schema defaults otherwise', async () => {
    const { judge0, submitBatch } = makeJudge0([result(JUDGE0_STATUS.ACCEPTED)]);
    const service = new DryRunService(judge0);

    await service.run({
      language: Language.PYTHON,
      sourceCode: 's',
      testCases: [CASES[0]],
      cpuTimeLimit: 5,
      memoryLimitKb: 256000,
    });
    expect(submitBatch.mock.calls[0][0][0]).toMatchObject({
      cpuTimeLimit: 5,
      memoryLimitKb: 256000,
    });

    await service.run({
      language: Language.PYTHON,
      sourceCode: 's',
      testCases: [CASES[0]],
    });
    expect(submitBatch.mock.calls[1][0][0]).toMatchObject({
      cpuTimeLimit: 2,
      memoryLimitKb: 128_000,
      wallTimeLimit: 6,
    });
  });

  it('reports a platform fault as unavailable, not as a failed case', async () => {
    const { judge0 } = makeJudge0([
      result(JUDGE0_STATUS.ACCEPTED),
      result(JUDGE0_STATUS.INTERNAL_ERROR),
    ]);

    const out = await new DryRunService(judge0).run({
      language: Language.PYTHON,
      sourceCode: 's',
      testCases: CASES,
    });

    // Reporting this as a test failure would send an organizer hunting for a
    // bug in a question that is fine.
    expect(out).toEqual({ available: false, reason: expect.stringContaining('internal error') });
  });

  it('reports a rejected request as unavailable rather than throwing', async () => {
    const { judge0 } = makeJudge0(new Judge0RequestError('bad language id'));

    const out = await new DryRunService(judge0).run({
      language: Language.PYTHON,
      sourceCode: 's',
      testCases: [CASES[0]],
    });

    expect(out.available).toBe(false);
  });

  it('reports an unreachable judge as unavailable rather than throwing', async () => {
    const { judge0 } = makeJudge0(new Error('connect ECONNREFUSED'));

    // Judge0 does not run locally, so this is the ordinary development case.
    // Both callers must stay usable: the importer still allows import, and the
    // preview still renders. A throw here would break both.
    const out = await new DryRunService(judge0).run({
      language: Language.PYTHON,
      sourceCode: 's',
      testCases: [CASES[0]],
    });

    expect(out).toEqual({
      available: false,
      reason: expect.stringContaining('could not be reached'),
    });
  });

  it('never rejects, whatever Judge0 does', async () => {
    for (const thrown of [
      new Error('boom'),
      new Judge0RequestError('nope'),
      Object.assign(new Error('timeout'), { name: 'TimeoutError' }),
    ]) {
      const { judge0 } = makeJudge0(thrown);
      await expect(
        new DryRunService(judge0).run({
          language: Language.PYTHON,
          sourceCode: 's',
          testCases: [CASES[0]],
        }),
      ).resolves.toMatchObject({ available: false });
    }
  });
});
