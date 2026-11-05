import { ChallengeType, Prisma, ParticipationMode, RevealMode, RoundState } from '@prisma/client';
import { McqService } from './mcq.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { RoundsService } from '../rounds/rounds.service';
import type { ScoringService } from '../scoring/scoring.service';

/// Answering the last question ends the participant's round, and therefore
/// their clock. Nothing else stops it: there is no scheduler, and the attempt
/// would otherwise sit open until it expired — which kept the countdown running
/// in front of somebody who had finished, and left them counted as "still
/// working" on the audience display.
function build({
  answeredSoFar,
  totalQuestions,
  updateMany = jest.fn().mockResolvedValue({ count: 1 }),
}: {
  answeredSoFar: number;
  totalQuestions: number;
  updateMany?: jest.Mock;
}) {
  const round = {
    id: 'round-1',
    competitionId: 'comp-1',
    state: RoundState.LIVE,
    startsAt: new Date(Date.now() - 60_000),
    endsAt: null,
    durationSeconds: 600,
    weight: new Prisma.Decimal(0.4),
    allowedLanguages: [],
    revealMode: RevealMode.IMMEDIATE,
    participationMode: ParticipationMode.INDIVIDUAL,
    negativeMarking: new Prisma.Decimal(0),
    attemptLimit: null,
  };

  // The answer being recorded is included in the count, the way the real query
  // sees it: the row is written before the check runs.
  const mcqCount = jest.fn().mockResolvedValue(answeredSoFar);
  const linkCount = jest.fn().mockResolvedValue(totalQuestions);

  const prisma = {
    competitionParticipant: { findUnique: jest.fn().mockResolvedValue({ id: 'cp-1' }) },
    roundChallenge: {
      findUnique: jest.fn().mockResolvedValue({
        challenge: {
          id: 'challenge-1',
          points: 10,
          version: 1,
          mcqQuestion: {
            id: 'question-1',
            explanation: null,
            options: [
              { id: 'right', isCorrect: true },
              { id: 'wrong', isCorrect: false },
            ],
          },
        },
      }),
      count: linkCount,
    },
    mCQAttempt: {
      findUnique: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'a-1', answeredAt: new Date() }),
      findMany: jest.fn().mockResolvedValue([]),
      count: mcqCount,
    },
    roundAttempt: { updateMany },
    round: { findUnique: jest.fn().mockResolvedValue({ ...round, name: 'Round 1' }) },
  } as unknown as PrismaService;

  const rounds = {
    requireLiveRound: jest.fn().mockResolvedValue(round),
    requireRunningAttempt: jest.fn().mockResolvedValue({
      round,
      attempt: { id: 'ra-1', expiresAt: new Date(Date.now() + 300_000) },
    }),
  } as unknown as RoundsService;

  const scoring = {
    record: jest.fn().mockResolvedValue({}),
    roundMaxPoints: jest.fn().mockResolvedValue(40),
  } as unknown as ScoringService;

  const service = new McqService(prisma, rounds, scoring);

  const answer = () =>
    service.submitAnswer('user-1', { roundId: 'round-1', challengeId: 'challenge-1', optionId: 'right' });

  return { answer, updateMany };
}

describe('McqService — stopping the clock', () => {
  it('ends the attempt when the last question is answered', async () => {
    const { answer, updateMany } = build({ answeredSoFar: 6, totalQuestions: 6 });

    await answer();

    expect(updateMany).toHaveBeenCalledWith({
      // Guarded on `endedAt: null` so two answers landing together cannot both
      // stamp the clock, and so a re-run never moves an already-recorded finish.
      //
      // Scoped to the MCQ part. A round's parts are timed separately, so
      // answering the last question must stop the question clock and leave a
      // coding clock running beside it alone.
      where: {
        roundId: 'round-1',
        userId: 'user-1',
        segment: ChallengeType.MCQ,
        endedAt: null,
      },
      data: { endedAt: expect.any(Date) },
    });
  });

  it('leaves the clock running while questions remain', async () => {
    const { answer, updateMany } = build({ answeredSoFar: 5, totalQuestions: 6 });

    await answer();

    expect(updateMany).not.toHaveBeenCalled();
  });

  // A round with nothing in it must not read as "finished".
  it('does nothing for a round with no questions', async () => {
    const { answer, updateMany } = build({ answeredSoFar: 0, totalQuestions: 0 });

    await answer();

    expect(updateMany).not.toHaveBeenCalled();
  });

  // The answer is recorded and scored before this runs. Failing the request
  // here would tell a participant their answer was not saved when it was.
  it('still records the answer when the clock cannot be stopped', async () => {
    const { answer } = build({
      answeredSoFar: 6,
      totalQuestions: 6,
      updateMany: jest.fn().mockRejectedValue(new Error('connection lost')),
    });

    await expect(answer()).resolves.toEqual(expect.objectContaining({ recorded: true }));
  });
});
