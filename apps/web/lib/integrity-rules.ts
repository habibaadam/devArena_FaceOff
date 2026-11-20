export type AwayKind = 'TAB_HIDDEN' | 'WINDOW_BLUR';

export interface IntegrityEventInput {
  clientEventId: string;
  type: AwayKind;
  occurredAt: string;
  awayMs: number;
}

/// What the server reports back after recording an event.
export interface IntegrityStatus {
  counted: number;
  strikes: number;
  penaltyPercent: number;
  /// False when the server did not count the event, for example because the
  /// participant's part of the round had ended. No warning is shown for it.
  recorded?: boolean;
}

export interface GuardState {
  hiddenAt: number | null;
  blurAt: number | null;
}

export const GUARD_START: GuardState = { hiddenAt: null, blurAt: null };

/// The server applies the same floors, so a flicker is dropped on both sides.
export const MIN_HIDDEN_MS = 1500;
export const MIN_BLUR_MS = 2000;

export type AwaySignal = {
  kind: 'hidden' | 'visible' | 'blur' | 'focus';
  at: number;
  /// Chosen by the caller so a retried batch is counted once by the server.
  id: string;
};

/// Turns the browser's visibility and focus signals into events worth reporting.
///
/// Switching tabs fires blur, then the page is hidden, then on return it is
/// visible again and focus fires. Counting each would charge one absence twice,
/// so hiding the page cancels a pending blur and only the hidden event is kept.
export function nextAwayEvent(
  state: GuardState,
  signal: AwaySignal,
): { state: GuardState; event?: IntegrityEventInput } {
  switch (signal.kind) {
    case 'hidden':
      return { state: { hiddenAt: signal.at, blurAt: null } };

    case 'visible': {
      if (state.hiddenAt === null) return { state };
      const awayMs = signal.at - state.hiddenAt;
      const next = { ...state, hiddenAt: null };
      return awayMs >= MIN_HIDDEN_MS
        ? {
            state: next,
            event: {
              clientEventId: signal.id,
              type: 'TAB_HIDDEN',
              occurredAt: new Date(state.hiddenAt).toISOString(),
              awayMs,
            },
          }
        : { state: next };
    }

    case 'blur':
      // A blur while the page is already hidden is the same absence.
      return { state: state.hiddenAt === null ? { ...state, blurAt: signal.at } : state };

    case 'focus': {
      if (state.blurAt === null) return { state };
      const awayMs = signal.at - state.blurAt;
      const next = { ...state, blurAt: null };
      return awayMs >= MIN_BLUR_MS
        ? {
            state: next,
            event: {
              clientEventId: signal.id,
              type: 'WINDOW_BLUR',
              occurredAt: new Date(state.blurAt).toISOString(),
              awayMs,
            },
          }
        : { state: next };
    }
  }
}

/// The most one round can take, as a percent. The server's own cap
/// (`MAX_PENALTY_PERCENT`), repeated here so a preview shows the same figure.
export const MAX_PENALTY_PERCENT = 10;

/// What the server would report after `counted` events, worked out locally. The
/// organizer preview uses it so the warning reads as a participant's does while
/// nothing is sent. It mirrors `strikesAfterFree` and `percentFor` in the API.
export function simulatedStatus(counted: number, free: number, percent: number): IntegrityStatus {
  const strikes = Math.max(0, counted - free);
  return {
    counted,
    strikes,
    penaltyPercent: strikes <= 0 || percent <= 0 ? 0 : Math.min(strikes * percent, MAX_PENALTY_PERCENT),
  };
}

/// What the participant is told when they come back.
export function warningText(status: IntegrityStatus, free: number, percent: number): string {
  if (status.strikes > 0) {
    return `You left the round again. That has cost you ${status.penaltyPercent}% of this round's score so far, and each further time costs another ${percent}%.`;
  }
  if (free <= 0) {
    return `You left the round. Each time you leave costs ${percent}% of this round's score.`;
  }
  const these = free === 1 ? 'this one' : `these ${free}`;
  return `You left the round. This is a warning and it costs nothing. After ${these}, each time you leave costs ${percent}% of this round's score.`;
}

