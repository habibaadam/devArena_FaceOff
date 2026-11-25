/// The most an organizer may move a team either way, in percentage points.
/// Mirrors the CHECK on the score_adjustments table.
export const ADJUSTMENT_LIMIT = 25;

export interface StandingRow {
  teamId: string;
  name: string;
  /// A fraction of the whole competition: 0.574 is shown as 57.4%.
  finalScore: number;
}

/// Reads what the organizer typed: a signed number of percentage points.
/// Null for anything the server would refuse (empty, zero, past the limit, or
/// more than three decimals), so the form can stay disabled instead of finding
/// out from an error.
export function parsePoints(text: string): number | null {
  const cleaned = text.trim().replace(',', '.');
  if (!/^[+-]?\d+(\.\d{1,3})?$/.test(cleaned)) return null;
  const value = Number(cleaned);
  if (value === 0 || Math.abs(value) > ADJUSTMENT_LIMIT) return null;
  return value;
}

function rankOf(score: number, scores: number[]): number {
  // Same as the board: teams on equal scores share a rank.
  return scores.filter((s) => s > score + 1e-9).length + 1;
}

/// Where a team would stand after a correction, before anything is saved.
///
/// The score is floored at zero, because that is what the standings do. Rank
/// ties are shared, as on the board; the board's further tie-breakers are not
/// reproduced, so a tie may sit differently once it is saved.
export function previewAdjustment(rows: StandingRow[], teamId: string, points: number) {
  const row = rows.find((r) => r.teamId === teamId);
  if (!row) return null;

  const before = row.finalScore;
  const after = Math.max(0, before + points / 100);
  const others = rows.filter((r) => r.teamId !== teamId).map((r) => r.finalScore);

  return {
    before,
    after,
    rankBefore: rankOf(before, others),
    rankAfter: rankOf(after, others),
  };
}

/// 1st, 2nd, 3rd, 4th, 11th, 21st. The teens are all "th".
export function ordinal(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 13) return `${n}th`;
  const suffix = { 1: 'st', 2: 'nd', 3: 'rd' }[n % 10] ?? 'th';
  return `${n}${suffix}`;
}
