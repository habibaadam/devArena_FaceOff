import { coalesceMoments, type Moment } from './stage-model';

export type Scene = 'arena' | 'standings' | 'duels' | 'spotlight';

const ORDER: Scene[] = ['arena', 'standings', 'duels', 'spotlight'];

export const DWELL_MS: Record<Scene, number> = {
  arena: 20000,
  standings: 12000,
  duels: 12000,
  spotlight: 10000,
};

export const CUTAWAY_MS = 4000;
export const INTERRUPT_WEIGHT = 2;

export interface DirectorContext {
  now: number;
  hasSpotlight: boolean;
  hasDuels: boolean;
  /// Fresh moments for this tick only; they are consumed, never remembered.
  moments: Moment[];
}

export interface DirectorState {
  scene: Scene;
  /// When the current scene's dwell clock started, shifted forward by any time spent in a cutaway.
  since: number;
  cutaway: Moment | null;
  cutawayUntil: number;
  pinned: Scene | null;
  /// When the first cutaway of the current run began; the pause that `since` absorbs when it ends.
  cutawayFrom: number;
}

export function initialDirector(now: number): DirectorState {
  return { scene: 'arena', since: now, cutaway: null, cutawayUntil: 0, pinned: null, cutawayFrom: 0 };
}

/// Whether a scene has anything to show; arena and standings always do.
export function sceneAvailable(
  scene: Scene,
  ctx: { hasSpotlight: boolean; hasDuels: boolean },
): boolean {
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
  return { ...state, scene, since: now, cutaway: null, pinned: state.pinned ? scene : null };
}

/// Jump to a scene without changing the pin status, like `advance`: unpinned rotation resumes
/// from the chosen scene with a full dwell, and a pin follows to it. The dwell clock restarts and
/// any cutaway is dropped.
export function goTo(state: DirectorState, scene: Scene, now: number): DirectorState {
  return { ...state, scene, since: now, cutaway: null, pinned: state.pinned ? scene : null };
}
