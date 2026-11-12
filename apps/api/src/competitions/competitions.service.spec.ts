import { ConflictException, NotFoundException } from '@nestjs/common';
import { CompetitionState } from '@prisma/client';
import { CompetitionsService } from './competitions.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import type { TeamsService } from '../teams/teams.service';
import type { StageActivity } from '../public/stage-activity';

const stageStub = () =>
  ({ scored: jest.fn(), joined: jest.fn(), started: jest.fn(), unpublished: jest.fn() }) as unknown as StageActivity;

/// CompetitionsService announces to the whole platform when a competition opens
/// for registration. None of the delete tests touch that path, so a stub is
/// enough — and it keeps the useful assertion available: that they never
/// notify anyone.
const makeTeams = () =>
  ({ ensureSoloTeams: jest.fn().mockResolvedValue({ created: 0 }) }) as unknown as TeamsService;

const makeService = (prisma: PrismaService) =>
  new CompetitionsService(
    prisma,
    { notifyAllUsers: jest.fn().mockResolvedValue(0) } as unknown as NotificationsService,
    makeTeams(),
    stageStub(),
  );

/// `remove()` asks the data as well as the state, so the mock has to answer for
/// both. Zero and zero is "a draft that never ran", which is the only shape
/// deletion is for.
function makePrisma(
  stored: { id: string; state: CompetitionState } | null,
  evidence: { scoreEvents?: number; startedRounds?: number } = {},
) {
  const competition = {
    findUnique: jest.fn().mockResolvedValue(stored),
    delete: jest.fn().mockResolvedValue({}),
  };
  const scoreEvent = { count: jest.fn().mockResolvedValue(evidence.scoreEvents ?? 0) };
  const round = { count: jest.fn().mockResolvedValue(evidence.startedRounds ?? 0) };

  return {
    prisma: { competition, scoreEvent, round } as unknown as PrismaService,
    competition,
    scoreEvent,
    round,
  };
}

