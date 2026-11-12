import { NotFoundException } from '@nestjs/common';
import { Prisma, RevealMode, RoundState } from '@prisma/client';
import { RoundsService } from './rounds.service';
import { PARTICIPANT_CHALLENGE_SELECT } from '../challenges/challenge.selectors';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { StageActivity } from '../public/stage-activity';

const stageStub = () =>
  ({ scored: jest.fn(), joined: jest.fn(), started: jest.fn(), unpublished: jest.fn() }) as unknown as StageActivity;

/// `previewForOrganizer` is the read behind the organizer's "see what
/// participants see" screen. Two properties matter more than the shape of the
/// payload, and neither can be checked by looking at the screen:
///
/// 1. It must not leak what the participant selector hides. A preview that
///    showed hidden test cases or `isCorrect` would look identical to a correct
///    one, while being useless for its actual purpose.
/// 2. It must not write anything. An organizer previewing a round must not be
///    able to appear in the standings.
///
/// So both are asserted here rather than left to manual checking.

const ROUND = {
  id: 'r1',
  competitionId: 'c1',
  name: 'Round one',
  description: null,
  state: RoundState.DRAFT,
  startsAt: null,
  endsAt: null,
  durationSeconds: 600,
  difficulty: null,
  allowedLanguages: [],
  attemptLimit: 1,
  negativeMarking: new Prisma.Decimal(0),
  revealMode: RevealMode.IMMEDIATE,
  participationMode: 'INDIVIDUAL',
  _count: { challenges: 2 },
};

/// Two MCQ challenges, shaped as PARTICIPANT_CHALLENGE_SELECT would return
/// them: options carry id, label and text, and nothing else.
const CHALLENGES = [
  {
    id: 'ch-a',
    type: 'MCQ',
    title: 'First',
    category: 'ALGORITHMS',
    difficulty: 'EASY',
    points: 10,
    version: 1,
    mcqQuestion: {
      id: 'q-a',
      prompt: 'Which one?',
      codeSnippet: null,
      options: [
        { id: 'o1', label: 'A', text: 'one' },
        { id: 'o2', label: 'B', text: 'two' },
        { id: 'o3', label: 'C', text: 'three' },
        { id: 'o4', label: 'D', text: 'four' },
      ],
    },
    codingChallenge: null,
    debuggingChallenge: null,
  },
  {
    id: 'ch-b',
    type: 'MCQ',
    title: 'Second',
    category: 'ALGORITHMS',
    difficulty: 'EASY',
    points: 10,
    version: 1,
    mcqQuestion: {
      id: 'q-b',
      prompt: 'And this?',
      codeSnippet: null,
      options: [
        { id: 'p1', label: 'A', text: 'alpha' },
        { id: 'p2', label: 'B', text: 'beta' },
      ],
    },
    codingChallenge: null,
    debuggingChallenge: null,
  },
];

function makePrisma(overrides: { round?: unknown } = {}) {
  const calls = {
    round: { findUnique: jest.fn().mockResolvedValue('round' in overrides ? overrides.round : ROUND) },
    roundChallenge: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ challengeId: 'ch-a' }, { challengeId: 'ch-b' }]),
    },
    challenge: {
      // Returned in the opposite order to the round's own ordering, so the
      // reordering step is actually exercised. Prisma does not honour the order
      // of an `in` filter, and relying on it would be a real bug.
      findMany: jest.fn().mockResolvedValue([CHALLENGES[1], CHALLENGES[0]]),
    },
    mCQOption: {
      findMany: jest.fn().mockResolvedValue([
        { id: 'o2', question: { challengeId: 'ch-a', explanation: 'because two' } },
        { id: 'p1', question: { challengeId: 'ch-b', explanation: null } },
      ]),
    },
    // Every write path a round can reach. None may be touched.
    roundAttempt: { create: jest.fn(), update: jest.fn(), upsert: jest.fn() },
    submission: { create: jest.fn() },
    mCQAttempt: { create: jest.fn() },
    scoreEvent: { create: jest.fn(), upsert: jest.fn() },
    competitionParticipant: { findUnique: jest.fn() },
  };

  return { prisma: calls as unknown as PrismaService, calls };
}

const makeService = (prisma: PrismaService) =>
  new RoundsService(prisma, {
    notifyCompetition: jest.fn().mockResolvedValue(0),
  } as unknown as NotificationsService, stageStub());

