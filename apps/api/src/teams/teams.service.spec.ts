import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { CompetitionState, Prisma } from '@prisma/client';
import { TeamsService } from './teams.service';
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

  const prisma = {
    competition: {
      findUnique: jest.fn().mockResolvedValue(
        'competition' in over ? over.competition : COMPETITION,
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
      findUnique: jest
        .fn()
        .mockResolvedValue('membership' in over ? over.membership : over.existingMembership ?? null),
      // The one-team rule looks across competitions now, so the join check uses
      // findFirst and needs the team and competition names for its message.
      findFirst: jest.fn().mockResolvedValue(
        over.existingMembership
          ? {
              teamId: 'other-team',
              competitionId: 'comp-1',
              team: { name: 'Team Elsewhere', competition: { name: 'Another Season' } },
              ...over.existingMembership,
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
    expect(data.members.create).toMatchObject({ userId: 'user-1', competitionId: 'comp-1' });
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

  it('names the team and competition that is blocking the join', async () => {
    const { service } = build({
      existingMembership: {
        teamId: 'team-9',
        competitionId: 'other-comp',
        team: { name: 'Team Cloud', competition: { name: 'Season 1' } },
      },
    });

    // Being told "you are already in a team" while looking at a competition you
    // have never joined is what made this hard to diagnose in the first place.
    await expect(service.create('comp-1', 'user-1', { name: 'X' })).rejects.toThrow(
      /Team Cloud.*Season 1/,
    );
  });

  it('ignores a team from a competition that has finished', async () => {
    // Captaining last season's team must not lock anyone out of this one. The
    // query filters finished competitions out, so nothing is found here.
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
    teamCreate.mockRejectedValue(conflict(['competitionId', 'name']));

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

  it('refuses to exceed the competition team size cap', async () => {
    const { service } = build({
      team: { id: 'team-1', competitionId: 'comp-1', name: 'Phoenix' },
      competition: { ...COMPETITION, maxTeamSize: 3 },
      memberCount: 3,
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

  it('refuses leave', async () => {
    const { service } = build({ team: liveTeam, membership: { id: 'tm-2' } });
    await expect(service.leave('team-1', 'user-2')).rejects.toThrow(ForbiddenException);
    await expect(service.leave('team-1', 'user-2')).rejects.toThrow(/locked while/);
  });

  it('refuses disband', async () => {
    const { service, teamDelete } = build({ team: liveTeam });
    await expect(service.disband('team-1', 'user-1')).rejects.toThrow(ForbiddenException);
    expect(teamDelete).not.toHaveBeenCalled();
  });

  it('refuses removing a member', async () => {
    const { service, memberDelete } = build({ team: liveTeam, membership: { id: 'tm-2' } });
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
      competition: { ...COMPETITION, maxTeamSize: 3 },
      memberCount: 3,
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
      competition: { ...COMPETITION, maxTeamSize: 3 },
      memberCount: 3,
    });

    await expect(service.requestToJoin('team-1', 'user-2')).rejects.toThrow(/full/i);
    expect(requestUpsert).not.toHaveBeenCalled();
  });

  it('refuses when the requester has not joined the competition', async () => {
    const { service, requestUpsert } = build({ team: TEAM, enrolled: null });

    await expect(service.requestToJoin('team-1', 'user-2')).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(requestUpsert).not.toHaveBeenCalled();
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
      data: { teamId: 'team-1', userId: 'user-2', competitionId: 'comp-1' },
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
      competition: { ...COMPETITION, maxTeamSize: 3 },
      memberCount: 3,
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

    const teams = teamCreateMany.mock.calls[0][0].data as Array<Record<string, string>>;
    expect(teams).toEqual([
      expect.objectContaining({ competitionId: 'comp-1', name: 'Ama Mensah', captainId: 'u1' }),
      expect.objectContaining({ competitionId: 'comp-1', name: 'Kofi Boateng', captainId: 'u2' }),
    ]);

    // Every team gets exactly its captain as a member, and the membership row
    // carries the competition so the database can keep enforcing one team each.
    const members = memberCreateMany.mock.calls[0][0].data as Array<Record<string, string>>;
    expect(members).toEqual([
      { teamId: teams[0].id, userId: 'u1', competitionId: 'comp-1' },
      { teamId: teams[1].id, userId: 'u2', competitionId: 'comp-1' },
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

    expect(teamCreateMany.mock.calls[0][0].data[0]).toEqual(
      expect.objectContaining({ name: 'Solo competitor' }),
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

/// F-02: `assertMembershipMutable` tested only for LIVE, so once a competition
/// reached COMPLETED a captain could delete the team. `ScoreEvent.team` is
/// `onDelete: SetNull` and the team board reads `FROM teams`, so the team
/// vanished from the published standings while the members' own scores stayed.
describe('TeamsService — membership after the event', () => {
  const asCaptain = (state: CompetitionState) =>
    build({
      team: {
        id: 'team-1',
        captainId: 'user-1',
        competitionId: 'comp-1',
        _count: { members: 3 },
        competition: { state },
      },
      competition: { id: 'comp-1', state, maxTeamSize: null },
      membership: { id: 'tm-1' },
    });

  it.each([CompetitionState.COMPLETED, CompetitionState.ARCHIVED])(
    'refuses to disband once the competition is %s',
    async (state) => {
      const { service, teamDelete } = asCaptain(state);

      await expect(service.disband('team-1', 'user-1')).rejects.toBeInstanceOf(
        ForbiddenException,
      );
      await expect(service.disband('team-1', 'user-1')).rejects.toThrow(/has finished/i);
      expect(teamDelete).not.toHaveBeenCalled();
    },
  );

  // Same hole by a second door: leaving a one-member team deletes it, and
  // `ensureSoloTeams` means every solo competitor is the captain of one.
  it.each([CompetitionState.COMPLETED, CompetitionState.ARCHIVED])(
    'refuses to leave once the competition is %s',
    async (state) => {
      const { service, teamDelete, memberDelete } = asCaptain(state);

      await expect(service.leave('team-1', 'user-1')).rejects.toBeInstanceOf(ForbiddenException);
      expect(teamDelete).not.toHaveBeenCalled();
      expect(memberDelete).not.toHaveBeenCalled();
    },
  );

  it('still allows disbanding while registration is open', async () => {
    const { service, teamDelete } = asCaptain(CompetitionState.REGISTRATION);

    await expect(service.disband('team-1', 'user-1')).resolves.toEqual(
      expect.objectContaining({ disbanded: true }),
    );
    expect(teamDelete).toHaveBeenCalled();
  });
});

/// F-03: the member count was read in `loadJoinContext` and the insert happened
/// afterwards, so five simultaneous joins into a team capped at two all passed
/// the check. Capacity is not expressible as a unique constraint, so nothing in
/// the schema caught it either.
describe('TeamsService — team size under concurrency', () => {
  function joining(maxTeamSize: number | null, membersNow: number) {
    return build({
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
    const { service, prisma } = joining(4, 1);

    await service.joinByCode('user-9', { code: 'ABC234' });

    const queryRaw = (prisma as unknown as { $queryRaw: jest.Mock }).$queryRaw;
    expect(queryRaw).toHaveBeenCalled();

    // The lock has to be taken inside the transaction, before the count — a
    // lock after the read protects nothing.
    const transaction = (prisma as unknown as { $transaction: jest.Mock }).$transaction;
    expect(transaction).toHaveBeenCalled();
  });

  it('refuses the join when the team filled up', async () => {
    const { service, memberCreate } = joining(2, 2);

    await expect(service.joinByCode('user-9', { code: 'ABC234' })).rejects.toThrow(/full/i);
    expect(memberCreate).not.toHaveBeenCalled();
  });

  it('allows the join when there is room', async () => {
    const { service, memberCreate } = joining(4, 2);

    await service.joinByCode('user-9', { code: 'ABC234' });

    expect(memberCreate).toHaveBeenCalled();
  });

  it('skips the capacity check when the competition sets no limit', async () => {
    const { service, memberCreate } = joining(null, 50);

    await service.joinByCode('user-9', { code: 'ABC234' });

    expect(memberCreate).toHaveBeenCalled();
  });
});
