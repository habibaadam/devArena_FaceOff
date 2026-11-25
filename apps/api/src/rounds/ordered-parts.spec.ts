import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { ChallengeType, Prisma, RoundState } from '@prisma/client';
import { RoundsService } from './rounds.service';
import { assertPartOpen } from './ordered-parts';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { StageActivity } from '../public/stage-activity';

const { MCQ, CODING, DEBUGGING } = ChallengeType;

describe('assertPartOpen', () => {
  it('lets every part through when the round does not open parts one at a time', () => {
    // Rounds 1 and 2 are exactly this: the flag is off, nothing is gated.
    const round = { partsOrdered: false, openSegments: [] };
    for (const kind of [MCQ, CODING, DEBUGGING]) {
      expect(() => assertPartOpen(round, kind)).not.toThrow();
    }
  });

  it('lets the open part through and refuses the others', () => {
    const round = { partsOrdered: true, openSegments: [CODING] };

    expect(() => assertPartOpen(round, CODING)).not.toThrow();
    expect(() => assertPartOpen(round, MCQ)).toThrow(ForbiddenException);
    expect(() => assertPartOpen(round, DEBUGGING)).toThrow(/not open yet/i);
  });

  it('lets every open part through when several are open at once', () => {
    const round = { partsOrdered: true, openSegments: [MCQ, CODING] };

    expect(() => assertPartOpen(round, MCQ)).not.toThrow();
    expect(() => assertPartOpen(round, CODING)).not.toThrow();
    expect(() => assertPartOpen(round, DEBUGGING)).toThrow(/not open yet/i);
  });

  it('refuses everything while no part has been opened', () => {
    const round = { partsOrdered: true, openSegments: [] };
    expect(() => assertPartOpen(round, MCQ)).toThrow(/not open yet/i);
  });
});

