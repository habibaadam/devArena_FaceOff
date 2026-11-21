import { CompetitionState } from '@prisma/client';
import { LeaderboardService } from './leaderboard.service';
import type { PrismaService } from '../prisma/prisma.service';

/// What each standings query is built from, read back out of the call. A mocked
/// `$queryRaw` cannot run SQL, so this guards the shape; the arithmetic is
/// checked against a real database in the manual test pass.
function capture() {
  const queryRaw = jest.fn().mockResolvedValue([]);
  const prisma = {
    $queryRaw: queryRaw,
    competition: {
      findFirst: jest.fn().mockResolvedValue({
        id: 'comp-1',
        name: 'Face-Off',
        state: CompetitionState.LIVE,
        rounds: [],
      }),
    },
  } as unknown as PrismaService;

  const text = () => {
    const [strings, ...values] = queryRaw.mock.calls[0];
    const nested = values
      .filter((v: unknown): v is { sql: string } => typeof v === 'object' && v !== null && 'sql' in v)
      .map((v: { sql: string }) => v.sql);
    return [...(strings as string[]), ...nested].join('\n');
  };
  return { service: new LeaderboardService(prisma), text };
}

describe('standings and organizer score adjustments', () => {
  it('adds a team its adjustments, in percentage points, after the rounds are floored', async () => {
    const { service, text } = capture();
    await service.teamsForCompetition('comp-1');

    const sql = text();
    expect(sql).toContain('FROM score_adjustments');
    // Points are stored as the board shows them (-0.5 is half a point), so the
    // standings divide by 100 to land in the same units as a round's score.
    expect(sql).toMatch(/SUM\(sa\.points\)[\s\S]*\/ 100/);
    // Only this competition's rows, for this team.
    expect(sql).toContain('sa."teamId" = t.id');
    expect(sql).toContain('sa."competitionId"');
  });

  it('never lets an adjustment take a team below zero', async () => {
    const { service, text } = capture();
    await service.teamsForCompetition('comp-1');

    expect(text()).toMatch(/GREATEST\(\s*0,\s*COALESCE\(SUM\(pr\.round_score\), 0\)/);
  });

  it('leaves the individual board alone: an adjustment belongs to a team', async () => {
    const { service, text } = capture();
    await service.forCompetition('comp-1');

    expect(text()).not.toContain('score_adjustments');
  });
});
