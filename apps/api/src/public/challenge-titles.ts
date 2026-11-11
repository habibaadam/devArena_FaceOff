import type { PrismaService } from '../prisma/prisma.service';

/// `ScoreEvent.challengeId` carries no foreign key, so there is no relation
/// to include — the titles come back in one extra query rather than one per
/// row. Pass coding challenge ids only: an MCQ title would reveal the answer.
export async function challengeTitles(
  prisma: PrismaService,
  ids: string[],
): Promise<Map<string, string>> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) return new Map();

  const challenges = await prisma.challenge.findMany({
    where: { id: { in: unique } },
    select: { id: true, title: true },
  });
  return new Map(challenges.map((c) => [c.id, c.title]));
}
