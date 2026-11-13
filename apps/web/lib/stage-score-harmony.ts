/// Keys, chords, voicings and the motif for the stage score. Pure and deterministic.

export type Roman = 'I' | 'ii' | 'iii' | 'IV' | 'V' | 'vi' | 'bVII';

const CHORDS: Record<Roman, { root: number; minor: boolean }> = {
  I: { root: 0, minor: false },
  ii: { root: 2, minor: true },
  iii: { root: 4, minor: true },
  IV: { root: 5, minor: false },
  V: { root: 7, minor: false },
  vi: { root: 9, minor: true },
  bVII: { root: 10, minor: false },
};

export const MAJOR = [0, 2, 4, 5, 7, 9, 11] as const;

/** Pitch class of the home tonic (D major). Keys are semitones above it. */
export const TONIC_PC = 2;
export const HOME_KEY = 0;
export const KEYS = [0, 2, 5, 7] as const;
export const KEY_NAMES: Record<number, string> = { 0: 'D', 2: 'E', 5: 'G', 7: 'A' };
/** Modulations allowed for a lift: up a tone or up a fourth, never past A. */
export const LIFTS: Record<number, readonly number[]> = { 0: [2, 5], 2: [7], 5: [7], 7: [] };

export const RANGES = {
  bass: [38, 49],
  pad: [52, 76],
  arp: [62, 85],
  lead: [60, 86],
} as const;

export const mod = (n: number, m: number) => ((n % m) + m) % m;

/** Root, third and fifth pitch classes of a chord in a key. */
export function chordPcs(roman: Roman, key: number): number[] {
  const c = CHORDS[roman];
  const r = mod(TONIC_PC + key + c.root, 12);
  return [r, mod(r + (c.minor ? 3 : 4), 12), mod(r + 7, 12)];
}

/** The chord root as a bass note, always inside RANGES.bass. */
export function bassRoot(pcs: readonly number[]): number {
  const low = RANGES.bass[0];
  return low + mod(pcs[0] - low, 12);
}

/** Close-position triad nearest the previous voicing, so pads move by the smallest steps. */
export function voiceChord(pcs: readonly number[], prev: readonly number[] | null): number[] {
  const [lo, hi] = RANGES.pad;
  let best: number[] = [];
  let bestScore = Infinity;
  for (let base: number = lo; base <= hi - 7; base++) {
    if (!pcs.includes(mod(base, 12))) continue;
    const notes: number[] = [base];
    let n = base;
    while (notes.length < 3) {
      n += 1;
      if (pcs.includes(mod(n, 12)) && !notes.some((x) => mod(x, 12) === mod(n, 12))) notes.push(n);
    }
    if (notes[2] > hi) continue;
    const score = prev
      ? notes.reduce((sum, x, i) => sum + Math.abs(x - prev[i]), 0)
      : Math.abs(base - 57);
    if (score < bestScore) {
      bestScore = score;
      best = notes;
    }
  }
  return best;
}

/** Root, third, fifth and octave for the arpeggio, rooted inside the low part of RANGES.arp. */
export function arpTones(pcs: readonly number[]): number[] {
  const low = RANGES.arp[0];
  const r = low + mod(pcs[0] - low, 12);
  return [r, r + mod(pcs[1] - pcs[0], 12), r + mod(pcs[2] - pcs[0], 12), r + 12];
}

export interface MotifNote {
  /** 16th-note position inside the two-bar phrase (0..31). */
  at: number;
  len: number;
  /** Scale degree from the tonic: 0 = do, 4 = sol, 7 = the octave. */
  deg: number;
}

export type MotifVariant =
  | 'theme' | 'answer' | 'up' | 'inverted' | 'sparse' | 'synco' | 'fragment' | 'fragmentUp';

/** The two-bar hook: sol sol la sol do' | ti . sol mi. */
export const THEME: readonly MotifNote[] = [
  { at: 0, len: 3, deg: 4 }, { at: 3, len: 3, deg: 4 }, { at: 6, len: 2, deg: 5 },
  { at: 8, len: 4, deg: 4 }, { at: 12, len: 4, deg: 7 },
  { at: 16, len: 6, deg: 6 }, { at: 22, len: 2, deg: 4 }, { at: 24, len: 6, deg: 2 },
];

