import { cinematicArena } from './stage-audio-events';
import { FINALE_CUE_SECONDS, finaleCues } from './stage-audio-finale';
import {
  buildNoise, buildReverbImpulse, createToolbox, type ReverbPreset, type Toolbox,
} from './stage-audio-toolbox';
import { createMusic, type MusicEngine, type MusicInfo } from './stage-music';
import { createLoadMusic } from './stage-music-load';
import { createFinaleMusic } from './stage-music-finale';
import type { Intensity, SectionKind } from './stage-score';
import type { StageTheme } from './stage-theme';
import {
  duckLevel, eventDuck, tickLevel, type SoundEvent, type SoundSettings,
} from './stage-sound-plan';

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
  /** How busy the music is (0 calm bed .. 3 peak); applied at the next bar line. */
  setIntensity(level: Intensity): void;
  /** Audition aid: keeps the score on one section kind from the next bar (null releases it). */
  forceSection(kind: SectionKind | null): void;
  /** Which score plays. A change while music is playing fades the old one out and starts the new one. */
  setTheme(theme: StageTheme): void;
  /** What the score is playing, or null before the first bar. */
  readonly musicInfo: MusicInfo | null;
}

const REVERB: ReverbPreset = { sec: 3.2, decay: 3.2, d0: 0.55, d1: 0.07, pre: 0.025, ret: 0.9 };
const DELAY = { time: 0.27, feedback: 0.38, high: 350, low: 3800, out: 0.55 };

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
  type Cues = Record<SoundEvent, (t: number, o: { size: 0 | 1 | 2; lvl: number }) => void>;
  let events: Cues;
  let finaleEvents: Cues;
  let tb: Toolbox;
  const dip = { until: 0, level: 1 };
  let settings: SoundSettings | null = null;
  let music: MusicEngine | null = null;
  let theme: StageTheme = 'arena';
  let musicDeps: Parameters<typeof createMusic>[0] | null = null;
  let musicSeed = 0;
  let playing = false;
  /** Engines fading out after a theme change. They end themselves; this is so dispose() still reaches them. */
  const retired: MusicEngine[] = [];
  /** The live intensity; until the page sets one, the stored preference stands in. */
  let intensity: Intensity | null = null;
  let disposed = false;

  const current = (): SoundSettings => settings as SoundSettings;

  function applyVolumes() {
    if (!ctx || !settings) return;
    const t = ctx.currentTime;
    master.gain.cancelScheduledValues(t);
    master.gain.setTargetAtTime(settings.muted ? 0 : settings.master ** 2, t, 0.02);
    musicBus.gain.setTargetAtTime(settings.music ** 2, t, 0.03);
    fxOut.gain.setTargetAtTime(settings.effects ** 2, t, 0.03);
  }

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

  const level = (): Intensity => intensity ?? current().intensity;

  function buildMusic(): MusicEngine | null {
    if (!musicDeps) return null;
    if (theme === 'finale') return createFinaleMusic(musicDeps);
    return theme === 'load' ? createLoadMusic(musicDeps) : createMusic(musicDeps, musicSeed);
  }

  function stopMusic(fadeS = 0.4) {
    if (!ctx) return;
    playing = false;
    music?.stop(fadeS);
  }

  function startMusic() {
    if (!ctx || disposed || !settings) return;
    playing = true;
    music?.start();
  }

  function setTheme(next: StageTheme) {
    if (next === theme) return;
    theme = next;
    // Before the first click there is no graph; enable() builds the right engine.
    if (!ctx || !musicDeps) return;
    const old = music;
    music = buildMusic();
    if (old) {
      old.stop(0.8);
      retired.push(old);
    }
    if (playing) music?.start();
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
          // A fresh song per page load; the score itself is deterministic per seed.
          musicSeed = (Date.now() ^ Math.floor(Math.random() * 2 ** 31)) >>> 0;
          musicDeps = { ctx: c, out: musicBus, noise: noiseBuf, level };
          music = buildMusic();
          events = cinematicArena(tb);
          finaleEvents = finaleCues(tb);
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
        music?.dispose();
        music = null;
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
      const finale = theme === 'finale';
      duckFor(t, (finale ? FINALE_CUE_SECONDS[event] : undefined) ?? meta.len, meta.duck);
      const cues = finale ? finaleEvents : events;
      tb.collect(() => cues[event](t, { size, lvl: tickLevel(current().tick) }));
    },
    suspend() {
      ctx?.suspend().catch(() => undefined);
    },
    resume() {
      ctx?.resume().catch(() => undefined);
    },
    setIntensity(next) {
      intensity = next;
    },
    forceSection(kind) {
      music?.pin(kind);
    },
    setTheme,
    get musicInfo() {
      return music?.info() ?? null;
    },
    dispose() {
      disposed = true;
      music?.dispose();
      music = null;
      retired.splice(0).forEach((engine) => engine.dispose());
      const c = ctx;
      ctx = null;
      c?.close().catch(() => undefined);
    },
    get running() {
      return ctx?.state === 'running';
    },
  };
}
