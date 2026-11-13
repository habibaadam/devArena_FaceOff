/// The stage music as a generative song: sections chosen by a seeded walk, each bar planned as notes.
/// Pure and deterministic per seed; the engine only plays what `nextBar` returns.

import {
  HOME_KEY, KEY_NAMES, LIFTS, arpTones, bassRoot, chordPcs, developMotif, realizeMotif, voiceChord,
  type MotifVariant, type PlacedNote, type Roman,
} from './stage-score-harmony';

export const SCORE_BPM = 118;
export const SCORE_STEPS = 16;
export const SECONDS_PER_STEP = 60 / SCORE_BPM / 4;
/** A section's exact arrangement is not reused within this many bars (about 30 minutes). */
export const NO_REPEAT_BARS = 900;
export const LIFT_CHANCE = 0.35;
export const RETURN_CHANCE = 0.5;

export type Intensity = 0 | 1 | 2 | 3;
export type SectionKind = 'intro' | 'groove' | 'build' | 'drive' | 'breakdown' | 'bridge';
export type ScoreLayer = 'kick' | 'snare' | 'hat' | 'top' | 'bass' | 'pad' | 'arp' | 'lead' | 'fx';
export type ScoreKind =
  | 'kick' | 'snare' | 'clap' | 'hat' | 'ohat' | 'tom' | 'crash' | 'riser'
  | 'bass' | 'pad' | 'arp' | 'bell' | 'lead';

export const SCORE_LAYERS: readonly ScoreLayer[] = ['kick', 'snare', 'hat', 'top', 'bass', 'pad', 'arp', 'lead', 'fx'];
export const SECTION_KINDS: readonly SectionKind[] = ['intro', 'groove', 'build', 'drive', 'breakdown', 'bridge'];

export interface ScoreNote {
  layer: ScoreLayer;
  kind: ScoreKind;
  midi?: number;
  /** Length in 16th notes. */
  steps: number;
  vol: number;
}

export const SECTION_BARS: Record<SectionKind, readonly number[]> = {
  intro: [4], groove: [8], build: [4, 8], drive: [8], breakdown: [4, 8], bridge: [4],
};

const TRANSITIONS: Record<SectionKind, Partial<Record<SectionKind, number>>> = {
  intro: { groove: 3, build: 1 },
  groove: { groove: 1.2, build: 2.5, breakdown: 1, bridge: 1 },
  build: { drive: 1 },
  drive: { drive: 1.5, groove: 1.5, breakdown: 1.5, bridge: 1 },
  breakdown: { build: 2, groove: 2, bridge: 0.7 },
  bridge: { build: 1.5, drive: 1, groove: 1 },
};

/** How the live intensity tilts the walk: calm favours grooves and breakdowns, a hot race favours drives. */
const BIAS: Record<Intensity, Partial<Record<SectionKind, number>>> = {
  0: { breakdown: 1.6, groove: 1.4, drive: 0.5, build: 0.7 },
  1: {},
  2: { drive: 1.5, build: 1.3, breakdown: 0.7 },
  3: { drive: 2, build: 1.6, breakdown: 0.4, groove: 0.7 },
};

export const PROGRESSIONS: Record<string, readonly Roman[]> = {
  anthem: ['I', 'V', 'vi', 'IV'],
  lift: ['I', 'IV', 'vi', 'V'],
  home: ['I', 'vi', 'IV', 'V'],
  mixo: ['I', 'V', 'bVII', 'IV'],
  rise: ['vi', 'IV', 'I', 'V'],
  soft: ['IV', 'vi', 'I', 'V'],
  climb: ['IV', 'V', 'vi', 'V'],
  push: ['vi', 'IV', 'V', 'V'],
  open: ['I', 'IV', 'I', 'V'],
  turn: ['ii', 'vi', 'IV', 'V'],
  wander: ['vi', 'iii', 'IV', 'V'],
};

const SECTION_PROGS: Record<SectionKind, readonly string[]> = {
  intro: ['open', 'soft'],
  groove: ['anthem', 'rise', 'home', 'lift'],
  build: ['climb', 'push'],
  drive: ['anthem', 'lift', 'mixo', 'home'],
  breakdown: ['rise', 'soft'],
  bridge: ['turn', 'wander'],
};

