import type { TeamRow } from './public-api';
import type { Scene } from './director';
import { coalesceMoments, type Moment } from './stage-model';

/** Absorbs float noise so a rise of exactly epsilon (e.g. 0.5005 - 0.5) still counts. */
const FLOAT_TOLERANCE = 1e-12;

interface RoundRef {
  id: string;
  state: string;
}

export function roundTransition(
  prev: RoundRef | null | undefined,
  next: RoundRef | null | undefined,
): 'start' | 'finish' | null {
  if (!prev) return null;
  if (!next) return prev.state === 'LIVE' ? 'finish' : null;
  if (next.id !== prev.id) return next.state === 'LIVE' ? 'start' : null;
  if (next.state === 'LIVE' && prev.state !== 'LIVE' && prev.state !== 'PAUSED') return 'start';
  if (
    (prev.state === 'LIVE' || prev.state === 'PAUSED') &&
    (next.state === 'COMPLETED' || next.state === 'ARCHIVED')
  ) {
    return 'finish';
  }
  return null;
}

export function clockWarning(
  prevMs: number | null | undefined,
  nextMs: number | null | undefined,
  thresholdMs = 300_000,
): boolean {
  return (
    typeof prevMs === 'number' &&
    typeof nextMs === 'number' &&
    prevMs > thresholdMs &&
    nextMs <= thresholdMs &&
    nextMs > 0
  );
}

export function scoreRises(
  prev: TeamRow[],
  next: TeamRow[],
  epsilon = 0.0005,
): { teamId: string; delta: number }[] {
  if (prev.length === 0) return [];
  const before = new Map(prev.map((t) => [t.teamId, t.finalScore]));
  const out: { teamId: string; delta: number }[] = [];
  for (const t of next) {
    const was = before.get(t.teamId);
    if (was === undefined) continue;
    const delta = t.finalScore - was;
    if (delta >= epsilon - FLOAT_TOLERANCE) out.push({ teamId: t.teamId, delta });
  }
  return out.sort((a, b) => b.delta - a.delta);
}

export function sceneChanged(prev: Scene | null | undefined, next: Scene): boolean {
  return prev != null && prev !== next;
}

/**
 * The sound the winning moment earns, matching what the director's cutaway shows.
 * (An equal-weight moment arriving while a cutaway is already showing still sounds.)
 */
export function momentSound(moments: readonly Moment[]): 'lead' | 'overtake' | null {
  const win = coalesceMoments([...moments], 1)[0];
  if (win?.kind === 'lead-change') return 'lead';
  if (win?.kind === 'overtake') return 'overtake';
  return null;
}

/** Stored previous value meaning "loaded, no current round". */
export const NO_ROUND: RoundRef = { id: '', state: '' };

/**
 * Maps the hook's round primitives to a transition. `roundId` is '' when the
 * API reports no current round (it nulls it once a round completes).
 * `subject` is the round the event is about: the new one for a start, the
 * previous one for a finish (the API may already have dropped it).
 */
export function nextRoundEvent(
  prev: RoundRef | undefined,
  roundId: string,
  roundState: string,
): { event: 'start' | 'finish' | null; stored: RoundRef; subject: string } {
  const next = roundId === '' ? null : { id: roundId, state: roundState };
  const event = roundTransition(prev, next);
  const subject = event === 'start' ? roundId : event === 'finish' ? (prev?.id ?? '') : '';
  return { event, stored: next ?? NO_ROUND, subject };
}
