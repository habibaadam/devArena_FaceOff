import { MatchupsService } from './matchups.service';
import type { PrismaService } from '../prisma/prisma.service';

/// A team's score is its BEST result on each challenge, summed.
///
/// It was the plain sum of every member's score events, which paid a team for
/// duplicating work: three teammates answering the same question gave the team
/// three times the points, and a team that split three challenges one each
/// scored a third of what the same team scored by all doing all three. That
/// taxed exactly the coordination mixed rounds exist to reward.
///
/// Tested here rather than on the leaderboard because the leaderboard does it
/// in SQL (`DISTINCT ON`), which a mocked `$queryRaw` cannot exercise. This is
/// the same rule in TypeScript, and the two must agree or a fixture and the
/// board will disagree about who is winning.
function build(
  bests: { teamId: string | null; challengeId: string; max: number | null }[],
  solved: { teamId: string | null; challengeId: string }[] = [],
) {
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
      groupBy: jest.fn().mockResolvedValue(
        bests.map((b) => ({
          teamId: b.teamId,
          challengeId: b.challengeId,
          _max: { weightedScore: b.max },
        })),
      ),
      findMany: jest.fn().mockResolvedValue(solved),
    },
    teamMember: {
      groupBy: jest.fn().mockResolvedValue([
        { teamId: 'team-a', _count: { _all: 3 } },
        { teamId: 'team-b', _count: { _all: 1 } },
      ]),
    },
  } as unknown as PrismaService;

  return new MatchupsService(prisma);
}

describe('MatchupsService — a team scores its best work, not everyone\'s', () => {
  it('counts one challenge once however many members did it', async () => {
    // groupBy already collapses the three members into one row per challenge;
    // this asserts the reduce does not then re-add them.
    const service = build([
      { teamId: 'team-a', challengeId: 'c1', max: 0.25 },
      { teamId: 'team-b', challengeId: 'c1', max: 0.25 },
    ]);

    const [fixture] = await service.list('comp-1');

    // A three-person team and a one-person team that each solved the same
    // single challenge are level. Under the old sum the first read as 0.75.
    expect(fixture.a.score).toBeCloseTo(0.25);
    expect(fixture.b.score).toBeCloseTo(0.25);
  });

  it('sums across different challenges, so dividing the work pays', async () => {
    const service = build([
      { teamId: 'team-a', challengeId: 'c1', max: 0.25 },
      { teamId: 'team-a', challengeId: 'c2', max: 0.25 },
      { teamId: 'team-a', challengeId: 'c3', max: 0.25 },
      { teamId: 'team-b', challengeId: 'c1', max: 0.25 },
    ]);

    const [fixture] = await service.list('comp-1');

    // The point of the change: a team of three covering three challenges beats
    // a team that duplicated one.
    expect(fixture.a.score).toBeCloseTo(0.75);
    expect(fixture.b.score).toBeCloseTo(0.25);
  });

  it('takes the best attempt when members differ on the same challenge', async () => {
    // _max is what the query asks for; this pins that nothing averages or adds.
    const service = build([{ teamId: 'team-a', challengeId: 'c1', max: 0.4 }]);

    const [fixture] = await service.list('comp-1');
    expect(fixture.a.score).toBeCloseTo(0.4);
  });

  it('reads a team with no events as zero rather than omitting the fixture', async () => {
    const service = build([{ teamId: 'team-a', challengeId: 'c1', max: 0.25 }]);

    const [fixture] = await service.list('comp-1');
    expect(fixture.b.score).toBe(0);
    expect(fixture.b.name).toBe('Akwannya');
  });

  it('ignores a null teamId instead of crediting it to somebody', async () => {
    // Events can carry no team: an INDIVIDUAL round records none, and a member
    // who has left their team cannot be attributed.
    const service = build([
      { teamId: null, challengeId: 'c1', max: 0.5 },
      { teamId: 'team-a', challengeId: 'c1', max: 0.25 },
    ]);

    const [fixture] = await service.list('comp-1');
    expect(fixture.a.score).toBeCloseTo(0.25);
  });

  it('counts solved challenges distinctly', async () => {
    const service = build(
      [{ teamId: 'team-a', challengeId: 'c1', max: 0.25 }],
      // Two members solved the same challenge; a re-grade also upserts.
      [
        { teamId: 'team-a', challengeId: 'c1' },
        { teamId: 'team-a', challengeId: 'c1' },
        { teamId: 'team-a', challengeId: 'c2' },
      ],
    );

    const [fixture] = await service.list('comp-1');
    expect(fixture.a.solved).toBe(2);
  });
});