describe('CompetitionsService.remove', () => {
  it('deletes a competition that is still a draft', async () => {
    const { prisma, competition } = makePrisma({ id: 'c1', state: CompetitionState.DRAFT });

    await makeService(prisma).remove('c1');

    expect(competition.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
  });

  it('rejects an unknown competition', async () => {
    const { prisma, competition } = makePrisma(null);

    await expect(makeService(prisma).remove('nope')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(competition.delete).not.toHaveBeenCalled();
  });

  // The whole point of the restriction: anything past DRAFT may own rounds,
  // submissions and score events, and deleting it would destroy a participant's
  // recorded work with no undo.
  it.each([
    CompetitionState.REGISTRATION,
    CompetitionState.LIVE,
    CompetitionState.COMPLETED,
    CompetitionState.ARCHIVED,
  ])('refuses to delete a competition in %s and suggests archiving', async (state) => {
    const { prisma, competition } = makePrisma({ id: 'c1', state });
    const service = makeService(prisma);

    await expect(service.remove('c1')).rejects.toBeInstanceOf(ConflictException);
    await expect(service.remove('c1')).rejects.toThrow(/Archive this one instead/);
    expect(competition.delete).not.toHaveBeenCalled();
  });

  // The guard lives in the service, not the controller or the UI, so a direct
  // API call cannot route around a hidden button.
  it('enforces the rule without consulting the caller', async () => {
    const { prisma } = makePrisma({ id: 'c1', state: CompetitionState.LIVE });

    await expect(makeService(prisma).remove('c1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

/// The only notification that goes to the whole platform rather than to a
/// competition's participants — it has to, because at the moment it fires there
/// are none.
describe('CompetitionsService.update — registration opening', () => {
  function build(storedState: CompetitionState) {
    const notifications = {
      notifyAllUsers: jest.fn().mockResolvedValue(7),
    } as unknown as NotificationsService;

    const stored = { id: 'c1', name: 'Season 1', state: storedState };
    const prisma = {
      competition: {
        findUnique: jest.fn().mockResolvedValue(stored),
        update: jest.fn().mockResolvedValue({ ...stored, state: CompetitionState.REGISTRATION }),
        // Featuring a competition clears the flag on the others, so the save is
        // a transaction now rather than one update.
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest
        .fn()
        .mockImplementation((writes: Promise<unknown>[]) => Promise.all(writes)),
    } as unknown as PrismaService;

    const teams = makeTeams();

    return {
      service: new CompetitionsService(prisma, notifications, teams, stageStub()),
      prisma,
      notifications,
      teams,
    };
  }

  it('announces to everyone when a draft opens for registration', async () => {
    const { service, notifications } = build(CompetitionState.DRAFT);

    await service.update('c1', { state: CompetitionState.REGISTRATION }, 'organizer-1');

    expect(notifications.notifyAllUsers).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'COMPETITION_OPEN',
        title: 'Season 1 is open for registration',
        linkUrl: '/competitions/c1',
        dedupeKey: 'competition:c1:registration-open',
      }),
      expect.objectContaining({
        exceptUserId: 'organizer-1',
        excludeParticipantsOf: 'c1',
      }),
    );
  });

  // An organizer editing the name of a competition that is already open sends
  // `state: 'REGISTRATION'` with every PATCH. Without comparing against the
  // stored state, each of those would be an opening announcement.
  it('stays silent when the competition was already open', async () => {
    const { service, notifications } = build(CompetitionState.REGISTRATION);

    await service.update('c1', { state: CompetitionState.REGISTRATION, name: 'Renamed' }, 'o1');

    expect(notifications.notifyAllUsers).not.toHaveBeenCalled();
  });

  it('stays silent for an edit that does not touch the state', async () => {
    const { service, notifications } = build(CompetitionState.DRAFT);

    await service.update('c1', { name: 'Just a rename' }, 'o1');

    expect(notifications.notifyAllUsers).not.toHaveBeenCalled();
  });

  // Going live is a different event, and currently an unannounced one.
  it.each([CompetitionState.LIVE, CompetitionState.COMPLETED, CompetitionState.ARCHIVED])(
    'stays silent when moving to %s',
    async (state) => {
      const { service, notifications } = build(CompetitionState.REGISTRATION);

      await service.update('c1', { state }, 'o1');

      expect(notifications.notifyAllUsers).not.toHaveBeenCalled();
    },
  );

  // Opening registration is the organizer's instruction. A fan-out failure must
  // not undo it or surface as an error.
  it('still opens registration when the fan-out throws', async () => {
    const { service, prisma, notifications } = build(CompetitionState.DRAFT);
    (notifications.notifyAllUsers as jest.Mock).mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(
      service.update('c1', { state: CompetitionState.REGISTRATION }, 'o1'),
    ).resolves.toBeTruthy();
    expect(prisma.competition.update).toHaveBeenCalled();

    jest.restoreAllMocks();
  });

  // The parameter exists only to keep the organizer out of their own
  // announcement, so its absence must not break the announcement.
  it('announces even without an actor', async () => {
    const { service, notifications } = build(CompetitionState.DRAFT);

    await service.update('c1', { state: CompetitionState.REGISTRATION });

    expect(notifications.notifyAllUsers).toHaveBeenCalledWith(
      expect.anything(),
      expect.objectContaining({ exceptUserId: undefined }),
    );
  });
});

/// Going live is the moment team membership stops changing, so it is also the
/// moment whoever entered alone needs a team to be scored in.
describe('CompetitionsService — solo teams', () => {
  function build(storedState: CompetitionState, ensure?: jest.Mock) {
    const stored = { id: 'c1', name: 'Season 1', state: storedState };
    const ensureSoloTeams = ensure ?? jest.fn().mockResolvedValue({ created: 3 });
    const upsert = jest.fn().mockResolvedValue({ id: 'participant-1' });
    const findUnique = jest.fn().mockResolvedValue(null);
    const stage = stageStub();

    const prisma = {
      competition: {
        findUnique: jest.fn().mockResolvedValue(stored),
        update: jest.fn().mockResolvedValue({ ...stored, state: CompetitionState.LIVE }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      competitionParticipant: { upsert, findUnique },
      $transaction: jest
        .fn()
        .mockImplementation((writes: Promise<unknown>[]) => Promise.all(writes)),
    } as unknown as PrismaService;

    const service = new CompetitionsService(
      prisma,
      { notifyAllUsers: jest.fn().mockResolvedValue(0) } as unknown as NotificationsService,
      { ensureSoloTeams } as unknown as TeamsService,
      stage,
    );

    return { service, ensureSoloTeams, upsert, findUnique, stage };
  }

  it('assigns solo teams when a competition goes live', async () => {
    const { service, ensureSoloTeams } = build(CompetitionState.REGISTRATION);

    await service.update('c1', { state: CompetitionState.LIVE }, 'organizer-1');

    expect(ensureSoloTeams).toHaveBeenCalledWith('c1');
  });

  // An organizer editing a live competition sends `state: 'LIVE'` with every
  // PATCH. Only the transition counts, exactly as with the registration
  // announcement above.
  it('does not re-sweep on a later save of an already live competition', async () => {
    const { service, ensureSoloTeams } = build(CompetitionState.LIVE);

    await service.update('c1', { state: CompetitionState.LIVE, name: 'Season One' });

    expect(ensureSoloTeams).not.toHaveBeenCalled();
  });

  // The state change is already written by the time the sweep runs, so throwing
  // would report a failed transition that actually happened.
  it('still reports the transition when the sweep fails', async () => {
    const ensure = jest.fn().mockRejectedValue(new Error('db down'));
    const { service } = build(CompetitionState.REGISTRATION, ensure);

    await expect(
      service.update('c1', { state: CompetitionState.LIVE }),
    ).resolves.toEqual(expect.objectContaining({ state: CompetitionState.LIVE }));
  });

  // Enrolling after the sweep has been and gone would otherwise leave this
  // entrant with no team at all.
  it('gives a late entrant a team the moment they enrol', async () => {
    const { service, ensureSoloTeams, upsert } = build(CompetitionState.LIVE);

    await service.join('c1', 'user-9');

    expect(upsert).toHaveBeenCalled();
    expect(ensureSoloTeams).toHaveBeenCalledWith('c1');
  });

  it('announces a first join with the new participant row id', async () => {
    const { service, stage } = build(CompetitionState.REGISTRATION);

    await service.join('c1', 'user-9');

    expect(stage.joined).toHaveBeenCalledTimes(1);
    expect(stage.joined).toHaveBeenCalledWith('c1', 'user-9', 'participant-1');
  });

  it('announces nothing when someone already enrolled joins again', async () => {
    const { service, stage, findUnique, upsert } = build(CompetitionState.REGISTRATION);
    findUnique.mockResolvedValue({ id: 'participant-1' });

    await expect(service.join('c1', 'user-9')).resolves.toEqual({ joined: true });

    expect(upsert).toHaveBeenCalled();
    expect(stage.joined).not.toHaveBeenCalled();
  });

  it('leaves enrolment during registration to the sweep at kick-off', async () => {
    const { service, ensureSoloTeams } = build(CompetitionState.REGISTRATION);

    await service.join('c1', 'user-9');

    expect(ensureSoloTeams).not.toHaveBeenCalled();
  });
});

/// F-01: a finished competition could be wound back to DRAFT and then deleted,
/// cascading its rounds, participants, teams and score events.
describe('CompetitionsService — deleting a competition', () => {
  function build(storedState: CompetitionState, evidence = {}) {
    const { prisma, competition, scoreEvent, round } = makePrisma(
      { id: 'c1', state: storedState },
      evidence,
    );

    const service = new CompetitionsService(
      prisma,
      { notifyAllUsers: jest.fn().mockResolvedValue(0) } as unknown as NotificationsService,
      { ensureSoloTeams: jest.fn() } as unknown as TeamsService,
      stageStub(),
    );

    return { service, competition, scoreEvent, round };
  }

  it('refuses to wind a finished competition back to DRAFT', async () => {
    const { service } = build(CompetitionState.COMPLETED);

    await expect(
      service.update('c1', { state: CompetitionState.DRAFT }),
    ).rejects.toBeInstanceOf(ConflictException);
  });

  it('refuses to wind a live competition back to DRAFT', async () => {
    const { service } = build(CompetitionState.LIVE);

    await expect(
      service.update('c1', { state: CompetitionState.DRAFT }),
    ).rejects.toThrow(/cannot go from LIVE to DRAFT/);
  });

  // The second half of the fix. Even reaching DRAFT, deletion asks the data
  // rather than the flag — `state` is set by the same role that calls delete.
  it('refuses to delete a draft that has score events', async () => {
    const { service, competition } = build(CompetitionState.DRAFT, { scoreEvents: 12 });

    await expect(service.remove('c1')).rejects.toThrow(/Archive it instead/);
    expect(competition.delete).not.toHaveBeenCalled();
  });

  it('refuses to delete a draft whose rounds have left DRAFT', async () => {
    const { service, competition } = build(CompetitionState.DRAFT, { startedRounds: 1 });

    await expect(service.remove('c1')).rejects.toThrow(/Archive it instead/);
    expect(competition.delete).not.toHaveBeenCalled();
  });

  it('still deletes a draft that never ran', async () => {
    const { service, competition } = build(CompetitionState.DRAFT);

    await service.remove('c1');

    expect(competition.delete).toHaveBeenCalledWith({ where: { id: 'c1' } });
  });
});

describe('CompetitionsService.update — closing the audience stream', () => {
  function build(stored: CompetitionState, saved: CompetitionState) {
    const prisma = {
      competition: {
        findUnique: jest.fn().mockResolvedValue({ id: 'c1', name: 'S1', state: stored }),
        update: jest.fn().mockResolvedValue({ id: 'c1', name: 'S1', state: saved }),
        updateMany: jest.fn().mockResolvedValue({ count: 0 }),
      },
      $transaction: jest
        .fn()
        .mockImplementation((writes: Promise<unknown>[]) => Promise.all(writes)),
    } as unknown as PrismaService;
    const stage = stageStub();
    const service = new CompetitionsService(
      prisma,
      { notifyAllUsers: jest.fn().mockResolvedValue(0) } as unknown as NotificationsService,
      makeTeams(),
      stage,
    );
    return { service, unpublished: stage.unpublished as jest.Mock };
  }

  it('closes the streams when public standings are turned off', async () => {
    const { service, unpublished } = build(CompetitionState.LIVE, CompetitionState.LIVE);
    await service.update('c1', { publicStandings: false });
    expect(unpublished).toHaveBeenCalledWith('c1');
  });

  it('closes the streams when the competition goes back to DRAFT', async () => {
    const { service, unpublished } = build(CompetitionState.REGISTRATION, CompetitionState.DRAFT);
    await service.update('c1', { state: CompetitionState.DRAFT });
    expect(unpublished).toHaveBeenCalledWith('c1');
  });

  it('leaves the streams alone on an ordinary save', async () => {
    const { service, unpublished } = build(CompetitionState.LIVE, CompetitionState.LIVE);
    await service.update('c1', { name: 'Renamed', publicStandings: true });
    expect(unpublished).not.toHaveBeenCalled();
  });
});
