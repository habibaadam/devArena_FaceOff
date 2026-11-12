export interface ReverbPreset {
  sec: number;
  decay: number;
  d0: number;
  d1: number;
  pre: number;
  ret: number;
}

export interface Buses {
  fxIn: AudioNode;
  revIn: AudioNode;
  dlyIn: AudioNode;
}

export interface NoiseBuffers {
  white: AudioBuffer;
  pink: AudioBuffer;
}

/** One sound's input and the nodes and sources that must be released together. */
export interface Group {
  readonly srcs: AudioScheduledSourceNode[];
  readonly nodes: AudioNode[];
  readonly in: GainNode;
}

export interface GroupOpts {
  t: number;
  vol?: number;
  pan?: number;
  panTo?: number;
  panDur?: number;
  rev?: number;
  dly?: number;
}

export interface OscOpts {
  t: number;
  f: number;
  f2?: number;
  glide?: number;
  type?: OscillatorType;
  a?: number;
  hold?: number;
  rel: number;
  vol: number;
  det?: number[];
  spread?: number;
  lp?: { f0: number; f1?: number; ft?: number; f2?: number; q?: number };
  sat?: number;
  vib?: { rate: number; depth: number; delay?: number };
}

export interface NoiseOpts {
  t: number;
  a?: number;
  hold?: number;
  rel?: number;
  vol: number;
  color?: 'p';
  type?: BiquadFilterType;
  f0?: number;
  f1?: number;
  ft?: number;
  q?: number;
  /** Exponential rise of this many seconds, then a short cut. */
  swell?: number;
  cut?: number;
}

export interface Toolbox {
  grp(o: GroupOpts): Group;
  done(g: Group): void;
  /** Runs `fn`, then releases every group it created, even when it throws. */
  collect(fn: () => void): void;
  osc(g: Group, o: OscOpts): void;
  nse(g: Group, o: NoiseOpts): void;
  kick(g: Group, o: { t: number; vol: number; f0?: number; f1?: number; pd?: number; rel?: number; sat?: number; click?: number }): void;
  taiko(g: Group, o: { t: number; f: number; vol: number; rel?: number }): void;
  riser(g: Group, o: { t: number; dur: number; vol: number; f0?: number; f1?: number; q?: number; cut?: number }): void;
  brass(g: Group, o: { t: number; notes: number[]; vol: number; rel: number; a?: number; hold?: number; open?: number }): void;
  metal(g: Group, o: { t: number; dur: number; f0: number; f1: number; vol: number; base?: number; a?: number; swell?: boolean }): void;
  whistle(g: Group, o: { t: number; len: number; vol: number; f?: number }): void;
}

const SHAPER_CURVES = [1.4, 1.5, 1.6, 2, 2.5] as const;

/** Two seconds of stereo noise; pink is white through three one-pole filters. Built once at enable. */
export function buildNoise(ctx: BaseAudioContext, pink: boolean): AudioBuffer {
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let b0 = 0;
    let b1 = 0;
    let b2 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      if (pink) {
        b0 = 0.99765 * b0 + w * 0.099046;
        b1 = 0.963 * b1 + w * 0.2965164;
        b2 = 0.57 * b2 + w * 1.0526913;
        d[i] = (b0 + b1 + b2 + w * 0.1848) * 0.22;
      } else {
        d[i] = w;
      }
    }
  }
  return buf;
}

/** Decorrelated stereo noise through a lowpass that darkens over time, a power-curve decay, a pre-delay and early reflections. */
export function buildReverbImpulse(ctx: BaseAudioContext, r: ReverbPreset): AudioBuffer {
  const sr = ctx.sampleRate;
  const len = Math.floor(sr * r.sec);
  const pre = Math.floor(sr * r.pre);
  const buf = ctx.createBuffer(2, len, sr);
  for (let ch = 0; ch < 2; ch++) {
    const d = buf.getChannelData(ch);
    let lp = 0;
    for (let i = pre; i < len; i++) {
      const x = (i - pre) / (len - pre);
      const c = r.d0 + (r.d1 - r.d0) * x;
      lp += c * (Math.random() * 2 - 1 - lp);
      d[i] = lp * Math.pow(1 - x, r.decay);
    }
    for (let k = 0; k < 6; k++) {
      const at = pre + Math.floor(sr * (0.003 + k * 0.0097 + ch * 0.0023));
      if (at < len) d[at] += (ch === k % 2 ? 0.6 : 0.4) * Math.pow(0.8, k);
    }
  }
  return buf;
}

