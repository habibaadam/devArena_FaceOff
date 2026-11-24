import { Logger } from '@nestjs/common';
import type { PrismaService } from '../prisma/prisma.service';

const logger = new Logger('RunStats');

/// Records that somebody ran their solution: how many visible tests passed, out
/// of how many. Nothing else. No code and no output is passed in or stored, which
/// is what lets the audience see live progress without ever seeing what a team
/// wrote.
///
/// One atomic statement, so two members running at once cannot lose each
/// other's count, and `bestPassed` only goes up so a bar never falls while
/// somebody breaks their own solution mid-edit.
///
/// Never throws. This is a nicety for the stage; a failed write must not turn
/// a participant's Run into an error.
export async function recordRun(
  prisma: PrismaService,
  run: { roundId: string; userId: string; challengeId: string; passed: number; total: number },
): Promise<void> {
  try {
    await prisma.$executeRaw`
      INSERT INTO challenge_run_stats
        (id, "roundId", "userId", "challengeId", "bestPassed", total, runs, "lastRunAt")
      VALUES
        (gen_random_uuid(), ${run.roundId}::uuid, ${run.userId}::uuid, ${run.challengeId}::uuid,
         ${run.passed}, ${run.total}, 1, now())
      ON CONFLICT ("roundId", "userId", "challengeId") DO UPDATE SET
        "bestPassed" = GREATEST(challenge_run_stats."bestPassed", EXCLUDED."bestPassed"),
        total = EXCLUDED.total,
        runs = challenge_run_stats.runs + 1,
        "lastRunAt" = now()
    `;
  } catch (error) {
    logger.warn(`Could not record a run: ${(error as Error).message}`);
  }
}
