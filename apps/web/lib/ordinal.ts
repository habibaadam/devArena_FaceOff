const SUFFIX: Record<number, string> = { 1: 'st', 2: 'nd', 3: 'rd' };

/// 1 -> "1st", 2 -> "2nd", 11 -> "11th", 22 -> "22nd".
/// The teens are the exception: 11, 12 and 13 take "th" whatever their last digit.
export function ordinal(n: number): string {
  const lastTwo = n % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${n}th`;
  return `${n}${SUFFIX[n % 10] ?? 'th'}`;
}
