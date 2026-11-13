import { Logger, NotFoundException } from '@nestjs/common';
import { PublicService } from './public.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { LeaderboardService } from '../leaderboard/leaderboard.service';
import type { MatchupsService } from '../matchups/matchups.service';

const COMPETITION = { id: 'comp-1', slug: 'face-off', name: 'Face-Off', description: null, state: 'LIVE' };

const row = (over: Record<string, unknown> = {}) => ({
  id: 'e1',
  updatedAt: new Date('2026-01-01T10:00:00Z'),
  rawScore: 1,
  source: 'CODING',
  challengeId: 'c1',
  user: { profile: { displayName: 'Ama' } },
  team: { name: 'Team A', avatarUrl: null },
  round: { name: 'Round 1' },
  ...over,
});

function makeService(rows: unknown[], competition: unknown = COMPETITION) {
  const scoreFindMany = jest.fn().mockResolvedValue(rows);
  const competitionFindFirst = jest.fn().mockResolvedValue(competition);
  const prisma = {
    competition: { findFirst: competitionFindFirst },
    scoreEvent: { findMany: scoreFindMany },
    challenge: { findMany: jest.fn().mockResolvedValue([{ id: 'c1', title: 'Two Sum' }]) },
  } as unknown as PrismaService;
  const service = new PublicService(prisma, {} as LeaderboardService, {} as MatchupsService);
  return {
    service,
    scoreFindMany,
    competitionFindFirst,
    challengeFindMany: prisma.challenge.findMany as jest.Mock,
  };
}

