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

/// Where the server's open time falls on this device's clock. The server's own
/// time at the moment it replied is the reference, and `receivedAt` is when this
/// device got that reply, so the two clocks never need to agree.
export function openedOnThisDevice(
  openedAt: string,
  serverNow: string,
  receivedAt: number,
): number {
  return Date.parse(openedAt) - (Date.parse(serverNow) - receivedAt);
}
