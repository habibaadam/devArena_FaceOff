import type { ChallengeType } from './types';

/// Mirrors apps/api/src/rounds/challenge-counts.ts SEGMENT_ORDER.
const ORDER: readonly ChallengeType[] = ['MCQ', 'CODING', 'DEBUGGING'];

export interface PartGate {
  partsOrdered?: boolean;
  openSegments?: readonly ChallengeType[];
}

/// Whether a participant may work on this part right now.
///
/// A round that does not run its parts one at a time, and any response from
/// before the field existed, leaves every part open. The server enforces the
/// same rule; this only decides what the page shows.
export function isPartOpen(round: PartGate, segment: ChallengeType): boolean {
  if (!round.partsOrdered) return true;
  return (round.openSegments ?? []).includes(segment);
}

/// One control per part the round holds, in running order, and whether that
/// part is open. The organizer sees Open for a closed part and Close for an open
/// one. Empty unless the round runs one at a time.
export function partControls(
  round: PartGate,
  counts: Record<ChallengeType, number> | undefined,
): { kind: ChallengeType; open: boolean }[] {
  if (!round.partsOrdered || !counts) return [];
  return ORDER.filter((kind) => counts[kind] > 0).map((kind) => ({
    kind,
    open: (round.openSegments ?? []).includes(kind),
  }));
}
