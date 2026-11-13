export interface TrackGeometry {
  /// Half the length of each straight, so the full straight spans cx +- straight.
  straight: number;
  innerR: number;
  outerR: number;
  laneWidth: number;
  cx: number;
  cy: number;
  width: number;
  height: number;
}

/// The stadium is drawn into a 1000 x 600 box; it takes 950 of the width.
export const TRACK_WIDTH = 950;
const CX = 500;
const CY = 322;
const INNER_R = 80;
// The tallest the track may be, so the banner above and the start label below fit.
const MAX_OUTER_R = 235;
const MAX_LANE = 30;

/// A stadium of `laneCount` lanes. Lanes are 22 units wide up to 7 teams, wider for
/// fewer, and shrink past 7 so the track always fits the box.
export function trackGeometry(
  laneCount: number,
  opts: { straight?: number; innerRadius?: number; laneWidth?: number } = {},
): TrackGeometry {
  const n = Math.max(1, laneCount);
  const innerR = opts.innerRadius ?? INNER_R;
  const laneWidth = opts.laneWidth ?? Math.min(MAX_LANE, (MAX_OUTER_R - innerR) / n);
  const outerR = innerR + n * laneWidth;
  const straight = opts.straight ?? Math.max(0, TRACK_WIDTH / 2 - outerR);
  return {
    straight,
    innerR,
    outerR,
    laneWidth,
    cx: CX,
    cy: CY,
    width: 2 * (straight + outerR),
    height: 2 * outerR,
  };
}

/// The closed outline of the stadium at radius `r`.
export function stadiumPath(g: TrackGeometry, r: number): string {
  const { cx, cy, straight: a } = g;
  return (
    `M${cx - a},${cy + r} H${cx + a} A${r},${r} 0 0 0 ${cx + a},${cy - r}` +
    ` H${cx - a} A${r},${r} 0 0 0 ${cx - a},${cy + r} Z`
  );
}

/// The point a fraction `f` of a lap along the lane at radius `r`. Every lane
/// starts and finishes on the start line, the middle of the bottom straight, and
/// runs the way the clock does not. `f` wraps.
export function along(g: TrackGeometry, r: number, f: number): { x: number; y: number } {
  const { cx, cy, straight: a } = g;
  const perimeter = 4 * a + 2 * Math.PI * r;
  let s = (((f % 1) + 1) % 1) * perimeter;
  if (s < a) return { x: cx + s, y: cy + r };
  s -= a;
  if (s < Math.PI * r) {
    const th = Math.PI / 2 - s / r;
    return { x: cx + a + r * Math.cos(th), y: cy + r * Math.sin(th) };
  }
  s -= Math.PI * r;
  if (s < 2 * a) return { x: cx + a - s, y: cy - r };
  s -= 2 * a;
  if (s < Math.PI * r) {
    const th = -Math.PI / 2 - s / r;
    return { x: cx - a + r * Math.cos(th), y: cy + r * Math.sin(th) };
  }
  s -= Math.PI * r;
  return { x: cx - a + s, y: cy + r };
}

/// How far round the lap a team is: its share of the leader's score, with the
/// leader stopping short of the line at `front`. Nobody moves until someone scores.
export function lapFraction(score: number, leadScore: number, front = 0.96): number {
  if (!(leadScore > 0) || !(score > 0)) return 0;
  return Math.min(front, (front * score) / leadScore);
}

/// A full lap is this share of the points the opened rounds make available.
export const LAP_SHARE = 0.6;
const OPENED_STATES = new Set(['LIVE', 'PAUSED', 'COMPLETED', 'FINALIZED']);

/// The score worth one full lap: LAP_SHARE of the summed weight of every round
/// that has been opened. Scores are sums of weighted scores, so that weight is
/// the most a team can have so far. 0 when no usable weight is known.
export function lapScoreFor(rounds: readonly { state: string; weight?: unknown }[] | null | undefined): number {
  let opened = 0;
  for (const r of rounds ?? []) {
    const w = r.weight;
    if (OPENED_STATES.has(r.state) && typeof w === 'number' && Number.isFinite(w) && w > 0) opened += w;
  }
  return LAP_SHARE * opened;
}

/// How far round the lap a team is on a fixed scale: a score only ever moves a
/// marker forward, whatever the others do. Capped at `front`.
export function lapFractionFixed(score: number, lapScore: number, front = 0.96): number {
  if (!(lapScore > 0) || !(score > 0)) return 0;
  return Math.min(front, score / lapScore);
}

/// The fixed scale when a lap score is known, else the leader-relative one, so a
/// payload without round weights still draws a race.
export function lapPosition(score: number, leadScore: number, lapScore: number, front = 0.96): number {
  return lapScore > 0 && Number.isFinite(lapScore)
    ? lapFractionFixed(score, lapScore, front)
    : lapFraction(score, leadScore, front);
}

interface Ranked {
  id: string;
  name: string;
  score?: number;
}

/// The most significant change in standings between two rankings: a new leader
/// beats an overtake. Scores, when given, rule out reshuffles of tied teams.
export function detectPass(
  prev: readonly Ranked[],
  next: readonly Ranked[],
): { kind: 'lead' | 'pass'; who: string; passed?: string } | null {
  if (prev.length === 0 || next.length === 0) return null;
  const before = new Map(prev.map((t, i) => [t.id, i]));
  const ahead = (a: Ranked, b: Ranked) =>
    a.score === undefined || b.score === undefined ? true : a.score > b.score;

  const leader = next[0];
  const oldLeader = next.find((t) => t.id === prev[0].id);
  if (leader.id !== prev[0].id && before.has(leader.id) && oldLeader && ahead(leader, oldLeader)) {
    return { kind: 'lead', who: leader.name, passed: oldLeader.name };
  }

  for (let i = 1; i < next.length; i++) {
    const a = next[i];
    const was = before.get(a.id);
    if (was === undefined) continue;
    for (let j = i + 1; j < next.length; j++) {
      const b = next[j];
      const wasB = before.get(b.id);
      if (wasB !== undefined && wasB < was && ahead(a, b)) {
        return { kind: 'pass', who: a.name, passed: b.name };
      }
    }
  }
  return null;
}

/// The lane a team keeps for good: slots are handed out in arrival order. The
/// caller wraps the result by its lane count.
export function laneIndexFor(id: string, slots: Map<string, number>): number {
  let slot = slots.get(id);
  if (slot === undefined) {
    slot = slots.size;
    slots.set(id, slot);
  }
  return slot;
}

/// The lane of every id in `ids`: its index among those ids ordered by first-seen
/// slot. Lanes are unique and compact (0..n-1) however the field shrinks.
export function lanesFor(ids: readonly string[], slots: Map<string, number>): Map<string, number> {
  const ordered = ids
    .map((id) => ({ id, slot: laneIndexFor(id, slots) }))
    .sort((a, b) => a.slot - b.slot);
  return new Map(ordered.map((o, i) => [o.id, i]));
}
