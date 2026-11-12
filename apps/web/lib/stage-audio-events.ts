import type { SoundEvent } from './stage-sound-plan';
import type { Toolbox } from './stage-audio-toolbox';

export interface EventOpts {
  size: 0 | 1 | 2;
  /** Presence tick level, used by `join`. */
  lvl: number;
}

const mf = (n: number) => 440 * Math.pow(2, (n - 69) / 12);

/** "Cinematic Arena": D major, long dark hall. Every event is scheduled at `t`, an AudioContext time. */
export function cinematicArena(tb: Toolbox): Record<SoundEvent, (t: number, o: EventOpts) => void> {
  const { grp, osc, nse, kick, taiko, riser, brass, metal, whistle } = tb;
  return {
    join(t, o) {
      const G = grp({ t, vol: o.lvl, rev: 0.12 });
      osc(G, { t, f: 210, f2: 105, glide: 0.04, a: 0.0015, rel: 0.1, vol: 0.42 });
      nse(G, { t, a: 0.0008, rel: 0.018, vol: 0.1, color: 'p', type: 'bandpass', f0: 2200, q: 1.2 });
    },
    score(t, o) {
      const s = o.size;
      const G = grp({ t, rev: 0.22 + s * 0.08 });
      const S = grp({ t, rev: 0.3, dly: 0.12, pan: -0.4, panTo: 0.4, panDur: 0.5 });
      if (s === 0) {
        taiko(G, { t, f: 110, vol: 0.32, rel: 0.35 });
        metal(S, { t, dur: 0.3, f0: 5000, f1: 9000, vol: 0.025, base: 520 });
        return;
      }
      if (s === 1) {
        taiko(G, { t, f: 98, vol: 0.42, rel: 0.5 });
        brass(G, { t: t + 0.01, notes: [mf(50), mf(57)], a: 0.025, hold: 0.07, rel: 0.3, vol: 0.2, open: 5 });
        metal(S, { t, dur: 0.45, f0: 4000, f1: 9500, vol: 0.035, base: 480 });
        return;
      }
      riser(S, { t, dur: 0.26, vol: 0.13, f0: 900, f1: 8000, q: 1.1 });
      const h = t + 0.26;
      kick(G, { t: h, f0: 95, f1: 34, pd: 0.35, rel: 0.75, vol: 0.45, sat: 2 });
      taiko(G, { t: h, f: 82, vol: 0.48, rel: 0.7 });
      brass(G, { t: h, notes: [mf(50), mf(54), mf(57), mf(62)], a: 0.04, hold: 0.22, rel: 0.5, vol: 0.3, open: 5 });
      metal(S, { t: h, dur: 0.7, f0: 9000, f1: 4000, vol: 0.04, base: 460 });
    },
    overtake(t) {
      const G = grp({ t, rev: 0.35, dly: 0.18, pan: -0.75, panTo: 0.75, panDur: 0.7 });
      const C = grp({ t, rev: 0.3 });
      metal(G, { t, dur: 0.75, f0: 2200, f1: 9500, vol: 0.07, base: 430, a: 0.25 });
      nse(G, { t, a: 0.28, rel: 0.42, vol: 0.2, color: 'p', type: 'bandpass', f0: 280, f1: 2600, ft: 0.7, q: 1.3 });
      taiko(C, { t: t + 0.6, f: 73, vol: 0.32, rel: 0.45 });
    },
    lead(t) {
      const h = t + 0.4;
      const G = grp({ t, rev: 0.35 });
      const R = grp({ t, rev: 0.45, pan: -0.35, panTo: 0.35, panDur: 0.4 });
      const H = grp({ t: h, rev: 0.5, dly: 0.06 });
      taiko(G, { t, f: 65, vol: 0.5, rel: 0.8 });
      nse(G, { t, a: 0.002, rel: 0.3, vol: 0.28, color: 'p', type: 'lowpass', f0: 3200, f1: 300, ft: 0.25 });
      riser(R, { t: t + 0.03, dur: 0.37, vol: 0.2, f0: 700, f1: 8000, q: 1.1 });
      metal(R, { t: t + 0.03, dur: 0.37, f0: 3000, f1: 9000, vol: 0.05, base: 410, swell: true });
      kick(H, { t: h, f0: 120, f1: 27, pd: 0.9, rel: 1.6, vol: 0.55, sat: 2.5, click: 0.2 });
      taiko(H, { t: h, f: 55, vol: 0.45, rel: 1.1 });
      nse(H, { t: h, a: 0.002, rel: 0.6, vol: 0.26, type: 'lowpass', f0: 7000, f1: 400, ft: 0.5 });
      taiko(H, { t: h + 0.56, f: 62, vol: 0.28, rel: 0.8 });
      brass(H, { t: h, notes: [mf(38), mf(45), mf(50), mf(54), mf(57)], a: 0.14, hold: 0.95, rel: 0.9, vol: 0.4, open: 5 });
    },
    sting(t) {
      const h = t + 0.16;
      const G = grp({ t, rev: 0.45, dly: 0.1 });
      const S = grp({ t, rev: 0.5, pan: 0.6, panTo: -0.6, panDur: 1.1 });
      brass(G, { t, notes: [mf(62), mf(66), mf(69)], a: 0.012, hold: 0.04, rel: 0.1, vol: 0.22, open: 6 });
      brass(G, { t: h, notes: [mf(62), mf(66), mf(69), mf(74)], a: 0.02, hold: 0.32, rel: 0.6, vol: 0.3, open: 6 });
      taiko(G, { t: h, f: 98, vol: 0.28, rel: 0.45 });
      metal(S, { t: h, dur: 1.0, f0: 9500, f1: 3500, vol: 0.045, base: 520 });
      nse(S, { t: h, a: 0.003, rel: 0.95, vol: 0.09, type: 'highpass', f0: 7000 });
    },
    scene(t) {
      const G = grp({ t, rev: 0.2, pan: -0.6, panTo: 0.6, panDur: 0.22 });
      nse(G, { t, a: 0.12, rel: 0.11, vol: 0.12, color: 'p', type: 'bandpass', f0: 500, f1: 3500, ft: 0.22, q: 1.5 });
      osc(G, { t: t + 0.17, f: 130, f2: 62, glide: 0.05, a: 0.002, rel: 0.09, vol: 0.16 });
    },
    start(t) {
      const h = t + 1.5;
      const G = grp({ t, rev: 0.35 });
      const R = grp({ t, rev: 0.35 });
      const H = grp({ t: h, rev: 0.45 });
      for (const d of [0, 0.5, 1]) {
        taiko(G, { t: t + d, f: 73, vol: 0.36, rel: 0.4 });
        nse(G, { t: t + d, a: 0.001, rel: 0.03, vol: 0.06, type: 'bandpass', f0: 4200, q: 3 });
      }
      riser(R, { t: t + 0.25, dur: 1.25, vol: 0.15, f0: 300, f1: 6500, q: 1 });
      metal(R, { t: t + 0.6, dur: 0.9, f0: 2500, f1: 8000, vol: 0.035, base: 400, swell: true });
      kick(H, { t: h, f0: 110, f1: 30, pd: 0.6, rel: 1.0, vol: 0.5, sat: 2, click: 0.2 });
      nse(H, { t: h, a: 0.002, rel: 0.45, vol: 0.22, type: 'lowpass', f0: 6000, f1: 500, ft: 0.4 });
      brass(H, { t: h, notes: [mf(50), mf(57), mf(62), mf(66)], a: 0.035, hold: 0.3, rel: 0.55, vol: 0.32, open: 5 });
    },
    finish(t) {
      const h = t + 0.62;
      const W = grp({ t, rev: 0.4, pan: 0.1 });
      const G = grp({ t, rev: 0.4 });
      whistle(W, { t, len: 0.2, vol: 0.2 });
      whistle(W, { t: t + 0.3, len: 0.2, vol: 0.2 });
      whistle(W, { t: h, len: 0.95, vol: 0.22 });
      taiko(G, { t: h, f: 65, vol: 0.34, rel: 0.9 });
      brass(G, { t: h, notes: [mf(38), mf(45), mf(50)], a: 0.25, hold: 0.45, rel: 0.7, vol: 0.22, open: 3.5 });
    },
    clock(t) {
      const G = grp({ t, rev: 0.3 });
      const K = grp({ t, rev: 0.25, dly: 0.15 });
      for (let i = 0; i < 3; i++) {
        const p = t + i;
        kick(G, { t: p, f0: 75, f1: 42, pd: 0.08, rel: 0.38, vol: 0.4, sat: 1.5 });
        kick(G, { t: p + 0.22, f0: 66, f1: 40, pd: 0.08, rel: 0.3, vol: 0.26 });
        nse(K, { t: p, a: 0.0008, rel: 0.03, vol: 0.09, type: 'bandpass', f0: 4200, q: 4 });
        nse(K, { t: p + 0.5, a: 0.0008, rel: 0.03, vol: 0.07, type: 'bandpass', f0: 3400, q: 4 });
      }
    },
  };
}
