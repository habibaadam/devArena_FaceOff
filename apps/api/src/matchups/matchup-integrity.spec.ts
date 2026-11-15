import { ParticipationMode, Prisma } from '@prisma/client';
import { MatchupsService } from './matchups.service';
import type { PrismaService } from '../prisma/prisma.service';

interface Setup {
  best?: number;
  events?: number;
  members?: number;
  roundsWithDetection?: boolean;
}

function build({ best = 0.25, events = 3, members = 1, roundsWithDetection = true }: Setup = {}) {
  const prisma = {
    matchup: {
      findMany: jest.fn().mockResolvedValue([
        {
          id: 'm1',
          roundId: null,
          orderIndex: 0,
          teamA: { id: 'team-a', name: 'Nexus', avatarUrl: null },
          teamB: { id: 'team-b', name: 'Akwannya', avatarUrl: null },
        },
      ]),
    },
    scoreEvent: {
      groupBy: jest.fn().mockResolvedValue([
        { teamId: 'team-a', roundId: 'r1', challengeId: 'c1', _max: { weightedScore: best } },
        { teamId: 'team-b', roundId: 'r1', challengeId: 'c1', _max: { weightedScore: best } },
      ]),
      findMany: jest.fn().mockResolvedValue([]),
    },
    teamMember: {
      groupBy: jest.fn().mockResolvedValue([]),
      findMany: jest.fn().mockResolvedValue([{ teamId: 'team-a', userId: 'u1' }]),
    },
    round: {
      findMany: jest.fn().mockResolvedValue(
        roundsWithDetection
          ? [
              {
                id: 'r1',
                weight: new Prisma.Decimal(0.25),
                integrityPenaltyPercent: 2,
                integrityFreeWarnings: 1,
              },
            ]
          : [],
      ),
    },
    integrityEvent: {
      groupBy: jest.fn().mockResolvedValue(
        Array.from({ length: members }, (_, i) => ({
          teamId: 'team-a',
          userId: `u${i + 1}`,
          roundId: 'r1',
          _count: { _all: events },
        })),
      ),
    },
  } as unknown as PrismaService;

  return { service: new MatchupsService(prisma), prisma };
}

describe('matchup scores and integrity strikes', () => {
  it('subtracts the percent of the round share for each strike beyond the free warning', async () => {
    const { service } = build({ events: 3 });

    const [fixture] = await service.list('comp-1');

    // 3 events, 1 free: 2 strikes at 2% of a 0.25 round is 0.01.
    expect(fixture.a.score).toBeCloseTo(0.24);
    expect(fixture.b.score).toBeCloseTo(0.25);
  });

  it('leaves the scores alone and asks nothing more when no round checks for it', async () => {
    const { service, prisma } = build({ roundsWithDetection: false });

    const [fixture] = await service.list('comp-1');

    expect(fixture.a.score).toBeCloseTo(0.25);
    expect(prisma.integrityEvent.groupBy).not.toHaveBeenCalled();
  });

  it('never takes a round below zero', async () => {
    const { service } = build({ best: 0.005, events: 4 });

    const [fixture] = await service.list('comp-1');

    expect(fixture.a.score).toBe(0);
  });

  it('does not count waived events', async () => {
    const { service, prisma } = build();

    await service.list('comp-1');

    const where = (prisma.integrityEvent.groupBy as jest.Mock).mock.calls[0][0].where;
    expect(where).toMatchObject({ waivedAt: null });
  });

  it('only looks at rounds where teams are scored', async () => {
    const { service, prisma } = build();

    await service.list('comp-1');

    const where = (prisma.round.findMany as jest.Mock).mock.calls[0][0].where;
    expect(where.participationMode).toEqual({ not: ParticipationMode.INDIVIDUAL });
    expect(where.integrityPenaltyPercent).toEqual({ not: null });
  });

  it('reads the team stamped on the event, never today\'s membership', async () => {
    const { service, prisma } = build();

    await service.list('comp-1');

    const args = (prisma.integrityEvent.groupBy as jest.Mock).mock.calls[0][0];
    expect(args.by).toContain('teamId');
    expect(args.where.teamId).toEqual({ in: ['team-a', 'team-b'] });
    expect(prisma.teamMember.findMany).not.toHaveBeenCalled();
  });

  it('caps the whole team at ten percent of the round weight, however many members lose points', async () => {
    // Four members, 21 events each: each is at the 10% cap (0.025), and the
    // team's total is capped at 0.025 as well, not 0.1.
    const { service } = build({ best: 0.25, events: 21, members: 4 });

    const [fixture] = await service.list('comp-1');

    // 0.225 shows as 0.23 (the card rounds to two places). Uncapped it would be 0.15.
    expect(fixture.a.score).toBe(0.23);
  });
});
