export type Layer = 'drums' | 'hat' | 'bass' | 'chords' | 'lead';
export type SoundEvent =
  | 'join' | 'score' | 'overtake' | 'lead' | 'sting' | 'scene' | 'start' | 'finish' | 'clock';
export type NoteKind = 'kick' | 'snare' | 'clap' | 'hat' | 'bass' | 'chord' | 'lead';

export interface NoteEvent {
  layer: Layer;
  kind: NoteKind;
  midi?: number;
  /** Length in 16th notes. */
  steps: number;
  vol: number;
}

export const MUSIC_BPM = 104;
export const MUSIC_BARS = 8;
export const STEPS_PER_BAR = 16;

const LEVELS: Record<1 | 2 | 3, Record<Layer, number>> = {
  1: { drums: 0.7, hat: 0, bass: 1, chords: 0, lead: 0 },
  2: { drums: 1, hat: 1, bass: 1, chords: 1, lead: 0 },
  3: { drums: 1, hat: 1, bass: 1, chords: 1, lead: 1 },
};

export function layerLevels(level: 1 | 2 | 3): Record<Layer, number> {
  return { ...LEVELS[level] };
}

const BASS_ROOTS = [36, 36, 41, 41, 43, 45, 41, 43];
const BASS_OFFSETS: Record<number, number> = { 0: 0, 3: 0, 6: 7, 8: 0, 11: 0, 14: 12 };
const CHORDS = [
  [60, 64, 67], [60, 64, 67], [60, 65, 69], [60, 65, 69],
  [62, 67, 71], [60, 64, 69], [60, 65, 69], [62, 67, 71],
];
const HOOKS: Record<number, [number, number][]> = {
  3: [[0, 72], [3, 72], [6, 69], [8, 72], [12, 77]],
  7: [[0, 74], [3, 74], [6, 71], [8, 74], [12, 79]],
};

const mod = (n: number, m: number) => ((n % m) + m) % m;

/** Every layer's notes that start on this 16th; the engine filters by layer gain. */
export function planStep(bar: number, step: number): NoteEvent[] {
  const b = mod(bar, MUSIC_BARS);
  const s = mod(step, STEPS_PER_BAR);
  const out: NoteEvent[] = [];

  if (s === 0 || s === 8 || s === 10) out.push({ layer: 'drums', kind: 'kick', steps: 1, vol: 0.55 });
  if (s === 4 || s === 12) {
    out.push({ layer: 'drums', kind: 'snare', steps: 1, vol: 0.28 });
    out.push({ layer: 'drums', kind: 'clap', steps: 1, vol: 0.2 });
  }
  if (b === 7 && s >= 13) out.push({ layer: 'drums', kind: 'snare', steps: 1, vol: 0.2 });

  if (s % 2 === 0) out.push({ layer: 'hat', kind: 'hat', steps: 1, vol: s % 4 === 2 ? 0.13 : 0.07 });

  const offset = BASS_OFFSETS[s];
  if (offset !== undefined) {
    out.push({ layer: 'bass', kind: 'bass', midi: BASS_ROOTS[b] + offset, steps: 2.2, vol: 0.42 });
  }

  if (s === 0 || s === 6 || s === 10) {
    for (const midi of CHORDS[b]) out.push({ layer: 'chords', kind: 'chord', midi, steps: 2.5, vol: 0.22 });
  }

  for (const [at, midi] of HOOKS[b] ?? []) {
    if (at === s) out.push({ layer: 'lead', kind: 'lead', midi, steps: 3, vol: 0.26 });
  }
  return out;
}

export type DuckStrength = 'light' | 'medium' | 'strong';
const DUCK_POW: Record<DuckStrength, number> = { light: 0.5, medium: 1, strong: 1.5 };

export function duckLevel(base: number, strength: DuckStrength): number {
  return base ** DUCK_POW[strength];
}

type PerSize = number | readonly [number, number, number];

export const EVENT_SOUNDS: Readonly<Record<SoundEvent, Readonly<{ len: PerSize; duck: PerSize }>>> = {
  join: { len: 0.12, duck: 0.85 },
  score: { len: [0.35, 0.6, 1.1], duck: [0.85, 0.7, 0.5] },
  overtake: { len: 0.8, duck: 0.55 },
  lead: { len: 2.6, duck: 0.35 },
  sting: { len: 1.2, duck: 0.35 },
  scene: { len: 0.25, duck: 0.82 },
  start: { len: 2.2, duck: 0.45 },
  finish: { len: 1.9, duck: 0.4 },
  clock: { len: 2.8, duck: 0.6 },
};

/** Resolves an event's length and duck depth for a gain size; scalar entries ignore the size. */
export function eventDuck(event: SoundEvent, size: 0 | 1 | 2): { len: number; duck: number } {
  const m = EVENT_SOUNDS[event];
  const pick = (v: PerSize) => (typeof v === 'number' ? v : v[size]);
  return { len: pick(m.len), duck: pick(m.duck) };
}

/** `delta` is a fraction of the whole competition. */
export function gainSize(delta: number): 0 | 1 | 2 {
  if (!Number.isFinite(delta) || delta < 0.03) return 0;
  return delta < 0.08 ? 1 : 2;
}

export const RATE_LIMITS_MS = {
  join: 350, score: 220, overtake: 2000, lead: 6000, sting: 6000, scene: 1500,
} as const;

export function createRateLimiter(
  minGapMs: Partial<Record<SoundEvent, number>>,
): (event: SoundEvent, now: number) => boolean {
  const last = new Map<SoundEvent, number>();
  return (event, now) => {
    // A non-finite clock is refused and never recorded, so NaN cannot disable limiting.
    if (!Number.isFinite(now)) return false;
    const gap = minGapMs[event];
    const prev = last.get(event);
    if (gap !== undefined && prev !== undefined && now - prev < gap) return false;
    last.set(event, now);
    return true;
  };
}

export interface SoundSettings {
  master: number;
  music: number;
  effects: number;
  muted: boolean;
  musicOn: boolean;
  intensity: 1 | 2 | 3;
  ducking: DuckStrength;
  tick: number;
}

export const DEFAULT_SETTINGS: Readonly<SoundSettings> = {
  master: 0.6, music: 0.5, effects: 0.8, muted: false, musicOn: true,
  intensity: 2, ducking: 'light', tick: 0.35,
};

const unit = (v: unknown, fallback: number) =>
  typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : fallback;
/** The presence tick level used by `join`: the tick setting itself, clamped to 0..1. */
export const tickLevel = (tick: number): number => unit(tick, DEFAULT_SETTINGS.tick);
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);

export function parseSettings(raw: string | null | undefined): SoundSettings {
  let o: Record<string, unknown> = {};
  try {
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      o = parsed as Record<string, unknown>;
    }
  } catch {
    // fall through to defaults
  }
  const d = DEFAULT_SETTINGS;
  return {
    master: unit(o.master, d.master),
    music: unit(o.music, d.music),
    effects: unit(o.effects, d.effects),
    muted: bool(o.muted, d.muted),
    musicOn: bool(o.musicOn, d.musicOn),
    intensity: o.intensity === 1 || o.intensity === 2 || o.intensity === 3 ? o.intensity : d.intensity,
    ducking:
      o.ducking === 'light' || o.ducking === 'medium' || o.ducking === 'strong' ? o.ducking : d.ducking,
    tick: unit(o.tick, d.tick),
  };
}
