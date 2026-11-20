import type { MusicDeps, MusicEngine } from './stage-music';
import type { Intensity } from './stage-score';

/// The Under Load score: a drum-led groove under pressure.
///
/// Every sound is short and dies away. Nothing sustains, nothing ticks and nothing
/// climbs for ever. Weight comes from deep drums and a plucked bass that pushes
/// against the beat, and the tune is a small wooden-mallet pattern grouped
/// 3+3+3+3+4, so it leans forward instead of marching. There is no lead synth, no
/// pad, no riser, no snare roll and no cymbal crash. Intensity adds layers. Every
/// eighth bar a short drum phrase answers the groove, and every sixteenth bar it
/// thins out so it can breathe.
///
/// Two halves: `planBar` decides what plays in a bar (pure, and tested), and the
/// voices below turn a plan into sound.

export const STEPS = 16;
export const BASE_BPM = 116;
const PHRASE = 8;
const THIN = 16;
const TIGHTEN = 6;

/// A little faster over 32 bars, then back to the start.
export function tempoAt(bar: number, tighten: boolean): number {
  return BASE_BPM + (tighten ? TIGHTEN * ((bar % 32) / 31) : 0);
}

/// D minor, D minor, B flat, C: the bass root for each bar, and the mallet's tones.
const ROOT = [38, 38, 34, 36];
const TONES = [
  [74, 77, 81],
  [74, 77, 81],
  [70, 74, 77],
  [72, 76, 79],
];
const MALLET_STEPS = [0, 3, 6, 9, 12];
const MALLET_PICK = [0, 2, 1, 2, 0];
const TAIKO_RISING = [0, 6, 10];
const TAIKO_PEAK = [0, 3, 6, 10, 13];
const BASS_STEPS = [0, 3, 6, 10, 14];
const RIM_STEPS = [5, 11, 13];
/// Three toms and two more: the answer, falling. Never a roll.
const FILL: readonly (readonly [number, number])[] = [
  [8, 260],
  [10, 210],
  [12, 170],
  [13, 150],
  [14, 120],
];

export type HitKind = 'taiko' | 'tom' | 'shaker' | 'rim' | 'bass' | 'mallet';

export interface Hit {
  kind: HitKind;
  /** Sixteenth notes from the start of the bar; fractions are allowed. */
  step: number;
  vel: number;
  /** -1 left to 1 right. */
  pan: number;
  midi?: number;
  hz?: number;
  /** A taiko hit that should land heavier. */
  big?: boolean;
}

/// How long each sound lasts, at most. The score is made only of sounds that end.
export const HIT_SECONDS: Record<HitKind, number> = {
  taiko: 0.8,
  tom: 0.45,
  shaker: 0.07,
  rim: 0.09,
  bass: 0.31,
  mallet: 0.45,
};

export interface BarPlan {
  hits: Hit[];
  bpm: number;
  /** Seconds in the bar. */
  seconds: number;
  moment: 'groove' | 'fill' | 'thin';
}

export function planBar(bar: number, level: Intensity, tighten: boolean): BarPlan {
  const bpm = tempoAt(bar, tighten);
  const phrase = bar % PHRASE;
  const thin = bar % THIN === THIN - 1;
  const fill = phrase === PHRASE - 1 && level >= 2 && !thin;
  const chord = bar % 4;
  const taiko = level >= 3 ? TAIKO_PEAK : TAIKO_RISING;
  const hits: Hit[] = [];

  for (let s = 0; s < STEPS; s++) {
    // The shaker: soft eighths, sixteenths at the top, leaving a gap before each fill.
    if (!thin && (s % 2 === 0 || (level >= 3 && !fill)) && !(fill && s >= 8)) {
      hits.push({ kind: 'shaker', step: s, vel: s % 4 === 2 ? 0.11 : 0.07, pan: s % 4 < 2 ? -0.3 : 0.3 });
    }
    if (thin) {
      if (s === 0 || s === 8) hits.push({ kind: 'taiko', step: s, vel: s === 0 ? 0.8 : 0.5, pan: 0, big: s === 0 });
      continue;
    }
    if (level >= 1 && taiko.includes(s) && !fill) {
      hits.push({ kind: 'taiko', step: s, vel: s === 0 ? 0.8 : 0.55, pan: 0, big: phrase === 0 && s === 0 });
    }
    if (level >= 1 && BASS_STEPS.includes(s)) {
      hits.push({ kind: 'bass', step: s, vel: 0.42, pan: 0, midi: ROOT[chord] + (s === 14 ? 12 : 0) });
    } else if (level === 0 && s === 0) {
      hits.push({ kind: 'bass', step: s, vel: 0.34, pan: 0, midi: ROOT[chord] });
    }
    if (level >= 2 && !fill && MALLET_STEPS.includes(s)) {
      const i = MALLET_STEPS.indexOf(s);
      const tone = TONES[chord][MALLET_PICK[i]];
      hits.push({ kind: 'mallet', step: s, vel: 0.16, pan: i % 2 ? 0.35 : -0.35, midi: tone });
      if (level >= 3) hits.push({ kind: 'mallet', step: s + 0.5, vel: 0.06, pan: i % 2 ? -0.35 : 0.35, midi: tone + 12 });
    }
    if (level >= 2 && !fill && RIM_STEPS.includes(s)) {
      hits.push({ kind: 'rim', step: s, vel: 0.12, pan: s === 11 ? 0.3 : -0.3 });
    }
  }

  if (fill) {
    FILL.forEach(([step, hz], k) => {
      hits.push({ kind: 'tom', step, vel: 0.5 - k * 0.03, pan: k % 2 ? 0.3 : -0.3, hz });
    });
    hits.push({ kind: 'taiko', step: 15, vel: 0.7, pan: 0, big: true });
  }

  return { hits, bpm, seconds: (60 / bpm / 4) * STEPS, moment: thin ? 'thin' : fill ? 'fill' : 'groove' };
}

