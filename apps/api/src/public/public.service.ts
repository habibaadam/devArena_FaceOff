import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CompetitionState, RoundState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { MatchupsService } from '../matchups/matchups.service';
import { toStageItem } from './stage-item';
import { challengeTitles } from './challenge-titles';
import { buildSpotlights, type Spotlight } from './spotlights';
import { buildProgress, type Progress } from './progress';
import { buildSolving, pickPart, type Solving, type SolvingPart } from './solving';
import { durationForSegment } from '../rounds/challenge-counts';
import { buildScoreHistory, HISTORY_WINDOW_MS, type HistoryEvent, type HistoryPoint } from './score-history';

/// How many scoring events the ticker asks for when it has no cursor.
const EVENT_PAGE = 20;

const SPOTLIGHT_ROWS = 500;
const SPOTLIGHT_TTL_MS = 5000;
const PROGRESS_TTL_MS = 5000;
const SOLVING_TTL_MS = 5000;
/// A problem statement is for a screen across a room; beyond this it is not read.
const STATEMENT_MAX = 4000;
/// The other text on the scene is capped too. This endpoint is public and polled
/// by every viewer, so no single field may be unbounded.
const FORMAT_MAX = 500;
const SAMPLE_MAX = 1000;

/// Cuts on whole characters, so a long text never ends half way through an emoji.
const clip = (text: string | null | undefined, max: number): string | null =>
  text == null ? null : Array.from(text).slice(0, max).join('');
/// Matches the streak window in spotlights.ts.
const SPOTLIGHT_PACE_WINDOW_MS = 30 * 60_000;

const HISTORY_ROWS = 5000;
const HISTORY_TTL_MS = 5000;

export type SolvingPayload = {
  round: { id: string } | null;
  part: SolvingPart | null;
  durationSeconds: number | null;
  /// When the first participant started the open part, or null before anyone has.
  startedAt: Date | null;
  serverNow: Date;
} & Pick<Solving, 'problems' | 'teams'>;