const ANSWER_TAIL: readonly MotifNote[] = [
  { at: 16, len: 4, deg: 6 }, { at: 20, len: 2, deg: 5 }, { at: 22, len: 2, deg: 6 }, { at: 24, len: 8, deg: 7 },
];

export function developMotif(v: MotifVariant): MotifNote[] {
  const theme = THEME.map((n) => ({ ...n }));
  switch (v) {
    case 'theme':
      return theme;
    case 'answer':
      return [...theme.filter((n) => n.at < 16), ...ANSWER_TAIL.map((n) => ({ ...n }))];
    case 'up':
      return theme.map((n) => ({ ...n, deg: n.deg + 2 }));
    case 'inverted':
      return theme.map((n) => ({ ...n, deg: 8 - n.deg }));
    case 'sparse': {
      const kept = theme.filter((n) => n.at % 8 === 0);
      return kept.map((n, i) => ({ ...n, len: (kept[i + 1]?.at ?? 32) - n.at }));
    }
    case 'synco': {
      const out = theme.map((n) => (n.at > 0 && n.at % 8 === 0 ? { ...n, at: n.at - 2, len: n.len + 2 } : n));
      const fitted = out.map((n, i) => {
        const next = out[i + 1];
        return next ? { ...n, len: Math.min(n.len, next.at - n.at) } : n;
      });
      return fitted.filter((n) => n.len > 0);
    }
    case 'fragment':
    case 'fragmentUp': {
      const cell = theme.filter((n) => n.at < 8);
      const lifts = v === 'fragment' ? [0, 0, 1, 2] : [2, 2, 3, 4];
      return lifts.flatMap((d, k) => cell.map((n) => ({ ...n, at: n.at + k * 8, deg: n.deg + d })));
    }
  }
}

/** Nearest note (ties go up) whose pitch class passes `ok`. */
function nearest(midi: number, ok: (pc: number) => boolean): number {
  for (let d = 0; d < 12; d++) {
    if (ok(mod(midi + d, 12))) return midi + d;
    if (ok(mod(midi - d, 12))) return midi - d;
  }
  return midi;
}

/** A pitch class that is a chord tone, or a scale tone at least a tone away from every chord tone. */
export function consonant(pc: number, chord: readonly number[], key: number): boolean {
  if (chord.includes(pc)) return true;
  const inScale = MAJOR.some((s) => mod(TONIC_PC + key + s, 12) === pc);
  return inScale && chord.every((c) => Math.min(mod(pc - c, 12), mod(c - pc, 12)) >= 2);
}

export interface PlacedNote {
  at: number;
  len: number;
  midi: number;
}

/**
 * Turns a phrase into pitches for a key. Strong-beat and long notes land on a chord tone; the rest
 * may be a scale tone that does not rub a semitone against the chord. The phrase moves by whole
 * octaves to stay inside RANGES.lead, so its contour survives.
 */
export function realizeMotif(
  notes: readonly MotifNote[],
  key: number,
  chordAt: (at: number) => readonly number[],
): PlacedNote[] {
  const tonic = 60 + TONIC_PC + key;
  const placed = notes.map((n) => {
    const raw = tonic + MAJOR[mod(n.deg, 7)] + 12 * Math.floor(n.deg / 7);
    const chord = chordAt(n.at);
    const strong = n.at % 4 === 0 || n.len >= 3;
    const midi = strong
      ? nearest(raw, (pc) => chord.includes(pc))
      : nearest(raw, (pc) => consonant(pc, chord, key));
    return { at: n.at, len: n.len, midi };
  });
  const [lo, hi] = RANGES.lead;
  let shift = 0;
  const top = Math.max(...placed.map((p) => p.midi));
  const bottom = Math.min(...placed.map((p) => p.midi));
  while (top + shift > hi) shift -= 12;
  while (bottom + shift < lo) shift += 12;
  return placed.map((p) => ({ ...p, midi: p.midi + shift }));
}