// ---------------------------------------------------------------------------------------------
// The sounds. Each one is a few oscillators or a burst of noise with an envelope that ends.
// ---------------------------------------------------------------------------------------------

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

interface Voices {
  /** Where every voice connects: a gentle compressor into the stage's music bus. */
  master: GainNode;
  play(hit: Hit, at: number): void;
  dispose(): void;
}

function createVoices(deps: MusicDeps): Voices {
  const { ctx } = deps;
  const comp = ctx.createDynamicsCompressor();
  comp.threshold.value = -16;
  comp.ratio.value = 3.5;
  comp.attack.value = 0.006;
  comp.release.value = 0.2;
  const master = ctx.createGain();
  master.gain.value = 0.55;
  master.connect(comp);
  comp.connect(deps.out);

  // A small room, so the drums and mallets sit together instead of sounding dry.
  const rate = ctx.sampleRate;
  const length = Math.floor(rate * 1.2);
  const impulse = ctx.createBuffer(2, length, rate);
  for (let c = 0; c < 2; c++) {
    const data = impulse.getChannelData(c);
    for (let k = 0; k < length; k++) data[k] = (Math.random() * 2 - 1) * (1 - k / length) ** 3.2;
  }
  const room = ctx.createConvolver();
  room.buffer = impulse;
  const roomOut = ctx.createGain();
  roomOut.gain.value = 0.35;
  room.connect(roomOut);
  roomOut.connect(master);

  const hasPan = typeof ctx.createStereoPanner === 'function';

  /// A voice's output: panned a little, with an optional send to the room.
  const route = (pan: number, send: number): AudioNode => {
    const g = ctx.createGain();
    g.connect(master);
    if (send > 0) {
      const s = ctx.createGain();
      s.gain.value = send;
      g.connect(s);
      s.connect(room);
    }
    if (hasPan && pan !== 0) {
      const p = ctx.createStereoPanner();
      p.pan.value = pan;
      p.connect(g);
      return p;
    }
    return g;
  };

  const burst = (at: number, dest: AudioNode, type: BiquadFilterType, freq: number, q: number, vel: number, secs: number) => {
    const src = ctx.createBufferSource();
    src.buffer = deps.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = freq;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(vel, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + secs);
    src.connect(filter);
    filter.connect(g);
    g.connect(dest);
    src.start(at);
    src.stop(at + secs + 0.02);
  };

  const taiko = (h: Hit, at: number) => {
    const out = route(0, 0.35);
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.frequency.setValueAtTime(h.big ? 130 : 110, at);
    o.frequency.exponentialRampToValueAtTime(h.big ? 50 : 58, at + 0.22);
    g.gain.setValueAtTime(h.vel, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + (h.big ? HIT_SECONDS.taiko : 0.55));
    o.connect(g);
    g.connect(out);
    o.start(at);
    o.stop(at + HIT_SECONDS.taiko);
    burst(at, out, 'bandpass', 700, 1, h.vel * 0.35, 0.05);
  };

  const tom = (h: Hit, at: number) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    const f = h.hz ?? 180;
    o.frequency.setValueAtTime(f, at);
    o.frequency.exponentialRampToValueAtTime(f * 0.55, at + 0.2);
    g.gain.setValueAtTime(h.vel, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.4);
    o.connect(g);
    g.connect(route(h.pan, 0.4));
    o.start(at);
    o.stop(at + HIT_SECONDS.tom);
  };

  const shaker = (h: Hit, at: number) => {
    const src = ctx.createBufferSource();
    src.buffer = deps.noise;
    const filter = ctx.createBiquadFilter();
    filter.type = 'highpass';
    filter.frequency.value = 6500;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(h.vel, at + 0.006);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.05);
    src.connect(filter);
    filter.connect(g);
    g.connect(route(h.pan, 0));
    src.start(at);
    src.stop(at + HIT_SECONDS.shaker);
  };

  const rim = (h: Hit, at: number) => {
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = 'triangle';
    o.frequency.setValueAtTime(880, at);
    o.frequency.exponentialRampToValueAtTime(620, at + 0.04);
    g.gain.setValueAtTime(h.vel, at);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.07);
    o.connect(g);
    g.connect(route(h.pan, 0.2));
    o.start(at);
    o.stop(at + HIT_SECONDS.rim);
  };

  /// A plucked bass: it starts at once and is gone in about a quarter of a second.
  const bass = (h: Hit, at: number) => {
    const dur = h.vel > 0.4 ? 0.26 : 0.3;
    const f0 = hz(h.midi ?? 38);
    const o = ctx.createOscillator();
    const o2 = ctx.createOscillator();
    const filter = ctx.createBiquadFilter();
    const g = ctx.createGain();
    const og = ctx.createGain();
    o.type = 'triangle';
    o.frequency.value = f0;
    o2.type = 'sine';
    o2.frequency.value = f0 * 2;
    og.gain.value = 0.3;
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(900, at);
    filter.frequency.exponentialRampToValueAtTime(220, at + dur);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(h.vel, at + 0.004);
    g.gain.exponentialRampToValueAtTime(0.0001, at + dur);
    o2.connect(og);
    og.connect(filter);
    o.connect(filter);
    filter.connect(g);
    g.connect(route(0, 0));
    o.start(at);
    o2.start(at);
    o.stop(at + HIT_SECONDS.bass);
    o2.stop(at + HIT_SECONDS.bass);
  };

  /// A wooden mallet: a quick, soft, marimba-like note.
  const mallet = (h: Hit, at: number) => {
    const f = hz(h.midi ?? 74);
    const carrier = ctx.createOscillator();
    const modulator = ctx.createOscillator();
    const depth = ctx.createGain();
    const g = ctx.createGain();
    carrier.type = 'sine';
    carrier.frequency.value = f;
    modulator.type = 'sine';
    modulator.frequency.value = f * 4;
    depth.gain.setValueAtTime(f * 0.9, at);
    depth.gain.exponentialRampToValueAtTime(f * 0.02, at + 0.12);
    modulator.connect(depth);
    depth.connect(carrier.frequency);
    g.gain.setValueAtTime(0.0001, at);
    g.gain.linearRampToValueAtTime(h.vel, at + 0.003);
    g.gain.exponentialRampToValueAtTime(0.0001, at + 0.42);
    carrier.connect(g);
    g.connect(route(h.pan, 0.45));
    carrier.start(at);
    modulator.start(at);
    carrier.stop(at + HIT_SECONDS.mallet);
    modulator.stop(at + HIT_SECONDS.mallet);
  };

  const voice: Record<HitKind, (h: Hit, at: number) => void> = { taiko, tom, shaker, rim, bass, mallet };

  return {
    master,
    play: (hit, at) => voice[hit.kind](hit, at),
    dispose: () => {
      master.disconnect();
      comp.disconnect();
      room.disconnect();
      roomOut.disconnect();
    },
  };
}

