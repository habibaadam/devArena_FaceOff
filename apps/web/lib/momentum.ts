import type { HistoryPoint, TeamRow } from './public-api';

export type Tone = 'hot' | 'up' | 'flat';

export interface MomentumRow {
  teamId: string;
  rank: number;
  rankAgo: number;
  finalScore: number;
  gain: number;
  tone: Tone;
  spark: { x: number; y: number }[];
  area: string;
  line: string;
}

/// A gain under this (in score fractions) rounds to 0.0 percentage points.
export const FLAT_EPSILON = 0.0005;

const WINDOW_MS = 40 * 60_000;
const GAIN_MS = 10 * 60_000;
const X_MIN = 3;
const X_MAX = 95;
const Y_TOP = 4;
const Y_BOTTOM = 36;
const BOX_BASELINE = 40;
const MIN_RANGE_SHARE = 0.08;
const MIN_RANGE_FLOOR = 0.01;

const f = (n: number) => String(Math.round(n * 100) / 100);

function toneFor(gain: number, topGain: number): Tone {
  if (gain < FLAT_EPSILON) return 'flat';
  return gain >= topGain ? 'hot' : 'up';
}

/// Rank of each team in a snapshot: score descending, ties in input order.
function ranksIn(teams: TeamRow[], scores: Record<string, number>): Map<string, number> {
  const order = teams
    .map((t, i) => ({ id: t.teamId, i, s: scores[t.teamId] ?? 0 }))
    .sort((a, b) => b.s - a.s || a.i - b.i);
  return new Map(order.map((o, n) => [o.id, n + 1]));
}

function shape(values: number[], leadScore: number): { spark: { x: number; y: number }[]; line: string; area: string } {
  let lo = Math.min(...values);
  let hi = Math.max(...values);
  const minRange = Math.max(MIN_RANGE_SHARE * leadScore, MIN_RANGE_FLOOR);
  if (hi - lo < minRange) {
    const mid = (lo + hi) / 2;
    lo = mid - minRange / 2;
    hi = mid + minRange / 2;
  }
  const steps = values.length - 1;
  const spark = values.map((v, i) => ({
    x: X_MIN + ((X_MAX - X_MIN) * i) / steps,
    y: Y_BOTTOM - ((v - lo) / (hi - lo)) * (Y_BOTTOM - Y_TOP),
  }));
  const line = spark.map((p, i) => `${i === 0 ? 'M' : 'L'} ${f(p.x)},${f(p.y)}`).join(' ');
  const first = spark[0];
  const last = spark[spark.length - 1];
  const area = `${line} L ${f(last.x)},${BOX_BASELINE} L ${f(first.x)},${BOX_BASELINE} Z`;
  return { spark, line, area };
}

/// History is an approximation: the last point of every spark is the live
/// `finalScore`, and `gain` is measured against it. Input order is kept.
export function momentumRows(
  teams: TeamRow[],
  points: HistoryPoint[],
  now: number,
  opts: { windowMs?: number; gainMs?: number } = {},
): MomentumRow[] {
  const windowMs = opts.windowMs ?? WINDOW_MS;
  const gainMs = opts.gainMs ?? GAIN_MS;

  const timed = points
    .map((p) => ({ t: Date.parse(p.at), scores: p.scores }))
    .filter((p) => Number.isFinite(p.t))
    .sort((a, b) => a.t - b.t);

  // The latest point at or before `now - gainMs`, else the oldest one.
  const cutoff = now - gainMs;
  const older = timed.filter((p) => p.t <= cutoff);
  const reference = older.length > 0 ? older[older.length - 1] : timed[0];
  const ranksAgo = reference ? ranksIn(teams, reference.scores) : null;
  const windowed = timed.filter((p) => p.t >= now - windowMs);

  const leadScore = Math.max(0, ...teams.map((t) => t.finalScore));
  const gains = teams.map((t) =>
    reference ? Math.max(0, t.finalScore - (reference.scores[t.teamId] ?? 0)) : 0,
  );
  const topGain = Math.max(0, ...gains);

  return teams.map((team, i) => {
    const gain = gains[i];
    const past = windowed.map((p) => p.scores[team.teamId] ?? 0);
    const series = past.length > 0 ? [...past, team.finalScore] : [team.finalScore, team.finalScore];
    return {
      teamId: team.teamId,
      rank: team.rank,
      rankAgo: ranksAgo?.get(team.teamId) ?? team.rank,
      finalScore: team.finalScore,
      gain,
      tone: toneFor(gain, topGain),
      ...shape(series, leadScore),
    };
  });
}
