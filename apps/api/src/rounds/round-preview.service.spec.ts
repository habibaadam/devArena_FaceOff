import { NotFoundException } from '@nestjs/common';
import { Language, Prisma } from '@prisma/client';
import { RoundPreviewService } from './round-preview.service';
import type { DryRunService } from '../execution/dry-run.service';
import type { PrismaService } from '../prisma/prisma.service';

/// The property under test, above all others: a hidden test case's `stdin` and
/// `expectedOutput` must never appear in a response.
///
/// This path exists only because of that. The preview payload carries visible
/// cases only, so the browser cannot send hidden ones to be run — but a
/// participant's grading panel does report them as pass or fail. So the hidden
/// inputs are read here, used, and deliberately not returned.

const CASES = [
  { id: 'tc-1', stdin: 'VISIBLE-IN', expectedOutput: 'VISIBLE-OUT', isHidden: false, weight: 1 },
  { id: 'tc-2', stdin: 'SECRET-IN', expectedOutput: 'SECRET-OUT', isHidden: true, weight: 3 },
  { id: 'tc-3', stdin: 'SECRET-IN-2', expectedOutput: 'SECRET-OUT-2', isHidden: true, weight: 1 },
];

function makeDeps(opts: { link?: unknown; dryRun?: unknown } = {}) {
  const link =
    'link' in opts
      ? opts.link
      : {
          challenge: {
            points: 20,
            codingChallenge: {
              cpuTimeLimit: new Prisma.Decimal(2),
              memoryLimitKb: 128000,
              testCases: CASES,
            },
            debuggingChallenge: null,
          },
        };

  // One result per case actually submitted, as Judge0 returns. A fixture that
  // always answered with three would hide an off-by-one in the run path, which
  // only ever sends the visible ones.
  const run = jest.fn().mockImplementation((spec: { testCases: unknown[] }) =>
    Promise.resolve(
      opts.dryRun ?? {
        available: true,
        results: spec.testCases.map((_, index) => ({
          index,
          // First two pass, last fails: weights 1 + 3 of 5.
          passed: index < 2,
          outcome: index < 2 ? 'ACCEPTED' : 'WRONG_ANSWER',
          stdout: 'out',
          stderr: null,
          compileOutput: null,
          timeSeconds: 0.01 * (index + 1),
          memoryKb: 1000,
        })),
      },
    ),
  );

  const prisma = {
    roundChallenge: { findUnique: jest.fn().mockResolvedValue(link) },
    // Every write path. None may be reached.
    submission: { create: jest.fn() },
    submissionResult: { create: jest.fn(), createMany: jest.fn() },
    scoreEvent: { create: jest.fn(), upsert: jest.fn() },
    roundAttempt: { create: jest.fn(), update: jest.fn() },
  };

  return {
    service: new RoundPreviewService(
      prisma as unknown as PrismaService,
      { run } as unknown as DryRunService,
    ),
    prisma,
    run,
  };
}

const DTO = { challengeId: 'ch-1', language: Language.PYTHON, sourceCode: 'print(1)' };

