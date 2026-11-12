/// How a final score is shown to a participant.
///
/// Scores are a fraction of the whole competition: every round contributes
/// `(roundRaw / roundMax) × weight`, and weights sum to at most 1.0, so the
/// total lives in [0, 1]. It was being rendered as `toFixed(4)` — "0.4000" —
/// which is the raw internal value and tells a reader nothing. A percentage
/// says the thing the number actually means: how much of the competition you
/// have earned.
///
/// One decimal place, because two is false precision on a figure that moves in
/// steps of a whole challenge, and none would show three different teams all on
/// "40%".
export function formatScore(fraction: number): string {
  if (!Number.isFinite(fraction)) return '-';
  const pct = fraction * 100;
  // A whole number reads better than "40.0%", but a fractional one needs the
  // decimal to stay distinguishable from its neighbours.
  return Number.isInteger(pct) ? `${pct}%` : `${pct.toFixed(1)}%`;
}

/// A gain in percentage points with a leading sign, for chips and gaps: 0.07 -> "+7.0".
export function formatGain(fraction: number): string {
  if (!Number.isFinite(fraction)) return '+0.0';
  const pts = Math.round(fraction * 1000) / 10;
  return `${pts < 0 ? '-' : '+'}${Math.abs(pts).toFixed(1)}`;
}

const SUFFIX: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };

/// 1 → "1st", 2 → "2nd", 11 → "11th".
export function ordinal(n: number): string {
  // 11, 12 and 13 are the exceptions that a naive last-digit rule gets wrong.
  const teens = n % 100;
  if (teens >= 11 && teens <= 13) return `${n}th`;
  return `${n}${SUFFIX[n % 10] ?? 'th'}`;
}

/// "2nd of 7" — a position is meaningless without the size of the field.
export function placing(rank: number, total: number): string {
  if (!total) return ordinal(rank);
  return `${ordinal(rank)} of ${total}`;
}

/// What the pinned panel says about the team's standing, beside its score.
///
/// A short fragment shown between the team's name and its score: "12% behind",
/// or "4 solved" for a team level with the leaders on score.
export function teamStandingDetail(input: {
  /// The team's own score, 0 to 1.
  score: number;
  /// The leading team's score, for a gap. Equal to `score` for the leader.
  leaderScore: number;
  /// Distinct challenges the team's best work covered.
  solved: number;
}): string {
  // Rounded to the precision the data actually carries. Scores come out of
  // Postgres as 4-decimal values, and subtracting two of them in binary
  // floating point leaves noise — 0.4 - 0.3 is 0.10000000000000003, which
  // formats as "10.0%" rather than "10%" — while a genuine tie can land on
  // 1e-17 and read as a hair's-breadth gap.
  const gap = Math.round((input.leaderScore - input.score) * 10_000) / 10_000;

  // The gap rather than the score, because the table already shows the score
  // and nothing shows the distance.
  //
  // The panel renders only outside the top three, so this team is never the
  // leader — but a tie on score separated by the tie-break is, and "0% behind"
  // reads as a bug rather than a standing.
  if (gap > 0) return `${formatScore(gap)} behind`;

  // Worded as the audience display words it, so the same team reads the same
  // on a phone and on the projector.
  return `${input.solved} solved`;
}
