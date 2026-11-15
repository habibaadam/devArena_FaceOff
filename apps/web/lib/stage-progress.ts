/// A bar's fill as a fraction, safe for a round that has no total.
export function barFraction(done: number, total: number | null): number {
  if (!total || total <= 0) return 0;
  return Math.min(1, Math.max(0, done / total));
}

/// Who is in which part of the round right now, in a sentence.
export function participationText(p: { mcq: number; coding: number; debugging: number }): string {
  const parts = [
    p.mcq > 0 ? `${p.mcq} on the questions` : null,
    p.coding > 0 ? `${p.coding} on the coding problem` : null,
    p.debugging > 0 ? `${p.debugging} on the bug hunt` : null,
  ].filter((x): x is string => x !== null);
  return parts.length > 0 ? parts.join(', ') : 'Nobody is working right now';
}
