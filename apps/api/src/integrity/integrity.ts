export type IntegrityEventKind = 'TAB_HIDDEN' | 'WINDOW_BLUR';

/// The most any participant can lose to strikes in one round, as a percent of
/// that round's share of the competition.
export const MAX_PENALTY_PERCENT = 10;

const MIN_AWAY_MS: Record<IntegrityEventKind, number> = {
  TAB_HIDDEN: 1500,
  WINDOW_BLUR: 2000,
};

/// Notifications and focus flicker are not leaving the round, so a short
/// absence is ignored. An event with no duration cannot be judged and counts.
export function isCountableAway(
  type: IntegrityEventKind,
  awayMs: number | null | undefined,
): boolean {
  if (awayMs === null || awayMs === undefined) return true;
  return awayMs >= MIN_AWAY_MS[type];
}

/// The first warnings are free; only events beyond them are strikes.
export function strikesAfterFree(counted: number, free: number): number {
  return Math.max(0, counted - free);
}

/// What a participant's counted events cost in one round, in the same weighted
/// units a round's score is stored in: the share of the round's weight lost.
/// The standings SQL computes exactly this, so the two must change together.
export function weightedPenalty(
  counted: number,
  free: number,
  percent: number | null,
  roundWeight: number,
): number {
  return penaltyFraction(strikesAfterFree(counted, free), percent) * roundWeight;
}

/// What strikes cost, as a fraction of the round's share (0.02 is two percent).
/// Null or zero percent means detection is off and nothing is charged.
export function penaltyFraction(
  strikes: number,
  percent: number | null,
  capPercent: number = MAX_PENALTY_PERCENT,
): number {
  if (!percent || percent <= 0 || strikes <= 0) return 0;
  return Math.min(strikes * percent, capPercent) / 100;
}

/// What a team loses to strikes in one round, in weighted score units. Each
/// member's own loss is already capped; the team's total is capped too, at the
/// same share of the round's weight, so a bigger team is never charged more for
/// the same round than a smaller one. The standings SQL mirrors this.
export function teamPenalty(memberPenalties: number[], roundWeight: number): number {
  const sum = memberPenalties.reduce((a, b) => a + b, 0);
  return Math.min(sum, (MAX_PENALTY_PERCENT / 100) * roundWeight);
}
