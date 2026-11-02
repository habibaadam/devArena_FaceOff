import { Injectable, Logger } from '@nestjs/common';
import { ExecutionOutcome, Language } from '@prisma/client';
import { Judge0Client, Judge0RequestError } from './judge0.client';
import { isPass, isPlatformFault, LANGUAGE_IDS, toOutcome } from './judge0.status';
import type { DryRunDto } from './dto/dry-run.dto';

/// Judge0's own defaults for a run with no limits supplied. Mirrors the
/// CodingChallenge schema defaults rather than inventing new ones, so a dry run
/// behaves like the real thing.
const DEFAULT_CPU_SECONDS = 2;
const DEFAULT_WALL_SECONDS = 6;
const DEFAULT_MEMORY_KB = 128_000;
const DEFAULT_MAX_PROCESSES = 30;
const DEFAULT_MAX_FILE_KB = 1024;

export interface DryRunCaseResult {
  index: number;
  passed: boolean;
  outcome: ExecutionOutcome;
  stdout: string | null;
  stderr: string | null;
  compileOutput: string | null;
  timeSeconds: number | null;
  memoryKb: number | null;
}

/// Deliberately a discriminated union rather than a result list plus an error
/// field. The caller has to tell "this question is wrong" from "the judge is
/// down", and those lead to opposite actions: fix the question, or wait. A
/// shape that let both be half-true would get misread.
export type DryRunResult =
  | { available: true; results: DryRunCaseResult[] }
  | { available: false; reason: string };

/// Runs code against test cases and reports the verdicts, persisting nothing.
///
/// This is the engine behind two organizer tools: verifying a question's
/// reference solution at import time, and the Run and Submit buttons in the
/// round preview. Both need real judge verdicts and neither may leave a
/// `Submission`, `SubmissionResult` or `ScoreEvent` row behind, so it bypasses
/// the submission pipeline entirely and talks to Judge0 directly.
///
/// It is NOT a second grading path. Nothing here computes a score or touches
/// scoring; it reports per-case pass or fail and lets the caller present that.
@Injectable()
export class DryRunService {
  private readonly logger = new Logger(DryRunService.name);

  constructor(private readonly judge0: Judge0Client) {}

  async run(dto: DryRunDto): Promise<DryRunResult> {
    const specs = dto.testCases.map((testCase) => ({
      languageId: LANGUAGE_IDS[dto.language as Language],
      sourceCode: dto.sourceCode,
      stdin: testCase.stdin,
      expectedOutput: testCase.expectedOutput,
      cpuTimeLimit: dto.cpuTimeLimit ?? DEFAULT_CPU_SECONDS,
      // Not settable per request. The schema does not expose it per challenge
      // either, so a dry run that let it be tuned would be testing a
      // configuration no real submission can have.
      wallTimeLimit: DEFAULT_WALL_SECONDS,
      memoryLimitKb: dto.memoryLimitKb ?? DEFAULT_MEMORY_KB,
      maxProcesses: DEFAULT_MAX_PROCESSES,
      maxFileSizeKb: DEFAULT_MAX_FILE_KB,
    }));

    try {
      const tokens = await this.judge0.submitBatch(specs);
      const results = await this.judge0.awaitBatch(tokens);

      // A platform fault means the judge failed, not the code. Reporting it as
      // a failed test case would send an organizer hunting for a bug in a
      // question that is fine.
      if (results.some((result) => isPlatformFault(result.statusId))) {
        return {
          available: false,
          reason: 'The grading service reported an internal error. Try again.',
        };
      }

      return {
        available: true,
        results: results.map((result, index) => ({
          index,
          passed: isPass(result.statusId),
          outcome: toOutcome(result.statusId),
          stdout: result.stdout,
          stderr: result.stderr,
          compileOutput: result.compileOutput,
          timeSeconds: result.timeSeconds,
          memoryKb: result.memoryKb,
        })),
      };
    } catch (error) {
      // Judge0 does not run locally, so unreachable is the ordinary case during
      // development, not an exception. Both callers must stay usable without
      // it: the importer still allows import, and the preview still renders.
      // So this resolves rather than throws.
      if (error instanceof Judge0RequestError) {
        this.logger.warn(`Judge0 rejected a dry run: ${error.message}`);
        return {
          available: false,
          reason: 'The grading service rejected the request.',
        };
      }

      this.logger.warn(`Dry run could not reach Judge0: ${(error as Error).message}`);
      return {
        available: false,
        reason: 'The grading service could not be reached.',
      };
    }
  }
}