describe('RoundsService — ordered parts', () => {
  const base = {
    id: 'r1',
    competitionId: 'c1',
    state: RoundState.LIVE as RoundState,
    startsAt: null as Date | null,
    endsAt: null as Date | null,
    durationSeconds: null as number | null,
    mcqDurationSeconds: 1800 as number | null,
    // Coding is untimed on purpose: untimed parts have no attempt row, so they
    // are the ones a gate placed after the "no clock" shortcut would miss.
    codingDurationSeconds: null as number | null,
    debuggingDurationSeconds: 1800 as number | null,
    weight: new Prisma.Decimal(0),
    allowedLanguages: [],
    revealMode: 'ON_ROUND_END',
    participationMode: 'INDIVIDUAL',
    negativeMarking: new Prisma.Decimal(0),
    attemptLimit: null,
    partsOrdered: true,
    openSegments: [MCQ] as ChallengeType[],
  };

  function build(round: Partial<typeof base> = {}, heldKinds: ChallengeType[] = [MCQ, CODING, DEBUGGING]) {
    const row = { ...base, ...round };
    const prisma = {
      round: {
        findUnique: jest.fn().mockResolvedValue(row),
        update: jest.fn().mockImplementation(({ data }) => ({ ...row, ...data })),
      },
      roundAttempt: {
        findMany: jest.fn().mockResolvedValue([]),
        findUnique: jest.fn().mockResolvedValue(null),
        create: jest.fn().mockImplementation(({ data }) => ({ id: 'a1', ...data })),
      },
      roundChallenge: {
        count: jest
          .fn()
          .mockImplementation(({ where }) =>
            Promise.resolve(heldKinds.includes(where.challenge.type) ? 3 : 0),
          ),
        findMany: jest
          .fn()
          .mockResolvedValue(heldKinds.map((type) => ({ challenge: { type } }))),
      },
    } as unknown as PrismaService;

    const service = new RoundsService(
      prisma,
      { notifyCompetition: jest.fn().mockResolvedValue(0) } as unknown as NotificationsService,
      { started: jest.fn() } as unknown as StageActivity,
    );
    return { service, prisma };
  }

  describe('starting a part', () => {
    it('refuses a part that is not open, and writes nothing', async () => {
      const { service, prisma } = build();

      await expect(service.startAttempt('r1', 'u1', DEBUGGING)).rejects.toThrow(/not open yet/i);
      expect(prisma.roundAttempt.create).not.toHaveBeenCalled();
    });

    it('starts the open part', async () => {
      const { service, prisma } = build();

      await service.startAttempt('r1', 'u1', MCQ);
      expect(prisma.roundAttempt.create).toHaveBeenCalledTimes(1);
    });

    it('refuses a part that was started earlier once it is closed again', async () => {
      // The idempotent "hand back the running attempt" return must not become a
      // way around the gate.
      const { service, prisma } = build({ openSegments: [CODING] });
      (prisma.roundAttempt.findMany as jest.Mock).mockResolvedValue([
        { id: 'a0', segment: MCQ, endedAt: null, expiresAt: new Date(Date.now() + 60_000) },
      ]);

      await expect(service.startAttempt('r1', 'u1', MCQ)).rejects.toThrow(/not open yet/i);
    });

    it('is unchanged for a round that does not open parts one at a time', async () => {
      const { service, prisma } = build({ partsOrdered: false, openSegments: [] });

      await service.startAttempt('r1', 'u1', DEBUGGING);
      expect(prisma.roundAttempt.create).toHaveBeenCalledTimes(1);
    });
  });

  describe('submitting to a part', () => {
    it('refuses an untimed part that is not open', async () => {
      // Coding is untimed here, so there is no attempt row to be missing. Without
      // the gate this would sail through.
      const { service } = build({ openSegments: [MCQ] });

      await expect(service.requireRunningAttempt('r1', 'u1', CODING)).rejects.toThrow(
        /not open yet/i,
      );
    });

    it('lets an untimed part through once it is open', async () => {
      const { service } = build({ openSegments: [CODING] });

      await expect(service.requireRunningAttempt('r1', 'u1', CODING)).resolves.toMatchObject({
        attempt: null,
      });
    });

    it('is unchanged for a round that does not open parts one at a time', async () => {
      const { service } = build({ partsOrdered: false, openSegments: [] });

      await expect(service.requireRunningAttempt('r1', 'u1', CODING)).resolves.toBeDefined();
    });
  });

  describe('reading a closed part', () => {
    it('does not list the challenges of a part that is not open', async () => {
      const { service } = build({ openSegments: [MCQ] });
      // `enrolled` check runs first, so give it a participant.
      (service as unknown as { prisma: { competitionParticipant: unknown } }).prisma.competitionParticipant = {
        findUnique: jest.fn().mockResolvedValue({ id: 'p1' }),
      };

      await expect(service.challengeIdsForParticipant('r1', 'u1', CODING)).rejects.toThrow(
        /not open yet/i,
      );
    });
  });

  describe('openPart', () => {
    it('opens the named part and leaves the others as they were', async () => {
      // Opening coding must not close the questions. That is the organizer's call.
      const { service, prisma } = build({ openSegments: [MCQ] });

      const updated = await service.openPart('r1', CODING);

      expect(prisma.round.update).toHaveBeenCalledWith(
        expect.objectContaining({
          where: { id: 'r1' },
          data: { openSegments: [MCQ, CODING] },
        }),
      );
      expect(updated.openSegments).toEqual([MCQ, CODING]);
    });

    it('keeps the running order whichever order parts are opened in', async () => {
      const { service } = build({ openSegments: [DEBUGGING] });
      const updated = await service.openPart('r1', MCQ);
      expect(updated.openSegments).toEqual([MCQ, DEBUGGING]);
    });

    it('opening a part that is already open changes nothing', async () => {
      const { service } = build({ openSegments: [MCQ, CODING] });
      const updated = await service.openPart('r1', CODING);
      expect(updated.openSegments).toEqual([MCQ, CODING]);
    });

    it('works on a paused round', async () => {
      const { service } = build({ state: RoundState.PAUSED });
      await expect(service.openPart('r1', CODING)).resolves.toBeDefined();
    });

    it('refuses a round that is not live or paused', async () => {
      const { service, prisma } = build({ state: RoundState.DRAFT });

      await expect(service.openPart('r1', MCQ)).rejects.toThrow(BadRequestException);
      expect(prisma.round.update).not.toHaveBeenCalled();
    });

    it('refuses a part the round does not hold', async () => {
      const { service, prisma } = build({}, [MCQ, CODING]);

      await expect(service.openPart('r1', DEBUGGING)).rejects.toThrow(/holds no/i);
      expect(prisma.round.update).not.toHaveBeenCalled();
    });

    it('refuses a round that does not open parts one at a time', async () => {
      const { service } = build({ partsOrdered: false, openSegments: [] });

      await expect(service.openPart('r1', CODING)).rejects.toThrow(/one at a time/i);
    });

    it('does not end a clock that is already running', async () => {
      const { service, prisma } = build();

      await service.openPart('r1', CODING);

      // Opening only moves the pointer. A participant still mid-way through the
      // previous part keeps their time.
      expect((prisma as unknown as { roundAttempt: Record<string, unknown> }).roundAttempt).not.toHaveProperty(
        'updateMany',
      );
    });
  });

  describe('closePart', () => {
    it('closes only the named part', async () => {
      const { service, prisma } = build({ openSegments: [MCQ, CODING] });

      const updated = await service.closePart('r1', MCQ);

      expect(prisma.round.update).toHaveBeenCalledWith(
        expect.objectContaining({ where: { id: 'r1' }, data: { openSegments: [CODING] } }),
      );
      expect(updated.openSegments).toEqual([CODING]);
    });

    it('can close the last open part, leaving nothing open', async () => {
      const { service } = build({ openSegments: [CODING] });
      const updated = await service.closePart('r1', CODING);
      expect(updated.openSegments).toEqual([]);
    });

    it('closing a part that is not open changes nothing', async () => {
      const { service } = build({ openSegments: [MCQ] });
      const updated = await service.closePart('r1', CODING);
      expect(updated.openSegments).toEqual([MCQ]);
    });

    it('works on a paused round', async () => {
      const { service } = build({ state: RoundState.PAUSED, openSegments: [MCQ] });
      await expect(service.closePart('r1', MCQ)).resolves.toBeDefined();
    });

    it('refuses a round that is not live or paused', async () => {
      const { service, prisma } = build({ state: RoundState.COMPLETED });

      await expect(service.closePart('r1', MCQ)).rejects.toThrow(BadRequestException);
      expect(prisma.round.update).not.toHaveBeenCalled();
    });

    it('refuses a round that does not open parts one at a time', async () => {
      const { service } = build({ partsOrdered: false, openSegments: [] });
      await expect(service.closePart('r1', CODING)).rejects.toThrow(/one at a time/i);
    });

    it('refuses a part the round does not hold', async () => {
      const { service, prisma } = build({}, [MCQ, CODING]);

      await expect(service.closePart('r1', DEBUGGING)).rejects.toThrow(/holds no/i);
      expect(prisma.round.update).not.toHaveBeenCalled();
    });

    it('does not end a clock that is already running', async () => {
      const { service, prisma } = build({ openSegments: [MCQ] });

      await service.closePart('r1', MCQ);

      // A closed part refuses new work, but a participant's clock is left alone.
      expect((prisma as unknown as { roundAttempt: Record<string, unknown> }).roundAttempt).not.toHaveProperty(
        'updateMany',
      );
    });

    it('then refuses a start on the part it closed', async () => {
      const { service, prisma } = build({ openSegments: [MCQ, CODING] });
      // What the database would hold after the close.
      (prisma.round.findUnique as jest.Mock).mockResolvedValue({ ...base, openSegments: [CODING] });

      await expect(service.startAttempt('r1', 'u1', MCQ)).rejects.toThrow(/not open yet/i);
    });
  });
});

