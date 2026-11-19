/// Runs the real statement against a real Postgres, concurrently, which a mock
/// cannot do. Skipped unless pointed at a LOCAL THROWAWAY database:
///
///   MCQ_OPEN_TEST_DB=postgresql://user@127.0.0.1:5599/scratch_test \
///   MCQ_OPEN_TEST_USER_ID=<an existing users.id> \
///   MCQ_OPEN_TEST_ROUND_ID=<an existing rounds.id> pnpm test mcq-open.integration
///
/// The user and round must exist (the table has foreign keys to both). Rows this
/// test writes are deleted afterwards. It refuses any host that is not localhost.
import { randomUUID } from 'crypto';
import { PrismaClient } from '@prisma/client';
import { stampQuestionOpen } from './mcq-open';

const url = process.env.MCQ_OPEN_TEST_DB;
const userId = process.env.MCQ_OPEN_TEST_USER_ID;
const roundId = process.env.MCQ_OPEN_TEST_ROUND_ID;

const run = url && userId && roundId ? describe : describe.skip;

run('stampQuestionOpen against a real database', () => {
  let prisma: PrismaClient;
  const used: string[] = [];

  beforeAll(() => {
    if (!/^postgres(ql)?:\/\/[^@/]*@(127\.0\.0\.1|localhost):\d+\//.test(url ?? '')) {
      throw new Error('Refusing to run: the database must be on localhost');
    }
    prisma = new PrismaClient({ datasources: { db: { url } } });
  });

  afterAll(async () => {
    await prisma.mCQQuestionOpen.deleteMany({ where: { challengeId: { in: used } } });
    await prisma.$disconnect();
  });

  it('never throws when the serve and the clock sync stamp the same question together', async () => {
    const results = await Promise.allSettled(
      Array.from({ length: 50 }, async () => {
        const challengeId = randomUUID();
        used.push(challengeId);
        const key = { userId: userId as string, roundId: roundId as string, challengeId };
        return Promise.all([stampQuestionOpen(prisma, key), stampQuestionOpen(prisma, key)]);
      }),
    );

    expect(results.filter((r) => r.status === 'rejected')).toHaveLength(0);
  });

  it('gives both callers the same first time', async () => {
    const challengeId = randomUUID();
    used.push(challengeId);
    const key = { userId: userId as string, roundId: roundId as string, challengeId };

    const [a, b] = await Promise.all([stampQuestionOpen(prisma, key), stampQuestionOpen(prisma, key)]);
    const later = await stampQuestionOpen(prisma, key);

    expect(a.getTime()).toBe(b.getTime());
    expect(later.getTime()).toBe(a.getTime());
  });
});