describe('RoundPreviewService.submit', () => {
  it('grades against every case, hidden ones included', async () => {
    const { service, run } = makeDeps();

    const out = await service.submit('r1', DTO);

    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        testCases: [
          { stdin: 'VISIBLE-IN', expectedOutput: 'VISIBLE-OUT' },
          { stdin: 'SECRET-IN', expectedOutput: 'SECRET-OUT' },
          { stdin: 'SECRET-IN-2', expectedOutput: 'SECRET-OUT-2' },
        ],
      }),
    );
    expect(out).toMatchObject({ available: true, passedTests: 2, totalTests: 3 });
  });

  it('never returns a hidden case stdin or expected output', async () => {
    const { service } = makeDeps();

    const out = await service.submit('r1', DTO);
    const serialised = JSON.stringify(out);

    // Checked against the serialised response rather than field by field, so a
    // future field that happened to carry them would also fail this.
    expect(serialised).not.toContain('SECRET-IN');
    expect(serialised).not.toContain('SECRET-OUT');
    expect(serialised).not.toContain('VISIBLE-IN');
    expect(serialised).not.toContain('VISIBLE-OUT');
  });

  it('reports hidden cases as verdicts, which is what a participant sees', async () => {
    const { service } = makeDeps();

    const out = await service.submit('r1', DTO);
    if (!out.available) throw new Error('expected available');

    expect(out.results).toEqual([
      { testCaseId: 'tc-1', hidden: false, passed: true, message: expect.any(String) },
      { testCaseId: 'tc-2', hidden: true, passed: true, message: expect.any(String) },
      { testCaseId: 'tc-3', hidden: true, passed: false, message: expect.any(String) },
    ]);
  });

  it('scores with the real grader, weights included', async () => {
    const { service } = makeDeps();

    const out = await service.submit('r1', DTO);
    if (!out.available) throw new Error('expected available');

    // Passed weight 1 + 3 = 4 of 5, times 20 points.
    expect(out.rawScore).toBeCloseTo(16);
    expect(out.maxScore).toBe(20);
  });

  it('reports the slowest case as the execution time', async () => {
    const { service } = makeDeps();

    const out = await service.submit('r1', DTO);
    if (!out.available) throw new Error('expected available');

    expect(out.executionMs).toBe(30);
  });

  it('passes an unavailable judge straight through', async () => {
    const { service } = makeDeps({
      dryRun: { available: false, reason: 'The grading service could not be reached.' },
    });

    await expect(service.submit('r1', DTO)).resolves.toEqual({
      available: false,
      reason: 'The grading service could not be reached.',
    });
  });

  it('writes nothing', async () => {
    const { service, prisma } = makeDeps();

    await service.submit('r1', DTO);

    expect(prisma.submission.create).not.toHaveBeenCalled();
    expect(prisma.submissionResult.create).not.toHaveBeenCalled();
    expect(prisma.submissionResult.createMany).not.toHaveBeenCalled();
    expect(prisma.scoreEvent.create).not.toHaveBeenCalled();
    expect(prisma.scoreEvent.upsert).not.toHaveBeenCalled();
    expect(prisma.roundAttempt.create).not.toHaveBeenCalled();
  });

  it('refuses a challenge that is not in this round', async () => {
    const { service } = makeDeps({ link: null });

    // The round link is the one check kept from the participant path: an
    // organizer may preview their own rounds, not run arbitrary challenges
    // through an unrelated one.
    await expect(service.submit('r1', DTO)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('RoundPreviewService.run', () => {
  it('runs only the visible cases', async () => {
    const { service, run } = makeDeps();

    await service.run('r1', DTO);

    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({
        testCases: [{ stdin: 'VISIBLE-IN', expectedOutput: 'VISIBLE-OUT' }],
      }),
    );
  });

  it('returns the visible inputs, which the participant can already read', async () => {
    const { service, run } = makeDeps();
    run.mockResolvedValue({
      available: true,
      results: [
        {
          index: 0,
          passed: true,
          outcome: 'ACCEPTED',
          stdout: 'VISIBLE-OUT',
          stderr: null,
          compileOutput: null,
          timeSeconds: 0.02,
          memoryKb: 900,
        },
      ],
    });

    const out = await service.run('r1', DTO);
    if (!out.available) throw new Error('expected available');

    expect(out.results[0]).toMatchObject({
      testCaseId: 'tc-1',
      stdin: 'VISIBLE-IN',
      expectedOutput: 'VISIBLE-OUT',
      actualOutput: 'VISIBLE-OUT',
      timeMs: 20,
    });
  });

  it('refuses when there are no sample tests, matching the participant path', async () => {
    const { service } = makeDeps({
      link: {
        challenge: {
          points: 10,
          codingChallenge: {
            cpuTimeLimit: new Prisma.Decimal(2),
            memoryLimitKb: 128000,
            testCases: [CASES[1]],
          },
          debuggingChallenge: null,
        },
      },
    });

    await expect(service.run('r1', DTO)).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('debugging challenges', () => {
  it('reads cases from the debugging side of the shared table', async () => {
    const { service, run } = makeDeps({
      link: {
        challenge: {
          points: 15,
          codingChallenge: null,
          debuggingChallenge: {
            cpuTimeLimit: new Prisma.Decimal(3),
            memoryLimitKb: 64000,
            testCases: CASES,
          },
        },
      },
    });

    const out = await service.submit('r1', DTO);

    expect(run).toHaveBeenCalledWith(
      expect.objectContaining({ cpuTimeLimit: 3, memoryLimitKb: 64000 }),
    );
    expect(out).toMatchObject({ available: true, maxScore: 15 });
  });

  it('refuses an MCQ challenge, which has no code to run', async () => {
    const { service } = makeDeps({
      link: { challenge: { points: 5, codingChallenge: null, debuggingChallenge: null } },
    });

    await expect(service.submit('r1', DTO)).rejects.toBeInstanceOf(NotFoundException);
  });
});
