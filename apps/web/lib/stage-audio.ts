import { cinematicArena } from './stage-audio-events';
import {
  buildNoise, buildReverbImpulse, createToolbox, type ReverbPreset, type Toolbox,
} from './stage-audio-toolbox';
import {
  MUSIC_BPM, MUSIC_BARS, STEPS_PER_BAR, duckLevel, eventDuck, layerLevels, planStep,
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
const REVERB: ReverbPreset = { sec: 3.2, decay: 3.2, d0: 0.55, d1: 0.07, pre: 0.025, ret: 0.9 };
const DELAY = { time: 0.27, feedback: 0.38, high: 350, low: 3800, out: 0.55 };

interface VoiceOpts extends Partial<VoiceShape> {
  t: number;
  f: number;
  f2?: number;
  dur: number;
  vol: number;
  dest: AudioNode;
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
  dest: AudioNode;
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
  let fxOut: GainNode;
  let musicBus: GainNode;
  let duck: GainNode;
  let master: GainNode;
  let noiseBuf: AudioBuffer;
  let events: Record<SoundEvent, (t: number, o: { size: 0 | 1 | 2; lvl: number }) => void>;
  let tb: Toolbox;
  const dip = { until: 0, level: 1 };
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
    fxOut.gain.setTargetAtTime(settings.effects ** 2, t, 0.03);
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
    g.connect(o.dest);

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
    g.connect(o.dest);
    s.start(t, Math.random());
    s.stop(t + dur + 0.05);
    life([s], [s, f, g]);
  }

  // Sequencer drum voices; `dest` is the layer gain they play into.
  const kick = (t: number, v: number, dest: AudioNode) =>
    voice({ t, f: 125, f2: 45, dur: 0.16, a: 0.002, vol: v, dest });
  const snare = (t: number, v: number, dest: AudioNode) => {
    noise({ t, dur: 0.13, vol: v, type: 'bandpass', f0: 1900, q: 0.8, dest });
    voice({ t, f: 200, f2: 130, dur: 0.09, a: 0.002, vol: v * 0.7, type: 'triangle', dest });
  };
  const clap = (t: number, v: number, dest: AudioNode) => {
    noise({ t, dur: 0.1, vol: v, type: 'bandpass', f0: 1500, q: 0.9, dest });
    noise({ t: t + 0.014, dur: 0.12, vol: v * 0.7, type: 'bandpass', f0: 1300, q: 0.9, dest });
  };
  const hat = (t: number, v: number, dest: AudioNode) =>
    noise({ t, dur: 0.045, vol: v, type: 'highpass', f0: 7000, q: 0.5, dest });

  /** Overlapping events keep the deeper dip and the later recovery, so a tick never lifts the music mid-event. */
  function duckFor(t: number, len: number, base: number) {
    const c = ctx as AudioContext;
    const now = c.currentTime;
    let level = duckLevel(base, current().ducking);
    let until = t + len;
    let from = t;
    if (t < dip.until) {
      level = Math.min(level, dip.level);
      until = Math.max(until, dip.until);
      from = now;
    }
    const g = duck.gain;
    g.cancelScheduledValues(now);
    g.setValueAtTime(g.value, now);
    g.setTargetAtTime(level, from, 0.04);
    g.setTargetAtTime(1, until, 0.3);
    dip.until = until;
    dip.level = level;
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
          const limiter = c.createDynamicsCompressor();
          limiter.threshold.value = -6;
          limiter.knee.value = 0;
          limiter.ratio.value = 20;
          limiter.attack.value = 0.002;
          limiter.release.value = 0.12;
          master.connect(limiter);
          limiter.connect(c.destination);

          // Effects: sounds -> fxIn -> glue compressor -> fxOut (effects volume) -> master.
          const glue = c.createDynamicsCompressor();
          glue.threshold.value = -20;
          glue.knee.value = 10;
          glue.ratio.value = 3;
          glue.attack.value = 0.008;
          glue.release.value = 0.2;
          const fxIn = c.createGain();
          fxOut = c.createGain();
          fxIn.connect(glue);
          glue.connect(fxOut);
          fxOut.connect(master);

          // Reverb send: one convolver, built once from the preset.
          const revIn = c.createGain();
          const convolver = c.createConvolver();
          convolver.buffer = buildReverbImpulse(c, REVERB);
          const revHp = c.createBiquadFilter();
          revHp.type = 'highpass';
          revHp.frequency.value = 160;
          const revOut = c.createGain();
          revOut.gain.value = REVERB.ret;
          revIn.connect(convolver);
          convolver.connect(revHp);
          revHp.connect(revOut);
          revOut.connect(fxIn);

          // Ping-pong delay send: the left tap feeds the right, the right feeds back through a lowpass.
          const dlyIn = c.createGain();
          const dl = c.createDelay(1);
          const dr = c.createDelay(1);
          dl.delayTime.value = DELAY.time;
          dr.delayTime.value = DELAY.time;
          const fbA = c.createGain();
          const fbB = c.createGain();
          fbA.gain.value = DELAY.feedback;
          fbB.gain.value = DELAY.feedback;
          const dlyOut = c.createGain();
          dlyOut.gain.value = DELAY.out;
          const dhp = c.createBiquadFilter();
          dhp.type = 'highpass';
          dhp.frequency.value = DELAY.high;
          const dlp = c.createBiquadFilter();
          dlp.type = 'lowpass';
          dlp.frequency.value = DELAY.low;
          const panL = c.createStereoPanner();
          panL.pan.value = -0.85;
          const panR = c.createStereoPanner();
          panR.pan.value = 0.85;
          dlyIn.connect(dhp);
          dhp.connect(dl);
          dl.connect(panL);
          panL.connect(dlyOut);
          dl.connect(fbA);
          fbA.connect(dr);
          dr.connect(panR);
          panR.connect(dlyOut);
          dr.connect(dlp);
          dlp.connect(fbB);
          fbB.connect(dl);
          dlyOut.connect(fxIn);

          // Music: musicBus -> duck -> master.
          duck = c.createGain();
          duck.connect(master);
          musicBus = c.createGain();
          musicBus.connect(duck);

          // One-time buffers; the noise is shared by the toolbox and the sequencer.
          noiseBuf = buildNoise(c, false);
          tb = createToolbox(c, { fxIn, revIn, dlyIn }, { white: noiseBuf, pink: buildNoise(c, true) });
          events = cinematicArena(tb);
          dip.until = 0;
          dip.level = 1;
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
      const size = opts?.size ?? 1;
      const meta = eventDuck(event, size);
      duckFor(t, meta.len, meta.duck);
      tb.collect(() => events[event](t, { size, lvl: joinVolume(current().tick) }));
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
