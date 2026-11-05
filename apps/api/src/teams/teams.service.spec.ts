import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CompetitionState, Prisma } from '@prisma/client';
import { TeamsService } from './teams.service';
import { MAX_TEAM_SIZE } from './team-size';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';

const COMPETITION = { id: 'comp-1', state: CompetitionState.REGISTRATION, maxTeamSize: null };

interface Overrides {
  competition?: unknown;
  request?: unknown;
  profile?: unknown;
  enrolled?: unknown;
  existingMembership?: unknown;
  team?: unknown;
  membership?: unknown;
  memberCount?: number;
  /// How many score events the team has. Nought means it has never competed,
  /// so it can be deleted outright.
  scoreEvents?: number;
}

function build(over: Overrides = {}) {
  const teamCreate = jest.fn().mockResolvedValue({ id: 'team-1', code: 'ABC234' });
  const memberCreate = jest.fn().mockResolvedValue({ id: 'tm-1' });
  const memberDelete = jest.fn().mockResolvedValue({});
  const teamUpdate = jest.fn().mockResolvedValue({});
  const teamDelete = jest.fn().mockResolvedValue({});
  const requestUpsert = jest.fn().mockResolvedValue({ id: 'req-1', status: 'PENDING' });
  const requestUpdate = jest.fn().mockResolvedValue({});
  const requestUpdateMany = jest.fn().mockResolvedValue({ count: 1 });

  // One competition stands in for every question the service now asks about
  // them, so a test that overrides `competition` still steers all three.
  //
  // A team no longer carries a competitionId, so the service reaches for
  // competitions three ways: by id when creating, as a list when it needs the
  // tightest size cap or the team's current competition, and as a search for
  // any locked one before a roster change.
  const competition = ('competition' in over ? over.competition : COMPETITION) as
    | { id: string; state: CompetitionState; maxTeamSize: number | null }
    | null;

  const prisma = {
    competition: {
      findUnique: jest.fn().mockResolvedValue(competition),
      findMany: jest
        .fn()
        .mockResolvedValue(
          competition ? [{ ...competition, name: 'Season One', slug: 'season-one' }] : [],
        ),
      // The search for a LIVE competition, which is the only state that locks
      // a roster now. A finished one no longer does: leaving a team touches no
      // score event, so `assertTeamDeletable` guards the standings by counting
      // scores instead.
      findFirst: jest
        .fn()
        .mockResolvedValue(
          competition?.state === CompetitionState.LIVE
            ? { name: 'Season One', state: competition.state }
            : null,
        ),
    },
    competitionParticipant: {
      findUnique: jest
        .fn()
        .mockResolvedValue('enrolled' in over ? over.enrolled : { id: 'cp-1' }),
    },
    // Read by the join hook to name the new member in the captain's
    // notification. Absent is a valid state — a profile is optional.
    profile: {
      findUnique: jest
        .fn()
        .mockResolvedValue('profile' in over ? over.profile : { displayName: 'Ada Lovelace' }),
    },
    teamMember: {
      // One mock, three shapes, because `teamMember.findUnique` is now the
      // unique lookup for all of them: `{ team: { name } }` when the service
      // asks whether this person already has a team, `{ teamId }` when it
      // resolves their team, and `{ id }` when it is about to delete a
      // membership. `membership` steers the last two; `existingMembership`
      // steers the first.
      findUnique: jest.fn().mockResolvedValue(
        'membership' in over
          ? over.membership
          : over.existingMembership
            ? {
                teamId: 'other-team',
                team: { name: 'Team Elsewhere' },
                ...(over.existingMembership as object),
              }
            : null,
      ),
      create: memberCreate,
      delete: memberDelete,
      count: jest.fn().mockResolvedValue(over.memberCount ?? 1),
    },
    team: {
      // Every team belongs to a competition; membership changes read its state.
      findUnique: jest.fn().mockResolvedValue(
        'team' in over && over.team
          ? { competition: { state: COMPETITION.state }, ...(over.team as object) }
          : null,
      ),
      findMany: jest.fn().mockResolvedValue([]),
      create: teamCreate,
      update: teamUpdate,
      delete: teamDelete,
    },
    // Whether the team has anything to lose by being deleted. `ScoreEvent.teamId`
    // is SetNull, so deleting a team that scored erases it from standings that
    // have already been published.
    scoreEvent: {
      count: jest.fn().mockResolvedValue(over.scoreEvents ?? 0),
    },
    teamJoinRequest: {
      findUnique: jest.fn().mockResolvedValue('request' in over ? over.request : null),
      findMany: jest.fn().mockResolvedValue([]),
      upsert: requestUpsert,
      update: requestUpdate,
      updateMany: requestUpdateMany,
    },
  } as unknown as PrismaService;

  // `addMember` now does the capacity check and the insert inside one
  // transaction with the team row locked, so the mock has to run the callback
  // and hand it something that answers the same calls. Passing `prisma` itself
  // keeps every assertion in these tests pointing at the same jest mocks.
  (prisma as unknown as { $queryRaw: jest.Mock }).$queryRaw = jest
    .fn()
    .mockResolvedValue([{ id: 'team-1' }]);
  (prisma as unknown as { $transaction: jest.Mock }).$transaction = jest
    .fn()
    .mockImplementation((run: (tx: unknown) => unknown) => run(prisma));

  // Joining by code now notifies the captain. Stubbed rather than mocked at the
  // Prisma layer so a test can assert who was told, not just that a row moved.
  const notifications = {
    notifyUser: jest.fn().mockResolvedValue(1),
  } as unknown as NotificationsService;

  return {
    service: new TeamsService(prisma, notifications),
    notifications,
    prisma,
    teamCreate,
    memberCreate,
    memberDelete,
    teamUpdate,
    teamDelete,
    requestUpsert,
    requestUpdate,
    requestUpdateMany,
  };
}