type Plan = readonly (MotifVariant | null)[];
/** Motif per two-bar pair; a shorter section takes the plan's last pairs. */
const LEAD_PLANS: Record<SectionKind, readonly Plan[]> = {
  intro: [[null, null], [null, 'sparse']],
  groove: [
    [null, 'theme', null, 'answer'], [null, 'synco', null, 'answer'],
    [null, null, 'theme', 'answer'], [null, 'sparse', null, 'theme'],
  ],
  build: [[null, 'fragment', 'fragment', 'fragmentUp'], ['fragment', 'fragment', 'fragmentUp', 'fragmentUp']],
  drive: [
    ['theme', 'up', 'theme', 'answer'], ['theme', 'answer', 'inverted', 'answer'],
    ['synco', 'up', 'synco', 'answer'], ['theme', 'inverted', 'up', 'answer'],
    ['synco', 'answer', 'theme', 'answer'],
  ],
  breakdown: [[null, 'sparse', null, 'sparse'], ['sparse', null, 'inverted', null], [null, 'inverted', null, 'sparse']],
  bridge: [['inverted', 'answer'], ['synco', 'answer'], ['inverted', 'up']],
};

type BassName = 'whole' | 'half' | 'push' | 'gallop' | 'eighths' | 'offbeat';
/** [step, interval above the root, length in steps]. */
const BASS_PATTERNS: Record<BassName, readonly (readonly [number, number, number])[]> = {
  whole: [[0, 0, 15]],
  half: [[0, 0, 7.5], [8, 0, 7.5]],
  push: [[0, 0, 2.5], [3, 0, 2], [6, 7, 1.8], [8, 0, 2.5], [11, 0, 2], [14, 12, 1.8]],
  gallop: [[0, 0, 1.6], [3, 0, 1.2], [4, 12, 1.2], [6, 0, 1.6], [8, 0, 1.6], [11, 0, 1.2], [12, 12, 1.2], [14, 7, 1.6]],
  eighths: [[0, 0, 1.7], [2, 0, 1.5], [4, 0, 1.7], [6, 0, 1.5], [8, 0, 1.7], [10, 0, 1.5], [12, 0, 1.7], [14, 12, 1.5]],
  offbeat: [[0, 0, 1.5], [2, 0, 1.7], [6, 0, 1.7], [10, 0, 1.7], [14, 12, 1.7]],
};
const SECTION_BASS: Record<SectionKind, readonly BassName[]> = {
  intro: ['whole'], groove: ['push', 'gallop'], build: ['eighths'],
  drive: ['eighths', 'offbeat'], breakdown: ['whole', 'half'], bridge: ['half', 'push'],
};

const ARP_PATTERNS: Record<string, readonly number[]> = {
  up: [0, 1, 2, 3], updown: [0, 1, 2, 3, 2, 1], broken: [0, 2, 1, 3], pedal: [0, 3, 1, 3, 2, 3],
};
/** Steps between arpeggio notes. */
const ARP_RATE: Record<SectionKind, number> = { intro: 4, groove: 2, build: 2, drive: 1, breakdown: 2, bridge: 2 };

export type Fill = 'roll' | 'toms' | 'kicksnare' | 'stop';

/** Note levels; the layer gains for the intensity multiply these. */
export const VOL = {
  kick: 0.5, snare: 0.24, clap: 0.15, hat: 0.09, ohat: 0.06, tom: 0.3, crash: 0.1, riser: 0.09,
  bass: 0.3, pad: 0.075, arp: 0.085, bell: 0.11, lead: 0.17,
} as const;

export interface Section {
  index: number;
  kind: SectionKind;
  bars: number;
  key: number;
  prog: string;
  chords: Roman[];
  lead: Plan;
  bass: BassName;
  arp: string;
  drums: 0 | 1 | 2;
  fill: Fill;
  prevKind: SectionKind | null;
  next: SectionKind;
}

export interface BarPlan {
  section: Section;
  /** Bar inside the section. */
  bar: number;
  /** Bars since the score began. */
  total: number;
  chord: Roman;
  steps: ScoreNote[][];
}

export interface Score {
  nextBar(intensity: Intensity): BarPlan;
  /** Pins every following section to one kind (null unpins); a pin starts that section at the next bar. */
  pin(kind: SectionKind | null): void;
  readonly pinned: SectionKind | null;
}

