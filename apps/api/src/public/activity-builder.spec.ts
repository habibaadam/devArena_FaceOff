import { ActivityBuilder } from './activity-builder';
import type { PrismaService } from '../prisma/prisma.service';

const scoreRow = (over: Record<string, unknown> = {}) => ({
  id: 'score-1',
  updatedAt: new Date('2026-01-01T10:00:00Z'),
  rawScore: 1,
  source: 'CODING',
  challengeId: 'ch-1',
  user: { profile: { displayName: 'Ama' } },
  team: { name: 'Team A', avatarUrl: 'https://img/a.png' },
  round: { name: 'Round 1' },
  ...over,
});

function makeBuilder(opts: {
  score?: unknown;
  membership?: unknown;
  round?: unknown;
} = {}) {
  const prisma = {
    scoreEvent: { findUnique: jest.fn().mockResolvedValue(opts.score ?? null) },
    challenge: { findMany: jest.fn().mockResolvedValue([{ id: 'ch-1', title: 'Two Sum' }]) },
    teamMember: { findUnique: jest.fn().mockResolvedValue(opts.membership ?? null) },
    round: { findUnique: jest.fn().mockResolvedValue(opts.round ?? { name: 'Round 2' }) },
  };
  return { builder: new ActivityBuilder(prisma as unknown as PrismaService), prisma };
}

describe('ActivityBuilder.fromScore', () => {
  it('redacts an MCQ row and never looks up its question title', async () => {
    const { builder, prisma } = makeBuilder({ score: scoreRow({ source: 'MCQ', rawScore: 1 }) });

    const item = await builder.fromScore('score-1');

    expect(item).toEqual(
      expect.objectContaining({ id: 'score-1', kind: 'answer', segment: 'MCQ', who: 'Ama' }),
    );
    expect(item).not.toHaveProperty('points');
    expect(item).not.toHaveProperty('challenge');
    expect(prisma.challenge.findMany).not.toHaveBeenCalled();
  });

  it('gives a coding row its challenge title and points', async () => {
    const { builder } = makeBuilder({ score: scoreRow({ rawScore: 2.5 }) });

    const item = await builder.fromScore('score-1');

    expect(item).toEqual({
      id: 'score-1',
      at: '2026-01-01T10:00:00.000Z',
      kind: 'solve',
      segment: 'CODING',
      who: 'Ama',
      team: { name: 'Team A', avatarUrl: 'https://img/a.png' },
      round: 'Round 1',
      challenge: 'Two Sum',
      points: 2.5,
    });
  });

  it('skips a coding row that scored nothing, as the polled feed does', async () => {
    const { builder } = makeBuilder({ score: scoreRow({ rawScore: 0 }) });
    expect(await builder.fromScore('score-1')).toBeNull();
  });

  it('returns null for a missing row or one without a team', async () => {
    expect(await makeBuilder().builder.fromScore('gone')).toBeNull();
    expect(await makeBuilder({ score: scoreRow({ team: null }) }).builder.fromScore('score-1')).toBeNull();
  });
});

describe('ActivityBuilder.presence', () => {
  const membership = {
    team: { name: 'Team A', avatarUrl: null },
    user: { profile: { displayName: 'Ama' } },
  };

  it('announces a start with its segment and the attempt id, never the user id', async () => {
    const { builder, prisma } = makeBuilder({ membership, round: { name: 'Round 2' } });

    const item = await builder.presence({
      kind: 'start',
      id: 'attempt-7',
      competitionId: 'comp-1',
      userId: 'user-secret-42',
      roundId: 'round-2',
      segment: 'DEBUGGING',
    });

    expect(item).toEqual(
      expect.objectContaining({
        id: 'attempt-7',
        kind: 'start',
        segment: 'DEBUGGING',
        who: 'Ama',
        team: { name: 'Team A', avatarUrl: null },
        round: 'Round 2',
      }),
    );
    expect(item).not.toHaveProperty('challenge');
    expect(item).not.toHaveProperty('points');
    expect(JSON.stringify(item)).not.toContain('user-secret-42');
    expect(prisma.teamMember.findUnique).toHaveBeenCalledWith(
      expect.objectContaining({ where: { userId: 'user-secret-42' } }),
    );
  });

  it('announces a join with no round', async () => {
    const { builder, prisma } = makeBuilder({ membership });

    const item = await builder.presence({
      kind: 'join',
      id: 'participant-3',
      competitionId: 'comp-1',
      userId: 'user-secret-42',
    });

    expect(item).toEqual(expect.objectContaining({ id: 'participant-3', kind: 'join', round: '' }));
    expect(JSON.stringify(item)).not.toContain('user-secret-42');
    expect(prisma.round.findUnique).not.toHaveBeenCalled();
  });

  it('returns null for someone without a team', async () => {
    const { builder } = makeBuilder({ membership: null });

    const item = await builder.presence({
      kind: 'join',
      id: 'participant-3',
      competitionId: 'comp-1',
      userId: 'user-1',
    });

    expect(item).toBeNull();
  });
});
