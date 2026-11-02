import { Injectable, NotFoundException } from '@nestjs/common';
import { Language } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { DryRunService } from '../execution/dry-run.service';
import { gradeCoding } from '../scoring/scoring';
import { humanMessage } from '../execution/judge0.status';
import type { PreviewRunDto } from './dto/round-preview.dto';

/// Run and Submit for the organizer round preview.
///
/// Why this is a separate path from `/execution/dry-run`: the preview payload
/// deliberately contains only VISIBLE test cases, because it must show exactly
/// what a participant receives. But a participant's grading panel *does* report
/// hidden cases, as pass or fail without their inputs. So the browser has no
/// hidden cases to send, and running them has to happen here, where the hidden
/// inputs can be read and then not returned.
///
/// Writes nothing. No `Submission`, no `SubmissionResult`, no `ScoreEvent`, no
/// `RoundAttempt`. An organizer exercising a round must not be able to appear in
/// the standings.
@Injectable()
export class RoundPreviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly dryRun: DryRunService,
  ) {}

  /// Trial run against the visible cases, matching `CodeService.run`.
  ///
  /// Inputs and expected output come back, which is safe: these are the cases
  /// the participant can already read in the problem statement.
  async run(roundId: string, dto: PreviewRunDto) {
    const { cases, limits } = await this.load(roundId, dto.challengeId);
    const visible = cases.filter((testCase) => !testCase.isHidden);

    if (visible.length === 0) {
      throw new NotFoundException('This challenge has no sample tests to run against');
    }

    const outcome = await this.dryRun.run({
      language: dto.language as Language,
      sourceCode: dto.sourceCode,
      testCases: visible.map((testCase) => ({
        stdin: testCase.stdin,
        expectedOutput: testCase.expectedOutput,
      })),
      cpuTimeLimit: limits.cpuTimeLimit,
      memoryLimitKb: limits.memoryLimitKb,
    });

    if (!outcome.available) return { available: false as const, reason: outcome.reason };

    // Mapped over the cases we sent, not the results we got back, so the
    // response is always one row per test case. Matches CodeService.run.
    return {
      available: true as const,
      results: visible.map((testCase, index) => {
        const result = outcome.results[index];
        return {
          testCaseId: testCase.id,
          passed: result.passed,
          outcome: result.outcome,
          message: humanMessage(result.outcome),
          stdin: testCase.stdin,
          expectedOutput: testCase.expectedOutput,
          actualOutput: result.stdout,
          stderr: result.stderr,
          compileOutput: result.compileOutput,
          timeMs: result.timeSeconds ? Math.round(result.timeSeconds * 1000) : null,
        };
      }),
    };
  }

  /// Grades against every case, as a real submission would.
  ///
  /// Returns a hidden case's verdict but never its stdin or expectedOutput —
  /// the same thing a participant's panel shows. The score is computed with the
  /// same `gradeCoding` the real pipeline uses, so an organizer can see whether
  /// the weights produce a sensible mark, which is one of the things only a
  /// playthrough used to reveal.
  async submit(roundId: string, dto: PreviewRunDto) {
    const { cases, limits, points } = await this.load(roundId, dto.challengeId);

    if (cases.length === 0) {
      throw new NotFoundException('This challenge has no test cases');
    }

    const outcome = await this.dryRun.run({
      language: dto.language as Language,
      sourceCode: dto.sourceCode,
      testCases: cases.map((testCase) => ({
        stdin: testCase.stdin,
        expectedOutput: testCase.expectedOutput,
      })),
      cpuTimeLimit: limits.cpuTimeLimit,
      memoryLimitKb: limits.memoryLimitKb,
    });

    if (!outcome.available) return { available: false as const, reason: outcome.reason };

    let passedWeight = 0;
    let totalWeight = 0;
    let slowestMs = 0;
    let compileOutput: string | null = null;

    cases.forEach((testCase, index) => {
      const result = outcome.results[index];
      totalWeight += testCase.weight;
      if (result.passed) passedWeight += testCase.weight;
      if (result.timeSeconds) {
        slowestMs = Math.max(slowestMs, Math.round(result.timeSeconds * 1000));
      }
      compileOutput ??= result.compileOutput;
    });

    return {
      available: true as const,
      passedTests: outcome.results.filter((result) => result.passed).length,
      totalTests: cases.length,
      rawScore: gradeCoding(passedWeight, totalWeight, points),
      maxScore: points,
      executionMs: slowestMs || null,
      compileOutput,
      // Verdicts only. The inputs of a hidden case stay on this side of the
      // wire, exactly as they do for a participant.
      results: cases.map((testCase, index) => ({
        testCaseId: testCase.id,
        hidden: testCase.isHidden,
        passed: outcome.results[index].passed,
        message: humanMessage(outcome.results[index].outcome),
      })),
    };
  }

  /// The challenge's test cases and sandbox limits, read with no state or
  /// enrolment gate because the caller is an organizer previewing their own
  /// competition. The round link is still required, so a challenge that is not
  /// in this round cannot be run through it.
  private async load(roundId: string, challengeId: string) {
    const link = await this.prisma.roundChallenge.findUnique({
      where: { roundId_challengeId: { roundId, challengeId } },
      select: {
        challenge: {
          select: {
            points: true,
            codingChallenge: {
              select: {
                cpuTimeLimit: true,
                memoryLimitKb: true,
                testCases: {
                  orderBy: { orderIndex: 'asc' },
                  select: {
                    id: true,
                    stdin: true,
                    expectedOutput: true,
                    isHidden: true,
                    weight: true,
                  },
                },
              },
            },
            debuggingChallenge: {
              select: {
                cpuTimeLimit: true,
                memoryLimitKb: true,
                testCases: {
                  orderBy: { orderIndex: 'asc' },
                  select: {
                    id: true,
                    stdin: true,
                    expectedOutput: true,
                    isHidden: true,
                    weight: true,
                  },
                },
              },
            },
          },
        },
      },
    });

    if (!link) throw new NotFoundException('Challenge not found in this round');

    // Coding and debugging share the TestCase table through two nullable
    // foreign keys, so exactly one of these is set.
    const executable = link.challenge.codingChallenge ?? link.challenge.debuggingChallenge;

    if (!executable) {
      throw new NotFoundException('This challenge has no code to run');
    }

    return {
      cases: executable.testCases,
      limits: {
        cpuTimeLimit: executable.cpuTimeLimit.toNumber(),
        memoryLimitKb: executable.memoryLimitKb,
      },
      points: link.challenge.points,
    };
  }
}
