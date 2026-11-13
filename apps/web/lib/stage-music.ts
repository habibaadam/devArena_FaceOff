import {
  SCORE_LAYERS, SCORE_STEPS, SECONDS_PER_STEP, createScore, describeBar,
  type BarPlan, type Intensity, type ScoreInfo, type ScoreLayer, type ScoreNote, type SectionKind,
} from './stage-score';
import {
  SCORE_TRIM, brightness, layerGains, renderNote, type NoisePart, type OscPart,
} from './stage-score-voices';

const TICK_MS = 25;
const AHEAD_S = 0.14;
const HOLD_AFTER_FADE_MS = 1500;
/** Time constant of a layer fade; one bar is about five of these, so a fade completes inside its bar. */
const FADE_TAU = 0.4;

export interface MusicInfo extends ScoreInfo {
  level: Intensity;
  pinned: SectionKind | null;
}

export interface MusicDeps {
  ctx: AudioContext;
  /** The music bus (user music volume); the duck and master follow it. */
  out: AudioNode;
  noise: AudioBuffer;
  /** Read at every bar line. */
  level: () => Intensity;
}

export interface MusicEngine {
  start(): void;
  stop(fadeS: number): void;
  pin(kind: SectionKind | null): void;
  info(): MusicInfo | null;
  dispose(): void;
}

interface Run {
  timer: ReturnType<typeof setInterval>;
  bus: GainNode;
  layers: Record<ScoreLayer, GainNode>;
  step: number;
  next: number;
  plan: BarPlan | null;
  level: Intensity;
  prev: Intensity;
  /** Bars left in which layers that just faded out still play. */
  fade: number;
}

/**
 * Plays the generative score: a lookahead step sequencer into per-layer gains -> run bus -> `out`.
 * The score survives stop/start, so unmuting carries on with the song instead of restarting it.
 */
