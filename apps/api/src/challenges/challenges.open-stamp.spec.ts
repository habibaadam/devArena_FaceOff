import { ChallengeType, RoundState } from '@prisma/client';
import { ChallengesService } from './challenges.service';
import type { PrismaService } from '../prisma/prisma.service';

function build({ seconds = 40, type = ChallengeType.MCQ }: { seconds?: number | null; type?: ChallengeType } = {}) {
  // The stamp is an insert that skips duplicates, then a read of the stored row.
  const upsert = jest.fn().mockResolvedValue({ count: 1 });
  const findOpen = jest.fn().mockResolvedValue({ openedAt: new Date() });
  const prisma = {
    roundChallenge: {
      findUnique: jest.fn().mockResolvedValue({
        round: {
          id: 'round-1',
          competitionId: 'comp-1',
          state: RoundState.LIVE,
          startsAt: new Date(Date.now() - 60_000),
          endsAt: null,
          mcqQuestionSeconds: seconds,
        },
      }),
    },
    competitionParticipant: { findUnique: jest.fn().mockResolvedValue({ id: 'cp-1' }) },
    challenge: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'challenge-1',
        type,
        title: 'Q',
        mcqQuestion: { id: 'mq-1', prompt: 'p', codeSnippet: null, options: [{ id: 'o1', label: 'A', text: 'x' }] },
      }),
    },
    mCQQuestionOpen: { createMany: upsert, findUnique: findOpen },
  } as unknown as PrismaService;
  return { service: new ChallengesService(prisma), upsert, findOpen };
}

describe('serving a question starts its clock', () => {
  it('stamps the open when a timed MCQ body is served, first serve wins', async () => {
    const { service, upsert } = build();

    await service.findOneForParticipant('challenge-1', 'round-1', 'user-1');

    const call = upsert.mock.calls[0][0];
    expect(call.skipDuplicates).toBe(true);
    expect(call.data[0]).toMatchObject({ userId: 'user-1', roundId: 'round-1', challengeId: 'challenge-1' });
  });

  it('returns the open time and the server time with the question, so the page needs no second request', async () => {
    const first = new Date('2026-11-21T10:00:00Z');
    const { service, findOpen } = build();
    findOpen.mockResolvedValue({ openedAt: first });

    const served = (await service.findOneForParticipant('challenge-1', 'round-1', 'user-1')) as {
      clock?: { openedAt: string; serverNow: string };
    };

    expect(served.clock?.openedAt).toBe(first.toISOString());
    expect(Date.parse(served.clock?.serverNow ?? '')).not.toBeNaN();
  });

  it('carries no clock on a round with no per-question clock', async () => {
    const { service } = build({ seconds: null });

    const served = (await service.findOneForParticipant('challenge-1', 'round-1', 'user-1')) as {
      clock?: unknown;
    };

    expect(served.clock).toBeUndefined();
  });

  it('writes nothing on a round with no per-question clock', async () => {
    const { service, upsert } = build({ seconds: null });

    await service.findOneForParticipant('challenge-1', 'round-1', 'user-1');

    expect(upsert).not.toHaveBeenCalled();
  });

  it('writes nothing for a coding challenge', async () => {
    const { service, upsert } = build({ type: ChallengeType.CODING });

    await service.findOneForParticipant('challenge-1', 'round-1', 'user-1');

    expect(upsert).not.toHaveBeenCalled();
  });
});