const conflict = (target: string[]) =>
  new Prisma.PrismaClientKnownRequestError('unique', {
    code: 'P2002',
    clientVersion: '6',
    meta: { target },
  });

describe('TeamsService.create', () => {
  it('makes the creator both captain and first member', async () => {
    const { service, teamCreate } = build();

    await service.create('comp-1', 'user-1', { name: 'Team Phoenix' });

    const data = teamCreate.mock.calls[0][0].data;
    expect(data.captainId).toBe('user-1');
    // No competitionId: the team belongs to the platform, so the membership
    // does too.
    expect(data.members.create).toEqual({ userId: 'user-1' });
  });

  it('refuses when the participant has not joined the competition', async () => {
    const { service } = build({ enrolled: null });

    await expect(service.create('comp-1', 'user-1', { name: 'X' })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('refuses a second team in the same competition', async () => {
    const { service } = build({
      existingMembership: { teamId: 'team-9', competitionId: 'comp-1' },
    });

    await expect(service.create('comp-1', 'user-1', { name: 'X' })).rejects.toThrow(
      ConflictException,
    );
  });

  /// One team at a time, not one team per competition.
  ///
  /// The database only guarantees the narrower rule, and with several
  /// competitions taking registrations at once that let somebody captain two
  /// teams simultaneously — which is what prompted this.
  it('refuses a team in a DIFFERENT competition that is still running', async () => {
    const { service } = build({
      existingMembership: {
        teamId: 'team-9',
        competitionId: 'other-comp',
        team: { name: 'Team Cloud', competition: { name: 'Season 1' } },
      },
    });

    await expect(service.create('comp-1', 'user-1', { name: 'X' })).rejects.toThrow(
      ConflictException,
    );
  });

  it('names the team that is blocking, and says it carries across competitions', async () => {
    const { service } = build({
      existingMembership: { teamId: 'team-9', team: { name: 'Team Cloud' } },
    });

    // It used to have to name the competition too, because a team belonged to
    // one and being told "you are already in a team" while looking at a
    // competition you had never joined was the confusing part. Now the answer
    // is simpler and the reason is the thing worth saying: the team they have
    // already works here.
    await expect(service.create('comp-1', 'user-1', { name: 'X' })).rejects.toThrow(
      /Team Cloud.*carries across competitions/,
    );
  });

  it('lets somebody with no team create one', async () => {
    const { service, teamCreate } = build({ existingMembership: null });

    await expect(service.create('comp-1', 'user-1', { name: 'X' })).resolves.toBeTruthy();
    expect(teamCreate).toHaveBeenCalled();
  });

  it('refuses once the competition has finished', async () => {
    const { service } = build({
      competition: { ...COMPETITION, state: CompetitionState.COMPLETED },
    });

    await expect(service.create('comp-1', 'user-1', { name: 'X' })).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('hides a draft competition', async () => {
    const { service } = build({
      competition: { ...COMPETITION, state: CompetitionState.DRAFT },
    });

    await expect(service.create('comp-1', 'user-1', { name: 'X' })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('retries with a fresh code when one collides', async () => {
    const { service, teamCreate } = build();
    teamCreate
      .mockRejectedValueOnce(conflict(['code']))
      .mockResolvedValueOnce({ id: 'team-1', code: 'XYZ789' });

    await service.create('comp-1', 'user-1', { name: 'Team Phoenix' });

    expect(teamCreate).toHaveBeenCalledTimes(2);
    const first = teamCreate.mock.calls[0][0].data.code;
    const second = teamCreate.mock.calls[1][0].data.code;
    expect(first).not.toBe(second);
  });

  it('does not swallow an unrelated unique violation as a code collision', async () => {
    const { service, teamCreate } = build();
    // Not `name`: that one is now translated deliberately, because team names
    // became unique platform-wide and colliding with last season's team is a
    // thing an organizer needs told plainly.
    teamCreate.mockRejectedValue(conflict(['captainId']));

    await expect(service.create('comp-1', 'user-1', { name: 'Dupe' })).rejects.toThrow(
      Prisma.PrismaClientKnownRequestError,
    );
  });
});

describe('TeamsService.joinByCode', () => {
  it('accepts a code typed in lower case with spaces', async () => {
    const { service, prisma, memberCreate } = build({
      team: { id: 'team-1', competitionId: 'comp-1', name: 'Phoenix' },
    });
    // findOne at the end needs a team shape too
    (prisma.team.findUnique as jest.Mock).mockResolvedValue({
      id: 'team-1',
      competitionId: 'comp-1',
      name: 'Phoenix',
      members: [],
    });

    await service.joinByCode('user-2', { code: 'abc 234' });

    expect((prisma.team.findUnique as jest.Mock).mock.calls[0][0].where.code).toBe('ABC234');
    expect(memberCreate).toHaveBeenCalled();
  });

  it('reports an unknown code clearly', async () => {
    const { service } = build({ team: null });

    await expect(service.joinByCode('user-2', { code: 'NOPE12' })).rejects.toThrow(
      NotFoundException,
    );
  });

  it('refuses a join that would take the team past the platform ceiling', async () => {
    const { service } = build({
      team: { id: 'team-1', competitionId: 'comp-1', name: 'Phoenix' },
      memberCount: MAX_TEAM_SIZE,
    });

    await expect(service.joinByCode('user-2', { code: 'ABC234' })).rejects.toThrow(
      /team is full/i,
    );
  });

  it('turns a concurrent double-join into a clean conflict', async () => {
    const { service, memberCreate } = build({
      team: { id: 'team-1', competitionId: 'comp-1', name: 'Phoenix' },
    });
    memberCreate.mockRejectedValue(conflict(['competitionId', 'userId']));

    await expect(service.joinByCode('user-2', { code: 'ABC234' })).rejects.toThrow(
      ConflictException,
    );
  });
});

describe('TeamsService captaincy', () => {
  const team = { id: 'team-1', captainId: 'captain-1' };

  it('lets only the captain remove a member', async () => {
    const { service } = build({ team });

    await expect(service.removeMember('team-1', 'member-2', 'member-3')).rejects.toThrow(
      ForbiddenException,
    );
  });

  it('stops the captain removing themselves', async () => {
    const { service } = build({ team });

    await expect(service.removeMember('team-1', 'captain-1', 'captain-1')).rejects.toThrow(
      /transfer captaincy/i,
    );
  });

  it('lets only the captain transfer captaincy', async () => {
    const { service } = build({ team });

    await expect(
      service.transferCaptaincy('team-1', 'member-2', 'member-3'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('refuses to hand captaincy to a non-member', async () => {
    const { service } = build({ team, membership: null });

    await expect(
      service.transferCaptaincy('team-1', 'captain-1', 'outsider'),
    ).rejects.toThrow(BadRequestException);
  });

  it('transfers captaincy to an existing member', async () => {
    const { service, teamUpdate, prisma } = build({ team });
    (prisma.teamMember.findUnique as jest.Mock).mockResolvedValue({ id: 'tm-2' });
    (prisma.team.findUnique as jest.Mock)
      .mockResolvedValueOnce(team)
      .mockResolvedValue({ id: 'team-1', members: [] });

    await service.transferCaptaincy('team-1', 'captain-1', 'member-2');

    expect(teamUpdate).toHaveBeenCalledWith({
      where: { id: 'team-1' },
      data: { captainId: 'member-2' },
    });
  });
});

describe('TeamsService.disband', () => {
  const team = { id: 'team-1', captainId: 'captain-1' };

  it('lets the captain delete a team that still has members', async () => {
    // The gap this closes: previously a captain had to remove every member one
    // at a time before they were allowed to leave.
    const { service, teamDelete, prisma } = build({ team });
    (prisma.teamMember.count as jest.Mock).mockResolvedValue(3);

    const result = await service.disband('team-1', 'captain-1');

    expect(teamDelete).toHaveBeenCalledWith({ where: { id: 'team-1' } });
    expect(result).toEqual({ disbanded: true, membersRemoved: 3 });
  });

  it('refuses a non-captain', async () => {
    const { service, teamDelete } = build({ team });

    await expect(service.disband('team-1', 'member-2')).rejects.toThrow(ForbiddenException);
    expect(teamDelete).not.toHaveBeenCalled();
  });

  it('rejects an unknown team', async () => {
    const { service } = build({ team: null });

    await expect(service.disband('missing', 'captain-1')).rejects.toThrow(NotFoundException);
  });
});

describe('TeamsService.leave', () => {
  it('blocks a captain from abandoning a team that still has members', async () => {
    const { service } = build({
      team: { id: 'team-1', captainId: 'captain-1', _count: { members: 3 } },
    });

    await expect(service.leave('team-1', 'captain-1')).rejects.toThrow(/transfer captaincy/i);
  });

  it('disbands the team when the last member leaves', async () => {
    const { service, teamDelete } = build({
      team: { id: 'team-1', captainId: 'captain-1', _count: { members: 1 } },
      membership: { id: 'tm-1' },
    });

    const result = await service.leave('team-1', 'captain-1');

    expect(teamDelete).toHaveBeenCalledWith({ where: { id: 'team-1' } });
    expect(result).toEqual({ left: true, disbanded: true });
  });

  it('removes a non-captain member without disbanding', async () => {
    const { service, memberDelete, teamDelete } = build({
      team: { id: 'team-1', captainId: 'captain-1', _count: { members: 3 } },
      membership: { id: 'tm-2' },
    });

    const result = await service.leave('team-1', 'member-2');

    expect(memberDelete).toHaveBeenCalledWith({ where: { id: 'tm-2' } });
    expect(teamDelete).not.toHaveBeenCalled();
    expect(result).toEqual({ left: true, disbanded: false });
  });
});

describe('TeamsService.findOne — join code visibility', () => {
  // The code is a bearer credential. It was once returned to every caller, and
  // team ids are listable, so a rival could read any team's code and fill it.
  const TEAM = {
    id: 'team-1',
    name: 'Phoenix',
    code: 'ABC234',
    competitionId: 'comp-1',
    captainId: 'user-1',
    members: [{ userId: 'user-1' }, { userId: 'user-2' }],
  };

  it('returns the code to a member', async () => {
    const { service, prisma } = build();
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(TEAM);

    const team = await service.findOne('team-1', 'user-2');

    expect(team).toHaveProperty('code', 'ABC234');
  });

  it('omits the code entirely for a non-member', async () => {
    const { service, prisma } = build();
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(TEAM);

    const team = await service.findOne('team-1', 'rival-9');

    // Omitted, not nulled: the shape itself must not reveal that a code exists.
    expect(team).not.toHaveProperty('code');
    expect(team).toMatchObject({ id: 'team-1', name: 'Phoenix' });
  });

  it('still lists members for a non-member (names are not secret)', async () => {
    const { service, prisma } = build();
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(TEAM);

    const team = await service.findOne('team-1', 'rival-9');

    expect(team.members).toHaveLength(2);
  });
});

describe('TeamsService — membership is locked while the competition is live', () => {
  // Deleting a team nulls ScoreEvent.teamId, so a mid-round disband erases the
  // team from the standings. Joining and captaincy transfer stay open.
  const liveTeam = {
    id: 'team-1',
    competitionId: 'comp-1',
    captainId: 'user-1',
    competition: { state: CompetitionState.LIVE },
    _count: { members: 2 },
    members: [{ userId: 'user-1' }, { userId: 'user-2' }],
  };

  const live = { ...COMPETITION, state: CompetitionState.LIVE };

  it('refuses leave', async () => {
    const { service } = build({ team: liveTeam, competition: live, membership: { id: 'tm-2' } });
    await expect(service.leave('team-1', 'user-2')).rejects.toThrow(ForbiddenException);
    await expect(service.leave('team-1', 'user-2')).rejects.toThrow(/locked while/);
  });

  it('refuses disband', async () => {
    const { service, teamDelete } = build({ team: liveTeam, competition: live });
    await expect(service.disband('team-1', 'user-1')).rejects.toThrow(ForbiddenException);
    expect(teamDelete).not.toHaveBeenCalled();
  });

  it('refuses removing a member', async () => {
    const { service, memberDelete } = build({
      team: liveTeam,
      competition: live,
      membership: { id: 'tm-2' },
    });
    await expect(service.removeMember('team-1', 'user-1', 'user-2')).rejects.toThrow(
      ForbiddenException,
    );
    expect(memberDelete).not.toHaveBeenCalled();
  });

  it('still allows captaincy transfer', async () => {
    const { service, teamUpdate } = build({ team: liveTeam, membership: { id: 'tm-2' } });
    await service.transferCaptaincy('team-1', 'user-1', 'user-2');
    expect(teamUpdate).toHaveBeenCalled();
  });
});

/// Joining by code is the one team change that happens without the captain
/// doing anything, so it is the only one they would otherwise discover solely
/// by reloading the page.
describe('TeamsService.joinByCode — captain notification', () => {
  const team = {
    id: 'team-1',
    competitionId: 'comp-1',
    name: 'Phoenix',
    captainId: 'captain-1',
    members: [],
  };

  it('tells the captain who joined', async () => {
    const { service, prisma, notifications } = build({ team });
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(team);

    await service.joinByCode('user-2', { code: 'ABC234' });

    expect(notifications.notifyUser).toHaveBeenCalledWith(
      'captain-1',
      expect.objectContaining({
        type: 'TEAM_JOINED',
        title: 'Ada Lovelace joined Phoenix',
        linkUrl: '/teams/team-1',
      }),
    );
  });

  // A profile is optional. Falling back to the email address would put it in
  // front of the captain, and the team page they are being linked to does not
  // show member emails — the notification would leak more than its own target.
  it('falls back to a generic label rather than an email when there is no profile', async () => {
    const { service, prisma, notifications } = build({ team, profile: null });
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(team);

    await service.joinByCode('user-2', { code: 'ABC234' });

    expect(notifications.notifyUser).toHaveBeenCalledWith(
      'captain-1',
      expect.objectContaining({ title: 'A new member joined Phoenix' }),
    );
  });

  it('does not notify a captain who is joining their own team', async () => {
    const { service, prisma, notifications } = build({ team });
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(team);

    await service.joinByCode('captain-1', { code: 'ABC234' });

    expect(notifications.notifyUser).not.toHaveBeenCalled();
  });

  // The membership row has already committed by this point. Surfacing a
  // notification failure as an error would tell the participant their join
  // failed when in fact they are on the team.
  it('still reports a successful join when the notification fails', async () => {
    const { service, prisma, notifications, memberCreate } = build({ team });
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(team);
    (notifications.notifyUser as jest.Mock).mockRejectedValue(new Error('db down'));
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await expect(service.joinByCode('user-2', { code: 'ABC234' })).resolves.toBeTruthy();
    expect(memberCreate).toHaveBeenCalled();

    jest.restoreAllMocks();
  });

  // Nothing committed, so nobody should be told.
  it('does not notify when the join itself was rejected', async () => {
    const { service, notifications } = build({
      team,
      memberCount: MAX_TEAM_SIZE,
    });

    await expect(service.joinByCode('user-2', { code: 'ABC234' })).rejects.toThrow(/full/i);
    expect(notifications.notifyUser).not.toHaveBeenCalled();
  });
});

const TEAM = {
  id: 'team-1',
  competitionId: 'comp-1',
  name: 'Phoenix',
  captainId: 'captain-1',
  members: [],
};

describe('TeamsService.requestToJoin', () => {
  it('records a request and tells the captain', async () => {
    const { service, requestUpsert, notifications } = build({ team: TEAM });

    await service.requestToJoin('team-1', 'user-2', 'I know Python');

    expect(requestUpsert).toHaveBeenCalled();
    expect(notifications.notifyUser).toHaveBeenCalledWith(
      'captain-1',
      expect.objectContaining({ type: 'TEAM_JOIN_REQUEST' }),
    );
  });

  // Refused at the point of asking rather than sitting in a captain's list as
  // something that could never be approved.
  it('refuses when the team is already full', async () => {
    const { service, requestUpsert } = build({
      team: TEAM,
      memberCount: MAX_TEAM_SIZE,
    });

    await expect(service.requestToJoin('team-1', 'user-2')).rejects.toThrow(/full/i);
    expect(requestUpsert).not.toHaveBeenCalled();
  });

  it('does not require the requester to have entered any competition', async () => {
    // It used to refuse this: a team belonged to a competition, so asking to
    // join one you had not entered could never be approved. A team is a
    // platform object now, so people can form one before entering anything —
    // and enrolment is still checked where it matters, at submission.
    const { service, requestUpsert } = build({ team: TEAM, enrolled: null });

    await expect(service.requestToJoin('team-1', 'user-2')).resolves.toMatchObject({
      status: 'PENDING',
    });
    expect(requestUpsert).toHaveBeenCalled();
  });

  it('refuses a second pending request for the same team', async () => {
    const { service, requestUpsert } = build({ team: TEAM, request: { status: 'PENDING' } });

    await expect(service.requestToJoin('team-1', 'user-2')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(requestUpsert).not.toHaveBeenCalled();
  });

  // The unique is on (teamId, userId), so asking again after a decline has to
  // move that row back to PENDING rather than insert a second one.
  it('lets someone ask again after being declined', async () => {
    const { service, requestUpsert } = build({ team: TEAM, request: { status: 'DECLINED' } });

    await service.requestToJoin('team-1', 'user-2');

    expect(requestUpsert.mock.calls[0][0].update).toMatchObject({ status: 'PENDING' });
  });

  it('rejects an unknown team', async () => {
    const { service } = build({ team: null });

    await expect(service.requestToJoin('nope', 'user-2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('TeamsService join request authorization', () => {
  const pending = {
    id: 'req-1',
    userId: 'user-2',
    status: 'PENDING',
    team: TEAM,
  };

  it('lets only the captain list requests', async () => {
    const { service } = build({ team: { id: 'team-1', captainId: 'captain-1' } });

    await expect(service.listRequests('team-1', 'someone-else')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
  });

  // Captaincy is checked against the request's OWN team, so captaining one team
  // is not authority over another team's requests.
  it('refuses a captain answering another team\u2019s request', async () => {
    const { service, memberCreate } = build({ request: pending });

    await expect(service.approveRequest('req-1', 'captain-of-other-team')).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(memberCreate).not.toHaveBeenCalled();
  });

  // 404 rather than 403: a 403 would confirm the id exists.
  it('reports a foreign request as missing rather than forbidden', async () => {
    const { service } = build({ request: pending });

    await expect(service.declineRequest('req-1', 'intruder')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses to answer a request twice', async () => {
    const { service } = build({ request: { ...pending, status: 'APPROVED' } });

    await expect(service.approveRequest('req-1', 'captain-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe('TeamsService.approveRequest', () => {
  const pending = { id: 'req-1', userId: 'user-2', status: 'PENDING', team: TEAM };

  it('adds the member and tells them', async () => {
    const { service, prisma, memberCreate, notifications } = build({ request: pending });
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(TEAM);

    await service.approveRequest('req-1', 'captain-1');

    expect(memberCreate).toHaveBeenCalledWith({
      data: { teamId: 'team-1', userId: 'user-2' },
    });
    expect(notifications.notifyUser).toHaveBeenCalledWith(
      'user-2',
      expect.objectContaining({ type: 'TEAM_REQUEST_APPROVED' }),
    );
  });

  // Capacity is re-checked at approval, not at request time: a team can fill up
  // in between, and approving anyway would over-fill a capped team.
  it('refuses to over-fill a team that filled up after the request', async () => {
    const { service, memberCreate, requestUpdate } = build({
      request: pending,
      memberCount: MAX_TEAM_SIZE,
    });

    await expect(service.approveRequest('req-1', 'captain-1')).rejects.toThrow(/full/i);
    expect(memberCreate).not.toHaveBeenCalled();
    // The request stays PENDING, so the captain can see it was not actioned.
    expect(requestUpdate).not.toHaveBeenCalled();
  });

  it('refuses when the requester joined another team in the meantime', async () => {
    const { service, memberCreate } = build({
      request: pending,
      existingMembership: { teamId: 'team-9' },
    });

    await expect(service.approveRequest('req-1', 'captain-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
    expect(memberCreate).not.toHaveBeenCalled();
  });

  // Otherwise captains are left answering requests that can only fail.
  it('withdraws the requester\u2019s other pending requests once they are in', async () => {
    const { service, prisma, requestUpdateMany } = build({ request: pending });
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(TEAM);

    await service.approveRequest('req-1', 'captain-1');

    expect(requestUpdateMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: 'user-2',
          status: 'PENDING',
          teamId: { not: 'team-1' },
        }),
        data: expect.objectContaining({ status: 'WITHDRAWN' }),
      }),
    );
  });
});

describe('TeamsService.declineRequest', () => {
  const pending = { id: 'req-1', userId: 'user-2', status: 'PENDING', team: TEAM };

  it('declines and tells the requester', async () => {
    const { service, notifications } = build({ request: pending });

    await expect(service.declineRequest('req-1', 'captain-1')).resolves.toMatchObject({
      declined: true,
    });
    expect(notifications.notifyUser).toHaveBeenCalledWith(
      'user-2',
      expect.objectContaining({ type: 'TEAM_REQUEST_DECLINED' }),
    );
  });

  // Guarded on PENDING in the where clause, so a double-click cannot decline
  // something already answered.
  it('refuses when the row was answered concurrently', async () => {
    const { service, requestUpdateMany } = build({ request: pending });
    requestUpdateMany.mockResolvedValue({ count: 0 });

    await expect(service.declineRequest('req-1', 'captain-1')).rejects.toBeInstanceOf(
      ConflictException,
    );
  });
});

describe('TeamsService.withdrawRequest', () => {
  it('withdraws only a pending request, and only your own', async () => {
    const { service, requestUpdateMany } = build();

    await service.withdrawRequest('team-1', 'user-2');

    expect(requestUpdateMany).toHaveBeenCalledWith({
      where: { teamId: 'team-1', userId: 'user-2', status: 'PENDING' },
      data: { status: 'WITHDRAWN', respondedAt: expect.any(Date) },
    });
  });

  it('reports nothing to withdraw', async () => {
    const { service, requestUpdateMany } = build();
    requestUpdateMany.mockResolvedValue({ count: 0 });

    await expect(service.withdrawRequest('team-1', 'user-2')).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});

describe('TeamsService.listForCompetition', () => {
  // The code is a bearer credential: anyone holding it can join, so it must not
  // appear in a list every authenticated caller can read.
  it('never includes the join code', async () => {
    const { service, prisma } = build();
    (prisma.team.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'team-1',
        name: 'Phoenix',
        avatarUrl: null,
        captainId: 'captain-1',
        captain: { profile: { displayName: 'Ada' } },
        _count: { members: 2 },
      },
    ]);

    const [team] = await service.listForCompetition('comp-1', 'viewer-1');

    expect(team).not.toHaveProperty('code');
    expect(team.captainName).toBe('Ada');
    expect(team.pendingRequest).toBe(false);
  });

  it('marks the teams this viewer has already asked', async () => {
    const { service, prisma } = build();
    (prisma.team.findMany as jest.Mock).mockResolvedValue([
      {
        id: 'team-1',
        name: 'Phoenix',
        avatarUrl: null,
        captainId: 'c1',
        captain: null,
        _count: { members: 1 },
      },
    ]);
    (prisma.teamJoinRequest.findMany as jest.Mock).mockResolvedValue([{ teamId: 'team-1' }]);

    const [team] = await service.listForCompetition('comp-1', 'viewer-1');

    expect(team.pendingRequest).toBe(true);
    expect(team.captainName).toBeNull();
  });
});

/// Somebody who enters a competition alone still has to appear in the team
/// standings, so going live gives them a team of one.
describe('TeamsService.ensureSoloTeams', () => {
  const p2002 = () =>
    new Prisma.PrismaClientKnownRequestError('unique', {
      code: 'P2002',
      clientVersion: 'test',
      meta: { target: ['code'] },
    });

  function build(
    reads: Array<Array<{ userId: string; displayName: string | null }>>,
    transaction: jest.Mock = jest.fn().mockResolvedValue([]),
    state: CompetitionState | null = CompetitionState.LIVE,
  ) {
    const findMany = jest.fn();
    reads.forEach((read) =>
      findMany.mockResolvedValueOnce(
        read.map((r) => ({
          userId: r.userId,
          user: { profile: r.displayName === null ? null : { displayName: r.displayName } },
        })),
      ),
    );

    const teamCreateMany = jest.fn().mockResolvedValue({ count: 0 });
    const memberCreateMany = jest.fn().mockResolvedValue({ count: 0 });

    const prisma = {
      competition: {
        findUnique: jest.fn().mockResolvedValue(state === null ? null : { state }),
      },
      competitionParticipant: { findMany },
      team: { createMany: teamCreateMany },
      teamMember: { createMany: memberCreateMany },
      $transaction: transaction,
    } as unknown as PrismaService;

    const service = new TeamsService(prisma, {
      notifyUser: jest.fn(),
    } as unknown as NotificationsService);

    return { service, findMany, teamCreateMany, memberCreateMany, transaction };
  }

  it('gives each teamless participant a team they captain alone', async () => {
    const { service, teamCreateMany, memberCreateMany } = build([
      [
        { userId: 'u1', displayName: 'Ama Mensah' },
        { userId: 'u2', displayName: 'Kofi Boateng' },
      ],
    ]);

    await expect(service.ensureSoloTeams('comp-1')).resolves.toEqual({ created: 2 });

    // Named after the participant plus a slice of their id. The suffix is not
    // cosmetic: team names are unique platform-wide now, so two people sharing
    // a display name would collide, be caught by the retry, and be regenerated
    // identically for ever.
    const teams = teamCreateMany.mock.calls[0][0].data as Array<Record<string, string>>;
    expect(teams).toEqual([
      expect.objectContaining({ name: expect.stringMatching(/^Ama Mensah \w+$/), captainId: 'u1' }),
      expect.objectContaining({
        name: expect.stringMatching(/^Kofi Boateng \w+$/),
        captainId: 'u2',
      }),
    ]);
    expect(teams[0].competitionId).toBeUndefined();

    // Every team gets exactly its captain as a member. No competition on the
    // row: one team per person is enforced platform-wide now, by a unique on
    // userId alone.
    const members = memberCreateMany.mock.calls[0][0].data as Array<Record<string, string>>;
    expect(members).toEqual([
      { teamId: teams[0].id, userId: 'u1' },
      { teamId: teams[1].id, userId: 'u2' },
    ]);
  });

  // Idempotence is what makes it safe to call from both the LIVE transition and
  // a late enrolment.
  it('writes nothing when everybody already has a team', async () => {
    const { service, transaction } = build([[]]);

    await expect(service.ensureSoloTeams('comp-1')).resolves.toEqual({ created: 0 });
    expect(transaction).not.toHaveBeenCalled();
  });

  it('falls back to a placeholder name when a participant has no profile', async () => {
    const { service, teamCreateMany } = build([[{ userId: 'u1', displayName: null }]]);

    await service.ensureSoloTeams('comp-1');

    // Two people with no profile would both want this name, and names are
    // unique platform-wide, so the discriminator is what stops the sweep
    // deadlocking on itself.
    expect(teamCreateMany.mock.calls[0][0].data[0]).toEqual(
      expect.objectContaining({ name: expect.stringMatching(/^Solo competitor \w+$/) }),
    );
  });

  // A collision is either a duplicate team code or somebody joining a real team
  // mid-sweep. Both are fixed by reading again: the transaction rolled back, so
  // there is no half-built team to clear up first.
  it('reads again and retries after a unique-constraint collision', async () => {
    const transaction = jest
      .fn()
      .mockRejectedValueOnce(p2002())
      .mockResolvedValueOnce([]);

    const { service, findMany } = build(
      [[{ userId: 'u1', displayName: 'Ama Mensah' }], [{ userId: 'u1', displayName: 'Ama Mensah' }]],
      transaction,
    );

    await expect(service.ensureSoloTeams('comp-1')).resolves.toEqual({ created: 1 });
    expect(findMany).toHaveBeenCalledTimes(2);
  });

  it('gives up rather than looping forever on repeated collisions', async () => {
    const transaction = jest.fn().mockRejectedValue(p2002());
    const reads = Array.from({ length: 6 }, () => [
      { userId: 'u1', displayName: 'Ama Mensah' },
    ]);

    const { service, findMany } = build(reads, transaction);

    await expect(service.ensureSoloTeams('comp-1')).rejects.toBeInstanceOf(ConflictException);
    expect(findMany).toHaveBeenCalledTimes(5);
  });

  it('surfaces an error that is not a collision', async () => {
    const transaction = jest.fn().mockRejectedValue(new Error('connection lost'));
    const { service } = build([[{ userId: 'u1', displayName: 'Ama Mensah' }]], transaction);

    await expect(service.ensureSoloTeams('comp-1')).rejects.toThrow('connection lost');
  });

  // The guard is in the service, not in its callers. A solo team made while
  // teams are still forming would be the one team the one-team rule then blocks
  // its owner from leaving, so they could never join a real team.
  it.each([
    CompetitionState.DRAFT,
    CompetitionState.REGISTRATION,
    CompetitionState.COMPLETED,
    CompetitionState.ARCHIVED,
  ])('creates nothing for a competition in %s', async (state) => {
    const { service, findMany, transaction } = build(
      [[{ userId: 'u1', displayName: 'Ama Mensah' }]],
      jest.fn().mockResolvedValue([]),
      state,
    );

    await expect(service.ensureSoloTeams('comp-1')).resolves.toEqual({ created: 0 });

    // It stops before even looking for teamless participants.
    expect(findMany).not.toHaveBeenCalled();
    expect(transaction).not.toHaveBeenCalled();
  });

  it('creates nothing for a competition that does not exist', async () => {
    const { service, transaction } = build(
      [[{ userId: 'u1', displayName: 'Ama Mensah' }]],
      jest.fn().mockResolvedValue([]),
      null,
    );

    await expect(service.ensureSoloTeams('ghost')).resolves.toEqual({ created: 0 });
    expect(transaction).not.toHaveBeenCalled();
  });
});

/// F-02 revisited.
///
/// The original hole: the lock tested only for LIVE, so once a competition
/// reached COMPLETED a captain could delete the team. `ScoreEvent.team` is
/// `onDelete: SetNull`, so the team vanished from the published standings while
/// the members' own scores stayed.
///
/// Closing it by locking every finished competition went too far once teams
/// began carrying across competitions: a person has one team now, so it would
/// be frozen for ever after their first season — and `ensureSoloTeams` means
/// everybody who entered alone is the captain of one. The rule is therefore
/// about the scores themselves, which is what is actually at risk, rather than
/// about competition states.
describe('TeamsService — deleting a team that has competed', () => {
  const captainOf = (scoreEvents: number, members = 1) =>
    build({
      team: { id: 'team-1', captainId: 'user-1', _count: { members } },
      // Over, and deliberately so: a finished competition is exactly the case
      // the old rule locked and this one does not.
      competition: { id: 'comp-1', state: CompetitionState.COMPLETED, maxTeamSize: null },
      membership: { id: 'tm-1' },
      scoreEvents,
    });

  it('refuses to disband a team that has scored', async () => {
    const { service, teamDelete } = captainOf(4);

    await expect(service.disband('team-1', 'user-1')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    // Names leaving as the way out, because there is one now.
    await expect(service.disband('team-1', 'user-1')).rejects.toThrow(/Leave the team/i);
    expect(teamDelete).not.toHaveBeenCalled();
  });

  it('allows disbanding a team that never scored, even after the competition ended', async () => {
    const { service, teamDelete } = captainOf(0);

    await expect(service.disband('team-1', 'user-1')).resolves.toEqual(
      expect.objectContaining({ disbanded: true }),
    );
    expect(teamDelete).toHaveBeenCalled();
  });

  /// The unlock, and the reason the rule changed shape.
  ///
  /// Somebody who competed alone last season is the sole member of a solo team
  /// that scored. Under the old rule they could neither leave it nor disband
  /// it, and a person has one team, so they could never join a real one. Now
  /// the membership goes and the team stays — keeping its score events, and so
  /// keeping its place in standings already published.
  it('lets the last member leave a team that has scored, and keeps the team', async () => {
    const { service, teamDelete, memberDelete } = captainOf(4);

    await expect(service.leave('team-1', 'user-1')).resolves.toEqual({
      left: true,
      disbanded: false,
    });
    expect(memberDelete).toHaveBeenCalled();
    expect(teamDelete).not.toHaveBeenCalled();
  });

  it('deletes the team when its last member leaves and it never scored', async () => {
    const { service, teamDelete } = captainOf(0);

    await expect(service.leave('team-1', 'user-1')).resolves.toEqual({
      left: true,
      disbanded: true,
    });
    expect(teamDelete).toHaveBeenCalled();
  });

  it('still refuses either while a competition is live', async () => {
    const { service, teamDelete, memberDelete } = build({
      team: { id: 'team-1', captainId: 'user-1', _count: { members: 1 } },
      competition: { id: 'comp-1', state: CompetitionState.LIVE, maxTeamSize: null },
      membership: { id: 'tm-1' },
      scoreEvents: 0,
    });

    await expect(service.leave('team-1', 'user-1')).rejects.toThrow(/locked while/);
    await expect(service.disband('team-1', 'user-1')).rejects.toThrow(/locked while/);
    expect(teamDelete).not.toHaveBeenCalled();
    expect(memberDelete).not.toHaveBeenCalled();
  });
});

/// F-03: the member count was read in `loadJoinContext` and the insert happened
/// afterwards, so five simultaneous joins into a team capped at two all passed
/// the check. Capacity is not expressible as a unique constraint, so nothing in
/// the schema caught it either.
describe('TeamsService — team size under concurrency', () => {
  function joining(membersNow: number, maxTeamSize: number | null = null) {
    return build({
      // The competition's own cap is passed through so one test can prove it is
      // no longer consulted.
      competition: { id: 'comp-1', state: CompetitionState.REGISTRATION, maxTeamSize },
      team: {
        id: 'team-1',
        captainId: 'captain-1',
        competitionId: 'comp-1',
        name: 'Team Phoenix',
        code: 'ABC234',
        competition: { state: CompetitionState.REGISTRATION },
        // `joinByCode` ends by re-reading the team, which walks `members`.
        members: [],
      },
      memberCount: membersNow,
    });
  }

  it('takes the row lock before counting, so concurrent joins queue', async () => {
    const { service, prisma } = joining(1);

    await service.joinByCode('user-9', { code: 'ABC234' });

    const queryRaw = (prisma as unknown as { $queryRaw: jest.Mock }).$queryRaw;
    expect(queryRaw).toHaveBeenCalled();

    // The lock has to be taken inside the transaction, before the count — a
    // lock after the read protects nothing.
    const transaction = (prisma as unknown as { $transaction: jest.Mock }).$transaction;
    expect(transaction).toHaveBeenCalled();
  });

  it('refuses the join when the team filled up', async () => {
    const { service, memberCreate } = joining(MAX_TEAM_SIZE);

    await expect(service.joinByCode('user-9', { code: 'ABC234' })).rejects.toThrow(/full/i);
    expect(memberCreate).not.toHaveBeenCalled();
  });

  it('allows the join when there is room', async () => {
    const { service, memberCreate } = joining(2);

    await service.joinByCode('user-9', { code: 'ABC234' });

    expect(memberCreate).toHaveBeenCalled();
  });

  // The report this replaced the old rule for. Team Akwannya had two members
  // and read "2 / 1", refusing a third: one member had enrolled in a scratch
  // competition with maxTeamSize 1, and the cap was the smallest among every
  // competition any member had ever entered — archived and draft ones included.
  // A team cannot be shrunk by a competition it is not playing.
  it('ignores a competition that caps its own teams more tightly', async () => {
    const { service, memberCreate } = joining(2, 1);

    await service.joinByCode('user-9', { code: 'ABC234' });

    expect(memberCreate).toHaveBeenCalled();
  });
});

/// The report this change exists for: a test account in team Nexus entered a
/// second competition and the platform did not acknowledge it had a team.
///
/// The cause was that every "my team" question carried a competition. Team
/// membership was unique on (competitionId, userId), so asking for a team in
/// the new competition correctly found none — and the create and join paths
/// then refused, because the one-team rule looked across competitions and did
/// find the old one. Nothing could be done from there.
describe('TeamsService — a team carries across competitions', () => {
  const nexus = {
    id: 'team-nexus',
    name: 'Nexus',
    code: 'NEX123',
    avatarUrl: null,
    captainId: 'user-1',
    createdAt: new Date(),
    members: [{ userId: 'user-1', joinedAt: new Date(), user: { id: 'user-1', profile: null } }],
  };

  it('answers "my team" without being told which competition', async () => {
    const { service, prisma } = build({ membership: { teamId: 'team-nexus' } });
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(nexus);

    // The whole signature change: there is no competition to get wrong.
    await expect(service.myTeam('user-1')).resolves.toMatchObject({ name: 'Nexus' });
  });

  it('lists the one team, with the competitions it is taking part in', async () => {
    const { service, prisma } = build({
      membership: {
        teamId: 'team-nexus',
        team: { id: 'team-nexus', name: 'Nexus', avatarUrl: null },
      },
    });
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(nexus);

    await expect(service.myTeams('user-1')).resolves.toEqual([
      { id: 'team-nexus', name: 'Nexus', avatarUrl: null },
    ]);

    const team = (await service.findOne('team-nexus', 'user-1')) as {
      competitions: { id: string }[];
    };
    expect(team.competitions).toEqual([
      expect.objectContaining({ id: 'comp-1', state: CompetitionState.REGISTRATION }),
    ]);
  });

  it('refuses a second team, naming the one they have rather than a competition', async () => {
    const { service, teamCreate } = build({
      existingMembership: { teamId: 'team-nexus', team: { name: 'Nexus' } },
    });

    // Entering a second competition and reaching for "create a team" now says
    // why there is nothing to create, instead of blaming a competition the
    // participant has never seen.
    await expect(service.create('comp-2', 'user-1', { name: 'Nexus Two' })).rejects.toThrow(
      /already in Nexus/,
    );
    expect(teamCreate).not.toHaveBeenCalled();
  });

  it('ranks a live competition ahead of a finished one', async () => {
    // The team page shows one competition — its leaderboard link and its
    // fixtures — so the order decides which, and "the one being played" is the
    // only useful answer.
    const { service, prisma } = build({ membership: { teamId: 'team-nexus' } });
    (prisma.team.findUnique as jest.Mock).mockResolvedValue(nexus);
    (prisma.competition.findMany as jest.Mock).mockResolvedValue([
      { id: 'old', name: 'Season 1', slug: 's1', state: CompetitionState.ARCHIVED },
      { id: 'now', name: 'Season 2', slug: 's2', state: CompetitionState.LIVE },
    ]);

    const team = (await service.findOne('team-nexus', 'user-1')) as {
      competitions: { id: string }[];
    };
    expect(team.competitions.map((c) => c.id)).toEqual(['now', 'old']);
  });
});