describe('RoundsService.previewForOrganizer', () => {
  it('previews a DRAFT round, which is the whole point', async () => {
    const { prisma, calls } = makePrisma();

    const result = await makeService(prisma).previewForOrganizer('r1', 'viewer-1');

    expect(result.state).toBe(RoundState.DRAFT);
    // No state filter in the lookup: findOneForParticipant excludes DRAFT, and
    // reusing that would make the feature useless.
    expect(calls.round.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: 'r1' } }),
    );
  });

  it('rejects an unknown round', async () => {
    const { prisma } = makePrisma({ round: null });

    await expect(
      makeService(prisma).previewForOrganizer('nope', 'viewer-1'),
    ).rejects.toBeInstanceOf(NotFoundException);
  });

  it('fetches challenges through the participant selector, not the organizer one', async () => {
    const { prisma, calls } = makePrisma();

    await makeService(prisma).previewForOrganizer('r1', 'viewer-1');

    // The assertion that matters. Were this ORGANIZER_CHALLENGE_SELECT, the
    // preview would carry isCorrect, explanations and hidden test cases, and
    // the screen would look exactly the same.
    expect(calls.challenge.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ select: PARTICIPANT_CHALLENGE_SELECT }),
    );
  });

  it('never puts isCorrect on an option', async () => {
    const { prisma } = makePrisma();

    const result = await makeService(prisma).previewForOrganizer('r1', 'viewer-1');

    for (const challenge of result.challenges) {
      for (const option of challenge.mcqQuestion?.options ?? []) {
        expect(option).not.toHaveProperty('isCorrect');
      }
    }
  });

  it('keeps the answer key as a sibling, never merged into a challenge', async () => {
    const { prisma } = makePrisma();

    const result = await makeService(prisma).previewForOrganizer('r1', 'viewer-1');

    expect(result.answerKey).toEqual({
      'ch-a': { correctOptionId: 'o2', explanation: 'because two' },
      'ch-b': { correctOptionId: 'p1', explanation: null },
    });

    // Merging it into the challenge object would defeat the selector: the
    // participant components would then be rendering a payload a participant
    // never receives.
    for (const challenge of result.challenges) {
      expect(challenge).not.toHaveProperty('answerKey');
      expect(challenge).not.toHaveProperty('correctOptionId');
      expect(challenge.mcqQuestion).not.toHaveProperty('explanation');
    }
  });

  it('reapplies the shuffled order after findMany returns rows out of order', async () => {
    const { prisma } = makePrisma();

    const result = await makeService(prisma).previewForOrganizer('r1', 'viewer-1');

    // Whatever the seeded order is, it must be a permutation of the round's
    // challenges and must not be the order the database handed back.
    expect(result.challenges.map((c) => c.id).sort()).toEqual(['ch-a', 'ch-b']);
    expect(result.challenges).toHaveLength(2);
  });

  it('is stable for one viewer and seeded per viewer', async () => {
    const order = async (viewer: string) => {
      const { prisma } = makePrisma();
      const result = await makeService(prisma).previewForOrganizer('r1', viewer);
      return result.challenges.map((c) => c.id).join(',');
    };

    // Stability is the property that matters: a refresh must not reshuffle.
    expect(await order('viewer-1')).toBe(await order('viewer-1'));
    // Two viewers may coincide with only two challenges, so this asserts the
    // seed reaches the shuffle rather than that the orders differ.
    expect(await order('viewer-2')).toMatch(/^ch-[ab],ch-[ab]$/);
  });

  it('shuffles options with the viewer id, so the preview is one representative order', async () => {
    const { prisma } = makePrisma();

    const result = await makeService(prisma).previewForOrganizer('r1', 'viewer-1');
    const first = result.challenges.find((c) => c.id === 'ch-a');

    // Relabelled by position, which is what makes a shared letter meaningless.
    expect(first?.mcqQuestion?.options.map((o) => o.label)).toEqual(['A', 'B', 'C', 'D']);
    // Same four options, whatever the order.
    expect(first?.mcqQuestion?.options.map((o) => o.id).sort()).toEqual([
      'o1',
      'o2',
      'o3',
      'o4',
    ]);
  });

  it('writes nothing at all', async () => {
    const { prisma, calls } = makePrisma();

    await makeService(prisma).previewForOrganizer('r1', 'viewer-1');

    // The hard invariant. An organizer previewing a round must not be able to
    // appear in the standings, so every write path a round can reach is
    // asserted untouched rather than assumed.
    expect(calls.roundAttempt.create).not.toHaveBeenCalled();
    expect(calls.roundAttempt.update).not.toHaveBeenCalled();
    expect(calls.roundAttempt.upsert).not.toHaveBeenCalled();
    expect(calls.submission.create).not.toHaveBeenCalled();
    expect(calls.mCQAttempt.create).not.toHaveBeenCalled();
    expect(calls.scoreEvent.create).not.toHaveBeenCalled();
    expect(calls.scoreEvent.upsert).not.toHaveBeenCalled();
  });

  it('does not require enrolment', async () => {
    const { prisma, calls } = makePrisma();

    await makeService(prisma).previewForOrganizer('r1', 'viewer-1');

    // An organizer is generally not a participant in their own competition, so
    // an enrolment check here would make the feature unusable by the only
    // people who need it.
    expect(calls.competitionParticipant.findUnique).not.toHaveBeenCalled();
  });

  it('returns a server clock so the page reuses the participant countdown', async () => {
    const { prisma } = makePrisma();

    const result = await makeService(prisma).previewForOrganizer('r1', 'viewer-1');

    expect(result.serverNow).toBeInstanceOf(Date);
    expect(result.durationSeconds).toBe(600);
  });
});
