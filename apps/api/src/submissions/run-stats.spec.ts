import { CodeService } from './code.service';
import { recordRun } from './run-stats';
import type { PrismaService } from '../prisma/prisma.service';

function prismaWith(executeRaw: jest.Mock) {
  return { $executeRaw: executeRaw } as unknown as PrismaService;
}

/// The SQL text and bound values of a tagged-template call.
function sqlOf(call: unknown[]) {
  const [strings, ...values] = call as [string[], ...unknown[]];
  return { text: strings.join('?'), values };
}

describe('recordRun', () => {
  it('upserts counts for the person and problem in one statement', async () => {
    const exec = jest.fn().mockResolvedValue(1);

    await recordRun(prismaWith(exec), {
      roundId: 'r1',
      userId: 'u1',
      challengeId: 'c1',
      passed: 2,
      total: 3,
    });

    expect(exec).toHaveBeenCalledTimes(1);
    const { text, values } = sqlOf(exec.mock.calls[0]);
    expect(text).toContain('INSERT INTO challenge_run_stats');
    expect(text).toContain('ON CONFLICT');
    // The best only ever goes up, so a team's bar never falls mid-edit.
    expect(text).toContain('GREATEST');
    expect(values).toEqual(expect.arrayContaining(['r1', 'u1', 'c1', 2, 3]));
  });

  it('stores counts only: nothing but ids and numbers is bound', async () => {
    const exec = jest.fn().mockResolvedValue(1);
    await recordRun(prismaWith(exec), { roundId: 'r', userId: 'u', challengeId: 'c', passed: 1, total: 2 });

    const { values } = sqlOf(exec.mock.calls[0]);
    for (const v of values) expect(['string', 'number']).toContain(typeof v);
    expect(values.filter((v) => typeof v === 'string').every((v) => (v as string).length <= 36)).toBe(true);
  });

  it('never throws, so a failed write cannot fail the participant\'s Run', async () => {
    const exec = jest.fn().mockRejectedValue(new Error('connection closed'));

    await expect(
      recordRun(prismaWith(exec), { roundId: 'r', userId: 'u', challengeId: 'c', passed: 1, total: 2 }),
    ).resolves.toBeUndefined();
  });
});

describe('CodeService.run records the outcome', () => {
  function build(passFlags: boolean[]) {
    const exec = jest.fn().mockResolvedValue(1);
    const prisma = prismaWith(exec);
    const testCases = [
      ...passFlags.map((_, i) => ({
        id: `t${i}`,
        isHidden: false,
        stdin: 'in',
        expectedOutput: 'out',
      })),
      { id: 'hidden', isHidden: true, stdin: 'secret', expectedOutput: 'secret' },
    ];
    const judge0 = {
      submitBatch: jest.fn().mockResolvedValue(passFlags.map((_, i) => `tok${i}`)),
      awaitBatch: jest
        .fn()
        .mockResolvedValue(passFlags.map((ok) => ({ statusId: ok ? 3 : 4, stdout: 'x', stderr: null, compileOutput: null, timeSeconds: 0.01 }))),
    };
    const service = new CodeService(prisma, {} as never, {} as never, judge0 as never);
    (service as unknown as { validate: unknown }).validate = jest.fn().mockResolvedValue({
      coding: {
        testCases,
        cpuTimeLimit: { toNumber: () => 2 },
        wallTimeLimit: { toNumber: () => 6 },
        memoryLimitKb: 128000,
        maxProcesses: 30,
        maxFileSizeKb: 1024,
      },
    });
    return { service, exec };
  }

  const dto = { roundId: 'r1', challengeId: 'c1', language: 'PYTHON', sourceCode: 'print(1)' } as never;

  it('records how many visible tests passed, out of the visible total', async () => {
    const { service, exec } = build([true, false, true]);

    await service.run('u1', dto);

    const { values } = sqlOf(exec.mock.calls[0]);
    expect(values).toEqual(expect.arrayContaining(['r1', 'u1', 'c1', 2, 3]));
  });

  it('does not put the participant\'s code or output into the write', async () => {
    const { service, exec } = build([true]);

    await service.run('u1', dto);

    const text = JSON.stringify(exec.mock.calls[0]);
    expect(text).not.toContain('print(1)');
    expect(text).not.toContain('"x"');
  });

  it('still returns the results when the write fails', async () => {
    const { service, exec } = build([true]);
    exec.mockRejectedValue(new Error('db down'));

    const out = await service.run('u1', dto);

    expect(out.results).toHaveLength(1);
  });
});