describe('PublicService.events', () => {
  it('reports an MCQ row as an answer with no challenge or points, whatever its score', async () => {
    const { service } = makeService([
      row({ id: 'm1', source: 'MCQ', rawScore: 1 }),
      row({ id: 'm2', source: 'MCQ', rawScore: 0 }),
      row({ id: 'm3', source: 'MCQ', rawScore: -0.25 }),
    ]);
    const { events } = await service.events('face-off');

    expect(events).toHaveLength(3);
    for (const e of events) {
      expect(e.kind).toBe('answer');
      expect(e.segment).toBe('MCQ');
      expect(e).not.toHaveProperty('challenge');
      expect(e).not.toHaveProperty('points');
    }
    expect(Object.keys(events[0])).toEqual(Object.keys(events[1]));
  });

  it('keeps challenge and points on a coding row as a solve', async () => {
    const { service } = makeService([row()]);
    const { events } = await service.events('face-off');

    expect(events[0]).toMatchObject({
      kind: 'solve',
      segment: 'CODING',
      challenge: 'Two Sum',
      points: 1,
      who: 'Ama',
      round: 'Round 1',
      team: { name: 'Team A', avatarUrl: null },
    });
  });

  it('queries every MCQ row but only positive coding rows', async () => {
    const { service, scoreFindMany } = makeService([]);
    await service.events('face-off');

    const where = scoreFindMany.mock.calls[0][0].where;
    expect(where.competitionId).toBe('comp-1');
    expect(where.OR).toEqual([{ source: 'MCQ' }, { source: 'CODING', rawScore: { gt: 0 } }]);
    expect(where).not.toHaveProperty('rawScore');
  });

  it('applies the since cursor and page size', async () => {
    const { service, scoreFindMany } = makeService([]);
    await service.events('face-off', '2026-01-01T00:00:00Z');

    const args = scoreFindMany.mock.calls[0][0];
    expect(args.where.updatedAt).toEqual({ gt: new Date('2026-01-01T00:00:00Z') });
    expect(args.take).toBe(20);
  });

  it('looks up titles for coding rows only, and skips the query when there are none', async () => {
    const mixed = makeService([row({ challengeId: 'c1' }), row({ id: 'm', source: 'MCQ', challengeId: 'q9' })]);
    await mixed.service.events('face-off');
    expect(mixed.challengeFindMany.mock.calls[0][0].where.id).toEqual({ in: ['c1'] });

    const mcqOnly = makeService([row({ source: 'MCQ', challengeId: 'q9' })]);
    await mcqOnly.service.events('face-off');
    expect(mcqOnly.challengeFindMany).not.toHaveBeenCalled();
  });

  it('throws NotFoundException for a non-public slug', async () => {
    const { service } = makeService([], null);
    await expect(service.events('nope')).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('PublicService.spotlights', () => {
  const NOW = new Date('2026-01-01T10:05:00Z');
  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => jest.useRealTimers());

  const solve = (over: Record<string, unknown> = {}) =>
    row({ timeToSolveMs: 90_000, ...over });

  it('asks only for positive coding rows, newest first, capped', async () => {
    const { service, scoreFindMany } = makeService([]);
    await service.spotlights('face-off');

    const args = scoreFindMany.mock.calls[0][0];
    expect(args.where).toMatchObject({
      competitionId: 'comp-1',
      source: 'CODING',
      rawScore: { gt: 0 },
    });
    expect(args.orderBy).toEqual({ updatedAt: 'desc' });
    expect(args.take).toBe(500);
  });

  it('builds spotlights from the rows with names and titles, and no ids', async () => {
    const { service } = makeService([solve()]);
    const { spotlights } = await service.spotlights('face-off');

    expect(spotlights.map((s) => s.kind)).toEqual(['fastest', 'hot']);
    expect(spotlights[0]).toEqual({
      kind: 'fastest',
      who: 'Ama',
      team: 'Team A',
      headline: '1m 30s',
      detail: 'Two Sum, quickest on the field',
    });
  });

  it('leaves out rows with no team', async () => {
    const { service } = makeService([solve({ team: null })]);
    expect((await service.spotlights('face-off')).spotlights).toEqual([]);
  });

  it('throws NotFoundException for a non-public slug', async () => {
    const { service } = makeService([], null);
    await expect(service.spotlights('nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('serves repeat calls from a 5 second cache, then refreshes', async () => {
    const { service, scoreFindMany } = makeService([solve()]);
    await service.spotlights('face-off');
    await service.spotlights('face-off');
    // One refresh is two queries: coding solves, then MCQ answers for the pace card.
    expect(scoreFindMany).toHaveBeenCalledTimes(2);

    jest.setSystemTime(new Date(NOW.getTime() + 5_001));
    await service.spotlights('face-off');
    expect(scoreFindMany).toHaveBeenCalledTimes(4);
  });

  it('asks for MCQ answers without selecting a score, question or correctness', async () => {
    const { service, scoreFindMany } = makeService([solve()]);
    await service.spotlights('face-off');

    const mcq = scoreFindMany.mock.calls[1][0];
    expect(mcq.where.source).toBe('MCQ');
    expect(Object.keys(mcq.select).sort()).toEqual(['team', 'updatedAt', 'user']);
  });

  it('still 404s a non-public slug while another is cached', async () => {
    const { service, competitionFindFirst } = makeService([solve()]);
    await service.spotlights('face-off');
    competitionFindFirst.mockResolvedValue(null);
    await expect(service.spotlights('nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('keeps a separate cache entry per competition', async () => {
    const { service, scoreFindMany, competitionFindFirst } = makeService([solve()]);
    await service.spotlights('face-off');

    competitionFindFirst.mockResolvedValue({ ...COMPETITION, id: 'comp-2', slug: 'rematch' });
    scoreFindMany.mockResolvedValue([solve({ user: { profile: { displayName: 'Kofi' } } })]);
    const other = await service.spotlights('rematch');

    expect(scoreFindMany).toHaveBeenCalledTimes(4);
    expect(scoreFindMany.mock.calls[2][0].where.competitionId).toBe('comp-2');
    expect(other.spotlights[0].who).toBe('Kofi');
  });
});

describe('PublicService.history', () => {
  const NOW = new Date('2026-01-01T12:00:00Z');
  const WINDOW_START = new Date(NOW.getTime() - 40 * 60_000);

  beforeEach(() => {
    jest.useFakeTimers();
    jest.setSystemTime(NOW);
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const histRow = (over: Record<string, unknown> = {}) => ({
    teamId: 'team-a',
    roundId: 'r1',
    challengeId: 'c1',
    weightedScore: '0.5',
    updatedAt: new Date(NOW.getTime() - 60_000),
    ...over,
  });

  const group = (over: Record<string, unknown> = {}) => ({
    teamId: 'team-a',
    roundId: 'r1',
    challengeId: 'c1',
    _max: { weightedScore: '0.5' },
    ...over,
  });

  function makeHistory(rows: unknown[], baseline: unknown[] = []) {
    const { service, scoreFindMany, competitionFindFirst } = makeService(rows);
    const groupBy = jest.fn().mockResolvedValue(baseline);
    (service as unknown as { prisma: { scoreEvent: { groupBy: jest.Mock } } }).prisma.scoreEvent.groupBy =
      groupBy;
    const teamsForCompetition = jest.fn().mockResolvedValue({
      rows: [{ teamId: 'team-a' }, { teamId: 'team-b' }],
    });
    (service as unknown as { leaderboard: unknown }).leaderboard = { teamsForCompetition };
    return { service, scoreFindMany, competitionFindFirst, groupBy };
  }

  it('404s for a non-public slug', async () => {
    const { service, competitionFindFirst } = makeHistory([]);
    competitionFindFirst.mockResolvedValue(null);
    await expect(service.history('nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('counts baseline bests older than the window in every point, and in-window events build on them', async () => {
    const { service, groupBy } = makeHistory(
      [
        // Improves c1 (0.5 -> 0.75) 10 minutes ago, and adds c2.
        histRow({ weightedScore: '0.75', updatedAt: new Date(NOW.getTime() - 10 * 60_000) }),
        histRow({ challengeId: 'c2', weightedScore: '0.25', updatedAt: new Date(NOW.getTime() - 10 * 60_000) }),
      ],
      [group({ _max: { weightedScore: '0.5' } })],
    );
    const { points } = await service.history('face-off');

    expect(groupBy.mock.calls[0][0]).toMatchObject({
      by: ['teamId', 'roundId', 'challengeId'],
      where: { competitionId: 'comp-1', teamId: { not: null }, updatedAt: { lt: WINDOW_START } },
      _max: { weightedScore: true },
    });
    expect(points[0].scores['team-a']).toBe(0.5);
    expect(points[29].scores['team-a']).toBe(0.5);
    expect(points[30].scores['team-a']).toBe(1);
    expect(points.at(-1)!.scores['team-a']).toBe(1);
  });

  it('queries the window with gte and selects only five fields', async () => {
    const { service, scoreFindMany } = makeHistory([histRow()]);
    await service.history('face-off');

    const query = scoreFindMany.mock.calls[0][0];
    expect(query.where).toEqual({
      competitionId: 'comp-1',
      teamId: { not: null },
      updatedAt: { gte: WINDOW_START },
    });
    expect(Object.keys(query.select).sort()).toEqual([
      'challengeId',
      'roundId',
      'teamId',
      'updatedAt',
      'weightedScore',
    ]);
  });

  it('warns once and still returns when the in-window rows hit the cap', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service } = makeHistory(Array.from({ length: 5000 }, () => histRow()));
    const { points } = await service.history('face-off');

    expect(warn).toHaveBeenCalledTimes(1);
    expect(points).toHaveLength(41);
  });

  it('does not warn below the cap', async () => {
    const warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const { service } = makeHistory([histRow()]);
    await service.history('face-off');
    expect(warn).not.toHaveBeenCalled();
  });

  it('counts MCQ rows but exposes only ids, timestamps and totals', async () => {
    const { service } = makeHistory(
      [histRow({ challengeId: 'q1', weightedScore: '0.25', source: 'MCQ', isCorrect: true, userId: 'u1' })],
      [group()],
    );
    const { points } = await service.history('face-off');

    expect(points.at(-1)!.scores).toEqual({ 'team-a': 0.75, 'team-b': 0 });
    expect(Object.keys(points[0]).sort()).toEqual(['at', 'scores']);
    expect(JSON.stringify(points)).not.toMatch(/u1|isCorrect|MCQ/);
  });

  it('caches for 5 seconds, with a separate entry per competition', async () => {
    const { service, scoreFindMany, competitionFindFirst, groupBy } = makeHistory([histRow()]);
    await service.history('face-off');
    await service.history('face-off');
    expect(scoreFindMany).toHaveBeenCalledTimes(1);
    expect(groupBy).toHaveBeenCalledTimes(1);

    competitionFindFirst.mockResolvedValue({ ...COMPETITION, id: 'comp-2', slug: 'rematch' });
    await service.history('rematch');
    expect(scoreFindMany).toHaveBeenCalledTimes(2);
    expect(scoreFindMany.mock.calls[1][0].where.competitionId).toBe('comp-2');
  });
});

describe('PublicService.live', () => {
  it('returns each round weight as a number and nothing more than the public fields', async () => {
    const { service } = makeService([]);
    const roundFindMany = jest.fn().mockResolvedValue([
      {
        id: 'r1',
        name: 'Round 1',
        state: 'LIVE',
        orderIndex: 0,
        durationSeconds: 1800,
        weight: { toString: () => '0.2500' },
        _count: { challenges: 20 },
      },
    ]);
    const internals = service as unknown as {
      prisma: Record<string, unknown>;
      matchups: unknown;
      field: unknown;
    };
    internals.prisma.round = { findMany: roundFindMany };
    internals.matchups = { list: jest.fn().mockResolvedValue([]) };
    internals.field = jest.fn().mockResolvedValue(null);

    const live = await service.live('face-off');

    expect(roundFindMany.mock.calls[0][0].select).toEqual({
      id: true,
      name: true,
      state: true,
      orderIndex: true,
      durationSeconds: true,
      weight: true,
      _count: { select: { challenges: true } },
    });
    expect(live.rounds[0].weight).toBe(0.25);
    expect(Object.keys(live.rounds[0]).sort()).toEqual(
      ['_count', 'durationSeconds', 'id', 'name', 'orderIndex', 'state', 'weight'],
    );
    expect(live.currentRound?.weight).toBe(0.25);
  });
});
