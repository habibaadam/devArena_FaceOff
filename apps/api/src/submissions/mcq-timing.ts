const clampPercent = (percent: number) => Math.min(100, Math.max(0, percent));

/// The most a late answer can earn.
export function lateCapPoints(points: number, percent: number): number {
  return (points * clampPercent(percent)) / 100;
}

/// How long past the allowance an answer still counts as on time. The bar on
/// the client runs ahead of the server by the network delay, so without this a
/// submit at "1s left" could land late through no fault of the participant.
export const LATE_GRACE_MS = 1500;

/// A timed round with no record of the question being opened counts as late, so
/// skipping the open call is never an advantage. An untimed round is never late.
export function isLate(
  openedAt: Date | null,
  answeredAt: Date,
  seconds: number | null,
): boolean {
  if (seconds === null) return false;
  if (openedAt === null) return true;
  return answeredAt.getTime() - openedAt.getTime() > seconds * 1000 + LATE_GRACE_MS;
}

/// Caps a late score. Only positive scores are capped: a wrong answer under
/// negative marking is never made lighter by being late.
export function capLateScore(rawScore: number, points: number, percent: number): number {
  if (rawScore <= 0) return rawScore === 0 ? 0 : rawScore;
  return Math.min(rawScore, lateCapPoints(points, percent));
}
