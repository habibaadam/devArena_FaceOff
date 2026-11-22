import type { ChallengeType } from './types';

/// Mirrors apps/api/src/rounds/challenge-counts.ts SEGMENT_ORDER.
const ORDER: readonly ChallengeType[] = ['MCQ', 'CODING', 'DEBUGGING'];

export interface PartGate {
  partsOrdered?: boolean;
  activeSegment?: ChallengeType | null;
}

/// Whether a participant may work on this part right now.
///
/// A round that does not run its parts one at a time, and any response from
/// before the field existed, leaves every part open. The server enforces the
/// same rule; this only decides what the page shows.
export function isPartOpen(round: PartGate, segment: ChallengeType): boolean {
  if (!round.partsOrdered) return true;
  return round.activeSegment === segment;
}

/// The parts an organizer can open next: those the round holds, in running
/// order, minus the one already open. Empty unless the round runs one at a time.
export function nextPartsToOpen(
  round: PartGate,
  counts: Record<ChallengeType, number> | undefined,
): ChallengeType[] {
  if (!round.partsOrdered || !counts) return [];
  return ORDER.filter((kind) => counts[kind] > 0 && kind !== round.activeSegment);
}