export type Rng = () => number;

/** mulberry32: a small seeded generator, so a seed always yields the same song. */
export function seededRng(seed: number): Rng {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pick = <T>(rng: Rng, xs: readonly T[]): T => xs[Math.min(xs.length - 1, Math.floor(rng() * xs.length))];

function weighted<T extends string>(rng: Rng, entries: [T, number][]): T {
  const live = entries.filter(([, w]) => w > 0);
  const total = live.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [k, w] of live) {
    r -= w;
    if (r < 0) return k;
  }
  return live[live.length - 1][0];
}

/** The section after `kind`; a kind already heard twice running is never chosen a third time. */
export function chooseNext(rng: Rng, kind: SectionKind, prevKind: SectionKind | null, level: Intensity): SectionKind {
  const entries = Object.entries(TRANSITIONS[kind]) as [SectionKind, number][];
  return weighted(
    rng,
    entries.map(([k, w]) => [k, k === kind && prevKind === kind ? 0 : w * (BIAS[level][k] ?? 1)]),
  );
}

/** Lifts only into a drive after a build or bridge; returns home at calmer sections. */
export function chooseKey(rng: Rng, key: number, kind: SectionKind, prevKind: SectionKind | null): number {
  const lifts = LIFTS[key] ?? [];
  if (kind === 'drive' && (prevKind === 'build' || prevKind === 'bridge') && lifts.length > 0) {
    return rng() < LIFT_CHANCE ? pick(rng, lifts) : key;
  }
  if ((kind === 'breakdown' || kind === 'intro') && key !== HOME_KEY) {
    return rng() < RETURN_CHANCE ? HOME_KEY : key;
  }
  return key;
}

function fillFor(rng: Rng, next: SectionKind): Fill {
  if (next === 'breakdown') return 'stop';
  return pick(rng, next === 'drive' ? (['roll', 'toms'] as const) : (['roll', 'toms', 'kicksnare'] as const));
}

/** What a section sounds like: fields that change no note are left out, so two equal-sounding sections match. */
function signature(s: Section): string {
  const drums = s.kind === 'breakdown' || s.kind === 'intro' ? 0 : s.drums;
  const leadsOn = s.next === 'drive' || s.next === 'build';
  const fill = s.kind === 'build' || (s.kind === 'breakdown' && !leadsOn) ? '-' : s.fill;
  const riser = s.kind !== 'build' && leadsOn;
  return [s.kind, s.bars, s.key, s.prog, s.lead.join(','), s.bass, s.arp, drums, fill, riser, arrives(s)].join('|');
}

/** A crash on the first bar: into every drive, into a groove from elsewhere, and on the drop from a drive. */
function arrives(s: Section): boolean {
  if (s.kind === 'drive') return true;
  if (s.kind === 'groove') return s.prevKind !== null && s.prevKind !== 'groove';
  return s.kind === 'breakdown' && s.prevKind === 'drive';
}

/** Two FNV-1a hashes of a bar's notes: a cheap, collision-safe fingerprint for the repeat check. */
function barHash(p: BarPlan): string {
  const text = JSON.stringify(p.steps);
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    a = Math.imul(a ^ c, 0x01000193) >>> 0;
    b = Math.imul(b ^ c, 0x5bd1e995) >>> 0;
  }
  return `${a.toString(36)}.${b.toString(36)}`;
}

const WINDOW = 8;
const TRIES = 24;

