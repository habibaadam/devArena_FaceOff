import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Category, Difficulty, RoundState } from '@prisma/client';
import { ChallengesService } from './challenges.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { CreateDebuggingChallengeDto } from './dto/challenge.dto';

function build({
  inUse = [] as string[],
  roundsPastDraft = 0,
  submissions = 0,
  attempts = 0,
  scores = 0,
  exists = true,
} = {}) {
  const updateMany = jest.fn().mockResolvedValue({ count: 2 });
  const findMany = jest.fn().mockResolvedValue(inUse.map((challengeId) => ({ challengeId })));
  const del = jest.fn().mockResolvedValue({});

  const prisma = {
    challenge: {
      updateMany,
      delete: del,
      findUnique: jest
        .fn()
        .mockResolvedValue(exists ? { id: 'a', title: 'Reserve stock' } : null),
    },
    roundChallenge: { findMany, count: jest.fn().mockResolvedValue(roundsPastDraft) },
    submission: { count: jest.fn().mockResolvedValue(submissions) },
    mCQAttempt: { count: jest.fn().mockResolvedValue(attempts) },
    scoreEvent: { count: jest.fn().mockResolvedValue(scores) },
  } as unknown as PrismaService;

  return {
    service: new ChallengesService(prisma),
    updateMany,
    findMany,
    del,
  };
}

describe('ChallengesService.setPublishedMany', () => {
  it('publishes a batch in one statement', async () => {
    const { service, updateMany } = build();

    const result = await service.setPublishedMany({
      ids: ['a', 'b'],
      isPublished: true,
    });

    expect(result).toEqual({ updated: 2 });
    expect(updateMany).toHaveBeenCalledTimes(1);
  });

  it('counts what changed, not what matched', async () => {
    const { service, updateMany } = build();

    await service.setPublishedMany({ ids: ['a', 'b'], isPublished: true });

    // The inverse of the target state in the WHERE is what makes the returned
    // count honest: re-publishing an already-published batch reports 0 rather
    // than claiming the whole batch.
    expect(updateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { id: { in: ['a', 'b'] }, isPublished: false },
        data: { isPublished: true },
      }),
    );
  });

  it('does not look for live rounds when publishing', async () => {
    const { service, findMany } = build();

    await service.setPublishedMany({ ids: ['a'], isPublished: true });

    // Publishing cannot break a running round, so the guard is not its cost.
    expect(findMany).not.toHaveBeenCalled();
  });

  it('refuses the whole batch when any member is in a live round', async () => {
    const { service, updateMany } = build({ inUse: ['b'] });

    await expect(
      service.setPublishedMany({ ids: ['a', 'b'], isPublished: false }),
    ).rejects.toBeInstanceOf(ForbiddenException);

    // All or nothing: a partial unpublish leaves an organizer guessing which of
    // thirty took effect.
    expect(updateMany).not.toHaveBeenCalled();
  });

  it('names how many are protected rather than listing ids', async () => {
    const { service } = build({ inUse: ['b', 'c'] });

    await expect(
      service.setPublishedMany({ ids: ['a', 'b', 'c'], isPublished: false }),
    ).rejects.toThrow(/2 of these/);
  });

  it('unpublishes when nothing is in a live round', async () => {
    const { service, updateMany, findMany } = build({ inUse: [] });

    await service.setPublishedMany({ ids: ['a', 'b'], isPublished: false });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          round: { state: { in: [RoundState.LIVE, RoundState.COMPLETED] } },
        }),
      }),
    );
    expect(updateMany).toHaveBeenCalled();
  });
});

/// The guards matter more than the delete: `Submission` and `MCQAttempt` both
/// declare `onDelete: Cascade` from `Challenge`, so an unguarded delete takes
/// participants' work with it. `ScoreEvent.challengeId` has no relation at all,
/// so nothing in the database would even complain.
describe('ChallengesService.remove', () => {
  it('deletes a challenge nobody has touched', async () => {
    const { service, del } = build();

    await expect(service.remove('a')).resolves.toMatchObject({ deleted: true });
    expect(del).toHaveBeenCalledWith({ where: { id: 'a' } });
  });

  it('refuses when somebody has submitted to it', async () => {
    const { service, del } = build({ submissions: 2 });

    await expect(service.remove('a')).rejects.toBeInstanceOf(ForbiddenException);
    // The cascade would have deleted those two submissions.
    expect(del).not.toHaveBeenCalled();
  });

  it('refuses when somebody has answered it', async () => {
    const { service, del } = build({ attempts: 1 });

    await expect(service.remove('a')).rejects.toThrow(/already worked on/i);
    expect(del).not.toHaveBeenCalled();
  });

  it('refuses when it has been scored, which no foreign key would catch', async () => {
    const { service, del } = build({ scores: 3 });

    await expect(service.remove('a')).rejects.toThrow(/already worked on/i);
    expect(del).not.toHaveBeenCalled();
  });

  it('refuses when it belongs to a round past draft', async () => {
    const { service, del } = build({ roundsPastDraft: 1 });

    await expect(service.remove('a')).rejects.toThrow(/left draft/i);
    expect(del).not.toHaveBeenCalled();
  });

  it('allows deletion while only draft rounds hold it', async () => {
    // Being attached to a round still being assembled is not use.
    const { service, del } = build({ roundsPastDraft: 0 });

    await service.remove('a');
    expect(del).toHaveBeenCalled();
  });

  it('reports a challenge that is not there', async () => {
    const { service } = build({ exists: false });

    await expect(service.remove('a')).rejects.toBeInstanceOf(NotFoundException);
  });
});