@Injectable()
export class PublicService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly leaderboard: LeaderboardService,
    private readonly matchups: MatchupsService,
  ) {}

  private readonly spotlightCache = new Map<string, { at: number; spotlights: Spotlight[] }>();
  private readonly progressCache = new Map<string, { at: number; value: Progress & { round: { id: string } | null } }>();

  private readonly solvingCache = new Map<string, { at: number; value: SolvingPayload }>();

  private readonly logger = new Logger(PublicService.name);
  private readonly historyCache = new Map<string, { at: number; points: HistoryPoint[] }>();

  /// Resolves a slug to a competition, but only one that has been opened to the
  /// public.
  ///
  /// A competition with `publicStandings` off is reported as **not found**
  /// rather than forbidden. Saying "this exists but you may not see it" to an
  /// unauthenticated caller confirms which slugs are real, which is the one
  /// thing an anonymous endpoint should not do.
  async requirePublic(slug: string) {
    const competition = await this.prisma.competition.findFirst({
      where: {
        slug,
        publicStandings: true,
        state: { not: CompetitionState.DRAFT },
      },
      select: { id: true, slug: true, name: true, description: true, state: true },
    });

    if (!competition) throw new NotFoundException('No public competition with that name');
    return competition;
  }

  /// Everything a passer-by could watch right now.
  ///
  /// Only LIVE competitions: standings for one still taking registrations are a
  /// list of zeros, and inviting someone to watch that is worse than offering
  /// nothing. Finished competitions have final standings worth reading, but
  /// they belong under a different heading than "watch live".
  async watchable() {
    const competitions = await this.prisma.competition.findMany({
      where: { publicStandings: true, state: CompetitionState.LIVE },
      // Featured first. Every landing surface — the band, the header chip, the
      // arena — shows the first row and calls it "the" competition, so the
      // order here is what decides which one that is. It was `name: 'asc'`,
      // which meant a second live season could take the front page by being
      // named earlier in the alphabet.
      orderBy: [{ featured: 'desc' }, { name: 'asc' }],
      select: {
        slug: true,
        name: true,
        description: true,
        _count: { select: { participants: true } },
        rounds: {
          where: { state: RoundState.LIVE },
          orderBy: { orderIndex: 'asc' },
          take: 1,
          select: { name: true },
        },
      },
    });

    return {
      competitions: competitions.map((c) => ({
        slug: c.slug,
        name: c.name,
        description: c.description,
        competitors: c._count.participants,
        currentRound: c.rounds[0]?.name ?? null,
      })),
    };
  }

  /// The headline: what is happening, and how the field is doing.
  async live(slug: string) {
    const competition = await this.requirePublic(slug);

    const rows = await this.prisma.round.findMany({
      where: {
        competitionId: competition.id,
        state: { notIn: [RoundState.DRAFT] },
      },
      orderBy: { orderIndex: 'asc' },
      select: {
        id: true,
        name: true,
        state: true,
        orderIndex: true,
        durationSeconds: true,
        weight: true,
        _count: { select: { challenges: true } },
      },
    });
    // The stage scales its race track by the weight of the rounds opened so far.
    const rounds = rows.map((r) => ({ ...r, weight: Number(r.weight) }));

    const current =
      rounds.find((r) => r.state === RoundState.LIVE) ??
      rounds.find((r) => r.state === RoundState.PAUSED) ??
      null;

    return {
      competition,
      rounds,
      currentRound: current,
      field: current ? await this.field(competition.id, current.id) : null,
      // Carried inside this payload rather than served from a route of its own.
      // The audience page polls every 3 seconds, and UserThrottlerGuard keys
      // anonymous callers by IP — so a venue behind one NAT shares a single
      // bucket. A second poll loop would halve the number of spectators the
      // room can hold before the throttle trips.
      matchups: await this.matchups.list(
        competition.id,
        current ? current.id : undefined,
      ),
      serverNow: new Date(),
    };
  }

  /// How far through the round the field is.
  ///
  /// This replaces the single countdown the original design assumed. Every
  /// participant now runs their own clock, so there is no shared number to
  /// show — but "fourteen still working, six finished" is a better thing to put
  /// on a screen anyway, because it visibly thins out as the round goes on.
  private async field(competitionId: string, roundId: string) {
    const now = new Date();

    const [enrolled, attempts] = await Promise.all([
      this.prisma.competitionParticipant.count({ where: { competitionId } }),
      this.prisma.roundAttempt.findMany({
        where: { roundId },
        select: { userId: true, expiresAt: true, endedAt: true },
      }),
    ]);

    // Counted by PERSON, not by attempt row. A round's parts are timed
    // separately, so one participant working through a three-part round has
    // three rows — counting rows would report them as three competitors, and
    // `notStarted` as a negative number clamped to zero.
    const working = new Set(
      attempts.filter((a) => !a.endedAt && a.expiresAt > now).map((a) => a.userId),
    );
    const started = new Set(attempts.map((a) => a.userId));
    const finished = started.size - working.size;

    // The longest clock still running, which is the closest thing to "time left
    // in this round" that a per-participant model can honestly report.
    const longestRemainingMs = attempts
      .filter((a) => !a.endedAt && a.expiresAt > now)
      .reduce((most, a) => Math.max(most, a.expiresAt.getTime() - now.getTime()), 0);

    return {
      enrolled,
      started: started.size,
      working: working.size,
      finished,
      notStarted: Math.max(0, enrolled - started.size),
      longestRemainingMs: working.size > 0 ? longestRemainingMs : null,
    };
  }

  /// Standings, reusing the same ranking the signed-in board uses so the two
  /// can never disagree in front of an audience.
  async standings(slug: string) {
    const competition = await this.requirePublic(slug);

    const [individual, teams] = await Promise.all([
      this.leaderboard.forCompetition(competition.id),
      this.leaderboard.teamsForCompetition(competition.id),
    ]);

    return {
      competition,
      // The audience screen leads with the same board the signed-in one does.
      // A hall watching the individual board while the contest is scored by
      // team is the kind of mismatch nobody in the room can correct.
      teamBased: individual.teamBased,
      individual: individual.rows,
      teams: teams.rows,
      generatedAt: individual.generatedAt,
    };
  }

  /// Recent scoring, newest first — the ticker's source.
  ///
  /// Ordered by `updatedAt`, not `createdAt`: a score event is upserted when a
  /// better attempt lands, so `createdAt` is when that challenge was FIRST
  /// scored. Ordering by it would bury the thing that just happened.
  async events(slug: string, since?: string) {
    const competition = await this.requirePublic(slug);

    const rows = await this.prisma.scoreEvent.findMany({
      where: {
        competitionId: competition.id,
        // Coding: only scores worth announcing, since "Ama scored 0 on Two Sum"
        // is not a moment. MCQ: every row, right or wrong. Listing only the
        // correct ones would leak correctness by which answers appear at all.
        OR: [{ source: 'MCQ' }, { source: 'CODING', rawScore: { gt: 0 } }],
        ...(since ? { updatedAt: { gt: new Date(since) } } : {}),
      },
      orderBy: { updatedAt: 'desc' },
      take: EVENT_PAGE,
      select: {
        id: true,
        updatedAt: true,
        rawScore: true,
        source: true,
        challengeId: true,
        user: { select: { profile: { select: { displayName: true } } } },
        team: { select: { name: true, avatarUrl: true } },
        round: { select: { name: true } },
      },
    });

    const titles = await challengeTitles(
      this.prisma,
      rows.filter((r) => r.source === 'CODING').map((r) => r.challengeId),
    );

    return {
      events: rows.map((row) => toStageItem(row, titles)),
      // Handed back so the client can poll from where it left off rather than
      // re-reading the same twenty rows every few seconds.
      cursor: rows[0]?.updatedAt ?? null,
    };
  }

  /// Player callouts for the audience stage: fastest solve, current streak,
  /// hottest recent run. Team rounds only, so rows without a team are skipped.
  async spotlights(slug: string): Promise<{ spotlights: Spotlight[] }> {
    const competition = await this.requirePublic(slug);

    const cached = this.spotlightCache.get(competition.id);
    if (cached && Date.now() - cached.at < SPOTLIGHT_TTL_MS) {
      return { spotlights: cached.spotlights };
    }

    const rows = await this.prisma.scoreEvent.findMany({
      where: {
        competitionId: competition.id,
        source: 'CODING',
        rawScore: { gt: 0 },
        teamId: { not: null },
      },
      orderBy: { updatedAt: 'desc' },
      take: SPOTLIGHT_ROWS,
      select: {
        updatedAt: true,
        rawScore: true,
        timeToSolveMs: true,
        challengeId: true,
        user: { select: { profile: { select: { displayName: true } } } },
        team: { select: { name: true } },
      },
    });

    const titles = await challengeTitles(
      this.prisma,
      rows.map((r) => r.challengeId),
    );

    // Every MCQ answer in the pace window, right or wrong, with no question or
    // score selected: the card can say how much was answered, never how well.
    const answered = await this.prisma.scoreEvent.findMany({
      where: {
        competitionId: competition.id,
        source: 'MCQ',
        teamId: { not: null },
        updatedAt: { gte: new Date(Date.now() - SPOTLIGHT_PACE_WINDOW_MS) },
      },
      orderBy: { updatedAt: 'desc' },
      take: SPOTLIGHT_ROWS,
      select: {
        updatedAt: true,
        user: { select: { profile: { select: { displayName: true } } } },
        team: { select: { name: true } },
      },
    });

    const spotlights = buildSpotlights(
      rows.flatMap((r) =>
        r.team
          ? [
              {
                userName: r.user.profile?.displayName ?? 'A competitor',
                teamName: r.team.name,
                challengeId: r.challengeId,
                challengeTitle: titles.get(r.challengeId) ?? 'a challenge',
                rawScore: Number(r.rawScore),
                timeToSolveMs: r.timeToSolveMs,
                updatedAt: r.updatedAt,
              },
            ]
          : [],
      ),
      new Date(),
      answered.flatMap((r) =>
        r.team
          ? [
              {
                userName: r.user.profile?.displayName ?? 'A competitor',
                teamName: r.team.name,
                updatedAt: r.updatedAt,
              },
            ]
          : [],
      ),
    );

    this.spotlightCache.set(competition.id, { at: Date.now(), spotlights });
    return { spotlights };
  }

  /// How far each team has got in the round that is running: questions answered
  /// out of the total, the best share of the code challenges, and how many
  /// people are in each part. Counts and shares only. A question is never named
  /// and correctness is never selected, because this is public mid-round.
  async progress(slug: string): Promise<Progress & { round: { id: string } | null }> {
    const competition = await this.requirePublic(slug);

    const cached = this.progressCache.get(competition.id);
    if (cached && Date.now() - cached.at < PROGRESS_TTL_MS) return cached.value;

    const round = await this.prisma.round.findFirst({
      where: {
        competitionId: competition.id,
        state: { in: [RoundState.LIVE, RoundState.PAUSED] },
      },
      orderBy: { orderIndex: 'asc' },
      select: { id: true, state: true },
    });

    if (!round) {
      const empty = { round: null, teams: [], participation: { mcq: 0, coding: 0, debugging: 0 } };
      this.progressCache.set(competition.id, { at: Date.now(), value: empty });
      return empty;
    }

    const [teamBoard, mcqTotal, mcqEvents, codeEvents, attempts] = await Promise.all([
      this.leaderboard.teamsForCompetition(competition.id),
      this.prisma.roundChallenge.count({
        where: { roundId: round.id, challenge: { type: 'MCQ' } },
      }),
      this.prisma.scoreEvent.findMany({
        where: { roundId: round.id, source: 'MCQ', teamId: { not: null } },
        select: { teamId: true, challengeId: true },
      }),
      this.prisma.scoreEvent.findMany({
        where: { roundId: round.id, source: 'CODING', teamId: { not: null } },
        select: { teamId: true, challengeId: true, rawScore: true, maxRawScore: true },
      }),
      this.prisma.roundAttempt.findMany({
        where: { roundId: round.id, endedAt: null, expiresAt: { gt: new Date() } },
        select: { userId: true, segment: true },
      }),
    ]);

    // Debugging results are recorded as coding, so the kind comes from the challenge.
    const codeIds = [...new Set(codeEvents.map((e) => e.challengeId))];
    const kinds = new Map(
      (codeIds.length
        ? await this.prisma.challenge.findMany({
            where: { id: { in: codeIds } },
            select: { id: true, type: true },
          })
        : []
      ).map((c) => [c.id, c.type]),
    );

    const value = {
      round: { id: round.id },
      ...buildProgress({
        teams: teamBoard.rows.map((t) => ({ id: t.teamId, name: t.name, avatarUrl: t.avatarUrl })),
        mcqTotal: mcqTotal > 0 ? mcqTotal : null,
        answers: mcqEvents.flatMap((e) =>
          e.teamId ? [{ teamId: e.teamId, challengeId: e.challengeId }] : [],
        ),
        code: codeEvents.flatMap((e) => {
          const type = kinds.get(e.challengeId);
          return e.teamId && (type === 'CODING' || type === 'DEBUGGING')
            ? [
                {
                  teamId: e.teamId,
                  type,
                  share: Number(e.maxRawScore) > 0 ? Number(e.rawScore) / Number(e.maxRawScore) : 0,
                },
              ]
            : [];
        }),
        attempts: attempts.map((a) => ({ userId: a.userId, segment: a.segment })),
      }),
    };
    this.progressCache.set(competition.id, { at: Date.now(), value });
    return value;
  }

  /// The open coding or debugging part as the audience sees it: each problem,
  /// and for each team how many tests it has passing, how often it has run, and
  /// how long it has had. Counts only. No source code, no output, no hidden
  /// test and no person is ever selected, because this is public mid-round.
  async solving(slug: string): Promise<SolvingPayload> {
    const competition = await this.requirePublic(slug);

    const cached = this.solvingCache.get(competition.id);
    // The stage measures its clock against `serverNow`, so a cached copy gets the
    // time of this response, not the time it was first built.
    if (cached && Date.now() - cached.at < SOLVING_TTL_MS) {
      return { ...cached.value, serverNow: new Date() };
    }

    const store = (value: SolvingPayload) => {
      this.solvingCache.set(competition.id, { at: Date.now(), value });
      return value;
    };
    const nothing = {
      round: null,
      part: null,
      durationSeconds: null,
      startedAt: null,
      serverNow: new Date(),
      problems: [],
      teams: [],
    } satisfies SolvingPayload;

    const round = await this.prisma.round.findFirst({
      where: {
        competitionId: competition.id,
        state: { in: [RoundState.LIVE, RoundState.PAUSED] },
      },
      orderBy: { orderIndex: 'asc' },
      select: {
        id: true,
        partsOrdered: true,
        openSegments: true,
        mcqDurationSeconds: true,
        codingDurationSeconds: true,
        debuggingDurationSeconds: true,
      },
    });
    if (!round) return store(nothing);

    const kinds = await this.prisma.roundChallenge.findMany({
      where: { roundId: round.id },
      select: { challenge: { select: { type: true } } },
    });
    const part = pickPart(round, [...new Set(kinds.map((k) => k.challenge.type))]);
    if (!part) return store({ ...nothing, round: { id: round.id } });

    // One visible test per problem, and the total as a count. A hidden test is
    // excluded in the query itself, so its text is never read into memory.
    const visibleTest = {
      where: { isHidden: false },
      orderBy: { orderIndex: 'asc' as const },
      take: 1,
      select: { stdin: true, expectedOutput: true },
    };
    const links = await this.prisma.roundChallenge.findMany({
      // Published only: a challenge unpublished after it was attached must not
      // keep going out on a public endpoint.
      where: { roundId: round.id, challenge: { type: part, isPublished: true } },
      orderBy: { orderIndex: 'asc' },
      select: {
        challenge: {
          select: {
            id: true,
            type: true,
            title: true,
            codingChallenge: {
              select: {
                statement: true,
                inputFormat: true,
                outputFormat: true,
                constraints: true,
                testCases: visibleTest,
                _count: { select: { testCases: true } },
              },
            },
            debuggingChallenge: {
              select: {
                bugReport: true,
                testCases: visibleTest,
                _count: { select: { testCases: true } },
              },
            },
          },
        },
      },
    });

    const problems = links.map(({ challenge }) => {
      const coding = challenge.codingChallenge;
      const debugging = challenge.debuggingChallenge;
      const sample = (coding ?? debugging)?.testCases[0];
      return {
        id: challenge.id,
        title: challenge.title,
        statement: clip(coding?.statement ?? debugging?.bugReport ?? '', STATEMENT_MAX) ?? '',
        inputFormat: clip(coding?.inputFormat, FORMAT_MAX),
        outputFormat: clip(coding?.outputFormat, FORMAT_MAX),
        constraints: clip(coding?.constraints, FORMAT_MAX),
        sample: sample
          ? { input: clip(sample.stdin, SAMPLE_MAX) ?? '', output: clip(sample.expectedOutput, SAMPLE_MAX) ?? '' }
          : null,
        totalTests: (coding ?? debugging)?._count.testCases ?? 0,
      };
    });
    const ids = problems.map((p) => p.id);

    const [board, stats, submissions, attempts] = await Promise.all([
      this.leaderboard.teamsForCompetition(competition.id),
      this.prisma.challengeRunStat.findMany({
        where: { roundId: round.id, challengeId: { in: ids } },
        select: { userId: true, challengeId: true, bestPassed: true, runs: true, lastRunAt: true },
      }),
      this.prisma.submission.findMany({
        where: { roundId: round.id, challengeId: { in: ids }, kind: 'SUBMIT', passedTests: { not: null } },
        select: { userId: true, challengeId: true, passedTests: true, totalTests: true, submittedAt: true },
      }),
      this.prisma.roundAttempt.findMany({
        where: { roundId: round.id, segment: part },
        select: { userId: true, startedAt: true },
      }),
    ]);

    // People are folded into their teams here and go no further.
    const userIds = [
      ...new Set([...stats.map((s) => s.userId), ...submissions.map((s) => s.userId), ...attempts.map((a) => a.userId)]),
    ];
    const members = userIds.length
      ? await this.prisma.teamMember.findMany({
          where: { userId: { in: userIds } },
          select: { userId: true, teamId: true },
        })
      : [];
    const teamOf = new Map(members.map((m) => [m.userId, m.teamId]));
    const onTeam = <T extends { userId: string }>(rows: T[]) =>
      rows.flatMap((row) => {
        const teamId = teamOf.get(row.userId);
        return teamId ? [{ ...row, teamId }] : [];
      });

    const now = new Date();
    const solving: Solving = buildSolving({
      part,
      problems,
      teams: board.rows.map((t) => ({ id: t.teamId, name: t.name, avatarUrl: t.avatarUrl })),
      stats: onTeam(stats).map((s) => ({
        teamId: s.teamId,
        challengeId: s.challengeId,
        bestPassed: s.bestPassed,
        runs: s.runs,
        lastRunAt: s.lastRunAt,
      })),
      submissions: onTeam(submissions).map((s) => ({
        teamId: s.teamId,
        challengeId: s.challengeId,
        passedTests: s.passedTests ?? 0,
        totalTests: s.totalTests ?? 0,
        submittedAt: s.submittedAt,
      })),
      starts: onTeam(attempts).map((a) => ({ teamId: a.teamId, startedAt: a.startedAt })),
      now,
    });

    const firstStart = attempts.length ? new Date(Math.min(...attempts.map((a) => a.startedAt.getTime()))) : null;

    return store({
      round: { id: round.id },
      part,
      durationSeconds: durationForSegment(round, part),
      startedAt: firstStart,
      serverNow: now,
      problems: solving.problems,
      teams: solving.teams,
    });
  }

  /// Per-team score over the last 40 minutes, for the stage's trend lines.
  /// Approximate: a score row is overwritten in place, so earlier values of a
  /// since-improved challenge are lost. Totals include MCQ points, like the
  /// live board; the payload is team ids, timestamps and totals only.
  async history(slug: string): Promise<{ points: HistoryPoint[] }> {
    const competition = await this.requirePublic(slug);

    const cached = this.historyCache.get(competition.id);
    if (cached && Date.now() - cached.at < HISTORY_TTL_MS) {
      return { points: cached.points };
    }

    const now = new Date();
    const windowStart = new Date(now.getTime() - HISTORY_WINDOW_MS);

    const [baseline, rows, teams] = await Promise.all([
      // Everything older than the window collapses to one best score per
      // (team, round, challenge): bounded by teams x rounds x challenges, so
      // no cap is needed and older bests are never dropped.
      this.prisma.scoreEvent.groupBy({
        by: ['teamId', 'roundId', 'challengeId'],
        where: {
          competitionId: competition.id,
          teamId: { not: null },
          updatedAt: { lt: windowStart },
        },
        _max: { weightedScore: true },
      }),
      this.prisma.scoreEvent.findMany({
        where: {
          competitionId: competition.id,
          teamId: { not: null },
          updatedAt: { gte: windowStart },
        },
        orderBy: { updatedAt: 'desc' },
        take: HISTORY_ROWS,
        select: {
          teamId: true,
          roundId: true,
          challengeId: true,
          weightedScore: true,
          updatedAt: true,
        },
      }),
      this.leaderboard.teamsForCompetition(competition.id),
    ]);

    if (rows.length === HISTORY_ROWS) {
      this.logger.warn(`In-window score history truncated at ${HISTORY_ROWS} rows for ${competition.id}`);
    }

    const events: HistoryEvent[] = [
      ...baseline.flatMap((g) =>
        g.teamId && g._max.weightedScore !== null
          ? [
              {
                teamId: g.teamId,
                roundId: g.roundId,
                challengeId: g.challengeId,
                weightedScore: Number(g._max.weightedScore),
                at: windowStart,
              },
            ]
          : [],
      ),
      ...rows.flatMap((r) =>
        r.teamId
          ? [
              {
                teamId: r.teamId,
                roundId: r.roundId,
                challengeId: r.challengeId,
                weightedScore: Number(r.weightedScore),
                at: r.updatedAt,
              },
            ]
          : [],
      ),
    ];

    const points = buildScoreHistory(events, teams.rows.map((t) => t.teamId), now);

    this.historyCache.set(competition.id, { at: Date.now(), points });
    return { points };
  }
}
