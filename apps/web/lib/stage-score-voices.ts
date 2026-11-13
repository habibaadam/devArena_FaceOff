import type { Intensity, ScoreLayer, ScoreNote } from './stage-score';
import { midiToFreq } from './stage-sound-voices';

/** One oscillator voice; `dt` offsets it from the note's start. */
export interface OscPart {
  kind: 'osc';
  dt: number;
  f: number;
  f2?: number;
  dur: number;
  a: number;
  hold?: number;
  vol: number;
  type: OscillatorType;
  det?: number[];
  lp?: number;
  lp2?: number;
  q?: number;
}

/** One filtered burst of the shared noise buffer. */
export interface NoisePart {
  kind: 'noise';
  dt: number;
  dur: number;
  vol: number;
  type: BiquadFilterType;
  f0: number;
  f1?: number;
  q?: number;
  a?: number;
  peak?: number;
}

export type Part = OscPart | NoisePart;

/** Layer gains per intensity: 0 calm bed, 1 groove, 2 full drive, 3 peak. */
export const LAYER_GAINS: Record<Intensity, Record<ScoreLayer, number>> = {
  0: { kick: 0, snare: 0, hat: 0, top: 0, bass: 0.6, pad: 1, arp: 0.35, lead: 0, fx: 0 },
  1: { kick: 0.8, snare: 0.7, hat: 0.7, top: 0, bass: 0.9, pad: 0.85, arp: 0.7, lead: 0, fx: 0.6 },
  2: { kick: 1, snare: 1, hat: 0.9, top: 0, bass: 1, pad: 0.75, arp: 0.85, lead: 0.9, fx: 1 },
  3: { kick: 1, snare: 1, hat: 1, top: 0.9, bass: 1, pad: 0.75, arp: 0.95, lead: 1, fx: 1 },
};

export function layerGains(level: Intensity): Record<ScoreLayer, number> {
  return { ...LAYER_GAINS[level] };
}

/** Filter cutoffs on pad, arp and lead are multiplied by this at peak intensity. */
export const PEAK_BRIGHTNESS = 1.3;
export const brightness = (level: Intensity) => (level === 3 ? PEAK_BRIGHTNESS : 1);

/** The music's own trim under the user's music volume, leaving headroom for the event sounds. */
export const SCORE_TRIM = 0.85;

const MAX_CUTOFF = 9000;
const cut = (hz: number) => Math.min(MAX_CUTOFF, hz);

/** The voices that make up one note. Pure: the engine turns each part into nodes. */
export function renderNote(n: ScoreNote, secondsPerStep: number, bright = 1): Part[] {
  const v = n.vol;
  const len = n.steps * secondsPerStep;
  switch (n.kind) {
    case 'kick':
      return [{ kind: 'osc', dt: 0, f: 125, f2: 45, dur: 0.18, a: 0.002, vol: v, type: 'sine' }];
    case 'snare':
      return [
        { kind: 'noise', dt: 0, dur: 0.13, vol: v, type: 'bandpass', f0: 1900, q: 0.8 },
        { kind: 'osc', dt: 0, f: 200, f2: 130, dur: 0.09, a: 0.002, vol: v * 0.7, type: 'triangle' },
      ];
    case 'clap':
      return [
        { kind: 'noise', dt: 0, dur: 0.1, vol: v, type: 'bandpass', f0: 1500, q: 0.9 },
        { kind: 'noise', dt: 0.014, dur: 0.12, vol: v * 0.7, type: 'bandpass', f0: 1300, q: 0.9 },
      ];
    case 'hat':
      return [{ kind: 'noise', dt: 0, dur: 0.045, vol: v, type: 'highpass', f0: 7000, q: 0.5 }];
    case 'ohat':
      return [{ kind: 'noise', dt: 0, dur: 0.2, vol: v, type: 'highpass', f0: 6500, q: 0.5 }];
    case 'crash':
      return [{ kind: 'noise', dt: 0, dur: 1.6, vol: v, type: 'highpass', f0: 5000, f1: 3500, q: 0.4, a: 0.004 }];
    case 'riser':
      return [{ kind: 'noise', dt: 0, dur: len, vol: v, type: 'bandpass', f0: 350, f1: 5000, q: 1.5, peak: len * 0.92 }];
  }
  if (n.midi === undefined) return [];
  const f = midiToFreq(n.midi);
  switch (n.kind) {
    case 'tom':
      return [{ kind: 'osc', dt: 0, f, f2: f * 0.6, dur: 0.22, a: 0.003, vol: v, type: 'sine' }];
    case 'bass': {
      const hold = n.steps >= 4 ? len * 0.5 : undefined;
      return [
        { kind: 'osc', dt: 0, f, dur: len, a: 0.006, hold, vol: v * 0.6, type: 'triangle', lp: 700 },
        { kind: 'osc', dt: 0, f, dur: len, a: 0.006, hold, vol: v * 0.4, type: 'sawtooth', lp: 600, lp2: 300, q: 0.8 },
      ];
    }
    case 'pad': {
      // Holds to the bar line, then crossfades with the next bar's attack.
      const dur = len + 0.5;
      return [{
        kind: 'osc', dt: 0, f, dur, a: 0.35, hold: Math.max(0, len - 0.4), vol: v, type: 'sawtooth', det: [-7, 7],
        lp: cut(700 * bright), lp2: cut(1100 * bright), q: 0.5,
      }];
    }
    case 'arp':
      return [{
        kind: 'osc', dt: 0, f, dur: Math.max(len, 0.08), a: 0.003, vol: v, type: 'sawtooth',
        lp: cut(2400 * bright), lp2: 700, q: 1.2,
      }];
    case 'bell': {
      const dur = Math.max(len, 0.6);
      return [
        { kind: 'osc', dt: 0, f, dur, a: 0.005, vol: v, type: 'triangle' },
        { kind: 'osc', dt: 0, f: f * 2, dur: Math.min(dur, 0.4), a: 0.005, vol: v * 0.25, type: 'sine' },
      ];
    }
    case 'lead': {
      const dur = Math.max(len, 0.12);
      return [{
        kind: 'osc', dt: 0, f, dur, a: 0.02, hold: dur * 0.55, vol: v, type: 'sawtooth', det: [-8, 8],
        lp: cut(1100 * bright), lp2: cut(2400 * bright), q: 0.7,
      }];
    }
    default:
      return [];
  }
}
