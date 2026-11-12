export interface HistoryEvent {
  teamId: string;
  roundId: string;
  challengeId: string;
  weightedScore: number;
  /// The row's `updatedAt`: when its score last changed.
  at: Date;
}

export interface HistoryPoint {
  at: string;
  scores: Record<string, number>;
}

export const HISTORY_WINDOW_MS = 40 * 60_000;
const DEFAULT_STEP_MS = 60_000;

const round4 = (n: number) => Math.round(n * 10_000) / 10_000;

/// Each team's score at `t`: the best result per (round, challenge), summed
/// per round and floored at 0, then summed across rounds. The same rule as the
/// live team board.
function totalsAt(events: HistoryEvent[], teamIds: string[], t: number): Record<string, number> {
  const best = new Map<string, Map<string, Map<string, number>>>();
  for (const e of events) {
    if (e.at.getTime() > t) continue;
    const rounds = best.get(e.teamId) ?? new Map<string, Map<string, number>>();
    const challenges = rounds.get(e.roundId) ?? new Map<string, number>();
    const prev = challenges.get(e.challengeId);
    if (prev === undefined || e.weightedScore > prev) challenges.set(e.challengeId, e.weightedScore);
    rounds.set(e.roundId, challenges);
    best.set(e.teamId, rounds);
  }

  const scores: Record<string, number> = {};
  for (const id of teamIds) {
    let total = 0;
    for (const challenges of best.get(id)?.values() ?? []) {
      let roundScore = 0;
      for (const s of challenges.values()) roundScore += s;
      total += Math.max(0, roundScore);
    }
    scores[id] = round4(total);
  }
  return scores;
}

/// Approximate per-team score history, oldest first, ending at `now`.
///
/// Approximate because a score row is overwritten in place when a better
/// attempt lands: only its latest value and time survive, so earlier values
/// are lost. Rows for teams not in `teamIds` are ignored.
export function buildScoreHistory(
  events: HistoryEvent[],
  teamIds: string[],
  now: Date,
  opts: { windowMs?: number; stepMs?: number } = {},
): HistoryPoint[] {
  const windowMs = opts.windowMs ?? HISTORY_WINDOW_MS;
  const stepMs = opts.stepMs ?? DEFAULT_STEP_MS;
  const known = new Set(teamIds);
  const relevant = events.filter((e) => known.has(e.teamId));

  const steps = Math.floor(windowMs / stepMs);
  const points: HistoryPoint[] = [];
  for (let i = steps; i >= 0; i--) {
    const t = now.getTime() - i * stepMs;
    points.push({ at: new Date(t).toISOString(), scores: totalsAt(relevant, teamIds, t) });
  }
  return points;
}
