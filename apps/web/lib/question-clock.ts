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

/// The most a late answer earns, as the server scores it: only a positive score
/// is capped, and a wrong answer under negative marking is never made lighter.
/// Mirrors capLateScore in apps/api/src/submissions/mcq-timing.ts.
export function lateCappedScore(rawScore: number, points: number, percent: number): number {
  if (rawScore <= 0) return rawScore === 0 ? 0 : rawScore;
  const cap = (points * Math.min(100, Math.max(0, percent))) / 100;
  return Math.min(rawScore, cap);
}

export type ClockPlan = 'off' | 'local' | 'wait' | 'served' | 'fetch';

/// Where a question's start time comes from. `served` is what arrived with the
/// question: undefined while it is loading, null if the reply carried no clock.
export function clockPlan({
  timed,
  remote,
  served,
}: {
  timed: boolean;
  remote: boolean;
  served: unknown;
}): ClockPlan {
  if (!timed) return 'off';
  if (!remote) return 'local';
  if (served === undefined) return 'wait';
  return served ? 'served' : 'fetch';
}
