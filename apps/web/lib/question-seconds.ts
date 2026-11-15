/// What the organizer typed for "seconds per question", as the API field.
/// Blank, or anything that is not a positive number, means no per-question
/// clock. The server enforces the allowed range and says so if it is outside.
export function questionSecondsBody(typed: string | undefined): number | null {
  const text = typed?.trim();
  if (!text) return null;
  const value = Number(text);
  return Number.isFinite(value) && value > 0 ? value : null;
}

/// The same setting as it appears in the form field.
export function questionSecondsText(seconds: number | null | undefined): string {
  return seconds ? String(seconds) : '';
}
