import type { RoundCue } from './round-cue';
import { coalesceMoments, type Moment } from './stage-model';

/// What a cutaway shows: a standings moment or a round opening or closing.
export type Cutaway = Moment | RoundCue;

export type Scene = 'arena' | 'solving' | 'standings' | 'duels' | 'spotlight';

const ORDER: Scene[] = ['arena', 'solving', 'standings', 'duels', 'spotlight'];

export const DWELL_MS: Record<Scene, number> = {
  arena: 20000,
  // The main thing to watch while a part is open: two problems at 45s each.
  solving: 90000,
  standings: 12000,
  duels: 12000,
  spotlight: 10000,
};

export const CUTAWAY_MS = 4000;
export const ROUND_CUTAWAY_MS = 6000;
export const INTERRUPT_WEIGHT = 2;

export interface DirectorContext {
  now: number;
  hasSpotlight: boolean;
  hasDuels: boolean;
  /// A coding or debugging part is open, so there is a problem to put on screen.
  hasSolving: boolean;
  /// Fresh moments for this tick only; they are consumed, never remembered.
  moments: Moment[];
  /// A round that opened or closed on this tick.
  round?: RoundCue | null;
}

export interface DirectorState {
  scene: Scene;
  /// When the current scene's dwell clock started, shifted forward by any time spent in a cutaway.
  since: number;
  cutaway: Cutaway | null;
  cutawayUntil: number;
  /// One round card waiting for an equal or heavier cutaway to finish; a newer one replaces it.
  queued: RoundCue | null;
  pinned: Scene | null;
  /// When the first cutaway of the current run began; the pause that `since` absorbs when it ends.
  cutawayFrom: number;
}

export function initialDirector(now: number): DirectorState {
  return {
    scene: 'arena',
    since: now,
    cutaway: null,
    cutawayUntil: 0,
    queued: null,
    pinned: null,
    cutawayFrom: 0,
  };
}

/// Whether a scene has anything to show; arena and standings always do.
export function sceneAvailable(
  scene: Scene,
  ctx: { hasSpotlight: boolean; hasDuels: boolean; hasSolving: boolean },
): boolean {
  if (scene === 'solving') return ctx.hasSolving;
  if (scene === 'spotlight') return ctx.hasSpotlight;
  if (scene === 'duels') return ctx.hasDuels;
  return true;
}

function following(scene: Scene, ctx: DirectorContext): Scene {
  const start = ORDER.indexOf(scene);
  for (let i = 1; i <= ORDER.length; i++) {
    const candidate = ORDER[(start + i) % ORDER.length];
    if (sceneAvailable(candidate, ctx)) return candidate;
  }
  return 'arena';
}

/// The scene timer is paused while a cutaway shows: when it ends, `since` moves forward by the
/// time spent away so the interrupted scene gets its remaining dwell back. A cutaway still fires
/// while a scene is pinned; pinning only stops the timed rotation.
export function nextState(state: DirectorState, ctx: DirectorContext): DirectorState {
  let s = state;

  if (s.cutaway && ctx.now >= s.cutawayUntil) {
    s = { ...s, cutaway: null, since: s.since + (ctx.now - s.cutawayFrom) };
  }
  if (!s.cutaway && s.queued) {
    s = { ...s, cutaway: s.queued, queued: null, cutawayUntil: ctx.now + ROUND_CUTAWAY_MS, cutawayFrom: ctx.now };
  }

  const round = ctx.round;
  if (round) {
    if (!s.cutaway) {
      s = { ...s, cutaway: round, cutawayUntil: ctx.now + ROUND_CUTAWAY_MS, cutawayFrom: ctx.now };
    } else if (round.weight > s.cutaway.weight) {
      s = { ...s, cutaway: round, cutawayUntil: ctx.now + ROUND_CUTAWAY_MS };
    } else {
      s = { ...s, queued: round };
    }
  }

  const [top] = coalesceMoments(ctx.moments, 1);
  if (top && top.weight >= INTERRUPT_WEIGHT) {
    if (!s.cutaway) {
      s = { ...s, cutaway: top, cutawayUntil: ctx.now + CUTAWAY_MS, cutawayFrom: ctx.now };
    } else if (top.weight > s.cutaway.weight) {
      s = { ...s, cutaway: top, cutawayUntil: ctx.now + CUTAWAY_MS };
    }
  }

  if (s.cutaway || s.pinned) return s;
  if (ctx.now - s.since >= DWELL_MS[s.scene] || !sceneAvailable(s.scene, ctx)) {
    return { ...s, scene: following(s.scene, ctx), since: ctx.now };
  }
  return s;
}

export function togglePin(state: DirectorState): DirectorState {
  return { ...state, pinned: state.pinned ? null : state.scene };
}

export function advance(state: DirectorState, ctx: DirectorContext, now: number): DirectorState {
  const scene = following(state.scene, ctx);
  return { ...state, scene, since: now, cutaway: null, queued: null, pinned: state.pinned ? scene : null };
}

/// Jump to a scene without changing the pin status, like `advance`: unpinned rotation resumes
/// from the chosen scene with a full dwell, and a pin follows to it. The dwell clock restarts and
/// any cutaway, shown or queued, is dropped.
export function goTo(state: DirectorState, scene: Scene, now: number): DirectorState {
  return { ...state, scene, since: now, cutaway: null, queued: null, pinned: state.pinned ? scene : null };
}
