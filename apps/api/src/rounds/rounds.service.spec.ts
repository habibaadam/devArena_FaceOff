import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { ChallengeType, Prisma, RoundState } from '@prisma/client';
import { RoundsService } from './rounds.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { SUBMIT_GRACE_MS } from './round-state';
import type { StageActivity } from '../public/stage-activity';

const stageStub = () =>
  ({ scored: jest.fn(), joined: jest.fn(), started: jest.fn(), unpublished: jest.fn() }) as unknown as StageActivity;

/// RoundsService now fans out ROUND_STARTED / ROUND_ENDED on transition. None
/// of the tests below exercise `transition`, so a stub that records calls is
/// enough — and it keeps the one assertion that matters available: that the
/// paths under test never notify anyone.
const makeService = (prisma: PrismaService) =>
  new RoundsService(prisma, {
    notifyCompetition: jest.fn().mockResolvedValue(0),
  } as unknown as NotificationsService, stageStub());

function makePrisma(stored: { id: string; state: RoundState } | null) {
  const round = {
    findUnique: jest.fn().mockResolvedValue(stored),
    delete: jest.fn().mockResolvedValue({}),
  };
  return { prisma: { round } as unknown as PrismaService, round };
}

describe('RoundsService.remove', () => {
  // These two cannot have accepted a submission, so nothing a participant
  // produced is destroyed.
  it.each([RoundState.DRAFT, RoundState.SCHEDULED])('deletes a round in %s', async (state) => {
    const { prisma, round } = makePrisma({ id: 'r1', state });

    await makeService(prisma).remove('r1');

    expect(round.delete).toHaveBeenCalledWith({ where: { id: 'r1' } });
  });

  it('rejects an unknown round', async () => {
    const { prisma, round } = makePrisma(null);

    await expect(makeService(prisma).remove('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(round.delete).not.toHaveBeenCalled();
  });

  // From LIVE onward a round may own submissions, MCQ attempts and score
  // events, all of which cascade. Deleting one would silently take a
  // participant's recorded work and their standing with it.
  it.each([
    RoundState.LIVE,
    RoundState.PAUSED,
    RoundState.COMPLETED,
    RoundState.FINALIZED,
    RoundState.ARCHIVED,
  ])('refuses to delete a round in %s and suggests archiving', async (state) => {
    const { prisma, round } = makePrisma({ id: 'r1', state });
    const service = makeService(prisma);

    await expect(service.remove('r1')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.remove('r1')).rejects.toThrow(/Archive it instead/);
    expect(round.delete).not.toHaveBeenCalled();
  });
});

const dec = (n: number) => new Prisma.Decimal(n);

/// Prisma double with a round, its siblings and its recorded scores.
function makeWeightPrisma(opts: {
  state: RoundState;
  weight: number;
  siblingWeights: number[];
  events?: { id: string; rawScore: number; maxRawScore: number }[];
  /// Points per challenge in the round. The SUM is the denominator.
  challengePoints?: number[];
}) {
  type Captured = { where: { id: string }; data: { roundWeight: unknown; weightedScore: unknown } };
  const updated: Captured[] = [];

  const tx = {
    scoreEvent: {
      findMany: jest.fn().mockResolvedValue(
        (opts.events ?? []).map((e) => ({
          id: e.id,
          rawScore: dec(e.rawScore),
          maxRawScore: dec(e.maxRawScore),
        })),
      ),
      update: jest.fn().mockImplementation((args: Captured) => {
        updated.push(args);
        return Promise.resolve({});
      }),
    },
    round: { update: jest.fn().mockResolvedValue({}) },
  };

  const prisma = {
    round: {
      findUnique: jest.fn().mockResolvedValue({
        id: 'r1',
        competitionId: 'c1',
        state: opts.state,
        weight: dec(opts.weight),
        startsAt: null,
        endsAt: null,
      }),
      findMany: jest.fn().mockResolvedValue(opts.siblingWeights.map((w) => ({ weight: dec(w) }))),
    },
    // The round's challenges, whose points sum to the denominator.
    roundChallenge: {
      findMany: jest
        .fn()
        .mockResolvedValue(
          (opts.challengePoints ?? [20]).map((points) => ({ challenge: { points } })),
        ),
    },
    $transaction: jest.fn().mockImplementation((fn: (t: unknown) => unknown) => fn(tx)),
  } as unknown as PrismaService;

  return { prisma, tx, updated };
}

describe('RoundsService.setWeight', () => {
  // Regression. A round's weight is its share of the whole competition, so the
  // events in it must sum to exactly that weight and never more.
  //
  // The first version of this method reused each row's `maxRawScore` as the
  // denominator. That field is the CHALLENGE's maximum, not the round's, so with
  // two 20-point challenges in one round every event was divided by 20 instead
  // of 40 and scored double. A 0.4-weight round contributed 0.8 to the final
  // standings. The original tests all used a single challenge, where the two
  // numbers coincide — which is precisely why they passed.
  it('divides by the round total, not the challenge total', async () => {
    const { prisma, updated } = makeWeightPrisma({
      state: RoundState.LIVE,
      weight: 0.6,
      siblingWeights: [],
      challengePoints: [20, 20], // round max = 40
      events: [
        { id: 'e1', rawScore: 20, maxRawScore: 20 },
        { id: 'e2', rawScore: 20, maxRawScore: 20 },
      ],
    });

    await makeService(prisma).setWeight('r1', 0.4);

    // 20/40 * 0.4 = 0.2 each...
    expect(Number(updated[0].data.weightedScore)).toBeCloseTo(0.2, 6);
    expect(Number(updated[1].data.weightedScore)).toBeCloseTo(0.2, 6);

    // ...so the round contributes exactly its weight, not twice it.
    const total = updated.reduce((sum, u) => sum + Number(u.data.weightedScore), 0);
    expect(total).toBeCloseTo(0.4, 6);
  });

  it('never lets a round contribute more than its weight, whatever the split', async () => {
    const { prisma, updated } = makeWeightPrisma({
      state: RoundState.LIVE,
      weight: 0.5,
      siblingWeights: [],
      challengePoints: [10, 30, 60], // round max = 100
      events: [
        { id: 'e1', rawScore: 10, maxRawScore: 10 },
        { id: 'e2', rawScore: 30, maxRawScore: 30 },
        { id: 'e3', rawScore: 60, maxRawScore: 60 },
      ],
    });

    await makeService(prisma).setWeight('r1', 0.5);

    const total = updated.reduce((sum, u) => sum + Number(u.data.weightedScore), 0);
    expect(total).toBeCloseTo(0.5, 6);
  });

  it('rewrites every recorded score so the leaderboard stays consistent', async () => {
    // weightedScore = rawScore / maxRawScore * weight
    const { prisma, tx, updated } = makeWeightPrisma({
      state: RoundState.LIVE,
      weight: 0.6,
      siblingWeights: [0.4],
      events: [
        { id: 'e1', rawScore: 10, maxRawScore: 20 },
        { id: 'e2', rawScore: 20, maxRawScore: 20 },
      ],
    });

    await makeService(prisma).setWeight('r1', 0.3);

    expect(updated).toHaveLength(2);
    // 10/20 * 0.3 = 0.15
    expect(Number(updated[0].data.weightedScore)).toBeCloseTo(0.15, 6);
    expect(Number(updated[0].data.roundWeight)).toBeCloseTo(0.3, 6);
    // 20/20 * 0.3 = 0.30
    expect(Number(updated[1].data.weightedScore)).toBeCloseTo(0.3, 6);

    expect(tx.round.update).toHaveBeenCalledWith({
      where: { id: 'r1' },
      data: { weight: expect.anything() },
    });
  });

  // The round row and its score events must never disagree, so both writes go
  // through the same transaction callback.
  it('updates the scores and the round in one transaction', async () => {
    const { prisma } = makeWeightPrisma({
      state: RoundState.LIVE,
      weight: 0.6,
      siblingWeights: [0.4],
      events: [{ id: 'e1', rawScore: 5, maxRawScore: 10 }],
    });

    await makeService(prisma).setWeight('r1', 0.3);

    expect((prisma as unknown as { $transaction: jest.Mock }).$transaction).toHaveBeenCalledTimes(1);
  });

  it('still enforces the 1.0 budget, counting siblings', async () => {
    const { prisma } = makeWeightPrisma({
      state: RoundState.LIVE,
      weight: 0.6,
      siblingWeights: [0.4],
    });

    // 0.4 sibling + 0.7 requested = 1.1
    await expect(makeService(prisma).setWeight('r1', 0.7)).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('names the remaining budget rather than just the rejected total', async () => {
    const { prisma } = makeWeightPrisma({
      state: RoundState.LIVE,
      weight: 0.6,
      siblingWeights: [0.4],
    });

    await expect(makeService(prisma).setWeight('r1', 0.7)).rejects.toThrow(
      /leaving 0\.6000/,
    );
  });

  // Finalizing is what makes a published result trustworthy; reweighting a
  // locked round would change it after the fact.
  it.each([RoundState.FINALIZED, RoundState.ARCHIVED])(
    'refuses to reweight a %s round',
    async (state) => {
      const { prisma, tx } = makeWeightPrisma({ state, weight: 0.4, siblingWeights: [0.6] });

      await expect(makeService(prisma).setWeight('r1', 0.2)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(tx.round.update).not.toHaveBeenCalled();
    },
  );

  it.each([RoundState.DRAFT, RoundState.SCHEDULED, RoundState.LIVE, RoundState.PAUSED, RoundState.COMPLETED])(
    'allows reweighting a %s round',
    async (state) => {
      const { prisma, tx } = makeWeightPrisma({ state, weight: 0.4, siblingWeights: [0.2] });

      await makeService(prisma).setWeight('r1', 0.3);

      expect(tx.round.update).toHaveBeenCalled();
    },
  );
});

/// Round transitions are the only fan-out that reaches every participant at
/// once, and the only one triggered by a human pressing a button mid-event.
describe('RoundsService.transition — participant notifications', () => {
  const round = {
    id: 'r1',
    name: 'Bug Hunt',
    competitionId: 'c1',
    // Widened, so an override can supply any state. Left as the literal it
    // would otherwise infer, every test below could only ever pass SCHEDULED.
    state: RoundState.SCHEDULED as RoundState,
    startsAt: null as Date | null,
    endsAt: null as Date | null,
    durationSeconds: null as number | null,
    pausedAt: null as Date | null,
    accumulatedPauseMs: 0,
  };

  function build(stored: Partial<typeof round> = {}) {
    const notifications = {
      notifyCompetition: jest.fn().mockResolvedValue(2),
    } as unknown as NotificationsService;

    const prisma = {
      round: {
        findUnique: jest.fn().mockResolvedValue({ ...round, ...stored }),
        update: jest.fn().mockResolvedValue({ ...round, ...stored }),
      },
      roundChallenge: { count: jest.fn().mockResolvedValue(3) },
      competition: { findUnique: jest.fn().mockResolvedValue({ name: 'Season 1' }) },
    } as unknown as PrismaService;

    return { service: new RoundsService(prisma, notifications, stageStub()), prisma, notifications };
  }

  it('announces a round that goes live, naming the competition', async () => {
    const { service, notifications } = build();

    await service.transition('r1', RoundState.LIVE);

    expect(notifications.notifyCompetition).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({
        type: 'ROUND_STARTED',
        title: 'Bug Hunt is open',
        linkUrl: '/rounds/r1',
        dedupeKey: 'round:r1:started',
      }),
    );
  });

  it('announces a round that completes, pointing at the standings', async () => {
    const { service, notifications } = build({ state: RoundState.LIVE });

    await service.transition('r1', RoundState.COMPLETED);

    expect(notifications.notifyCompetition).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({
        type: 'ROUND_ENDED',
        linkUrl: '/leaderboard/c1',
        dedupeKey: 'round:r1:ended',
      }),
    );
  });

  // Pausing is not an ending. A fire alarm or a failing projector is why PAUSED
  // exists, and telling fifty people the round is over when it is about to
  // resume would be worse than saying nothing.
  it('says nothing when a round is paused', async () => {
    const { service, notifications } = build({ state: RoundState.LIVE });

    await service.transition('r1', RoundState.PAUSED);

    expect(notifications.notifyCompetition).not.toHaveBeenCalled();
  });

  // Both are bookkeeping that happen after participants were already told the
  // round closed. FINALIZED in particular is reachable twice, because an
  // organizer may unlock to correct a score and finalize again.
  it.each([RoundState.FINALIZED, RoundState.ARCHIVED])(
    'says nothing when a round moves to %s',
    async (to) => {
      const { service, notifications } = build({ state: RoundState.COMPLETED });

      await service.transition('r1', to);

      expect(notifications.notifyCompetition).not.toHaveBeenCalled();
    },
  );

  // The transition is the organizer's instruction; the notification is a side
  // effect of it. If the fan-out could fail the transition, an unrelated
  // database blip would stop a round being started at all.
  it('starts the round even when the fan-out throws', async () => {
    const { service, prisma, notifications } = build();
    (notifications.notifyCompetition as jest.Mock).mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(service.transition('r1', RoundState.LIVE)).resolves.toBeTruthy();
    expect(prisma.round.update).toHaveBeenCalled();

    jest.restoreAllMocks();
  });

  // Same reasoning, one layer earlier: the competition name is read here,
  // outside the notification service's own guard.
  it('starts the round even when the competition lookup throws', async () => {
    const { service, prisma } = build();
    (prisma.competition.findUnique as jest.Mock).mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(service.transition('r1', RoundState.LIVE)).resolves.toBeTruthy();
    expect(prisma.round.update).toHaveBeenCalled();

    jest.restoreAllMocks();
  });

  // Nothing was written, so nobody should be told. The guard that blocks an
  // empty round from starting runs before the update.
  it('does not announce a transition it refused', async () => {
    const { service, notifications, prisma } = build();
    (prisma.roundChallenge.count as jest.Mock).mockResolvedValue(0);

    await expect(service.transition('r1', RoundState.LIVE)).rejects.toThrow(
      /at least one challenge/i,
    );
    expect(notifications.notifyCompetition).not.toHaveBeenCalled();
  });
});

/// The clock. A round that cannot be timed is not much of a competition, and a
/// round that times people WRONGLY is worse than one that does not time them.
describe('RoundsService.transition — the clock', () => {
  const base = {
    id: 'r1',
    name: 'Code Sprint',
    competitionId: 'c1',
    state: RoundState.SCHEDULED as RoundState,
    startsAt: null as Date | null,
    endsAt: null as Date | null,
    durationSeconds: null as number | null,
    pausedAt: null as Date | null,
    accumulatedPauseMs: 0,
  };

  function build(stored: Partial<typeof base> = {}) {
    const row = { ...base, ...stored };
    const prisma = {
      round: {
        findUnique: jest.fn().mockResolvedValue(row),
        // Mimics Prisma: an `undefined` field means "leave it alone", where a
        // plain spread would overwrite the stored value with undefined.
        update: jest.fn().mockImplementation(({ data }) => ({
          ...row,
          ...Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)),
        })),
      },
      roundChallenge: { count: jest.fn().mockResolvedValue(3) },
      competition: { findUnique: jest.fn().mockResolvedValue({ name: 'Season 1' }) },
    } as unknown as PrismaService;

    const service = new RoundsService(
      prisma,
      { notifyCompetition: jest.fn().mockResolvedValue(0) } as unknown as NotificationsService,
      stageStub(),
    );
    return { service, prisma };
  }

  const writtenData = (prisma: PrismaService) =>
    (prisma.round.update as unknown as jest.Mock).mock.calls[0][0].data;

  it('does NOT give the round a deadline of its own when it starts', async () => {
    const { service, prisma } = build({ durationSeconds: 1800 });

    await service.transition('r1', RoundState.LIVE);

    // The 30 minutes belongs to each participant, measured from when THEY
    // press Start. Stamping it on the round here would start everyone's clock
    // the moment the organizer opened the round, so anyone arriving late would
    // silently get less time than the person who happened to be watching.
    expect(writtenData(prisma).endsAt).toBeUndefined();
  });

  it('leaves an untimed round without a deadline', async () => {
    const { service, prisma } = build({ durationSeconds: null });
    await service.transition('r1', RoundState.LIVE);
    expect(writtenData(prisma).endsAt).toBeUndefined();
  });

  it('does not re-derive a deadline that already exists', async () => {
    const fixed = new Date('2026-01-01T12:00:00Z');
    const { service, prisma } = build({ durationSeconds: 600, endsAt: fixed });
    await service.transition('r1', RoundState.LIVE);
    expect(writtenData(prisma).endsAt).toBeUndefined();
  });



});

/// The participant's own clock for one PART of a round — the thing that
/// actually bounds a timed round.
///
/// One clock per round meant 15 questions and a bug hunt shared 30 minutes
/// between them. Each part is timed on its own now, and only one may run at a
/// time, because nobody can work on two parts at once and a second clock would
/// be spending time they are not using.
describe('RoundsService — per-participant, per-part attempts', () => {
  const live = {
    id: 'r1',
    competitionId: 'c1',
    state: RoundState.LIVE as RoundState,
    startsAt: null as Date | null,
    endsAt: null as Date | null,
    durationSeconds: 1800 as number | null,
    // The three that decide a clock. `durationSeconds` governs nothing now.
    mcqDurationSeconds: 1800 as number | null,
    codingDurationSeconds: 2700 as number | null,
    debuggingDurationSeconds: null as number | null,
    weight: new Prisma.Decimal(0),
    allowedLanguages: [],
    revealMode: 'ON_ROUND_END',
    participationMode: 'INDIVIDUAL',
    negativeMarking: new Prisma.Decimal(0),
    attemptLimit: null,
  };

  function build(round: Partial<typeof live> = {}, attempts: unknown[] = []) {
    const row = { ...live, ...round };
    const roundAttempt = {
      // `findMany` is what the start path reads, because the one-at-a-time rule
      // is about every part at once; `findUnique` is the submission path, which
      // only cares about one.
      findMany: jest.fn().mockResolvedValue(attempts),
      findUnique: jest.fn().mockResolvedValue(attempts[0] ?? null),
      create: jest.fn().mockImplementation(({ data }) => ({ id: 'a1', ...data })),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const prisma = {
      round: { findUnique: jest.fn().mockResolvedValue(row) },
      roundAttempt,
      // The round holds challenges of every kind unless a test says otherwise.
      roundChallenge: { count: jest.fn().mockResolvedValue(3) },
    } as unknown as PrismaService;

    const stage = stageStub();
    const service = new RoundsService(
      prisma,
      { notifyCompetition: jest.fn().mockResolvedValue(0) } as unknown as NotificationsService,
      stage,
    );
    return { service, roundAttempt, stage };
  }

  it('announces a new start with its segment and the attempt id', async () => {
    const { service, stage } = build();

    await service.startAttempt('r1', 'u1', ChallengeType.CODING);

    expect(stage.started).toHaveBeenCalledTimes(1);
    expect(stage.started).toHaveBeenCalledWith('c1', 'u1', 'a1', 'r1', ChallengeType.CODING);
  });

  it('announces nothing when handing back a running attempt', async () => {
    const existing = {
      id: 'a1',
      segment: ChallengeType.MCQ,
      endedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    };
    const { service, stage } = build({}, [existing]);

    await service.startAttempt('r1', 'u1', ChallengeType.MCQ);

    expect(stage.started).not.toHaveBeenCalled();
  });

  it('starts the clock at the moment the participant presses Start', async () => {
    const { service, roundAttempt } = build();
    const before = Date.now();

    const created = await service.startAttempt('r1', 'u1', ChallengeType.MCQ);

    // Measured from now, not from when the organizer opened the round.
    expect(created.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 1_800_000);
    expect(created.expiresAt.getTime()).toBeLessThan(before + 1_800_000 + 5_000);
    expect(roundAttempt.create).toHaveBeenCalledTimes(1);
  });

  it('gives each part its own allowance', async () => {
    // The whole point: these two numbers used to be one.
    const { service } = build();
    const before = Date.now();

    const coding = await service.startAttempt('r1', 'u1', ChallengeType.CODING);

    expect(coding.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 2_700_000);
    expect(coding.segment).toBe(ChallengeType.CODING);
  });

  it('hands back the running attempt instead of minting a second one', async () => {
    const existing = {
      id: 'a1',
      segment: ChallengeType.MCQ,
      endedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    };
    const { service, roundAttempt } = build({}, [existing]);

    await expect(service.startAttempt('r1', 'u1', ChallengeType.MCQ)).resolves.toBe(existing);
    // A refresh or a double click must never hand out a fresh deadline, or the
    // time limit means nothing.
    expect(roundAttempt.create).not.toHaveBeenCalled();
  });

  it('refuses a second part while one is still running', async () => {
    const running = {
      id: 'a1',
      segment: ChallengeType.MCQ,
      endedAt: null,
      expiresAt: new Date(Date.now() + 60_000),
    };
    const { service, roundAttempt } = build({}, [running]);

    // Starting the coding part would leave two clocks counting down while the
    // participant can only be working on one of them.
    await expect(service.startAttempt('r1', 'u1', ChallengeType.CODING)).rejects.toThrow(
      /one part of a round is timed at a time/i,
    );
    expect(roundAttempt.create).not.toHaveBeenCalled();
  });

  it('allows the next part once the first has ended', async () => {
    const finished = {
      id: 'a1',
      segment: ChallengeType.MCQ,
      endedAt: new Date(),
      expiresAt: new Date(Date.now() + 60_000),
    };
    const { service, roundAttempt } = build({}, [finished]);

    await service.startAttempt('r1', 'u1', ChallengeType.CODING);
    expect(roundAttempt.create).toHaveBeenCalledTimes(1);
  });

  it('allows the next part once the first has expired', async () => {
    const expired = {
      id: 'a1',
      segment: ChallengeType.MCQ,
      endedAt: null,
      expiresAt: new Date(Date.now() - 1_000),
    };
    const { service, roundAttempt } = build({}, [expired]);

    await service.startAttempt('r1', 'u1', ChallengeType.CODING);
    expect(roundAttempt.create).toHaveBeenCalledTimes(1);
  });

  it("ignores the round's own end time when setting a personal deadline", async () => {
    // Rounds have no scheduled close any more. An organizer stops a round by
    // pressing End, which cuts everyone off at once — so there is nothing for
    // a personal clock to be capped against.
    const { service } = build({ endsAt: new Date(Date.now() + 60_000) });
    const before = Date.now();

    const created = await service.startAttempt('r1', 'u1', ChallengeType.MCQ);

    expect(created.expiresAt.getTime()).toBeGreaterThanOrEqual(before + 1_800_000);
  });

  it('refuses to start an untimed part', async () => {
    // DEBUGGING is null in the fixture, which is a setting rather than an
    // absence: an untimed bug hunt beside a timed coding problem is a round an
    // organizer may want.
    const { service } = build();
    await expect(
      service.startAttempt('r1', 'u1', ChallengeType.DEBUGGING),
    ).rejects.toThrow(/untimed/i);
  });

  it('refuses to start a part the round does not hold', async () => {
    const { service } = build();
    const prisma = (service as unknown as { prisma: { roundChallenge: { count: jest.Mock } } })
      .prisma;
    prisma.roundChallenge.count.mockResolvedValue(0);

    await expect(service.startAttempt('r1', 'u1', ChallengeType.MCQ)).rejects.toThrow(
      /no challenges of that kind/i,
    );
  });

  describe('finishing a part early', () => {
    it('ends it so the next one can start', async () => {
      const { service, roundAttempt } = build();

      await expect(service.finishSegment('r1', 'u1', ChallengeType.MCQ)).resolves.toEqual({
        finished: true,
        segment: ChallengeType.MCQ,
      });
      // Guarded on endedAt: null, so finishing twice cannot move the timestamp.
      expect(roundAttempt.updateMany).toHaveBeenCalledWith(
        expect.objectContaining({
          where: expect.objectContaining({ segment: ChallengeType.MCQ, endedAt: null }),
        }),
      );
    });

    it('refuses someone who never started that part', async () => {
      const { service, roundAttempt } = build();
      (roundAttempt.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
      (roundAttempt.findUnique as jest.Mock).mockResolvedValue(null);

      await expect(service.finishSegment('r1', 'u1', ChallengeType.MCQ)).rejects.toThrow(
        /not started/i,
      );
    });

    it('is a success, not an error, when that part has already finished', async () => {
      // Answering the last question closes the clock by itself, and the page may
      // not have heard yet. Telling them there is no running clock helps nobody.
      const { service, roundAttempt } = build();
      (roundAttempt.updateMany as jest.Mock).mockResolvedValue({ count: 0 });
      (roundAttempt.findUnique as jest.Mock).mockResolvedValue({
        id: 'a1',
        segment: ChallengeType.MCQ,
        endedAt: new Date(),
      });

      await expect(service.finishSegment('r1', 'u1', ChallengeType.MCQ)).resolves.toEqual({
        finished: true,
        segment: ChallengeType.MCQ,
      });
    });
  });

  describe('submitting', () => {
    it('refuses someone who never started that part', async () => {
      const { service } = build({}, []);
      await expect(
        service.requireRunningAttempt('r1', 'u1', ChallengeType.MCQ),
      ).rejects.toThrow(/Start the questions part/i);
    });

    it('allows someone inside their own window', async () => {
      const attempt = {
        id: 'a1',
        segment: ChallengeType.MCQ,
        expiresAt: new Date(Date.now() + 60_000),
      };
      const { service } = build({}, [attempt]);
      await expect(
        service.requireRunningAttempt('r1', 'u1', ChallengeType.MCQ),
      ).resolves.toMatchObject({ attempt });
    });

    it('still takes a submission inside the grace window', async () => {
      const attempt = {
        id: 'a1',
        segment: ChallengeType.MCQ,
        expiresAt: new Date(Date.now() - (SUBMIT_GRACE_MS - 2_000)),
      };
      const { service } = build({}, [attempt]);
      await expect(
        service.requireRunningAttempt('r1', 'u1', ChallengeType.MCQ),
      ).resolves.toMatchObject({ attempt });
    });

    it('refuses once their own time has run out', async () => {
      const attempt = {
        id: 'a1',
        segment: ChallengeType.MCQ,
        expiresAt: new Date(Date.now() - (SUBMIT_GRACE_MS + 2_000)),
      };
      const { service } = build({}, [attempt]);
      await expect(
        service.requireRunningAttempt('r1', 'u1', ChallengeType.MCQ),
      ).rejects.toThrow(/time for the questions part .* run out/i);
    });

    it('needs no attempt at all for an untimed part', async () => {
      // And judged per part: this round's questions ARE timed, so an untimed
      // bug hunt in the same round still waves the submission through.
      const { service } = build({}, []);
      await expect(
        service.requireRunningAttempt('r1', 'u1', ChallengeType.DEBUGGING),
      ).resolves.toMatchObject({ attempt: null });
    });
  });
});

/// Regression: an organizer could not create a third round.
///
/// `orderIndex` is unique per competition and there is no way to change it once
/// a round exists — it is absent from UpdateRoundDto and no endpoint reorders
/// rounds. `create` passed the client's value through verbatim, and the admin
/// form sends a literal 0 every time it mounts, so the third round of every
/// competition hit `rounds_competitionId_orderIndex_key`. The filter renders
/// that P2002 as "A record with those values already exists" without naming the
/// field, so the organizer blamed the weights they had been editing.
describe('RoundsService.create order placement', () => {
  function build(siblings: { orderIndex: number; weight: number }[]) {
    const round = {
      findMany: jest
        .fn()
        .mockResolvedValue(
          siblings.map((s) => ({ orderIndex: s.orderIndex, weight: dec(s.weight) })),
        ),
      create: jest.fn().mockImplementation((args: { data: unknown }) => Promise.resolve(args.data)),
    };
    const prisma = {
      competition: { findUnique: jest.fn().mockResolvedValue({ id: 'c1' }) },
      round,
    } as unknown as PrismaService;

    return { service: makeService(prisma), round };
  }

  const dto = (over: Record<string, unknown> = {}) =>
    ({
      name: 'Debugging',
      weight: 0.3,
      orderIndex: 0,
      ...over,
    }) as never;

  // The organizer's exact sequence: two rounds at 0 and 1, reweighted to leave
  // room, then a third created with the form's default order of 0.
  it('appends instead of colliding when the requested index is taken', async () => {
    const { service, round } = build([
      { orderIndex: 0, weight: 0.2 },
      { orderIndex: 1, weight: 0.5 },
    ]);

    await service.create('c1', dto());

    expect(round.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ orderIndex: 2 }) }),
    );
  });

  // From the MAX, never a count. With a round deleted out of the middle the
  // indexes are 0 and 2, where a count would return 2 and collide again.
  it('derives from the highest index, not the number of rounds', async () => {
    const { service, round } = build([
      { orderIndex: 0, weight: 0.2 },
      { orderIndex: 2, weight: 0.5 },
    ]);

    await service.create('c1', dto());

    expect(round.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ orderIndex: 3 }) }),
    );
  });

  it('honours a requested index that is still free', async () => {
    const { service, round } = build([{ orderIndex: 0, weight: 0.2 }]);

    await service.create('c1', dto({ orderIndex: 4 }));

    expect(round.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ orderIndex: 4 }) }),
    );
  });

  it('appends when no index is requested at all', async () => {
    const { service, round } = build([
      { orderIndex: 0, weight: 0.2 },
      { orderIndex: 1, weight: 0.5 },
    ]);

    await service.create('c1', dto({ orderIndex: undefined }));

    expect(round.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ orderIndex: 2 }) }),
    );
  });

  it('starts the first round of a competition at zero', async () => {
    const { service, round } = build([]);

    await service.create('c1', dto({ orderIndex: undefined }));

    expect(round.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ orderIndex: 0 }) }),
    );
  });

  // The weight budget still gates creation, and still runs before placement.
  it('rejects a round that would push the weights past 1.0', async () => {
    const { service, round } = build([
      { orderIndex: 0, weight: 0.5 },
      { orderIndex: 1, weight: 0.5 },
    ]);

    await expect(service.create('c1', dto({ weight: 0.3 }))).rejects.toBeInstanceOf(
      BadRequestException,
    );
    expect(round.create).not.toHaveBeenCalled();
  });
});