export function createScore(seed: number): Score {
  const rng = seededRng(seed);
  const sections = new Map<string, number>();
  /** 8-bar window fingerprint -> the bar it started on. */
  const windows = new Map<string, number>();
  /** Fingerprints of the bars already played, newest last, at most WINDOW - 1. */
  let recent: string[] = [];
  let queue: BarPlan[] = [];
  let section: Section | null = null;
  let total = 0;
  let voicing: number[] | null = null;
  let pinned: SectionKind | null = null;
  let cut = false;

  function roll(kind: SectionKind, level: Intensity): Section {
    const prev = section;
    const prevKind = prev?.kind ?? null;
    const bars = pick(rng, SECTION_BARS[kind]);
    const prog = pick(rng, SECTION_PROGS[kind]);
    const next = pinned ?? chooseNext(rng, kind, prevKind, level);
    return {
      index: (prev?.index ?? -1) + 1,
      kind,
      bars,
      key: prev ? chooseKey(rng, prev.key, kind, prevKind) : HOME_KEY,
      prog,
      chords: Array.from({ length: bars }, (_, i) => PROGRESSIONS[prog][i % 4]),
      lead: pick(rng, LEAD_PLANS[kind]).slice(-(bars / 2)),
      bass: pick(rng, SECTION_BASS[kind]),
      arp: pick(rng, Object.keys(ARP_PATTERNS)),
      drums: pick(rng, [0, 1, 2] as const),
      fill: fillFor(rng, next),
      prevKind,
      next,
    };
  }

  /**
   * Plans a whole section and re-rolls it while it would repeat a recent section or any recent
   * 8-bar window (including windows that straddle the boundary with what was just played).
   */
  function enter(kind: SectionKind, level: Intensity) {
    for (const [k, at] of sections) if (total - at >= NO_REPEAT_BARS) sections.delete(k);
    for (const [k, at] of windows) if (total - at >= NO_REPEAT_BARS) windows.delete(k);
    let best: { s: Section; plans: BarPlan[]; keys: string[]; voicing: number[] | null } | null = null;
    for (let tries = 0; tries < TRIES; tries++) {
      const s = roll(kind, level);
      const plans: BarPlan[] = [];
      let v = voicing;
      for (let b = 0; b < s.bars; b++) {
        const p = planBar(s, b, total + b, v);
        v = p.voicing;
        plans.push(p.bar);
      }
      const hashes = [...recent, ...plans.map(barHash)];
      const keys: string[] = [];
      for (let end = WINDOW; end <= hashes.length; end++) keys.push(hashes.slice(end - WINDOW, end).join('/'));
      best = { s, plans, keys, voicing: v };
      if (sections.has(signature(s))) continue;
      if (keys.every((k) => !windows.has(k))) break;
    }
    const chosen = best as NonNullable<typeof best>;
    sections.set(signature(chosen.s), total);
    const firstStart = total - recent.length;
    chosen.keys.forEach((k, i) => windows.set(k, firstStart + i));
    section = chosen.s;
    queue = chosen.plans;
  }

  return {
    nextBar(level) {
      if (!section || cut || queue.length === 0) {
        enter(section ? (pinned ?? section.next) : (pinned ?? 'intro'), level);
      }
      cut = false;
      const plan = queue.shift() as BarPlan;
      // A cut section's unplayed bars were planned ahead; the pad leads on from what actually played.
      voicing = plan.steps[0].filter((n) => n.kind === 'pad').map((n) => n.midi as number);
      recent = [...recent, barHash(plan)].slice(-(WINDOW - 1));
      total += 1;
      return plan;
    },
    pin(kind) {
      pinned = kind;
      cut = kind !== null;
    },
    get pinned() {
      return pinned;
    },
  };
}

function leadNotes(s: Section, b: number): PlacedNote[] {
  const variant = s.lead[Math.floor(b / 2)];
  if (!variant) return [];
  const first = b - (b % 2);
  const chords = [chordPcs(s.chords[first], s.key), chordPcs(s.chords[Math.min(first + 1, s.bars - 1)], s.key)];
  const half = (b % 2) * 16;
  return realizeMotif(developMotif(variant), s.key, (at) => chords[at < 16 ? 0 : 1])
    .filter((n) => n.at >= half && n.at < half + 16)
    .map((n) => ({ ...n, at: n.at - half }));
}

