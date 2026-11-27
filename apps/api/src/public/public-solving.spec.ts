import { NotFoundException } from '@nestjs/common';
import { RoundState } from '@prisma/client';
import { PublicService } from './public.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { LeaderboardService } from '../leaderboard/leaderboard.service';
import type { MatchupsService } from '../matchups/matchups.service';

const COMPETITION = { id: 'comp-1', slug: 'face-off', name: 'Face-Off', description: null, state: 'LIVE' };
const ROUND = {
  id: 'round-1',
  state: RoundState.LIVE,
  partsOrdered: true,
  openSegments: ['CODING'],
  mcqDurationSeconds: null,
  codingDurationSeconds: 3600,
  debuggingDurationSeconds: null,
};

function build({ publicCompetition = true, round = ROUND as object | null } = {}) {
  const prisma = {
    competition: { findFirst: jest.fn().mockResolvedValue(publicCompetition ? COMPETITION : null) },
    round: { findFirst: jest.fn().mockResolvedValue(round) },
    roundChallenge: {
      findMany: jest.fn().mockImplementation((_args: { select: { challenge: unknown } }) =>
        Promise.resolve([
          {
            challenge: {
              id: 'p1',
              type: 'CODING',
              title: 'Rate Limiter',
              codingChallenge: {
                statement: 'At most K requests.',
                inputFormat: 'K W',
                outputFormat: 'allow or deny',
                constraints: 'K <= 1000',
                testCases: [{ stdin: '3 10', expectedOutput: 'allow' }],
                _count: { testCases: 8 },
              },
              debuggingChallenge: null,
            },
          },
        ]),
      ),
    },
    challengeRunStat: {
      findMany: jest.fn().mockResolvedValue([
        { userId: 'u1', challengeId: 'p1', bestPassed: 3, runs: 2, lastRunAt: new Date() },
      ]),
    },
    submission: { findMany: jest.fn().mockResolvedValue([]) },
    roundAttempt: {
      findMany: jest.fn().mockResolvedValue([{ userId: 'u1', startedAt: new Date(Date.now() - 600_000) }]),
    },
    teamMember: { findMany: jest.fn().mockResolvedValue([{ userId: 'u1', teamId: 't1' }]) },
  } as unknown as PrismaService;

  const leaderboard = {
    teamsForCompetition: jest.fn().mockResolvedValue({
      rows: [{ teamId: 't1', name: 'Codeweavers', avatarUrl: null }],
    }),
  } as unknown as LeaderboardService;

  const service = new PublicService(prisma, leaderboard, {} as unknown as MatchupsService);
  return { service, prisma };
}

describe('PublicService.solving', () => {
  it('404s a competition that is not public', async () => {
    const { service } = build({ publicCompetition: false });
    await expect(service.solving('nope')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('is empty when no round is running', async () => {
    const { service } = build({ round: null });
    expect(await service.solving('face-off')).toMatchObject({ round: null, part: null, problems: [], teams: [] });
  });

  it('is empty while the open part has no problems to show', async () => {
    const { service } = build({ round: { ...ROUND, openSegments: ['MCQ'] } });
    expect(await service.solving('face-off')).toMatchObject({ part: null, problems: [], teams: [] });
  });

  it('reports each team\'s counts on each problem of the open part', async () => {
    const { service } = build();

    const out = await service.solving('face-off');

    expect(out.part).toBe('CODING');
    expect(out.durationSeconds).toBe(3600);
    expect(out.problems[0]).toMatchObject({ id: 'p1', title: 'Rate Limiter', totalTests: 8 });
    expect(out.problems[0].sample).toEqual({ input: '3 10', output: 'allow' });
    expect(out.teams[0]).toMatchObject({ name: 'Codeweavers' });
    expect(out.teams[0].problems[0]).toMatchObject({ passed: 3, attempts: 2 });
  });

  it('asks the database for visible tests only, so a hidden one is never read', async () => {
    const { service, prisma } = build();

    await service.solving('face-off');

    // The first query only learns which kinds the round holds; the one that reads
    // problems is the one that asks for test cases.
    const problems = (prisma.roundChallenge.findMany as jest.Mock).mock.calls.find((c) =>
      JSON.stringify(c[0]).includes('testCases'),
    );
    const args = JSON.stringify(problems![0]);
    expect(args).toContain('"isHidden":false');
    expect(args).toContain('"take":1');
    expect(args).not.toContain('sourceCode');
    expect(args).not.toContain('starterCode');
    expect(args).not.toContain('brokenCode');
    expect(args).not.toContain('failingTestOutput');
  });

  it('only reads published challenges, so one unpublished after attaching never goes public', async () => {
    const { service, prisma } = build();

    await service.solving('face-off');

    const problems = (prisma.roundChallenge.findMany as jest.Mock).mock.calls.find((c) =>
      JSON.stringify(c[0]).includes('testCases'),
    );
    expect(JSON.stringify(problems![0].where)).toContain('"isPublished":true');
  });

  it('caps the text it serves publicly, so one oversized field cannot bloat every poll', async () => {
    const { service, prisma } = build();
    const big = 'x'.repeat(50_000);
    (prisma.roundChallenge.findMany as jest.Mock).mockImplementation(() =>
      Promise.resolve([
        {
          challenge: {
            id: 'p1',
            type: 'CODING',
            title: 'T',
            codingChallenge: {
              statement: big,
              inputFormat: big,
              outputFormat: big,
              constraints: big,
              testCases: [{ stdin: big, expectedOutput: big }],
              _count: { testCases: 3 },
            },
            debuggingChallenge: null,
          },
        },
      ]),
    );

    const [problem] = (await service.solving('face-off')).problems;

    expect(problem.statement.length).toBeLessThanOrEqual(4000);
    expect(problem.inputFormat!.length).toBeLessThanOrEqual(500);
    expect(problem.outputFormat!.length).toBeLessThanOrEqual(500);
    expect(problem.constraints!.length).toBeLessThanOrEqual(500);
    expect(problem.sample!.input.length).toBeLessThanOrEqual(1000);
    expect(problem.sample!.output.length).toBeLessThanOrEqual(1000);
  });

  it('stamps the server time on each response, even one served from the cache', async () => {
    // The clock on the stage is measured against serverNow, so a cached copy
    // must not carry the time it was first built.
    jest.useFakeTimers({ now: new Date('2026-11-28T10:00:00Z') });
    try {
      const { service } = build();
      const first = await service.solving('face-off');
      jest.setSystemTime(new Date('2026-11-28T10:00:04Z'));
      const second = await service.solving('face-off');

      expect(second.serverNow.getTime()).toBeGreaterThan(first.serverNow.getTime());
    } finally {
      jest.useRealTimers();
    }
  });

  it('never selects source code from submissions, only counts', async () => {
    const { service, prisma } = build();

    await service.solving('face-off');

    const args = JSON.stringify((prisma.submission.findMany as jest.Mock).mock.calls[0][0]);
    expect(args).not.toContain('sourceCode');
    expect(args).not.toContain('compileOutput');
    expect(args).toContain('passedTests');
  });

  it('never puts a person in the response', async () => {
    const { service } = build();
    const text = JSON.stringify(await service.solving('face-off'));
    expect(text).not.toContain('u1');
    expect(text).not.toContain('userId');
  });

  it('serves a second request from the cache instead of the database', async () => {
    const { service, prisma } = build();

    await service.solving('face-off');
    const afterFirst = (prisma.roundChallenge.findMany as jest.Mock).mock.calls.length;
    await service.solving('face-off');

    expect(prisma.roundChallenge.findMany).toHaveBeenCalledTimes(afterFirst);
  });
});