/// `createDebugging` had no spec at all, which is how it came to diverge from
/// `createCoding`: the coding path requires a visible test case and the
/// debugging path did not, so a debugging challenge could be created with every
/// case hidden and a participant would see no example of the expected output.
function buildCreate() {
  const create = jest.fn().mockResolvedValue({ id: 'challenge-1' });
  const prisma = { challenge: { create } } as unknown as PrismaService;
  return { service: new ChallengesService(prisma), create };
}

const debuggingDto = (over: Record<string, unknown> = {}) =>
  ({
    title: 'A basket worth exactly the tier amount gets no discount',
    category: Category.DEBUGGING,
    difficulty: Difficulty.EASY,
    points: 20,
    bugReport: 'Two shops report that a basket worth exactly the tier amount is charged full price.',
    failingTestOutput: 'FAIL sample case 1\n  expected 4750\n  got 5000',
    brokenCode: { PYTHON: 'print(1)' },
    testCases: [
      { stdin: '1\n', expectedOutput: 'ONE', isHidden: false },
      { stdin: '2\n', expectedOutput: 'TWO', isHidden: true },
    ],
    ...over,
  }) as unknown as CreateDebuggingChallengeDto;

describe('ChallengesService.createDebugging', () => {
  it('refuses a challenge with no hidden test case', async () => {
    const { service, create } = buildCreate();
    await expect(
      service.createDebugging(
        debuggingDto({ testCases: [{ stdin: '1\n', expectedOutput: 'ONE', isHidden: false }] }),
      ),
    ).rejects.toThrow(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses a challenge with no visible test case', async () => {
    // The divergence from createCoding. Without a visible case the participant
    // is shown no example of what the fixed program should print.
    const { service, create } = buildCreate();
    await expect(
      service.createDebugging(
        debuggingDto({ testCases: [{ stdin: '1\n', expectedOutput: 'ONE', isHidden: true }] }),
      ),
    ).rejects.toThrow(BadRequestException);
    expect(create).not.toHaveBeenCalled();
  });

  it('refuses empty brokenCode', async () => {
    const { service, create } = buildCreate();
    await expect(service.createDebugging(debuggingDto({ brokenCode: {} }))).rejects.toThrow(
      BadRequestException,
    );
    expect(create).not.toHaveBeenCalled();
  });

  it('writes maxFileSizeKb when given', async () => {
    // CreateCodingChallengeDto exposes this and the debugging DTO did not, so a
    // debugging challenge was stuck with the 1024 KB schema default.
    const { service, create } = buildCreate();
    await service.createDebugging(debuggingDto({ maxFileSizeKb: 512 }));
    expect(create.mock.calls[0][0].data.debuggingChallenge.create.maxFileSizeKb).toBe(512);
  });

  it('leaves maxFileSizeKb to the schema default when not given', async () => {
    const { service, create } = buildCreate();
    await service.createDebugging(debuggingDto());
    expect(create.mock.calls[0][0].data.debuggingChallenge.create.maxFileSizeKb).toBeUndefined();
  });

  it('assigns orderIndex by array position', async () => {
    const { service, create } = buildCreate();
    await service.createDebugging(
      debuggingDto({
        testCases: [
          { stdin: 'a\n', expectedOutput: 'A', isHidden: false },
          { stdin: 'b\n', expectedOutput: 'B', isHidden: true },
          { stdin: 'c\n', expectedOutput: 'C', isHidden: true, weight: 3 },
        ],
      }),
    );
    const cases = create.mock.calls[0][0].data.debuggingChallenge.create.testCases.create;
    expect(cases.map((c: { orderIndex: number }) => c.orderIndex)).toEqual([0, 1, 2]);
    expect(cases.map((c: { weight: number }) => c.weight)).toEqual([1, 1, 3]);
  });
});
