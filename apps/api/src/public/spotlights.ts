export interface SpotRow {
  userName: string;
  teamName: string;
  challengeId: string;
  challengeTitle: string;
  rawScore: number;
  timeToSolveMs: number | null;
  updatedAt: Date;
}

/// One answered question. Deliberately has no challenge, score or correctness:
/// the pace card may only say how much someone answered, never how well.
export interface AnswerRow {
  userName: string;
  teamName: string;
  updatedAt: Date;
}

export type Spotlight = {
  kind: 'fastest' | 'streak' | 'hot' | 'pace';
  who: string;
  team: string;
  headline: string;
  detail: string;
};

const STREAK_WINDOW_MS = 30 * 60_000;
const HOT_WINDOW_MS = 10 * 60_000;

const clock = (ms: number) => {
  const total = Math.round(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m === 0 ? `${s}s` : `${m}m ${String(s).padStart(2, '0')}s`;
};

const points = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));

/// Groups by name + team because rows carry no user id, and ids must not reach
/// a public payload.
function byPerson(rows: SpotRow[]): Map<string, SpotRow[]> {
  const groups = new Map<string, SpotRow[]>();
  for (const r of rows) {
    const key = JSON.stringify([r.userName, r.teamName]);
    const list = groups.get(key);
    if (list) list.push(r);
    else groups.set(key, [r]);
  }
  return groups;
}

const latest = (rows: { updatedAt: Date }[]) => Math.max(...rows.map((r) => r.updatedAt.getTime()));
const earliest = (rows: { updatedAt: Date }[]) => Math.min(...rows.map((r) => r.updatedAt.getTime()));

/// Below this a pace card is noise: a handful of answers is normal.
const PACE_MIN_ANSWERS = 5;

/// The row set must be coding solves only (rawScore > 0).
export function buildSpotlights(rows: SpotRow[], now: Date, answers: AnswerRow[] = []): Spotlight[] {
  const out: Spotlight[] = [];

  let fastest: SpotRow | null = null;
  for (const r of rows) {
    if (r.timeToSolveMs === null) continue;
    if (
      !fastest ||
      r.timeToSolveMs < (fastest.timeToSolveMs as number) ||
      (r.timeToSolveMs === fastest.timeToSolveMs && r.updatedAt < fastest.updatedAt)
    ) {
      fastest = r;
    }
  }
  if (fastest) {
    out.push({
      kind: 'fastest',
      who: fastest.userName,
      team: fastest.teamName,
      headline: clock(fastest.timeToSolveMs as number),
      detail: `${fastest.challengeTitle}, quickest on the field`,
    });
  }

  const within = (windowMs: number) =>
    rows.filter((r) => r.updatedAt.getTime() >= now.getTime() - windowMs);

  let streak: SpotRow[] | null = null;
  for (const group of byPerson(within(STREAK_WINDOW_MS)).values()) {
    if (group.length < 2) continue;
    if (
      !streak ||
      group.length > streak.length ||
      (group.length === streak.length && latest(group) < latest(streak))
    ) {
      streak = group;
    }
  }
  if (streak) {
    const minutes = Math.max(1, Math.ceil((latest(streak) - earliest(streak)) / 60_000));
    out.push({
      kind: 'streak',
      who: streak[0].userName,
      team: streak[0].teamName,
      headline: `${streak.length} solves`,
      detail: `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
    });
  }

  let hot: { rows: SpotRow[]; total: number } | null = null;
  for (const group of byPerson(within(HOT_WINDOW_MS)).values()) {
    const total = group.reduce((sum, r) => sum + r.rawScore, 0);
    if (total <= 0) continue;
    if (
      !hot ||
      total > hot.total ||
      (total === hot.total && latest(group) < latest(hot.rows))
    ) {
      hot = { rows: group, total };
    }
  }
  if (hot) {
    out.push({
      kind: 'hot',
      who: hot.rows[0].userName,
      team: hot.rows[0].teamName,
      headline: `+${points(hot.total)} pts`,
      detail: 'in the last 10 minutes',
    });
  }

  // Every answer counts, right or wrong, so the count cannot reveal correctness.
  const recent = answers.filter((a) => a.updatedAt.getTime() >= now.getTime() - STREAK_WINDOW_MS);
  let busiest: AnswerRow[] | null = null;
  const groups = new Map<string, AnswerRow[]>();
  for (const a of recent) {
    const key = JSON.stringify([a.userName, a.teamName]);
    const list = groups.get(key);
    if (list) list.push(a);
    else groups.set(key, [a]);
  }
  for (const group of groups.values()) {
    if (group.length < PACE_MIN_ANSWERS) continue;
    if (
      !busiest ||
      group.length > busiest.length ||
      (group.length === busiest.length && latest(group) < latest(busiest))
    ) {
      busiest = group;
    }
  }
  if (busiest) {
    const minutes = Math.max(1, Math.ceil((latest(busiest) - earliest(busiest)) / 60_000));
    out.push({
      kind: 'pace',
      who: busiest[0].userName,
      team: busiest[0].teamName,
      headline: `${busiest.length} answered`,
      detail: `in ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}`,
    });
  }

  return out;
}
