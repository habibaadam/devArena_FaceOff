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
/// callers lost with a unique-constraint error (P2002): either the question
/// failed to load or the clock sync had to be retried. An insert that skips
/// duplicates is one statement and cannot fail that way. Whoever gets there
/// first wins, and both callers read the same stored time.
export async function stampQuestionOpen(
  prisma: Pick<PrismaService, 'mCQQuestionOpen'>,
  key: OpenKey,
): Promise<Date> {
  await prisma.mCQQuestionOpen.createMany({ data: [key], skipDuplicates: true });

  const row = await prisma.mCQQuestionOpen.findUnique({
    where: { userId_roundId_challengeId: key },
    select: { openedAt: true },
  });
  if (!row) throw new Error('The question open time is missing after it was stamped');
  return row.openedAt;
}
