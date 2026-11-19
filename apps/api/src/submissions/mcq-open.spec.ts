import { stampQuestionOpen } from './mcq-open';

const key = { userId: 'user-1', roundId: 'round-1', challengeId: 'challenge-1' };

function prismaWith(stored: Date | null) {
  return {
    mCQQuestionOpen: {
      createMany: jest.fn().mockResolvedValue({ count: 0 }),
      findUnique: jest.fn().mockResolvedValue(stored ? { openedAt: stored } : null),
      upsert: jest.fn(),
    },
  };
}

describe('stampQuestionOpen', () => {
  it('inserts without conflict handling in the app, so concurrent requests cannot throw', async () => {
    const prisma = prismaWith(new Date('2026-11-21T10:00:00Z'));

    await stampQuestionOpen(prisma as never, key);

    // The serve and the clock sync stamp the same row at the same moment. An
    // upsert there lost the race with P2002 in 299 of 300 pairs.
    expect(prisma.mCQQuestionOpen.upsert).not.toHaveBeenCalled();
    expect(prisma.mCQQuestionOpen.createMany).toHaveBeenCalledWith({
      data: [key],
      skipDuplicates: true,
    });
  });

  it('returns the time that is stored, which is the first open when another request won', async () => {
    const first = new Date('2026-11-21T10:00:00Z');
    const prisma = prismaWith(first);

    await expect(stampQuestionOpen(prisma as never, key)).resolves.toEqual(first);
  });

  it('fails loudly if the row is missing after the insert', async () => {
    const prisma = prismaWith(null);

    await expect(stampQuestionOpen(prisma as never, key)).rejects.toThrow(/open/i);
  });
});