/** Every note of one bar, grouped by the 16th it starts on. */
export function planBar(
  s: Section,
  b: number,
  total: number,
  prevVoicing: number[] | null,
): { bar: BarPlan; voicing: number[] } {
  const steps: ScoreNote[][] = Array.from({ length: SCORE_STEPS }, () => []);
  const add = (at: number, n: ScoreNote) => steps[at].push(n);
  const chord = s.chords[b];
  const pcs = chordPcs(chord, s.key);
  const last = b === s.bars - 1;

  // Pad: one sustained voicing per bar, voice-led from the bar before.
  const voicing = voiceChord(pcs, prevVoicing);
  for (const midi of voicing) add(0, { layer: 'pad', kind: 'pad', midi, steps: 16, vol: VOL.pad });

  // Bass: the section's pattern on the chord root.
  const root = bassRoot(pcs);
  for (const [at, iv, len] of BASS_PATTERNS[s.bass]) {
    add(at, { layer: 'bass', kind: 'bass', midi: root + iv, steps: len, vol: at === 0 ? VOL.bass * 1.1 : VOL.bass });
  }

  // Arpeggio over chord tones; a build doubles its rate for the second half.
  const rate = s.kind === 'build' && b >= s.bars / 2 ? 1 : ARP_RATE[s.kind];
  const tones = arpTones(pcs);
  const pattern = ARP_PATTERNS[s.arp];
  const soft = s.kind === 'breakdown' || s.kind === 'intro' ? 0.6 : 1;
  for (let at = 0, i = 0; at < SCORE_STEPS; at += rate, i++) {
    const vol = VOL.arp * soft * (at % 4 === 0 ? 1 : 0.75);
    add(at, { layer: 'arp', kind: 'arp', midi: tones[pattern[(b * 16 / rate + i) % pattern.length]], steps: rate * 0.9, vol });
  }

  // Motif: the lead in the band sections, a bell in the quiet ones.
  const bell = s.kind === 'breakdown' || s.kind === 'intro';
  for (const n of leadNotes(s, b)) {
    add(n.at, bell
      ? { layer: 'arp', kind: 'bell', midi: n.midi, steps: n.len, vol: VOL.bell }
      : { layer: 'lead', kind: 'lead', midi: n.midi, steps: n.len, vol: VOL.lead });
  }

  drums(s, b, add, steps);

  // Crashes mark arrivals; risers lead into a drive or a build.
  if (b === 0 && arrives(s)) add(0, { layer: 'fx', kind: 'crash', steps: 12, vol: s.kind === 'drive' ? VOL.crash : VOL.crash * 0.7 });
  if (s.kind === 'drive' && s.drums === 2 && b === 4) add(0, { layer: 'fx', kind: 'crash', steps: 12, vol: VOL.crash * 0.7 });
  if (s.kind === 'build' && b === s.bars - 2) add(0, { layer: 'fx', kind: 'riser', steps: 32, vol: VOL.riser });
  if (last && s.kind !== 'build' && (s.next === 'drive' || s.next === 'build')) {
    add(0, { layer: 'fx', kind: 'riser', steps: 16, vol: VOL.riser * 0.8 });
  }

  return { bar: { section: s, bar: b, total, chord, steps }, voicing };
}

type Add = (at: number, n: ScoreNote) => void;
const kick = (vol: number): ScoreNote => ({ layer: 'kick', kind: 'kick', steps: 1, vol });
const snare = (vol: number): ScoreNote => ({ layer: 'snare', kind: 'snare', steps: 1, vol });
const clap = (vol: number): ScoreNote => ({ layer: 'snare', kind: 'clap', steps: 1, vol });
const hat = (vol: number): ScoreNote => ({ layer: 'hat', kind: 'hat', steps: 1, vol });

