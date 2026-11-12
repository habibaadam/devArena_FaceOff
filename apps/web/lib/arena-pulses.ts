export interface ArenaPulse {
  id: string;
  teamId: string;
  label: string;
  tone: 'score' | 'here';
}

/// The pulses not yet shown, in input order. `seen` is updated in place and
/// pruned to the ids still in `pulses`, so it cannot grow without bound.
export function newPulses(seen: Set<string>, pulses: readonly ArenaPulse[]): ArenaPulse[] {
  const present = new Set(pulses.map((p) => p.id));
  for (const id of seen) if (!present.has(id)) seen.delete(id);
  const fresh = pulses.filter((p) => !seen.has(p.id));
  for (const p of fresh) seen.add(p.id);
  return fresh;
}

/// The `seen` set for a fresh mount: pulses already present are history, not news.
export function seedPulses(pulses: readonly ArenaPulse[]): Set<string> {
  return new Set(pulses.map((p) => p.id));
}
