import type { StageItem, TeamRow } from './public-api';
import { formatScore } from './score-format';

export type Moment = {
  kind: 'lead-change' | 'overtake' | 'first-solve' | 'big-jump';
  teamId: string;
  text: string;
  weight: number;
};

export const MOMENT_WEIGHTS = {
  'lead-change': 3,
  overtake: 2,
  'big-jump': 2,
  'first-solve': 1,
} as const;

/// A gain this fraction of the previous leader's score is worth announcing.
export const BIG_JUMP_RATIO = 0.15;

/// Rank movement between two standings: `prev.rank - next.rank`, so positive
/// means the team moved up. Unchanged teams and teams new to `next` are omitted.
export function rankDeltas(prev: TeamRow[], next: TeamRow[]): Record<string, number> {
  const before = new Map(prev.map((t) => [t.teamId, t.rank]));
  const out: Record<string, number> = {};
  for (const t of next) {
    const was = before.get(t.teamId);
    if (was === undefined || was === t.rank) continue;
    out[t.teamId] = was - t.rank;
  }
  return out;
}

/// Standing changes worth showing the hall, highest weight first.
///
/// An empty `prev` is a page load, not an event, so it yields nothing. Ties
/// share a rank and never count as a lead change or an overtake.
export function detectMoments(prev: TeamRow[], next: TeamRow[], ev: StageItem | null): Moment[] {
  if (prev.length === 0) return [];

  const moments: Moment[] = [];
  const prevById = new Map(prev.map((t) => [t.teamId, t]));
  const prevLeaders = prev.filter((t) => t.rank === 1);
  const nextLeaders = next.filter((t) => t.rank === 1);
  const led = new Set<string>();

  if (prevLeaders.length === 1 && nextLeaders.length === 1 && prevLeaders[0].teamId !== nextLeaders[0].teamId) {
    const leader = nextLeaders[0];
    moments.push({
      kind: 'lead-change',
      teamId: leader.teamId,
      text: `${leader.name} takes first`,
      weight: MOMENT_WEIGHTS['lead-change'],
    });
    led.add(leader.teamId);
  }

  for (const x of next) {
    const was = prevById.get(x.teamId);
    if (!was || x.rank >= was.rank || led.has(x.teamId)) continue;
    let passed: TeamRow | null = null;
    for (const y of next) {
      const yWas = prevById.get(y.teamId);
      if (!yWas || y.teamId === x.teamId) continue;
      if (yWas.rank < was.rank && y.rank > x.rank && (!passed || y.rank < passed.rank)) passed = y;
    }
    if (passed) {
      moments.push({
        kind: 'overtake',
        teamId: x.teamId,
        text: `${x.name} passes ${passed.name}`,
        weight: MOMENT_WEIGHTS.overtake,
      });
    }
  }

  const leaderScore = Math.max(0, ...prevLeaders.map((t) => t.finalScore));
  if (leaderScore > 0) {
    for (const t of next) {
      const was = prevById.get(t.teamId);
      if (!was) continue;
      // Rounded to the 4 decimals scores carry, so float noise cannot sink an exact boundary.
      const gain = Math.round((t.finalScore - was.finalScore) * 10_000) / 10_000;
      if (gain > 0 && gain >= Math.round(leaderScore * BIG_JUMP_RATIO * 10_000) / 10_000) {
        moments.push({
          kind: 'big-jump',
          teamId: t.teamId,
          text: `${t.name} +${formatScore(gain)}`,
          weight: MOMENT_WEIGHTS['big-jump'],
        });
      }
    }
  }

  if (ev && ev.kind === 'solve' && ev.team) {
    const name = ev.team.name;
    const was = prev.find((t) => t.name === name);
    const now = next.find((t) => t.name === name);
    if (was && now && was.completedChallenges === 0 && now.completedChallenges > 0) {
      moments.push({
        kind: 'first-solve',
        teamId: now.teamId,
        text: `${ev.who} puts ${name} on the board`,
        weight: MOMENT_WEIGHTS['first-solve'],
      });
    }
  }

  return byWeight(moments);
}

function byWeight(moments: Moment[]): Moment[] {
  return moments
    .map((m, i) => [m, i] as const)
    .sort((a, b) => b[0].weight - a[0].weight || a[1] - b[1])
    .map(([m]) => m);
}

/// The loudest `max` moments, so a burst of simultaneous changes shows one.
export function coalesceMoments(moments: Moment[], max = 1): Moment[] {
  return byWeight(moments).slice(0, max);
}

function mergeKinds(list: StageItem[], incoming: StageItem[], cap: number, kinds: StageItem['kind'][]): StageItem[] {
  const seen = new Set<string>();
  const keep = (i: StageItem) => {
    if (!kinds.includes(i.kind) || seen.has(i.id)) return false;
    seen.add(i.id);
    return true;
  };
  // The existing entry wins a duplicate id; incoming sorts ahead on equal times.
  const existing = list.filter(keep);
  const fresh = incoming.filter(keep);
  return [...fresh, ...existing]
    .map((m, i) => [m, i] as const)
    .sort((a, b) => Date.parse(b[0].at) - Date.parse(a[0].at) || a[1] - b[1])
    .slice(0, cap)
    .map(([m]) => m);
}

/// Merges activity into the feed: solves and answers only, deduped by id, newest first.
export function mergeFeed(feed: StageItem[], incoming: StageItem[], cap = 30): StageItem[] {
  return mergeKinds(feed, incoming, cap, ['solve', 'answer']);
}

/// Same as `mergeFeed`, for joins and starts only.
export function mergePresence(list: StageItem[], incoming: StageItem[], cap = 5): StageItem[] {
  return mergeKinds(list, incoming, cap, ['join', 'start']);
}
