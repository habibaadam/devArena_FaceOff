import {
  EVENT_SOUNDS, MUSIC_BPM, MUSIC_BARS, STEPS_PER_BAR, duckLevel, layerLevels, planStep,
  type Layer, type NoteEvent, type SoundEvent, type SoundSettings,
} from './stage-sound-plan';
import { joinVolume, noteVoice, type VoiceShape } from './stage-sound-voices';

export interface StageAudio {
  enable(): Promise<boolean>;
  setSettings(s: SoundSettings): void;
  startMusic(): void;
  stopMusic(fadeS?: number): void;
  play(event: SoundEvent, opts?: { size?: 0 | 1 | 2 }): void;
  suspend(): void;
  resume(): void;
  dispose(): void;
  readonly running: boolean;
}

const LAYERS: Layer[] = ['drums', 'hat', 'bass', 'chords', 'lead'];
const TICK_MS = 25;
const AHEAD_S = 0.14;
const SECONDS_PER_STEP = 60 / MUSIC_BPM / 4;
const HOLD_AFTER_FADE_MS = 1500;

interface VoiceOpts extends Partial<VoiceShape> {
  t: number;
  f: number;
  f2?: number;
  dur: number;
  vol: number;
  dest?: AudioNode;
}
interface NoiseOpts {
  t: number;
  dur: number;
  vol: number;
  type: BiquadFilterType;
  f0: number;
  f1?: number;
  q?: number;
  a?: number;
  peak?: number;
  dest?: AudioNode;
}
interface Music {
  timer: ReturnType<typeof setInterval>;
  bus: GainNode;
  layers: Record<Layer, GainNode>;
  step: number;
  next: number;
  level: 1 | 2 | 3;
  prev: 1 | 2 | 3;
  fade: number;
}