/// The two form fields for the round settings, as the API body.
///
/// A blank penalty turns the check off (null), and then the free warnings are
/// meaningless, so they are left out rather than sent for a check that is off.
export function integrityBody(percent: string | undefined, free: string | undefined) {
  const p = Number(percent?.trim());
  if (!percent?.trim() || !Number.isFinite(p) || p <= 0) return { integrityPenaltyPercent: null };
  const f = Number(free?.trim());
  return {
    integrityPenaltyPercent: p,
    integrityFreeWarnings: free?.trim() && Number.isFinite(f) && f >= 0 ? f : 1,
  };
}

/// A stored setting as form text.
export function integrityText(value: number | null | undefined): string {
  return value ? String(value) : '';
}

/// The rule as it is stated at the start gate, before anyone begins.
export function startTerms(free: number, percent: number): string[] {
  let leaving = `Leaving this page is detected, and each time costs ${percent}% of this round's score.`;
  if (free > 0) {
    const warnings = free === 1 ? 'time is a warning' : `${free} times are warnings`;
    leaving = `Leaving this page is detected. The first ${warnings}; after that, each time costs ${percent}% of this round's score.`;
  }
  return [
    leaving,
    'Reloading this page, closing it or switching to another app also counts as leaving.',
    'The text of the problems cannot be selected or copied.',
    'Taking screenshots or photos of the problems is not allowed.',
  ];
}

/// An absence that ended with the page itself: the participant went to another
/// address, reloaded or closed the tab, so no "visible again" ever fired in that
/// page. The hidden time was saved when the tab hid, and the next load reports
/// how long it had been by then.
export function resumeEvent(
  storedHiddenAt: number | null,
  now: number,
  id: string,
): IntegrityEventInput | undefined {
  if (storedHiddenAt === null || !Number.isFinite(storedHiddenAt)) return undefined;
  const awayMs = now - storedHiddenAt;
  if (awayMs < MIN_HIDDEN_MS) return undefined;
  return {
    clientEventId: id,
    type: 'TAB_HIDDEN',
    occurredAt: new Date(storedHiddenAt).toISOString(),
    awayMs,
  };
}

/// A fresh id for one reported absence, so a retried batch is counted once.
///
/// Uses the browser's secure random source, never `Math.random`: the id is what
/// the server de-duplicates on, so it should not be guessable or collide.
/// `randomUUID` exists only on secure pages, so a plain-http page falls back to
/// random bytes. With no crypto at all it is a timestamp and a counter, which is
/// unique within one page.
let fallbackCounter = 0;
export function newEventId(source: Crypto | undefined = globalThis.crypto): string {
  if (source && 'randomUUID' in source && typeof source.randomUUID === 'function') {
    return source.randomUUID();
  }
  if (source && typeof source.getRandomValues === 'function') {
    const bytes = source.getRandomValues(new Uint8Array(16));
    return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  }
  fallbackCounter += 1;
  return `${Date.now().toString(36)}-${fallbackCounter.toString(36)}`;
}

/// Whether leaving the page is being watched right now.
///
/// Only inside a workspace, so the round hub and a part's start screen are never
/// watched: somebody reading how many questions there are has not begun. On a
/// timed round it also needs a part's clock to be running, because the server
/// ignores an absence while no part is running. An untimed round has no clock, so
/// an open workspace is enough. The organizer preview uses this so it shows
/// participants' rule and not a stricter one.
export function leavingIsWatched({
  inWorkspace,
  timed,
  partRunning,
}: {
  inWorkspace: boolean;
  timed: boolean;
  partRunning: boolean;
}): boolean {
  if (!inWorkspace) return false;
  return timed ? partRunning : true;
}