// ---------------------------------------------------------------------------------------------
// The engine: the same interface as the stage's other score, so volume, mute, fades and the
// dip under event sounds all work without knowing which score is playing.
// ---------------------------------------------------------------------------------------------

const TICK_MS = 25;
/// How far ahead a bar is scheduled. A bar is about two seconds, so a new intensity is heard
/// from the next bar at the latest.
const AHEAD_S = 0.5;

export function createLoadMusic(deps: MusicDeps): MusicEngine {
  const { ctx } = deps;
  let voices: Voices | null = null;
  let bus: GainNode | null = null;
  let timer: ReturnType<typeof setInterval> | null = null;
  let stopTimer: ReturnType<typeof setTimeout> | null = null;
  let bar = 0;
  let next = 0;

  const pump = () => {
    if (!voices) return;
    while (next < ctx.currentTime + AHEAD_S) {
      const plan = planBar(bar, deps.level(), true);
      const step = plan.seconds / STEPS;
      for (const hit of plan.hits) voices.play(hit, next + hit.step * step);
      next += plan.seconds;
      bar++;
    }
  };

  const halt = () => {
    if (timer) clearInterval(timer);
    timer = null;
    if (stopTimer) clearTimeout(stopTimer);
    stopTimer = null;
    voices?.dispose();
    voices = null;
    bus?.disconnect();
    bus = null;
  };

  return {
    start() {
      if (timer) {
        // Already playing, or fading out: carry on from where it is.
        if (stopTimer) {
          clearTimeout(stopTimer);
          stopTimer = null;
          bus?.gain.cancelScheduledValues(ctx.currentTime);
          bus?.gain.setTargetAtTime(1, ctx.currentTime, 0.05);
        }
        return;
      }
      bus = ctx.createGain();
      bus.connect(deps.out);
      voices = createVoices({ ...deps, out: bus });
      next = ctx.currentTime + 0.08;
      pump();
      timer = setInterval(pump, TICK_MS);
    },
    stop(fadeS) {
      if (!timer || !bus || stopTimer) return;
      bus.gain.cancelScheduledValues(ctx.currentTime);
      bus.gain.setTargetAtTime(0, ctx.currentTime, Math.max(0.02, fadeS / 3));
      stopTimer = setTimeout(halt, fadeS * 1000 + 200);
    },
    // This score has one groove, so there is no section to pin.
    pin() {},
    info: () => null,
    dispose: halt,
  };
}
