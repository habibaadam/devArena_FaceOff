import { cinematicArena, type EventOpts } from './stage-audio-events';
import type { Toolbox } from './stage-audio-toolbox';
import type { SoundEvent } from './stage-sound-plan';

const hz = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/// How long the finale's longer cues hold the music down, in seconds.
export const FINALE_CUE_SECONDS: Partial<Record<SoundEvent, number>> = {
  start: 5.2,
  finish: 5.4,
  lead: 3.4,
  overtake: 1.6,
};

/// The finale's cues. Only the rare, big moments are new. Joins, score blips,
/// scene changes, the sting and the clock stay as they are: they repeat often,
/// and anything grander would tire the room.
export function finaleCues(tb: Toolbox): Record<SoundEvent, (t: number, o: EventOpts) => void> {
  const { grp, osc, nse, kick, taiko, riser, brass, metal } = tb;

  const choir = (t: number, notes: number[], seconds: number, vol: number) => {
    const G = grp({ t, rev: 0.6 });
    for (const n of notes) {
      osc(G, {
        t, f: hz(n), type: 'sawtooth', det: [-12, 0, 12], a: 0.18, hold: seconds, rel: 1.1, vol,
        lp: { f0: 1100, f1: 2200, ft: seconds }, vib: { rate: 4.8, depth: 4, delay: 0.3 },
      });
    }
  };

  /** Drum hits that crowd together and swell into whatever comes next. */
  const roll = (t: number, seconds: number, peak: number) => {
    const G = grp({ t, rev: 0.4 });
    for (let at = 0; at < seconds; at += 0.16 - 0.11 * (at / seconds)) {
      taiko(G, { t: t + at, f: 84, vol: 0.1 + (peak - 0.1) * (at / seconds), rel: 0.16 });
    }
  };

  const slam = (t: number, notes: number[], opts: { vol: number; hold: number; rel: number }) => {
    const G = grp({ t, rev: 0.5 });
    kick(G, { t, f0: 120, f1: 28, pd: 0.8, rel: 1.5, vol: 0.55, sat: 2.5, click: 0.2 });
    taiko(G, { t, f: 56, vol: 0.5, rel: 1.1 });
    brass(G, { t, notes: notes.map(hz), a: 0.05, hold: opts.hold, rel: opts.rel, vol: opts.vol, open: 5 });
  };

  const crash = (t: number, seconds: number) => {
    const G = grp({ t, rev: 0.65 });
    metal(G, { t, dur: seconds, f0: 9000, f1: 3000, vol: 0.05, base: 450 });
    nse(G, { t, a: 0.003, rel: seconds, vol: 0.14, type: 'highpass', f0: 6500 });
  };

  return {
    ...cinematicArena(tb),

    // Three rising blows, a drum roll, then the whole room opens up.
    start(t) {
      slam(t, [38, 45], { vol: 0.26, hold: 0.12, rel: 0.4 });
      slam(t + 0.7, [41, 48, 53], { vol: 0.3, hold: 0.12, rel: 0.4 });
      slam(t + 1.4, [43, 50, 55, 58], { vol: 0.33, hold: 0.12, rel: 0.4 });
      roll(t + 1.75, 1.05, 0.42);
      riser(grp({ t, rev: 0.4 }), { t: t + 1.6, dur: 1.2, vol: 0.18, f0: 300, f1: 7500, q: 1 });
      const h = t + 2.85;
      slam(h, [38, 45, 50, 53, 57, 62], { vol: 0.42, hold: 1.1, rel: 1.3 });
      choir(h, [62, 65, 69, 74], 1.4, 0.07);
      crash(h, 2.2);
    },

    // The cadence that ends it: B flat, C, and home to D major.
    finish(t) {
      roll(t, 0.9, 0.4);
      slam(t + 0.95, [34, 46, 50, 53, 58], { vol: 0.34, hold: 0.35, rel: 0.35 });
      slam(t + 1.65, [36, 48, 52, 55, 60], { vol: 0.36, hold: 0.35, rel: 0.35 });
      roll(t + 1.85, 0.5, 0.35);
      const h = t + 2.4;
      slam(h, [38, 50, 54, 57, 62, 66], { vol: 0.44, hold: 1.7, rel: 1.6 });
      choir(h, [66, 69, 74, 78], 1.9, 0.075);
      crash(h, 2.8);
      taiko(grp({ t: h + 0.9, rev: 0.5 }), { t: h + 0.9, f: 60, vol: 0.35, rel: 1.2 });
    },

    // A new leader: a short rise into a two note fanfare.
    lead(t) {
      riser(grp({ t, rev: 0.45 }), { t, dur: 0.45, vol: 0.2, f0: 700, f1: 8500, q: 1.1 });
      roll(t, 0.45, 0.35);
      slam(t + 0.48, [38, 45, 50, 57], { vol: 0.36, hold: 0.18, rel: 0.25 });
      const h = t + 0.86;
      slam(h, [45, 52, 57, 62, 69], { vol: 0.42, hold: 0.9, rel: 1.0 });
      choir(h, [69, 74, 76], 0.9, 0.06);
      crash(h, 1.7);
    },

    // One team passing another: a sweep across the room and a double blow.
    overtake(t) {
      const G = grp({ t, rev: 0.35, dly: 0.18, pan: -0.8, panTo: 0.8, panDur: 0.65 });
      metal(G, { t, dur: 0.65, f0: 2200, f1: 9500, vol: 0.07, base: 430, a: 0.22 });
      nse(G, { t, a: 0.26, rel: 0.38, vol: 0.2, color: 'p', type: 'bandpass', f0: 280, f1: 2600, ft: 0.6, q: 1.3 });
      taiko(grp({ t: t + 0.5, rev: 0.35 }), { t: t + 0.5, f: 84, vol: 0.34, rel: 0.3 });
      slam(t + 0.7, [38, 45, 50, 53], { vol: 0.28, hold: 0.14, rel: 0.45 });
    },
  };
}
