import { NotFoundException } from '@nestjs/common';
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
  const prisma = {
    competition: { findFirst: jest.fn().mockResolvedValue(competition) },
    scoreEvent: { findMany: scoreFindMany },
    challenge: { findMany: jest.fn().mockResolvedValue([{ id: 'c1', title: 'Two Sum' }]) },
  } as unknown as PrismaService;
  const service = new PublicService(prisma, {} as LeaderboardService, {} as MatchupsService);
  return { service, scoreFindMany, challengeFindMany: prisma.challenge.findMany as jest.Mock };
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
