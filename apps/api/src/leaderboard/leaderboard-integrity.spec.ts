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

describe('standings and integrity strikes', () => {
  it('subtracts strikes from the individual round score, and only when there are some', async () => {
    const { service, text } = capture();
    await service.forCompetition('comp-1');

    const sql = text();
    expect(sql).toContain('integrity_penalty');
    expect(sql).toContain('COALESCE(MAX(ip.penalty), 0)');
    expect(sql).toContain('LEFT JOIN integrity_penalty');
  });

  it('subtracts the members strikes from the team round score and from the tie-break', async () => {
    const { service, text } = capture();
    await service.teamsForCompetition('comp-1');

    const sql = text();
    expect(sql).toContain('team_penalty');
    expect(sql).toContain('COALESCE(tp.penalty, 0)');
    expect(sql).toContain('COALESCE(MAX(ip.penalty), 0)');
    // The team is the one stamped on the event, not today's membership.
    expect(sql).not.toContain('JOIN team_members m ON m."userId" = ip.user_id');
  });

  it('only charges a team for strikes in rounds that count for teams', async () => {
    const { service, text } = capture();
    await service.teamsForCompetition('comp-1');

    expect(text()).toContain(`<> 'INDIVIDUAL'::"ParticipationMode"`);
  });
});
