import { buildNoise, buildReverbImpulse, createToolbox, type Toolbox } from './stage-audio-toolbox';
import type { MusicDeps, MusicEngine } from './stage-music';
import type { Intensity } from './stage-score';

/// The finale score: war drums, driving strings, brass and a choir-like pad
/// over a four chord loop in D minor. The same interface as the stage's other
/// scores, so volume, mute, fades and the dip under cues need no changes.

export const FINALE_BPM = 92;
export const STEPS = 16;
const SECONDS_PER_STEP = 60 / FINALE_BPM / 4;
const BAR_S = SECONDS_PER_STEP * STEPS;
const TICK_MS = 25;
const AHEAD_S = 0.4;
const TRIM = 0.8;

export type FinaleKind = 'pad' | 'drone' | 'strings' | 'taiko' | 'boom' | 'brass' | 'crash' | 'riser';

export interface FinaleHit {
  step: number;
  kind: FinaleKind;
  vel: number;
  midi?: number;
  notes?: number[];
}

/// Dm, B flat, F, C: the bass note and the chord above it.
const CHORDS = [
  { root: 38, tones: [50, 53, 57], call: [62, 65, 69] },
  { root: 34, tones: [46, 50, 53], call: [65, 70, 74] },
  { root: 41, tones: [48, 53, 57], call: [65, 69, 72] },
  { root: 36, tones: [48, 52, 55], call: [64, 67, 72] },
] as const;

const DRUMS: Record<Intensity, readonly (readonly [number, number])[]> = {
  0: [[0, 0.45], [10, 0.25]],
  1: [[0, 0.6], [6, 0.35], [10, 0.45]],
  2: [[0, 0.75], [3, 0.35], [6, 0.5], [10, 0.6], [12, 0.4]],
  3: [[0, 0.9], [3, 0.45], [6, 0.65], [8, 0.7], [11, 0.5], [13, 0.4], [14, 0.6], [15, 0.45]],
};

export function planFinaleBar(bar: number, level: Intensity): FinaleHit[] {
  const chord = CHORDS[bar % CHORDS.length];
  const hits: FinaleHit[] = [
    { step: 0, kind: 'pad', vel: 0.35 + level * 0.08, notes: chord.tones.map((n) => n + 12) },
    { step: 0, kind: 'drone', vel: 0.5, midi: chord.root },
    ...DRUMS[level].map(([step, vel]): FinaleHit => ({ step, kind: 'taiko', vel })),
  ];

  if (level >= 1) {
    // The driving figure: eighths at first, then sixteenths, accented in threes.
    const every = level === 1 ? 2 : 1;
    const figure = [chord.tones[0], chord.tones[2], chord.tones[0] + 12, chord.tones[2]];
    for (let step = 0; step < STEPS; step += every) {
      hits.push({ step, kind: 'strings', vel: step % 3 === 0 ? 0.5 : 0.28, midi: figure[(step / every) % 4] });
    }
  }
  if (level >= 2) {
    hits.push({ step: 0, kind: 'boom', vel: 0.7 });
    if (level === 3 || bar % 2 === 0) {
      hits.push({ step: 0, kind: 'brass', vel: 0.5, notes: [chord.root + 12, ...chord.tones] });
    }
  }
  if (level === 3) {
    hits.push({ step: 8, kind: 'boom', vel: 0.55 });
    hits.push({ step: 6, kind: 'brass', vel: 0.38, notes: [chord.call[0]] });
    hits.push({ step: 10, kind: 'brass', vel: 0.44, notes: [chord.call[1]] });
    hits.push({ step: 12, kind: 'brass', vel: 0.5, notes: [chord.call[2]] });
    if (bar % 4 === 0) hits.push({ step: 0, kind: 'crash', vel: 0.6 });
    if (bar % 4 === 3) hits.push({ step: 8, kind: 'riser', vel: 0.6 });
  }

  return hits;
}

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/// Plays one planned hit at `t`. Exported so a test render can place a bar
/// without the live engine's timer.
export function playFinaleHit(tb: Toolbox, hit: FinaleHit, t: number): void {
  tb.collect(() => {
    const v = hit.vel;
    switch (hit.kind) {
      case 'pad': {
        // Detuned saws with a slow vibrato read as massed voices.
        const G = tb.grp({ t, rev: 0.55 });
        for (const [i, note] of (hit.notes ?? []).entries()) {
          tb.osc(G, {
            t, f: hz(note), type: 'sawtooth', det: [-11, 0, 11], a: 0.55, hold: BAR_S - 0.8, rel: 0.7,
            vol: v * 0.075, lp: { f0: 900 + i * 150, f1: 1500, ft: BAR_S }, vib: { rate: 4.6, depth: 3.5, delay: 0.5 },
          });
        }
        return;
      }
      case 'drone': {
        const G = tb.grp({ t, rev: 0.2 });
        tb.osc(G, { t, f: hz(hit.midi ?? 38), a: 0.2, hold: BAR_S - 0.4, rel: 0.35, vol: v * 0.3 });
        tb.osc(G, { t, f: hz((hit.midi ?? 38) - 12), a: 0.25, hold: BAR_S - 0.5, rel: 0.35, vol: v * 0.2 });
        return;
      }
      case 'strings': {
        const G = tb.grp({ t, rev: 0.22, pan: (hit.midi ?? 50) % 2 === 0 ? -0.3 : 0.3 });
        tb.osc(G, {
          t, f: hz(hit.midi ?? 50), type: 'sawtooth', det: [-7, 7], a: 0.008, rel: 0.13,
          vol: v * 0.22, lp: { f0: 2600, f1: 800, ft: 0.12 },
        });
        return;
      }
      case 'taiko': {
        const G = tb.grp({ t, rev: 0.4, pan: v > 0.5 ? 0 : -0.35 });
        tb.taiko(G, { t, f: v > 0.5 ? 66 : 96, vol: v * 0.55, rel: v > 0.5 ? 0.6 : 0.3 });
        return;
      }
      case 'boom': {
        const G = tb.grp({ t, rev: 0.3 });
        tb.kick(G, { t, f0: 100, f1: 30, pd: 0.4, rel: 0.9, vol: v * 0.5, sat: 2 });
        return;
      }
      case 'brass': {
        const G = tb.grp({ t, rev: 0.45 });
        tb.brass(G, { t, notes: (hit.notes ?? []).map(hz), a: 0.07, hold: 0.28, rel: 0.55, vol: v * 0.45, open: 4.5 });
        return;
      }
      case 'crash': {
        const G = tb.grp({ t, rev: 0.6 });
        tb.metal(G, { t, dur: 1.6, f0: 8000, f1: 3000, vol: v * 0.07, base: 440 });
        tb.nse(G, { t, a: 0.004, rel: 1.3, vol: v * 0.12, type: 'highpass', f0: 6000 });
        return;
      }
      case 'riser': {
        const G = tb.grp({ t, rev: 0.4 });
        tb.riser(G, { t, dur: BAR_S / 2, vol: v * 0.22, f0: 300, f1: 7500, q: 1 });
        return;
      }
    }
  });
}

