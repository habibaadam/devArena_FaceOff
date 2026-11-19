import { stampQuestionOpen } from './mcq-open';

const key = { userId: 'user-1', roundId: 'round-1', challengeId: 'challenge-1' };

function prismaWith(rows: { openedAt: Date }[]) {
  return {
    $queryRaw: jest.fn().mockResolvedValue(rows),
    mCQQuestionOpen: { upsert: jest.fn(), createMany: jest.fn(), findUnique: jest.fn() },
  };
}

describe('stampQuestionOpen', () => {
  it('is one statement: insert, and on conflict keep the first time and return it', async () => {
    const prisma = prismaWith([{ openedAt: new Date('2026-11-21T10:00:00Z') }]);

    await stampQuestionOpen(prisma as never, key);

    // One round trip, and no read-then-write that two requests could interleave.
    // The upsert version lost with P2002 in 299 of 300 concurrent pairs.
    expect(prisma.$queryRaw).toHaveBeenCalledTimes(1);
    expect(prisma.mCQQuestionOpen.upsert).not.toHaveBeenCalled();
    const statement = prisma.$queryRaw.mock.calls[0][0] as { sql: string };
    expect(statement.sql).toMatch(/ON CONFLICT \("userId", "roundId", "challengeId"\)/);
    expect(statement.sql).toMatch(/DO UPDATE SET "openedAt" = "mcq_question_opens"."openedAt"/);
    expect(statement.sql).toMatch(/RETURNING "openedAt"/);
  });

  it('passes the ids as parameters, never into the SQL text', async () => {
    const prisma = prismaWith([{ openedAt: new Date() }]);

    await stampQuestionOpen(prisma as never, key);

    const statement = prisma.$queryRaw.mock.calls[0][0] as { sql: string; values: unknown[] };
    expect(statement.values).toEqual([key.userId, key.roundId, key.challengeId]);
    expect(statement.sql).not.toContain('user-1');
  });

  it('returns the stored time, which is the first open when another request won', async () => {
    const first = new Date('2026-11-21T10:00:00Z');
    const prisma = prismaWith([{ openedAt: first }]);

    await expect(stampQuestionOpen(prisma as never, key)).resolves.toEqual(first);
  });

  it('fails loudly if the statement returns nothing', async () => {
    const prisma = prismaWith([]);

    await expect(stampQuestionOpen(prisma as never, key)).rejects.toThrow(/open/i);
  });
});