function drums(s: Section, b: number, add: Add, steps: ScoreNote[][]) {
  const last = b === s.bars - 1;
  const v = VOL;
  const backbeat = (at: number) => {
    add(at, snare(v.snare));
    add(at, clap(v.clap));
  };

  switch (s.kind) {
    case 'intro':
      add(0, kick(v.kick * 0.8));
      if (b >= 2) add(8, kick(v.kick * 0.7));
      for (const at of [2, 6, 10, 14]) add(at, hat(v.hat * 0.55));
      break;
    case 'groove': {
      const kicks = [[0, 8, 10], [0, 6, 8], [0, 8, 11]][s.drums];
      for (const at of kicks) add(at, kick(at === 0 ? v.kick : v.kick * 0.85));
      backbeat(4);
      backbeat(12);
      for (let at = 0; at < 16; at += 2) add(at, hat(at % 4 === 2 ? v.hat : v.hat * 0.55));
      for (const at of [2, 6, 10, 14]) add(at, { layer: 'top', kind: 'ohat', steps: 2, vol: v.ohat * 0.8 });
      break;
    }
    case 'build': {
      const lastBar = b === s.bars - 1;
      for (const at of lastBar ? [0, 4, 8] : [0, 4, 8, 12]) add(at, kick(v.kick * (0.75 + 0.25 * (b / s.bars))));
      if (lastBar) {
        for (let at = 0; at < 16; at++) add(at, snare(v.snare * (0.3 + 0.7 * (at / 15))));
      } else {
        const every = b >= s.bars / 2 ? 2 : 4;
        for (let at = 0; at < 16; at += every) add(at, snare(v.snare * 0.5));
      }
      if (s.drums === 1) for (const at of [4, 12]) add(at, clap(v.clap * 0.8));
      const hatEvery = s.drums === 2 ? 1 : 2;
      for (let at = 0; at < 16; at += hatEvery) add(at, hat(at % 4 === 2 ? v.hat : v.hat * 0.5));
      for (const at of [2, 6, 10, 14]) add(at, { layer: 'top', kind: 'ohat', steps: 2, vol: v.ohat * 0.6 });
      return;
    }
    case 'drive':
      for (const at of [0, 4, 8, 12]) add(at, kick(v.kick));
      if (s.drums === 1) add(14, kick(v.kick * 0.55));
      backbeat(4);
      backbeat(12);
      for (let at = 0; at < 16; at++) add(at, hat(at % 4 === 2 ? v.hat : at % 2 === 0 ? v.hat * 0.6 : v.hat * 0.35));
      for (const at of [2, 6, 10, 14]) add(at, { layer: 'top', kind: 'ohat', steps: 2, vol: v.ohat });
      for (const at of [4, 12]) add(at, { layer: 'top', kind: 'clap', steps: 1, vol: v.clap * 0.6 });
      break;
    case 'breakdown':
      if (b === 0 && s.prevKind === 'drive') add(0, kick(v.kick * 0.9));
      if (b >= s.bars / 2) for (let at = 2; at < 16; at += 4) add(at, hat(v.hat * 0.4));
      break;
    case 'bridge': {
      const kicks = [[0, 10], [0, 6, 10], [0, 10, 13]][s.drums];
      for (const at of kicks) add(at, kick(v.kick * 0.9));
      backbeat(8);
      for (let at = 0; at < 16; at += 2) add(at, hat(at % 4 === 2 ? v.hat * 0.85 : v.hat * 0.5));
      break;
    }
  }

  if (!last && b % 4 === 3 && s.kind !== 'breakdown' && s.kind !== 'intro') {
    // A pickup every fourth bar.
    if (s.drums === 0) add(15, snare(v.snare * 0.5));
    else if (s.drums === 1) [14, 15].forEach((at, i) => add(at, snare(v.snare * (0.4 + 0.2 * i))));
    else add(14, kick(v.kick * 0.6));
  }
  if (last) fill(s, add, steps);
}

const DRUM_LAYERS = new Set<ScoreLayer>(['kick', 'snare', 'hat', 'top']);

/** The section's last beat: drums from step 12 (or 14 for a stop) give way to the fill. */
function fill(s: Section, add: Add, steps: ScoreNote[][]) {
  if (s.kind === 'breakdown' && s.next !== 'drive' && s.next !== 'build') return;
  const from = s.fill === 'stop' ? 14 : 12;
  for (let at = from; at < SCORE_STEPS; at++) steps[at] = steps[at].filter((n) => !DRUM_LAYERS.has(n.layer));
  const v = VOL;
  if (s.fill === 'roll') {
    [12, 13, 14, 15].forEach((at, i) => add(at, snare(v.snare * (0.5 + 0.17 * i))));
  } else if (s.fill === 'toms') {
    [52, 50, 47, 43].forEach((midi, i) => add(12 + i, { layer: 'snare', kind: 'tom', midi, steps: 2, vol: v.tom }));
  } else if (s.fill === 'kicksnare') {
    add(12, kick(v.kick * 0.8));
    add(13, snare(v.snare * 0.6));
    add(14, kick(v.kick * 0.7));
    add(14, snare(v.snare * 0.8));
    add(15, snare(v.snare));
  }
}

export interface ScoreInfo {
  section: SectionKind;
  bar: number;
  bars: number;
  key: string;
  chord: Roman;
  next: SectionKind;
}

export const describeBar = (p: BarPlan): ScoreInfo => ({
  section: p.section.kind,
  bar: p.bar,
  bars: p.section.bars,
  key: KEY_NAMES[p.section.key] ?? '?',
  chord: p.chord,
  next: p.section.next,
});
