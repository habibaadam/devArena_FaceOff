import { createLoadMusic } from './stage-music-load';
import type { MusicDeps } from './stage-music';

/** A recording stand-in for an AudioContext: enough to run the engine and look at what it asked for. */
function fakeAudio() {
  const bad: string[] = [];
  const lifetimes: number[] = [];
  const check = (where: string, ...values: unknown[]) => {
    for (const v of values) if (typeof v === 'number' && !Number.isFinite(v)) bad.push(`${where}: ${v}`);
  };
  const param = (name: string) => ({
    value: 0,
    setValueAtTime: (v: number, t: number) => check(`${name}.setValueAtTime`, v, t),
    linearRampToValueAtTime: (v: number, t: number) => check(`${name}.linear`, v, t),
    exponentialRampToValueAtTime: (v: number, t: number) => {
      check(`${name}.exp`, v, t);
      if (v <= 0) bad.push(`${name}.exp: target ${v} is not allowed`);
    },
    setTargetAtTime: (v: number, t: number, k: number) => check(`${name}.target`, v, t, k),
    cancelScheduledValues: (t: number) => check(`${name}.cancel`, t),
  });
  const node = (extra: object = {}) => ({ connect: jest.fn(), disconnect: jest.fn(), ...extra });
  const source = () => {
    let began = 0;
    return node({
      frequency: param('frequency'),
      type: '',
      buffer: null,
      start: (t: number) => {
        check('start', t);
        began = t;
      },
      stop: (t: number) => {
        check('stop', t);
        lifetimes.push(t - began);
      },
    });
  };
  const ctx = {
    currentTime: 0,
    sampleRate: 8000,
    createGain: () => node({ gain: param('gain') }),
    createDynamicsCompressor: () =>
      node({ threshold: param('t'), ratio: param('r'), attack: param('a'), release: param('l'), knee: param('k') }),
    createBuffer: (_c: number, length: number) => ({ getChannelData: () => new Float32Array(length) }),
    createConvolver: () => node({ buffer: null }),
    createStereoPanner: () => node({ pan: param('pan') }),
    createOscillator: source,
    createBufferSource: source,
    createBiquadFilter: () => node({ frequency: param('filter'), Q: param('Q'), type: '' }),
  };
  const out = node();
  const noise = { duration: 1 };
  return { ctx, out, noise, bad, lifetimes };
}

function setup(level: 0 | 1 | 2 | 3 = 3) {
  const audio = fakeAudio();
  const deps = { ctx: audio.ctx, out: audio.out, noise: audio.noise, level: () => level } as unknown as MusicDeps;
  return { audio, engine: createLoadMusic(deps) };
}

/** Moves the fake clock and the timers forward together, a second at a time. */
function run(audio: ReturnType<typeof fakeAudio>, seconds: number) {
  for (let s = 0; s < seconds; s++) {
    audio.ctx.currentTime += 1;
    jest.advanceTimersByTime(1000);
  }
}

describe('createLoadMusic', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it('schedules sound as soon as it starts, and keeps scheduling', () => {
    const { audio, engine } = setup();
    engine.start();
    const first = audio.lifetimes.length;
    expect(first).toBeGreaterThan(0);
    run(audio, 10);
    expect(audio.lifetimes.length).toBeGreaterThan(first);
    engine.dispose();
  });

  it('sends nothing invalid to the audio graph over 64 bars at every level', () => {
    for (const level of [0, 1, 2, 3] as const) {
      const { audio, engine } = setup(level);
      engine.start();
      run(audio, 140);
      expect(audio.bad).toEqual([]);
      engine.dispose();
    }
  });

  it('never lets a single sound last a second', () => {
    const { audio, engine } = setup(3);
    engine.start();
    run(audio, 60);
    expect(Math.max(...audio.lifetimes)).toBeLessThan(1);
    engine.dispose();
  });

  it('plays more at a higher level', () => {
    const quiet = setup(0);
    quiet.engine.start();
    run(quiet.audio, 8);
    const busy = setup(3);
    busy.engine.start();
    run(busy.audio, 8);
    expect(busy.audio.lifetimes.length).toBeGreaterThan(quiet.audio.lifetimes.length);
    quiet.engine.dispose();
    busy.engine.dispose();
  });

  it('leaves no timer running once stopped and faded', () => {
    const { audio, engine } = setup();
    engine.start();
    run(audio, 3);
    engine.stop(0.5);
    run(audio, 2);
    expect(jest.getTimerCount()).toBe(0);
    const scheduled = audio.lifetimes.length;
    run(audio, 5);
    expect(audio.lifetimes.length).toBe(scheduled);
  });

  it('starting again during a fade carries on instead of doubling up', () => {
    const { audio, engine } = setup();
    engine.start();
    run(audio, 2);
    engine.stop(2);
    engine.start();
    run(audio, 6);
    // One scheduler: exactly one interval timer is alive.
    expect(jest.getTimerCount()).toBe(1);
    engine.dispose();
    expect(jest.getTimerCount()).toBe(0);
  });

  it('can be started again after it has fully stopped', () => {
    const { audio, engine } = setup();
    engine.start();
    run(audio, 2);
    engine.stop(0.2);
    run(audio, 2);
    const before = audio.lifetimes.length;
    engine.start();
    run(audio, 3);
    expect(audio.lifetimes.length).toBeGreaterThan(before);
    engine.dispose();
  });
});
