import { ChallengeType, Prisma, RoundState } from '@prisma/client';
import { RoundsService } from './rounds.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { StageActivity } from '../public/stage-activity';
import { durationForSegment } from './challenge-counts';

const stageStub = () =>
  ({ scored: jest.fn(), joined: jest.fn(), started: jest.fn(), unpublished: jest.fn() }) as unknown as StageActivity;

/// `challengeIdsForParticipant` is what the round hub lists and what each
/// workspace pages through, so the two have to agree about order. They agree
/// only because the shuffle happens before the type filter — filter first and
/// the permutation comes from a different-sized array, so the hub's second
/// coding problem stops being the coding workspace's second.
///
/// Nothing enforced that before: there was no manifest spec, and the bug would
/// show up as a deep link opening the wrong problem under a clock.

const ROUND = {
  id: 'r1',
  competitionId: 'c1',
  state: RoundState.LIVE as RoundState,
  startsAt: new Date(Date.now() - 60_000),
  endsAt: null as Date | null,
  durationSeconds: null as number | null,
  weight: new Prisma.Decimal(0.5),
  allowedLanguages: [],
  revealMode: 'ON_ROUND_END',
  participationMode: 'INDIVIDUAL',
  negativeMarking: new Prisma.Decimal(0),
  attemptLimit: null,
};

/// Eight challenges, interleaved so a filter cannot accidentally preserve
/// order: three questions, three coding problems, two bug hunts.
const LINKS = [
  { id: 'q1', type: ChallengeType.MCQ, title: 'Q one', points: 10 },
  { id: 'c1', type: ChallengeType.CODING, title: 'C one', points: 20 },
  { id: 'q2', type: ChallengeType.MCQ, title: 'Q two', points: 10 },
  { id: 'd1', type: ChallengeType.DEBUGGING, title: 'D one', points: 30 },
  { id: 'c2', type: ChallengeType.CODING, title: 'C two', points: 20 },
  { id: 'q3', type: ChallengeType.MCQ, title: 'Q three', points: 10 },
  { id: 'd2', type: ChallengeType.DEBUGGING, title: 'D two', points: 30 },
  { id: 'c3', type: ChallengeType.CODING, title: 'C three', points: 20 },
].map((challenge) => ({ challenge }));

function build() {
  const prisma = {
    round: { findUnique: jest.fn().mockResolvedValue(ROUND) },
    competitionParticipant: {
      findUnique: jest.fn().mockResolvedValue({ id: 'enrolment-1' }),
    },
    roundChallenge: { findMany: jest.fn().mockResolvedValue(LINKS) },
  } as unknown as PrismaService;

  return new RoundsService(prisma, {
    notifyCompetition: jest.fn().mockResolvedValue(0),
  } as unknown as NotificationsService, stageStub());
}

describe('RoundsService.challengeIdsForParticipant', () => {
  it('returns every challenge in the round when no type is given', async () => {
    const { challenges, challengeIds } = await build().challengeIdsForParticipant('r1', 'u1');

    expect(challenges).toHaveLength(8);
    expect(challengeIds).toHaveLength(8);
    // The hub renders title and points without a second fetch.
    expect(challenges[0]).toEqual(
      expect.objectContaining({
        id: expect.any(String),
        type: expect.any(String),
        title: expect.any(String),
        points: expect.any(Number),
      }),
    );
  });

  it('narrows to one kind when asked', async () => {
    const { challenges } = await build().challengeIdsForParticipant(
      'r1',
      'u1',
      ChallengeType.CODING,
    );

    expect(challenges).toHaveLength(3);
    expect(challenges.every((c) => c.type === ChallengeType.CODING)).toBe(true);
  });

  it.each([ChallengeType.MCQ, ChallengeType.CODING, ChallengeType.DEBUGGING])(
    'keeps %s in the same relative order as the unfiltered round',
    async (type) => {
      const service = build();
      const whole = await service.challengeIdsForParticipant('r1', 'u1');
      const filtered = await service.challengeIdsForParticipant('r1', 'u1', type);

      // The ordering contract, stated as the thing the hub depends on: taking
      // one kind out of the full manifest gives exactly the filtered manifest.
      expect(filtered.challengeIds).toEqual(
        whole.challenges.filter((c) => c.type === type).map((c) => c.id),
      );
    },
  );

  it('shuffles per participant, so two people share no numbering', async () => {
    const service = build();
    const mine = await service.challengeIdsForParticipant('r1', 'u1');
    const theirs = await service.challengeIdsForParticipant('r1', 'u2');

    expect(mine.challengeIds).not.toEqual(theirs.challengeIds);
    expect([...mine.challengeIds].sort()).toEqual([...theirs.challengeIds].sort());
  });

  it('is stable for one participant, so a refresh does not reshuffle', async () => {
    const service = build();
    const first = await service.challengeIdsForParticipant('r1', 'u1');
    const again = await service.challengeIdsForParticipant('r1', 'u1');

    expect(first.challengeIds).toEqual(again.challengeIds);
  });
});

/// The report this exists for: a round holding 15 questions, a coding problem
/// and a bug hunt showed one 30-minute clock covering all three.
///
/// `Round.durationSeconds` plus one RoundAttempt per (round, user) made that
/// inevitable — there was exactly one clock per round by construction. These
/// pin the three properties that replaced it.
describe('durationForSegment — a clock per part', () => {
  const round = {
    mcqDurationSeconds: 1800,
    codingDurationSeconds: 2700,
    debuggingDurationSeconds: null,
  };

  it('gives each part its own allowance', () => {
    // 30 minutes for the questions and 45 for the coding, not 30 shared.
    expect(durationForSegment(round, ChallengeType.MCQ)).toBe(1800);
    expect(durationForSegment(round, ChallengeType.CODING)).toBe(2700);
  });

  it('treats a missing allowance as untimed rather than inherited', () => {
    // The clarification that shaped this: an organizer may want untimed
    // questions beside a timed coding problem, because difficulty does not have
    // to match across kinds. A fallback would need null to mean both "inherit"
    // and "no clock".
    expect(durationForSegment(round, ChallengeType.DEBUGGING)).toBeNull();
  });

  it('never falls back to the round-level duration', () => {
    // `durationSeconds` is kept as the record of what was set and governs
    // nothing. If it leaked back in, an untimed part would silently gain a
    // clock.
    const withRoundLevel = { ...round, durationSeconds: 600 } as typeof round;
    expect(durationForSegment(withRoundLevel, ChallengeType.DEBUGGING)).toBeNull();
  });
});
