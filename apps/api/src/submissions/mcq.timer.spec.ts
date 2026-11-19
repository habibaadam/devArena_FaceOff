import { NotFoundException } from '@nestjs/common';
import { ParticipationMode, Prisma, RevealMode, RoundState } from '@prisma/client';
import { McqService } from './mcq.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { RoundsService } from '../rounds/rounds.service';
import type { ScoringService } from '../scoring/scoring.service';

const CORRECT = 'option-correct';
const WRONG = 'option-wrong';

interface Setup {
  seconds?: number | null;
  percent?: number;
  negativeMarking?: number;
  openedSecondsAgo?: number | null;
  challengeInRound?: boolean;
}

function build({
  seconds = 40,
  percent = 50,
  negativeMarking = 0,
  openedSecondsAgo = 10,
  challengeInRound = true,
}: Setup = {}) {
  const round = {
    id: 'round-1',
    competitionId: 'comp-1',
    state: RoundState.LIVE,
    startsAt: new Date(Date.now() - 600_000),
    endsAt: null,
    weight: new Prisma.Decimal(0.4),
    allowedLanguages: [],
    revealMode: RevealMode.IMMEDIATE,
    participationMode: ParticipationMode.INDIVIDUAL,
    negativeMarking: new Prisma.Decimal(negativeMarking),
    attemptLimit: null,
    mcqQuestionSeconds: seconds,
    mcqLateCapPercent: percent,
  };

  const opened =
    openedSecondsAgo === null ? null : { openedAt: new Date(Date.now() - openedSecondsAgo * 1000) };

  const prisma = {
    competitionParticipant: { findUnique: jest.fn().mockResolvedValue({ id: 'cp-1' }) },
    roundChallenge: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn().mockResolvedValue(
        challengeInRound
          ? {
              challenge: {
                id: 'challenge-1',
                points: 10,
                version: 1,
                mcqQuestion: {
                  id: 'question-1',
                  explanation: 'why',
                  options: [
                    { id: CORRECT, isCorrect: true },
                    { id: WRONG, isCorrect: false },
                  ],
                },
              },
            }
          : null,
      ),
    },
    mCQAttempt: {
      count: jest.fn().mockResolvedValue(0),
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'attempt-1', answeredAt: new Date() }),
      findMany: jest.fn().mockResolvedValue([]),
    },
    mCQQuestionOpen: {
      findUnique: jest.fn().mockResolvedValue(opened),
      createMany: jest.fn().mockResolvedValue({ count: 1 }),
    },
    round: { findUnique: jest.fn().mockResolvedValue({ ...round, name: 'Round 2' }) },
  } as unknown as PrismaService;

  const rounds = {
    requireLiveRound: jest.fn().mockResolvedValue(round),
    requireRunningAttempt: jest.fn().mockResolvedValue({ round, attempt: null }),
  } as unknown as RoundsService;

  const scoring = {
    record: jest.fn().mockResolvedValue({}),
    roundMaxPoints: jest.fn().mockResolvedValue(40),
  } as unknown as ScoringService;

  return { service: new McqService(prisma, rounds, scoring), prisma, rounds, scoring };
}

const answer = (service: McqService, optionId = CORRECT) =>
  service.submitAnswer('user-1', { roundId: 'round-1', challengeId: 'challenge-1', optionId });

const recorded = (scoring: ScoringService) =>
  (scoring.record as jest.Mock).mock.calls[0][0] as { rawScore: number; maxRawScore: number };

describe('MCQ per-question timer', () => {
  describe('openQuestion', () => {
    it('records the first open and returns the stored time', async () => {
      const { service, prisma } = build();

      const result = await service.openQuestion('user-1', {
        roundId: 'round-1',
        challengeId: 'challenge-1',
      });

      const call = (prisma.mCQQuestionOpen.createMany as jest.Mock).mock.calls[0][0];
      expect(call.skipDuplicates).toBe(true);
      expect(call.data[0]).toMatchObject({
        userId: 'user-1',
        roundId: 'round-1',
        challengeId: 'challenge-1',
      });
      // The time returned is the stored row's, so a request that lost the
      // insert still reports the first open.
      const stored = await prisma.mCQQuestionOpen.findUnique({} as never);
      expect(result.openedAt).toBe(stored?.openedAt.toISOString());
    });

    it('also returns the server time, so a client can place the open on its own clock', async () => {
      const { service } = build();

      const before = Date.now();
      const result = await service.openQuestion('user-1', {
        roundId: 'round-1',
        challengeId: 'challenge-1',
      });

      const serverNow = Date.parse(result.serverNow);
      expect(serverNow).toBeGreaterThanOrEqual(before);
      expect(serverNow).toBeLessThanOrEqual(Date.now());
    });

    it('writes nothing on an untimed round', async () => {
      const { service, prisma } = build({ seconds: null });

      await service.openQuestion('user-1', { roundId: 'round-1', challengeId: 'challenge-1' });

      expect(prisma.mCQQuestionOpen.createMany).not.toHaveBeenCalled();
    });

    it('refuses a question that is not in this round', async () => {
      const { service } = build({ challengeInRound: false });

      await expect(
        service.openQuestion('user-1', { roundId: 'round-1', challengeId: 'challenge-1' }),
      ).rejects.toBeInstanceOf(NotFoundException);
    });

    it('refuses when the participant has no running attempt', async () => {
      const { service, rounds } = build();
      (rounds.requireRunningAttempt as jest.Mock).mockRejectedValueOnce(new Error('no attempt'));

      await expect(
        service.openQuestion('user-1', { roundId: 'round-1', challengeId: 'challenge-1' }),
      ).rejects.toThrow('no attempt');
    });
  });

  describe('scoring an answer', () => {
    it('keeps full points when answered inside the allowance', async () => {
      const { service, scoring } = build({ openedSecondsAgo: 10 });

      await answer(service);

      expect(recorded(scoring)).toMatchObject({ rawScore: 10, maxRawScore: 10 });
    });

    it('caps a late correct answer at the percent of the points', async () => {
      const { service, scoring } = build({ openedSecondsAgo: 60 });

      await answer(service);

      expect(recorded(scoring)).toMatchObject({ rawScore: 5, maxRawScore: 10 });
    });

    it('treats a question that was never opened as late', async () => {
      const { service, scoring } = build({ openedSecondsAgo: null });

      await answer(service);

      expect(recorded(scoring).rawScore).toBe(5);
    });

    it('does not soften a late wrong answer under negative marking', async () => {
      const { service, scoring } = build({ openedSecondsAgo: 60, negativeMarking: 4 });

      await answer(service, WRONG);

      expect(recorded(scoring).rawScore).toBe(-4);
    });

    it('stores how long it took and whether it was late', async () => {
      const { service, prisma } = build({ openedSecondsAgo: 60 });

      await answer(service);

      const data = (prisma.mCQAttempt.create as jest.Mock).mock.calls[0][0].data;
      expect(data.late).toBe(true);
      expect(data.elapsedMs).toBeGreaterThanOrEqual(60_000);
    });

    it('scores an untimed round exactly as before and never reads the open table', async () => {
      const { service, prisma, scoring } = build({ seconds: null, openedSecondsAgo: 999 });

      await answer(service);

      expect(recorded(scoring)).toMatchObject({ rawScore: 10, maxRawScore: 10 });
      expect(prisma.mCQQuestionOpen.findUnique).not.toHaveBeenCalled();
      const data = (prisma.mCQAttempt.create as jest.Mock).mock.calls[0][0].data;
      expect(data.late).toBe(false);
      expect(data.elapsedMs).toBeUndefined();
    });
  });
});
