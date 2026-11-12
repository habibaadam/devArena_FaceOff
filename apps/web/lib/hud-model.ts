export interface FieldCounts {
  working: number;
  finished: number;
  notStarted: number;
}

const clean = (n: number) => (Number.isFinite(n) && n > 0 ? n : 0);

/// Segment widths as percentages of the field bar. An empty field yields zeros (an empty bar), never NaN.
export function fieldSegments(c: FieldCounts): FieldCounts {
  const w = clean(c.working);
  const f = clean(c.finished);
  const n = clean(c.notStarted);
  const total = w + f + n;
  if (total === 0) return { working: 0, finished: 0, notStarted: 0 };
  return { working: (w / total) * 100, finished: (f / total) * 100, notStarted: (n / total) * 100 };
}

interface RoundLike {
  name: string;
  orderIndex: number;
  state: string;
}

/// The next round is the earliest SCHEDULED one after the current round. Drafts never reach the public payload.
export function nextRound<T extends RoundLike>(rounds: T[], current: RoundLike | null): T | null {
  const after = current ? current.orderIndex : -Infinity;
  let best: T | null = null;
  for (const r of rounds) {
    if (r.state !== 'SCHEDULED' || r.orderIndex <= after) continue;
    if (!best || r.orderIndex < best.orderIndex) best = r;
  }
  return best;
}