function buildCurve(k: number): Float32Array {
  const n = 1024;
  const c = new Float32Array(n);
  const dv = Math.tanh(k);
  for (let i = 0; i < n; i++) c[i] = Math.tanh(k * ((i * 2) / (n - 1) - 1)) / dv;
  return c;
}

const clampFreq = (f: number) => Math.max(20, Math.min(f, 20000));

export function createToolbox(ctx: AudioContext, buses: Buses, noise: NoiseBuffers): Toolbox {
  const curves = new Map<number, Float32Array>(SHAPER_CURVES.map((k) => [k, buildCurve(k)]));
  let pending: Group[] = [];

  const curve = (k: number): Float32Array => {
    let c = curves.get(k);
    if (!c) {
      c = buildCurve(k);
      curves.set(k, c);
    }
    return c;
  };

  const disc = (n: AudioNode) => {
    try { n.disconnect(); } catch { /* already gone */ }
  };

  /** When the last source of a group ends, every node of the group is disconnected. */
  function life(srcs: AudioScheduledSourceNode[], nodes: AudioNode[]) {
    let left = srcs.length;
    for (const s of srcs) {
      s.onended = () => {
        left -= 1;
        if (left > 0) return;
        nodes.forEach(disc);
      };
    }
  }

  function pan(v: number): StereoPannerNode {
    const p = ctx.createStereoPanner();
    p.pan.value = v;
    return p;
  }

  /** Input gain, then a stereo panner (optionally moving) into the fx bus, plus reverb and ping-pong sends. */
  function grp(o: GroupOpts): Group {
    const inp = ctx.createGain();
    const p = pan(o.pan ?? 0);
    const g: Group = { srcs: [], nodes: [inp, p], in: inp };
    inp.gain.value = o.vol ?? 1;
    inp.connect(p);
    p.connect(buses.fxIn);
    if (o.panTo !== undefined) {
      p.pan.setValueAtTime(o.pan ?? 0, o.t);
      p.pan.linearRampToValueAtTime(o.panTo, o.t + (o.panDur ?? 0.5));
    }
    if (o.rev) {
      const r = ctx.createGain();
      r.gain.value = o.rev;
      p.connect(r);
      r.connect(buses.revIn);
      g.nodes.push(r);
    }
    if (o.dly) {
      const d = ctx.createGain();
      d.gain.value = o.dly;
      p.connect(d);
      d.connect(buses.dlyIn);
      g.nodes.push(d);
    }
    pending.push(g);
    return g;
  }

  function done(g: Group) {
    if (g.srcs.length) life(g.srcs, g.nodes);
    else g.nodes.forEach(disc);
  }

  function collect(fn: () => void) {
    pending = [];
    try {
      fn();
    } finally {
      const made = pending;
      pending = [];
      made.forEach(done);
    }
  }

  /** Attack ramp, optional hold, exponential release; returns the end time. */
  function env(p: AudioParam, t: number, a: number, peak: number, hold: number, rel: number): number {
    const pk = Math.max(peak, 0.0002);
    p.setValueAtTime(0.0001, t);
    p.linearRampToValueAtTime(pk, t + a);
    if (hold) p.setValueAtTime(pk, t + a + hold);
    p.exponentialRampToValueAtTime(0.0001, t + a + hold + rel);
    return t + a + hold + rel;
  }

  function filt(g: Group, type: BiquadFilterType, f: number, q: number | undefined, t: number): BiquadFilterNode {
    const b = ctx.createBiquadFilter();
    b.type = type;
    b.Q.value = q ?? 0.7;
    b.frequency.setValueAtTime(clampFreq(f), t);
    g.nodes.push(b);
    return b;
  }

  function shaper(g: Group, k: number): WaveShaperNode {
    const ws = ctx.createWaveShaper();
    ws.curve = curve(k) as Float32Array<ArrayBuffer>;
    ws.oversample = '2x';
    g.nodes.push(ws);
    return ws;
  }

  /** Oscillator voice: envelope, optional saturation and lowpass, detuned stack, optional delayed vibrato. */
  function osc(g: Group, o: OscOpts) {
    const { t } = o;
    const a = o.a ?? 0.004;
    const hold = o.hold ?? 0;
    const end = t + a + hold + o.rel;
    const eg = ctx.createGain();
    g.nodes.push(eg);
    env(eg.gain, t, a, o.vol, hold, o.rel);
    eg.connect(g.in);
    let head: AudioNode = eg;
    if (o.sat) {
      const ws = shaper(g, o.sat);
      ws.connect(head);
      head = ws;
    }
    if (o.lp) {
      const f = filt(g, 'lowpass', o.lp.f0, o.lp.q, t);
      if (o.lp.f1) f.frequency.exponentialRampToValueAtTime(clampFreq(o.lp.f1), t + (o.lp.ft ?? end - t));
      if (o.lp.f2) f.frequency.exponentialRampToValueAtTime(clampFreq(o.lp.f2), end);
      f.connect(head);
      head = f;
    }
    const dets = o.det ?? [0];
    const n = dets.length;
    const vg = ctx.createGain();
    vg.gain.value = 1 / Math.sqrt(n);
    vg.connect(head);
    g.nodes.push(vg);
    let vd: GainNode | null = null;
    if (o.vib) {
      const vib = ctx.createOscillator();
      vd = ctx.createGain();
      vib.frequency.value = o.vib.rate;
      vd.gain.setValueAtTime(0, t);
      vd.gain.linearRampToValueAtTime(o.vib.depth, t + (o.vib.delay ?? 0.15));
      vib.connect(vd);
      g.nodes.push(vib, vd);
      vib.start(t);
      vib.stop(end + 0.05);
      g.srcs.push(vib);
    }
    dets.forEach((cents, i) => {
      const os = ctx.createOscillator();
      os.type = o.type ?? 'sine';
      os.frequency.setValueAtTime(o.f, t);
      if (o.f2) os.frequency.exponentialRampToValueAtTime(o.f2, t + (o.glide ?? end - t));
      os.detune.setValueAtTime(cents, t);
      if (vd) vd.connect(os.detune);
      let dst: AudioNode = vg;
      if (o.spread && n > 1) {
        const p = pan(-o.spread + (2 * o.spread * i) / (n - 1));
        p.connect(vg);
        dst = p;
        g.nodes.push(p);
      }
      os.connect(dst);
      g.nodes.push(os);
      os.start(t);
      os.stop(end + 0.05);
      g.srcs.push(os);
    });
  }

  /** Filtered looping noise with either a normal envelope or an exponential swell. */
  function nse(g: Group, o: NoiseOpts) {
    const { t } = o;
    const s = ctx.createBufferSource();
    const eg = ctx.createGain();
    let end: number;
    s.buffer = o.color === 'p' ? noise.pink : noise.white;
    s.loop = true;
    g.nodes.push(s, eg);
    if (o.swell) {
      eg.gain.setValueAtTime(0.0001, t);
      eg.gain.exponentialRampToValueAtTime(o.vol, t + o.swell);
      end = t + o.swell + (o.cut ?? 0.02);
      eg.gain.linearRampToValueAtTime(0.0001, end);
    } else {
      end = env(eg.gain, t, o.a ?? 0.002, o.vol, o.hold ?? 0, o.rel ?? 0);
    }
    eg.connect(g.in);
    let head: AudioNode = eg;
    if (o.type) {
      const f = filt(g, o.type, o.f0 ?? 0, o.q, t);
      if (o.f1) f.frequency.exponentialRampToValueAtTime(clampFreq(o.f1), t + (o.ft ?? end - t));
      f.connect(head);
      head = f;
    }
    s.connect(head);
    s.start(t, Math.random() * 1.5);
    s.stop(end + 0.05);
    g.srcs.push(s);
  }

  const kick: Toolbox['kick'] = (g, o) => {
    osc(g, { t: o.t, f: o.f0 ?? 150, f2: o.f1 ?? 45, glide: o.pd ?? 0.06, a: 0.0015, rel: o.rel ?? 0.3, vol: o.vol, sat: o.sat });
    if (o.click) nse(g, { t: o.t, a: 0.0005, rel: 0.01, vol: o.vol * o.click, type: 'highpass', f0: 2500 });
  };

  const taiko: Toolbox['taiko'] = (g, o) => {
    const r = o.rel ?? 0.7;
    osc(g, { t: o.t, f: o.f * 1.7, f2: o.f, glide: 0.04, a: 0.002, rel: r, vol: o.vol, sat: 2 });
    osc(g, { t: o.t, f: o.f * 2.6, f2: o.f * 1.52, glide: 0.05, a: 0.002, rel: r * 0.35, vol: o.vol * 0.3 });
    nse(g, { t: o.t, a: 0.001, rel: 0.09, vol: o.vol * 0.45, color: 'p', type: 'lowpass', f0: 1400, f1: 250, ft: 0.08 });
  };

  const riser: Toolbox['riser'] = (g, o) =>
    nse(g, { t: o.t, swell: o.dur, cut: o.cut ?? 0.015, vol: o.vol, type: 'bandpass', f0: o.f0 ?? 500, f1: o.f1 ?? 7000, ft: o.dur, q: o.q ?? 1.4 });

  /** Detuned saws with a slow-ish attack, a lowpass that opens on the attack and settles, light saturation and delayed vibrato. */
  const brass: Toolbox['brass'] = (g, o) => {
    const a = o.a ?? 0.08;
    const n = o.notes.length;
    for (const f of o.notes) {
      osc(g, {
        t: o.t, f, type: 'sawtooth', det: [-7, 0, 7], spread: 0.45, a, hold: o.hold, rel: o.rel, vol: o.vol / Math.sqrt(n), sat: 1.6,
        vib: { rate: 5.2, depth: 7, delay: a + 0.25 },
        lp: { f0: f * 1.1, f1: Math.min(f * (o.open ?? 4), 9000), ft: a * 1.4, f2: f * 1.6, q: 0.8 },
      });
    }
  };

  /** Metallic shimmer: six inharmonic squares through a sweeping bandpass and a highpass. */
  const metal: Toolbox['metal'] = (g, o) => {
    const { t } = o;
    const base = o.base ?? 400;
    const end = t + o.dur;
    const a = o.a ?? 0.004;
    const eg = ctx.createGain();
    g.nodes.push(eg);
    if (o.swell) {
      eg.gain.setValueAtTime(0.0001, t);
      eg.gain.exponentialRampToValueAtTime(o.vol, end - 0.01);
      eg.gain.linearRampToValueAtTime(0.0001, end);
    } else {
      env(eg.gain, t, a, o.vol, 0, o.dur - a);
    }
    eg.connect(g.in);
    const hp = filt(g, 'highpass', 2500, 0.7, t);
    const bp = filt(g, 'bandpass', o.f0, 2.5, t);
    bp.frequency.exponentialRampToValueAtTime(clampFreq(o.f1), end);
    bp.connect(hp);
    hp.connect(eg);
    for (const r of [1, 1.342, 1.2312, 1.6532, 1.9523, 2.1523]) {
      const os = ctx.createOscillator();
      os.type = 'square';
      os.frequency.value = base * r * 2;
      os.detune.setValueAtTime(0, t);
      os.detune.linearRampToValueAtTime(30, end);
      os.connect(bp);
      g.nodes.push(os);
      os.start(t);
      os.stop(end + 0.05);
      g.srcs.push(os);
    }
  };

  /** Referee pea whistle: ~2.8 kHz tone with fast FM and AM from the rattling pea, slight vibrato, a pitch scoop on the blow, breath noise. */
  const whistle: Toolbox['whistle'] = (g, o) => {
    const { t, vol: v } = o;
    const end = t + o.len;
    const f = o.f ?? 2800;
    const car = ctx.createOscillator();
    const pea = ctx.createOscillator();
    const peaF = ctx.createGain();
    const vib = ctx.createOscillator();
    const vibG = ctx.createGain();
    const am = ctx.createGain();
    const peaA = ctx.createGain();
    const eg = ctx.createGain();
    g.nodes.push(car, pea, peaF, vib, vibG, am, peaA, eg);
    car.frequency.setValueAtTime(f * 0.93, t);
    car.frequency.exponentialRampToValueAtTime(f, t + 0.05);
    pea.frequency.value = 31 + Math.random() * 6;
    peaF.gain.value = 140;
    pea.connect(peaF);
    peaF.connect(car.frequency);
    vib.frequency.value = 5.5;
    vibG.gain.value = 18;
    vib.connect(vibG);
    vibG.connect(car.frequency);
    am.gain.value = 0.72;
    peaA.gain.value = 0.28;
    pea.connect(peaA);
    peaA.connect(am.gain);
    const ws = shaper(g, 1.4);
    const bp = filt(g, 'bandpass', f, 1.4, t);
    car.connect(am);
    am.connect(ws);
    ws.connect(bp);
    bp.connect(eg);
    eg.connect(g.in);
    eg.gain.setValueAtTime(0.0001, t);
    eg.gain.exponentialRampToValueAtTime(v, t + 0.03);
    eg.gain.setValueAtTime(v, end - 0.06);
    eg.gain.exponentialRampToValueAtTime(0.0001, end);
    for (const s of [car, pea, vib]) {
      s.start(t);
      s.stop(end + 0.05);
      g.srcs.push(s);
    }
    nse(g, { t, a: 0.015, hold: o.len - 0.08, rel: 0.06, vol: v * 0.22, type: 'bandpass', f0: f * 1.1, q: 0.9 });
    nse(g, { t, a: 0.01, hold: o.len - 0.08, rel: 0.05, vol: v * 0.08, type: 'highpass', f0: 6000 });
  };

  return { grp, done, collect, osc, nse, kick, taiko, riser, brass, metal, whistle };
}