describe('RoundsService — ordered parts on start and preview', () => {
  const draft = {
    id: 'r1',
    competitionId: 'c1',
    competition: { id: 'c1' },
    state: RoundState.SCHEDULED as RoundState,
    startsAt: null as Date | null,
    endsAt: null as Date | null,
    name: 'Finale',
    durationSeconds: null,
    mcqDurationSeconds: null,
    codingDurationSeconds: 1800,
    debuggingDurationSeconds: 1800,
    partsOrdered: true,
    openSegments: [] as ChallengeType[],
  };

  function build(round: Partial<typeof draft>, heldKinds: ChallengeType[]) {
    const row = { ...draft, ...round };
    const prisma = {
      round: {
        findUnique: jest.fn().mockResolvedValue(row),
        update: jest.fn().mockImplementation(({ data }) => ({ ...row, ...data })),
      },
      roundAttempt: { findMany: jest.fn().mockResolvedValue([]) },
      roundChallenge: {
        count: jest.fn().mockResolvedValue(heldKinds.length),
        findMany: jest.fn().mockResolvedValue(heldKinds.map((type) => ({ challenge: { type } }))),
      },
      competitionParticipant: { findMany: jest.fn().mockResolvedValue([]) },
    } as unknown as PrismaService;
    const service = new RoundsService(
      prisma,
      { notifyCompetition: jest.fn().mockResolvedValue(0) } as unknown as NotificationsService,
      { started: jest.fn() } as unknown as StageActivity,
    );
    return { service, prisma };
  }

  it('opens the first part the round holds when an ordered round goes live', async () => {
    // Held out of order on purpose: the running order is MCQ, coding, debugging.
    const { service, prisma } = build({}, [ChallengeType.DEBUGGING, ChallengeType.CODING]);

    await service.transition('r1', RoundState.LIVE);

    expect(prisma.round.update).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ openSegments: [ChallengeType.CODING] }),
      }),
    );
  });

  it('leaves the open part alone when a paused ordered round resumes', async () => {
    const { service, prisma } = build(
      { state: RoundState.PAUSED, openSegments: [ChallengeType.DEBUGGING] },
      [ChallengeType.CODING, ChallengeType.DEBUGGING],
    );

    await service.transition('r1', RoundState.LIVE);

    const data = (prisma.round.update as jest.Mock).mock.calls[0][0].data;
    expect(data.openSegments).toBeUndefined();
  });

  it('does not reopen the first part when a paused round resumes with everything closed', async () => {
    // The organizer closed every part on purpose. Resuming must not undo that.
    const { service, prisma } = build(
      { state: RoundState.PAUSED, openSegments: [] },
      [ChallengeType.MCQ, ChallengeType.CODING],
    );

    await service.transition('r1', RoundState.LIVE);

    const data = (prisma.round.update as jest.Mock).mock.calls[0][0].data;
    expect(data.openSegments).toBeUndefined();
  });

  it('does not touch the open part on a round that is not ordered', async () => {
    const { service, prisma } = build({ partsOrdered: false }, [ChallengeType.MCQ]);

    await service.transition('r1', RoundState.LIVE);

    const data = (prisma.round.update as jest.Mock).mock.calls[0][0].data;
    expect(data.openSegments).toBeUndefined();
  });

  it('tells the participant which part is open', async () => {
    const { service } = build(
      { state: RoundState.LIVE, openSegments: [ChallengeType.CODING] },
      [ChallengeType.CODING],
    );

    const preview = await service.attemptPreview('r1', 'u1');

    expect(preview.partsOrdered).toBe(true);
    expect(preview.openSegments).toEqual([ChallengeType.CODING]);
  });
});
