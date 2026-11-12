import { buildScoreHistory, type HistoryEvent } from './score-history';

const NOW = new Date('2026-01-01T12:00:00Z');
const MIN = 60_000;
const ago = (minutes: number) => new Date(NOW.getTime() - minutes * MIN);

const ev = (over: Partial<HistoryEvent> = {}): HistoryEvent => ({
  teamId: 'A',
  roundId: 'r1',
  challengeId: 'c1',
  weightedScore: 1,
  at: ago(10),
  ...over,
});

const series = (points: ReturnType<typeof buildScoreHistory>, team: string) =>
  points.map((p) => p.scores[team]);

describe('buildScoreHistory', () => {
  it('gives one flat zero series per team when there are no events', () => {
    const points = buildScoreHistory([], ['A', 'B'], NOW);

    expect(points).toHaveLength(41);
    for (const p of points) expect(p.scores).toEqual({ A: 0, B: 0 });
  });

  it('ends at now, ascending, with windowMs / stepMs + 1 strictly ordered points', () => {
    const points = buildScoreHistory([], ['A'], NOW);
    const times = points.map((p) => Date.parse(p.at));

    expect(points[points.length - 1].at).toBe(NOW.toISOString());
    expect(times[0]).toBe(NOW.getTime() - 40 * MIN);
    for (let i = 1; i < times.length; i++) expect(times[i]).toBeGreaterThan(times[i - 1]);
  });

  it('honours custom window and step', () => {
    const points = buildScoreHistory([], ['A'], NOW, { windowMs: 10 * MIN, stepMs: 2 * MIN });
    expect(points).toHaveLength(6);
  });

  it('makes the last point the sum of each team\'s current bests', () => {
    const events = [
      ev({ teamId: 'A', challengeId: 'c1', weightedScore: 0.25 }),
      ev({ teamId: 'A', challengeId: 'c2', weightedScore: 0.5 }),
      ev({ teamId: 'A', roundId: 'r2', challengeId: 'c3', weightedScore: 1 }),
      ev({ teamId: 'B', challengeId: 'c1', weightedScore: 0.75 }),
    ];
    const last = buildScoreHistory(events, ['A', 'B'], NOW).at(-1)!;

    expect(last.scores).toEqual({ A: 1.75, B: 0.75 });
  });

  it('lets a better later event for the same challenge replace, not add to, the earlier one', () => {
    const events = [
      ev({ weightedScore: 0.25, at: ago(20) }),
      ev({ weightedScore: 0.75, at: ago(5) }),
    ];
    const points = buildScoreHistory(events, ['A'], NOW);

    // 40 minutes ago .. now: the 20-minutes-ago event lands on index 20, the 5-minutes-ago on 35.
    expect(series(points, 'A')[19]).toBe(0);
    expect(series(points, 'A')[20]).toBe(0.25);
    expect(series(points, 'A')[34]).toBe(0.25);
    expect(series(points, 'A')[35]).toBe(0.75);
    expect(series(points, 'A')[40]).toBe(0.75);
  });

  it('keeps the best when a worse event for the same challenge arrives later', () => {
    const events = [
      ev({ weightedScore: 0.75, at: ago(20) }),
      ev({ weightedScore: 0.25, at: ago(5) }),
    ];
    expect(buildScoreHistory(events, ['A'], NOW).at(-1)!.scores.A).toBe(0.75);
  });

  it('floors a round with a negative total at 0 without touching other rounds', () => {
    const events = [
      ev({ roundId: 'r1', challengeId: 'q1', weightedScore: -0.5 }),
      ev({ roundId: 'r1', challengeId: 'q2', weightedScore: -0.25 }),
      ev({ roundId: 'r2', challengeId: 'c1', weightedScore: 0.5 }),
    ];
    expect(buildScoreHistory(events, ['A'], NOW).at(-1)!.scores.A).toBe(0.5);
  });

  it('lets penalties offset gains inside the same round before flooring', () => {
    const events = [
      ev({ challengeId: 'c1', weightedScore: 0.5 }),
      ev({ challengeId: 'q1', weightedScore: -0.25 }),
    ];
    expect(buildScoreHistory(events, ['A'], NOW).at(-1)!.scores.A).toBe(0.25);
  });

  it('scores the same challenge separately in two rounds', () => {
    const events = [
      ev({ roundId: 'r1', weightedScore: 0.5 }),
      ev({ roundId: 'r2', weightedScore: 0.25 }),
    ];
    expect(buildScoreHistory(events, ['A'], NOW).at(-1)!.scores.A).toBe(0.75);
  });

  it('ignores events for team ids it was not given', () => {
    const points = buildScoreHistory([ev({ teamId: 'ghost', weightedScore: 5 })], ['A'], NOW);

    for (const p of points) expect(p.scores).toEqual({ A: 0 });
  });

  it('counts an event older than the window in every point', () => {
    const points = buildScoreHistory([ev({ weightedScore: 0.5, at: ago(600) })], ['A'], NOW);

    expect(series(points, 'A').every((s) => s === 0.5)).toBe(true);
  });

  it('counts an event stamped exactly on a point from that point on', () => {
    const points = buildScoreHistory([ev({ weightedScore: 1, at: ago(40) })], ['A'], NOW);
    expect(points[0].scores.A).toBe(1);
  });

  it('ignores events after now', () => {
    const points = buildScoreHistory([ev({ at: new Date(NOW.getTime() + MIN) })], ['A'], NOW);
    expect(points.at(-1)!.scores.A).toBe(0);
  });

  it('rounds scores to 4 decimals', () => {
    const events = [ev({ weightedScore: 0.123456789 }), ev({ challengeId: 'c2', weightedScore: 1 / 3 })];
    expect(buildScoreHistory(events, ['A'], NOW).at(-1)!.scores.A).toBe(0.4568);
  });
});