describe('RoundsService.create per-question clock', () => {
  function build() {
    const round = {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation((args: { data: unknown }) => Promise.resolve(args.data)),
    };
    const prisma = {
      competition: { findUnique: jest.fn().mockResolvedValue({ id: 'c1' }) },
      round,
    } as unknown as PrismaService;
    return { service: makeService(prisma), round };
  }

  const dto = (over: Record<string, unknown> = {}) =>
    ({ name: 'Round 2', weight: 0.3, orderIndex: 0, ...over }) as never;

  it('stores the seconds per question and the late cap', async () => {
    const { service, round } = build();

    await service.create('c1', dto({ mcqQuestionSeconds: 40, mcqLateCapPercent: 50 }));

    expect(round.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ mcqQuestionSeconds: 40, mcqLateCapPercent: 50 }),
      }),
    );
  });

  it('leaves a round with no per-question clock untimed', async () => {
    const { service, round } = build();

    await service.create('c1', dto());

    expect(round.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ mcqQuestionSeconds: null }) }),
    );
  });
});

describe('RoundsService.create integrity settings', () => {
  function build() {
    const round = {
      findMany: jest.fn().mockResolvedValue([]),
      create: jest.fn().mockImplementation((args: { data: unknown }) => Promise.resolve(args.data)),
    };
    const prisma = {
      competition: { findUnique: jest.fn().mockResolvedValue({ id: 'c1' }) },
      round,
    } as unknown as PrismaService;
    return { service: makeService(prisma), round };
  }

  const dto = (over: Record<string, unknown> = {}) =>
    ({ name: 'Round 2', weight: 0.3, orderIndex: 0, ...over }) as never;

  it('stores the penalty percent and the free warnings', async () => {
    const { service, round } = build();

    await service.create('c1', dto({ integrityPenaltyPercent: 2, integrityFreeWarnings: 1 }));

    expect(round.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ integrityPenaltyPercent: 2, integrityFreeWarnings: 1 }),
      }),
    );
  });

  it('leaves leaving-the-round checks off unless asked', async () => {
    const { service, round } = build();

    await service.create('c1', dto());

    expect(round.create).toHaveBeenCalledWith(
      expect.objectContaining({ data: expect.objectContaining({ integrityPenaltyPercent: null }) }),
    );
  });
});