export function createStageAudio(): StageAudio | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { AudioContext?: typeof AudioContext; webkitAudioContext?: typeof AudioContext };
  const Ctor = w.AudioContext ?? w.webkitAudioContext;
  if (!Ctor) return null;

  let ctx: AudioContext | null = null;
  let fx: GainNode;
  let musicBus: GainNode;
  let duck: GainNode;
  let master: GainNode;
  let noiseBuf: AudioBuffer;
  let settings: SoundSettings | null = null;
  let music: Music | null = null;
  let disposed = false;
  const cleanups = new Set<ReturnType<typeof setTimeout>>();

  const current = (): SoundSettings => settings as SoundSettings;

  function applyVolumes() {
    if (!ctx || !settings) return;
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setTargetAtTime(settings.muted ? 0 : settings.master ** 2, t, 0.02);
    musicBus.gain.setTargetAtTime(settings.music ** 2, t, 0.03);
    fx.gain.setTargetAtTime(settings.effects ** 2, t, 0.03);
  }

  /** Disconnects every node of a sound once its last source has ended, so nothing stays wired. */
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

  function voice(o: VoiceOpts) {
    const c = ctx as AudioContext;
    const { t, dur } = o;
    const a = o.a ?? 0.004;
    const dets = o.det ?? [0];
    const level = o.vol / dets.length;
    const nodes: AudioNode[] = [];
    const sources: OscillatorNode[] = [];

    const g = c.createGain();
    nodes.push(g);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(level, t + a);
    if (o.hold) g.gain.setValueAtTime(level, t + a + o.hold);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    g.connect(o.dest ?? fx);

    let head: AudioNode = g;
    if (o.lp) {
      const f = c.createBiquadFilter();
      f.type = 'lowpass';
      f.Q.value = o.q ?? 0.7;
      f.frequency.setValueAtTime(o.lp, t);
      if (o.lp2) f.frequency.exponentialRampToValueAtTime(o.lp2, t + dur);
      f.connect(g);
      nodes.push(f);
      head = f;
    }
    for (const cents of dets) {
      const os = c.createOscillator();
      nodes.push(os);
      os.type = o.type ?? 'sine';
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

  function noise(o: NoiseOpts) {
    const c = ctx as AudioContext;
    const { t, dur } = o;
    const s = c.createBufferSource();
    const f = c.createBiquadFilter();
    const g = c.createGain();
    s.buffer = noiseBuf;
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
    g.connect(o.dest ?? fx);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
    life([s], [s, f, g]);
  }

  /** Referee whistle: a 2.9 kHz sine amplitude-modulated by a fast LFO, plus a little breath noise. */
  function whistle(t: number, len: number, v: number) {
    const c = ctx as AudioContext;
    const car = c.createOscillator();
    const lfo = c.createOscillator();
    const lfoGain = c.createGain();
    const am = c.createGain();
    const env = c.createGain();
    car.frequency.value = 2900;
    lfo.frequency.value = 30;
    lfoGain.gain.value = 0.35;
    am.gain.value = 0.65;
    lfo.connect(lfoGain);
    lfoGain.connect(am.gain);
    car.connect(am);
    am.connect(env);
    env.connect(fx);
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(v, t + 0.02);
    env.gain.setValueAtTime(v, t + len - 0.04);
    env.gain.linearRampToValueAtTime(0.0001, t + len);
    car.start(t);
    lfo.start(t);
    car.stop(t + len + 0.05);
    lfo.stop(t + len + 0.05);
    life([car, lfo], [car, lfo, lfoGain, am, env]);
    noise({ t, dur: len, vol: v * 0.25, type: 'bandpass', f0: 3200, q: 2, peak: Math.min(0.05, len / 2) });
  }

  // Drum voices; `dest` is a layer gain when the sequencer plays them, the effects bus otherwise.
  const kick = (t: number, v: number, dest?: AudioNode) =>
    voice({ t, f: 125, f2: 45, dur: 0.16, a: 0.002, vol: v, dest });
  const snare = (t: number, v: number, dest?: AudioNode) => {
    noise({ t, dur: 0.13, vol: v, type: 'bandpass', f0: 1900, q: 0.8, dest });
    voice({ t, f: 200, f2: 130, dur: 0.09, a: 0.002, vol: v * 0.7, type: 'triangle', dest });
  };
  const clap = (t: number, v: number, dest?: AudioNode) => {
    noise({ t, dur: 0.1, vol: v, type: 'bandpass', f0: 1500, q: 0.9, dest });
    noise({ t: t + 0.014, dur: 0.12, vol: v * 0.7, type: 'bandpass', f0: 1300, q: 0.9, dest });
  };
  const hat = (t: number, v: number, dest?: AudioNode) =>
    noise({ t, dur: 0.045, vol: v, type: 'highpass', f0: 7000, q: 0.5, dest });

  // Pack A "Stadium" effects.
  const horn = (t: number, f: number, dur: number, v: number, hold = 0) =>
    voice({ t, f, dur, a: 0.03, hold, vol: v, type: 'sawtooth', det: [-9, 0, 9], lp: 600, lp2: 1700, q: 0.6 });
  const stadiumKick = (t: number, v: number) => voice({ t, f: 130, f2: 45, dur: 0.14, a: 0.002, vol: v });

  const SOUNDS: Record<SoundEvent, (t: number, size: number) => void> = {
    join: (t) => stadiumKick(t, joinVolume(current().tick)),
    score: (t, size) => {
      const notes = [[262], [330, 392], [392, 523, 659]][size] ?? [262];
      notes.forEach((f, i) => horn(t + i * 0.12, f, size === 2 ? 0.34 : 0.22, 0.3));
    },
    overtake: (t) => {
      noise({ t, dur: 0.6, vol: 0.55, type: 'lowpass', f0: 150, f1: 800, q: 0.8, peak: 0.28 });
      voice({ t, f: 60, f2: 130, dur: 0.6, a: 0.12, vol: 0.35 });
    },
    lead: (t) => {
      const chords: [number, number[], number, number][] = [
        [0, [262, 330, 392], 0.3, 0],
        [0.32, [262, 330, 392], 0.3, 0],
        [0.64, [523, 659, 784], 1.4, 0.5],
      ];
      for (const [at, freqs, dur, hold] of chords) for (const f of freqs) horn(t + at, f, dur, 0.2, hold);
      noise({ t, dur: 2.1, vol: 0.4, type: 'bandpass', f0: 500, f1: 1300, q: 0.6, peak: 0.95 });
      noise({ t: t + 0.3, dur: 1.7, vol: 0.09, type: 'highpass', f0: 2500, q: 0.5, peak: 0.8 });
      stadiumKick(t, 0.5);
      stadiumKick(t + 0.32, 0.5);
      stadiumKick(t + 0.64, 0.6);
    },
    sting: (t) => {
      horn(t, 392, 0.22, 0.3);
      for (const f of [523, 659]) horn(t + 0.24, f, 0.76, 0.26, 0.2);
      noise({ t: t + 0.24, dur: 0.6, vol: 0.12, type: 'highpass', f0: 4000 });
      stadiumKick(t + 0.24, 0.5);
    },
    scene: (t) => {
      clap(t, 0.22);
      stadiumKick(t, 0.35);
    },
    start: (t) => {
      for (const d of [0, 0.5, 1]) {
        voice({ t: t + d, f: 440, dur: 0.2, a: 0.01, hold: 0.08, vol: 0.32, type: 'triangle', lp: 1500 });
      }
      voice({ t: t + 1.5, f: 880, dur: 0.6, a: 0.01, hold: 0.4, vol: 0.34, type: 'triangle', det: [-5, 5], lp: 2200 });
    },
    finish: (t) => {
      whistle(t, 0.22, 0.3);
      whistle(t + 0.32, 0.22, 0.3);
      whistle(t + 0.7, 0.8, 0.32);
    },
    clock: (t) => {
      for (let i = 0; i < 3; i++) {
        voice({ t: t + i, f: 880, f2: 700, dur: 0.07, a: 0.002, vol: 0.28 });
        voice({ t: t + i + 0.5, f: 620, f2: 480, dur: 0.08, a: 0.002, vol: 0.22 });
      }
    },
  };

  function duckFor(t: number, len: number, base: number) {
    const g = duck.gain;
    g.cancelScheduledValues(t);
    g.setValueAtTime(g.value, t);
    g.setTargetAtTime(duckLevel(base, current().ducking), t, 0.03);
    g.setTargetAtTime(1, t + len, 0.25);
  }

  function playNote(n: NoteEvent, t: number, m: Music) {
    const dest = m.layers[n.layer];
    if (n.kind === 'kick') kick(t, n.vol, dest);
    else if (n.kind === 'snare') snare(t, n.vol, dest);
    else if (n.kind === 'clap') clap(t, n.vol, dest);
    else if (n.kind === 'hat') hat(t, n.vol, dest);
    else {
      const shape = noteVoice(n, SECONDS_PER_STEP);
      if (shape) voice({ ...shape, t, dest });
    }
  }

  /** Schedules every 16th that starts before the lookahead horizon; resyncs when the timer was starved. */
  function pump(m: Music) {
    const c = ctx as AudioContext;
    const now = c.currentTime;
    if (m.next < now - 0.05) m.next = now + 0.03;
    while (m.next < now + AHEAD_S) {
      const s = m.step % STEPS_PER_BAR;
      const bar = Math.floor(m.step / STEPS_PER_BAR) % MUSIC_BARS;
      const t = m.next;
      if (s === 0) {
        if (m.fade > 0) m.fade -= 1;
        const want = current().intensity;
        if (want !== m.level) {
          m.prev = m.level;
          m.level = want;
          m.fade = 1;
          const levels = layerLevels(want);
          for (const l of LAYERS) m.layers[l].gain.setTargetAtTime(levels[l], t, 0.07);
        }
      }
      // A layer that just faded out keeps sounding through its fade bar.
      const now1 = layerLevels(m.level);
      const before = layerLevels(m.prev);
      for (const n of planStep(bar, s)) {
        if (now1[n.layer] > 0 || (m.fade > 0 && before[n.layer] > 0)) playNote(n, t, m);
      }
      m.next += SECONDS_PER_STEP;
      m.step = (m.step + 1) % (STEPS_PER_BAR * MUSIC_BARS);
    }
  }

  function disconnectMusic(m: Music) {
    for (const n of [m.bus, ...Object.values(m.layers)]) {
      try { n.disconnect(); } catch { /* already gone */ }
    }
  }

  function stopMusic(fadeS = 0.4) {
    if (!ctx || !music) return;
    const m = music;
    music = null;
    clearInterval(m.timer);
    const t = ctx.currentTime;
    m.bus.gain.cancelScheduledValues(t);
    m.bus.gain.setValueAtTime(Math.max(m.bus.gain.value, 0.0001), t);
    m.bus.gain.linearRampToValueAtTime(0.0001, t + fadeS);
    // Notes already queued play out under the fade; the bus is torn down after they have.
    const id = setTimeout(() => {
      cleanups.delete(id);
      disconnectMusic(m);
    }, fadeS * 1000 + HOLD_AFTER_FADE_MS);
    cleanups.add(id);
  }

  function startMusic() {
    if (!ctx || music || disposed || !settings) return;
    const t = ctx.currentTime;
    const level = settings.intensity;
    const levels = layerLevels(level);
    const bus = ctx.createGain();
    bus.gain.setValueAtTime(0.0001, t);
    bus.gain.linearRampToValueAtTime(1, t + 0.6);
    bus.connect(musicBus);
    const layers = {} as Record<Layer, GainNode>;
    for (const l of LAYERS) {
      const g = ctx.createGain();
      g.gain.setValueAtTime(levels[l], t);
      g.connect(bus);
      layers[l] = g;
    }
    const timer = setInterval(() => pump(m), TICK_MS);
    const m: Music = { timer, bus, layers, step: 0, next: t + 0.08, level, prev: level, fade: 0 };
    music = m;
    pump(m);
  }

  return {
    async enable() {
      if (disposed) return false;
      try {
        if (!ctx) {
          const c = new Ctor();
          ctx = c;
          master = c.createGain();
          const comp = c.createDynamicsCompressor();
          comp.threshold.value = -16;
          comp.knee.value = 18;
          comp.ratio.value = 10;
          comp.attack.value = 0.003;
          comp.release.value = 0.25;
          master.connect(comp);
          comp.connect(c.destination);
          fx = c.createGain();
          fx.connect(master);
          duck = c.createGain();
          duck.connect(master);
          musicBus = c.createGain();
          musicBus.connect(duck);
          const len = c.sampleRate * 2;
          noiseBuf = c.createBuffer(1, len, c.sampleRate);
          const data = noiseBuf.getChannelData(0);
          for (let i = 0; i < len; i++) data[i] = Math.random() * 2 - 1;
          applyVolumes();
        }
        await ctx.resume();
        return ctx.state === 'running';
      } catch {
        // A half-built graph must not survive: close it so the next click builds from scratch.
        const broken = ctx;
        ctx = null;
        broken?.close().catch(() => undefined);
        return false;
      }
    },
    setSettings(s) {
      settings = s;
      applyVolumes();
    },
    startMusic,
    stopMusic,
    play(event, opts) {
      if (!ctx || ctx.state !== 'running' || !settings) return;
      const t = ctx.currentTime + 0.03;
      const meta = EVENT_SOUNDS[event];
      duckFor(t, meta.len, meta.duck);
      SOUNDS[event](t, opts?.size ?? 1);
    },
    suspend() {
      ctx?.suspend().catch(() => undefined);
    },
    resume() {
      ctx?.resume().catch(() => undefined);
    },
    dispose() {
      disposed = true;
      if (music) clearInterval(music.timer);
      music = null;
      for (const id of cleanups) clearTimeout(id);
      cleanups.clear();
      const c = ctx;
      ctx = null;
      c?.close().catch(() => undefined);
    },
    get running() {
      return ctx?.state === 'running';
    },
  };
}
