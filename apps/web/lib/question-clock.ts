export interface QuestionClock {
  remainingMs: number | null;
  late: boolean;
}

/// The per-question clock. `openedAtMs` is the question's open time on THIS
/// device's clock (the hook converts the server's timestamp), `null` until the
/// open has been recorded. Late means strictly past the allowance, which is the
/// server's rule too, so the bar and the verdict agree at the boundary.
export function questionClock(
  openedAtMs: number | null,
  nowMs: number,
  seconds: number | null,
): QuestionClock {
  if (seconds === null) return { remainingMs: null, late: false };

  const allowance = seconds * 1000;
  if (openedAtMs === null) return { remainingMs: allowance, late: false };

  const elapsed = nowMs - openedAtMs;
  return { remainingMs: Math.max(0, allowance - elapsed), late: elapsed > allowance };
}
