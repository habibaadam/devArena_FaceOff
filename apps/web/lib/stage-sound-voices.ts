import type { NoteEvent } from './stage-sound-plan';

/** Parameters of one pitched voice; `t`, `dest` and the layer are added by the engine. */
export interface VoiceShape {
  f: number;
  dur: number;
  a: number;
  hold?: number;
  vol: number;
  type: OscillatorType;
  det?: number[];
  lp: number;
  lp2?: number;
  q?: number;
}

export const midiToFreq = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

/** The 'join' presence tick is a soft kick whose level follows the tick setting. */
export const joinVolume = (tick: number) => 0.6 * Math.min(1, Math.max(0, tick));

/** Pitched notes become a voice; drum kinds return null (the engine has dedicated drum voices). */
export function noteVoice(note: NoteEvent, secondsPerStep: number): VoiceShape | null {
  if (note.midi === undefined) return null;
  const f = midiToFreq(note.midi);
  const dur = note.steps * secondsPerStep;
  if (note.kind === 'bass') return { f, dur, a: 0.005, vol: note.vol, type: 'triangle', lp: 700 };
  if (note.kind === 'chord') {
    return { f, dur, a: 0.02, vol: note.vol, type: 'sawtooth', det: [-9, 0, 9], lp: 600, lp2: 1700, q: 0.6 };
  }
  if (note.kind === 'lead') {
    // NoteEvent carries no hold, so the lead sustains for exactly one step.
    return {
      f, dur, a: 0.03, hold: secondsPerStep, vol: note.vol, type: 'sawtooth', det: [-8, 8], lp: 900, lp2: 2200,
    };
  }
  return null;
}
