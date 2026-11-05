import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { RoundState } from '@prisma/client';
import { ChallengesService } from './challenges.service';
import type { PrismaService } from '../prisma/prisma.service';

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