export function createFinaleMusic(deps: MusicDeps): MusicEngine {
  const { ctx, out } = deps;
  let run: { timer: ReturnType<typeof setInterval>; bus: GainNode } | null = null;
  const cleanups = new Set<ReturnType<typeof setTimeout>>();
  const pink = buildNoise(ctx, true);
  const hall = buildReverbImpulse(ctx, { sec: 3.4, decay: 3, d0: 0.55, d1: 0.07, pre: 0.03, ret: 0.9 });

  return {
    start() {
      if (run) return;
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(0.0001, ctx.currentTime);
      bus.gain.linearRampToValueAtTime(TRIM, ctx.currentTime + 1.2);
      bus.connect(out);
      const revIn = ctx.createGain();
      const convolver = ctx.createConvolver();
      convolver.buffer = hall;
      const revOut = ctx.createGain();
      revOut.gain.value = 0.7;
      revIn.connect(convolver);
      convolver.connect(revOut);
      revOut.connect(bus);
      const silent = ctx.createGain();
      const tb = createToolbox(ctx, { fxIn: bus, revIn, dlyIn: silent }, { white: deps.noise, pink });

      let step = 0;
      let bar = 0;
      let next = ctx.currentTime + 0.1;
      let plan: FinaleHit[] = [];
      const pump = () => {
        const now = ctx.currentTime;
        if (next < now - 0.05) next = now + 0.03;
        while (next < now + AHEAD_S) {
          if (step === 0) plan = planFinaleBar(bar, deps.level());
          for (const hit of plan) if (hit.step === step) playFinaleHit(tb, hit, next);
          next += SECONDS_PER_STEP;
          step = (step + 1) % STEPS;
          if (step === 0) bar += 1;
        }
      };
      run = { timer: setInterval(pump, TICK_MS), bus };
      pump();
    },
    stop(fadeS) {
      if (!run) return;
      const { timer, bus } = run;
      run = null;
      clearInterval(timer);
      const t = ctx.currentTime;
      bus.gain.cancelScheduledValues(t);
      bus.gain.setValueAtTime(Math.max(bus.gain.value, 0.0001), t);
      bus.gain.linearRampToValueAtTime(0.0001, t + fadeS);
      const id = setTimeout(() => {
        cleanups.delete(id);
        bus.disconnect();
      }, fadeS * 1000 + 2500);
      cleanups.add(id);
    },
    // The audition aid of the other score; this one has no sections to hold.
    pin() {},
    info: () => null,
    dispose() {
      if (run) clearInterval(run.timer);
      run = null;
      for (const id of cleanups) clearTimeout(id);
      cleanups.clear();
    },
  };
}
