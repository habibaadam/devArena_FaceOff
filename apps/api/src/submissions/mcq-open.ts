import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

interface OpenKey {
  userId: string;
  roundId: string;
  challengeId: string;
}

/// Stamps when a participant first saw a question, and returns that first time.
///
/// Serving the question and the clock sync both stamp it, and the page fires
/// them together. An upsert is a read then a write, so one of two concurrent
/// callers lost with a unique-constraint error (P2002). This is one statement:
/// the insert, and on a conflict an update that changes nothing, returning the
/// stored time either way. It cannot fail that way, and it is a single round
/// trip on the path every question is served through.
export async function stampQuestionOpen(
  prisma: Pick<PrismaService, '$queryRaw'>,
  key: OpenKey,
): Promise<Date> {
  const rows = await prisma.$queryRaw<{ openedAt: Date }[]>(Prisma.sql`
    INSERT INTO "mcq_question_opens" ("id", "userId", "roundId", "challengeId")
    VALUES (gen_random_uuid(), ${key.userId}::uuid, ${key.roundId}::uuid, ${key.challengeId}::uuid)
    ON CONFLICT ("userId", "roundId", "challengeId")
    DO UPDATE SET "openedAt" = "mcq_question_opens"."openedAt"
    RETURNING "openedAt"
  `);

  const row = rows[0];
  if (!row) throw new Error('The question open time is missing after it was stamped');
  return row.openedAt;
}