export function createMusic(deps: MusicDeps, seed: number): MusicEngine {
  const { ctx } = deps;
  const score = createScore(seed);
  let run: Run | null = null;
  let last: BarPlan | null = null;
  const cleanups = new Set<ReturnType<typeof setTimeout>>();

  /** Disconnects every node of a note once its last source has ended, so nothing stays wired. */
  function life(sources: AudioScheduledSourceNode[], nodes: AudioNode[]) {
    let left = sources.length;
    for (const s of sources) {
      s.onended = () => {
        left -= 1;
        if (left > 0) return;
        for (const n of nodes) {
          try { n.disconnect(); } catch { /* already gone */ }
        }
      };
    }
  }

  function osc(o: OscPart, t: number, dest: AudioNode) {
    const { dur } = o;
    const a = o.a;
    const dets = o.det ?? [0];
    const level = o.vol / dets.length;
    const nodes: AudioNode[] = [];
    const sources: OscillatorNode[] = [];
    const g = ctx.createGain();
    nodes.push(g);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + a);
    if (o.hold) g.gain.setValueAtTime(level, t + a + o.hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(dest);
    let head: AudioNode = g;
    if (o.lp) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = o.q ?? 0.7;
      f.frequency.setValueAtTime(o.lp, t);
      if (o.lp2) f.frequency.exponentialRampToValueAtTime(o.lp2, t + dur);
      f.connect(g);
      nodes.push(f);
      head = f;
    }
    for (const cents of dets) {
      const os = ctx.createOscillator();
      nodes.push(os);
      os.type = o.type;
      os.detune.value = cents;
      os.frequency.setValueAtTime(o.f, t);
      if (o.f2) os.frequency.exponentialRampToValueAtTime(o.f2, t + dur);
      os.connect(head);
      os.start(t);
      os.stop(t + dur + 0.05);
      sources.push(os);
    }
    life(sources, nodes);
  }

  function noise(o: NoisePart, t: number, dest: AudioNode) {
    const { dur } = o;
    const s = ctx.createBufferSource();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    s.buffer = deps.noise;
    s.loop = true;
    f.type = o.type;
    f.Q.value = o.q ?? 1;
    f.frequency.setValueAtTime(o.f0, t);
    if (o.f1) f.frequency.exponentialRampToValueAtTime(o.f1, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    if (o.peak) {
      g.gain.linearRampToValueAtTime(o.vol, t + o.peak);
      g.gain.linearRampToValueAtTime(0.0001, t + dur);
    } else {
      g.gain.linearRampToValueAtTime(o.vol, t + (o.a ?? 0.003));
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    }
    s.connect(f);
    f.connect(g);
    g.connect(dest);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
    life([s], [s, f, g]);
  }

  function playNote(n: ScoreNote, t: number, r: Run) {
    const dest = r.layers[n.layer];
    for (const part of renderNote(n, SECONDS_PER_STEP, brightness(r.level))) {
      if (part.kind === 'osc') osc(part, t + part.dt, dest);
      else noise(part, t + part.dt, dest);
    }
  }

  /** Schedules every 16th that starts before the lookahead horizon; resyncs when the timer was starved. */
  function pump(r: Run) {
    const now = ctx.currentTime;
    if (r.next < now - 0.05) r.next = now + 0.03;
    while (r.next < now + AHEAD_S) {
      const s = r.step;
      const t = r.next;
      if (s === 0 || !r.plan) {
        if (r.fade > 0) r.fade -= 1;
        const want = deps.level();
        if (want !== r.level) {
          r.prev = r.level;
          r.level = want;
          r.fade = 1;
          const gains = layerGains(want);
          for (const l of SCORE_LAYERS) r.layers[l].gain.setTargetAtTime(gains[l], t, FADE_TAU);
        }
        r.plan = score.nextBar(r.level);
        last = r.plan;
      }
      // A layer fading out keeps playing through its fade bar; a silent layer schedules nothing.
      const on = layerGains(r.level);
      const before = layerGains(r.prev);
      for (const n of r.plan.steps[s]) {
        if (on[n.layer] > 0 || (r.fade > 0 && before[n.layer] > 0)) playNote(n, t, r);
      }
      r.next += SECONDS_PER_STEP;
      r.step = (s + 1) % SCORE_STEPS;
    }
  }

  function disconnect(r: Run) {
    for (const n of [r.bus, ...Object.values(r.layers)]) {
      try { n.disconnect(); } catch { /* already gone */ }
    }
  }

  return {
    start() {
      if (run) return;
      const t = ctx.currentTime;
      const level = deps.level();
      const gains = layerGains(level);
      const bus = ctx.createGain();
      bus.gain.setValueAtTime(0.0001, t);
      bus.gain.linearRampToValueAtTime(SCORE_TRIM, t + 0.6);
      bus.connect(deps.out);
      const layers = {} as Record<ScoreLayer, GainNode>;
      for (const l of SCORE_LAYERS) {
        const g = ctx.createGain();
        g.gain.setValueAtTime(gains[l], t);
        g.connect(bus);
        layers[l] = g;
      }
      const timer = setInterval(() => pump(r), TICK_MS);
      const r: Run = { timer, bus, layers, step: 0, next: t + 0.08, plan: null, level, prev: level, fade: 0 };
      run = r;
      pump(r);
    },
    stop(fadeS) {
      if (!run) return;
      const r = run;
      run = null;
      clearInterval(r.timer);
      const t = ctx.currentTime;
      r.bus.gain.cancelScheduledValues(t);
      r.bus.gain.setValueAtTime(Math.max(r.bus.gain.value, 0.0001), t);
      r.bus.gain.linearRampToValueAtTime(0.0001, t + fadeS);
      // Notes already queued play out under the fade; the run's nodes are torn down after they have.
      const id = setTimeout(() => {
        cleanups.delete(id);
        disconnect(r);
      }, fadeS * 1000 + HOLD_AFTER_FADE_MS);
      cleanups.add(id);
    },
    pin(kind) {
      score.pin(kind);
    },
    info() {
      if (!last) return null;
      return { ...describeBar(last), level: run?.level ?? deps.level(), pinned: score.pinned };
    },
    dispose() {
      if (run) clearInterval(run.timer);
      run = null;
      for (const id of cleanups) clearTimeout(id);
      cleanups.clear();
    },
  };
}
