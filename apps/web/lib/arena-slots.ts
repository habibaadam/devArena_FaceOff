/// The spot on its ring where a node first appeared. Slots are handed out in
/// arrival order and wrap only once every ring has one.
export function slotFor(slots: Map<string, number>, id: string, ringCount: number): number {
  let slot = slots.get(id);
  if (slot === undefined) {
    slot = slots.size % ringCount;
    slots.set(id, slot);
  }
  return slot;
}

const INNERMOST = 222;
const OUTERMOST = 418;

// The hand-tuned spacing the five-team bowl has always had.
const FIVE = [222, 268, 316, 366, 418];

/// Orbit radii by rank: the leader circles closest to the floor. Other field
/// sizes spread evenly between the same innermost and outermost rings.
export function orbitRadii(count: number): number[] {
  if (count <= 0) return [];
  if (count === 5) return [...FIVE];
  if (count === 1) return [INNERMOST];
  const step = (OUTERMOST - INNERMOST) / (count - 1);
  return Array.from({ length: count }, (_, i) => Math.round(INNERMOST + step * i));
}

export const MIN_RINGS = 5;

/// Rings to draw for a field: a small field keeps the full bowl.
export function ringCountFor(teamCount: number): number {
  return Math.max(teamCount, MIN_RINGS);
}
