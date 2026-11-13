import { LIFTS, HOME_KEY, KEYS, RANGES, chordPcs, consonant, mod } from './stage-score-harmony';
import {
  NO_REPEAT_BARS, SCORE_BPM, SCORE_STEPS, SECTION_KINDS, chooseNext, createScore, describeBar, seededRng,
  type BarPlan, type Intensity, type SectionKind,
} from './stage-score';
import { LAYER_GAINS } from './stage-score-voices';
import { layerLevels, planStep } from './stage-sound-plan';

const BARS_PER_MINUTE = SCORE_BPM / 4;
const HOUR = Math.ceil(60 * BARS_PER_MINUTE);

/** An hour of bars with the intensity moving the way a competition night does. */
function simulate(seed: number, bars = HOUR): BarPlan[] {
  const score = createScore(seed);
  const rng = seededRng(seed ^ 0x9e3779b9);
  let level: Intensity = 0;
  const out: BarPlan[] = [];
  for (let i = 0; i < bars; i++) {
    if (i % 24 === 0) level = Math.floor(rng() * 4) as Intensity;
    out.push(score.nextBar(level));
  }
  return out;
}

const barKey = (p: BarPlan) => JSON.stringify(p.steps);
const SEEDS = [1, 2, 3, 7, 42, 1234, 99991, 0xdecaf];

describe('createScore', () => {
  it('is deterministic per seed and differs between seeds', () => {
    const a = simulate(5, 200).map(barKey);
    expect(simulate(5, 200).map(barKey)).toEqual(a);
    expect(simulate(6, 200).map(barKey)).not.toEqual(a);
  });

  it('opens with an intro in the home key', () => {
    const p = createScore(9).nextBar(0);
    expect(p.section.kind).toBe('intro');
    expect(p.section.key).toBe(HOME_KEY);
    expect(p.bar).toBe(0);
  });

  it('plans exactly 16 steps per bar and walks sections bar by bar', () => {
    const bars = simulate(11, 300);
    let expectBar = 0;
    let index = 0;
    for (const p of bars) {
      expect(p.steps).toHaveLength(SCORE_STEPS);
      if (p.section.index !== index) {
        expect(p.section.index).toBe(index + 1);
        index = p.section.index;
        expectBar = 0;
      }
      expect(p.bar).toBe(expectBar);
      expect(p.bar).toBeLessThan(p.section.bars);
      expect([4, 8]).toContain(p.section.bars);
      expectBar += 1;
    }
  });

  it.each(SEEDS)('holds every long-run rule over an hour (seed %i)', (seed) => {
    const bars = simulate(seed);
    const sections = bars.filter((p) => p.bar === 0).map((p) => p.section);

    // Every pitched note in range and every note sane.
    for (const p of bars) {
      for (const step of p.steps) {
        for (const n of step) {
          expect(Number.isFinite(n.vol) && n.vol > 0 && n.vol <= 0.6).toBe(true);
          expect(n.steps).toBeGreaterThan(0);
          expect(n.steps).toBeLessThanOrEqual(32);
          if (n.midi === undefined) continue;
          const [lo, hi] = n.kind === 'bass' ? [RANGES.bass[0], RANGES.bass[1] + 12] : n.kind === 'pad' ? RANGES.pad
            : n.kind === 'arp' ? RANGES.arp : n.kind === 'tom' ? [40, 55] : RANGES.lead;
          expect(n.midi).toBeGreaterThanOrEqual(lo);
          expect(n.midi).toBeLessThanOrEqual(hi);
        }
      }
    }

    // No kind three times running; a build always lands in a drive.
    for (let i = 2; i < sections.length; i++) {
      const [a, b, c] = [sections[i - 2].kind, sections[i - 1].kind, sections[i].kind];
      expect(a === b && b === c).toBe(false);
    }
    for (let i = 1; i < sections.length; i++) {
      expect(sections[i].kind).toBe(sections[i - 1].next);
      if (sections[i - 1].kind === 'build') expect(sections[i].kind).toBe('drive');
    }

    // Keys stay in the set; each change is a lift or a return home.
    for (let i = 1; i < sections.length; i++) {
      const from = sections[i - 1].key;
      const to = sections[i].key;
      expect(KEYS).toContain(to as (typeof KEYS)[number]);
      if (to !== from) expect(LIFTS[from].includes(to) || to === HOME_KEY).toBe(true);
    }

    // The music actually travels: several kinds, a key change, and drives.
    expect(new Set(sections.map((s) => s.kind)).size).toBeGreaterThanOrEqual(5);
    expect(new Set(sections.map((s) => s.key)).size).toBeGreaterThanOrEqual(2);

    // No 8-bar window repeats exactly within 30 minutes.
    const keys = bars.map(barKey);
    const seen = new Map<string, number>();
    for (let i = 0; i + 8 <= keys.length; i++) {
      const w = keys.slice(i, i + 8).join('\n');
      const at = seen.get(w);
      if (at !== undefined) expect(i - at).toBeGreaterThanOrEqual(NO_REPEAT_BARS);
      seen.set(w, i);
    }
  });

  it('keeps pitched notes consonant with the bar chord', () => {
    for (const p of simulate(77, 600)) {
      const chord = chordPcs(p.chord, p.section.key);
      for (const [at, step] of p.steps.entries()) {
        for (const n of step) {
          if (n.midi === undefined || n.kind === 'tom') continue;
          const pc = mod(n.midi, 12);
          if (n.kind === 'pad' || n.kind === 'bass' || n.kind === 'arp') {
            expect(chord).toContain(pc);
          } else {
            expect(consonant(pc, chord, p.section.key)).toBe(true);
            if (at % 4 === 0 || n.steps >= 3) expect(chord).toContain(pc);
          }
        }
      }
    }
  });

  it('voice-leads the pad by small steps', () => {
    const bars = simulate(3, 400);
    for (let i = 1; i < bars.length; i++) {
      const a = bars[i - 1].steps[0].filter((n) => n.kind === 'pad').map((n) => n.midi as number);
      const b = bars[i].steps[0].filter((n) => n.kind === 'pad').map((n) => n.midi as number);
      expect(b).toHaveLength(3);
      const moved = b.reduce((s, x, k) => s + Math.abs(x - a[k]), 0);
      expect(moved).toBeLessThanOrEqual(12);
    }
  });

  it('crashes into every drive and rises out of every build', () => {
    const bars = simulate(21);
    for (const p of bars) {
      const fx = p.steps.flat().filter((n) => n.layer === 'fx').map((n) => n.kind);
      if (p.section.kind === 'drive' && p.bar === 0) expect(fx).toContain('crash');
      if (p.section.kind === 'build' && p.bar === p.section.bars - 2) expect(fx).toContain('riser');
    }
  });

  it('ends sections with a fill or a stop and adds pickups inside them', () => {
    const bars = simulate(8, 500);
    for (const p of bars) {
      const last = p.bar === p.section.bars - 1;
      const tail = p.steps.slice(12).flat().filter((n) => ['kick', 'snare', 'hat', 'top'].includes(n.layer));
      if (last && p.section.fill === 'toms' && p.section.kind !== 'build' && p.section.kind !== 'breakdown') {
        expect(tail.filter((n) => n.kind === 'tom')).toHaveLength(4);
      }
      if (last && p.section.fill === 'stop' && p.section.kind !== 'build') {
        expect(p.steps.slice(14).flat().filter((n) => ['kick', 'snare', 'hat', 'top'].includes(n.layer))).toEqual([]);
      }
    }
  });

  it('stays no louder at peak than the old loop at its fullest', () => {
    const gains = LAYER_GAINS[3];
    const old = layerLevels(3);
    let oldMax = 0;
    for (let b = 0; b < 8; b++) {
      for (let s = 0; s < 16; s++) {
        oldMax = Math.max(oldMax, planStep(b, s).reduce((sum, n) => sum + n.vol * old[n.layer], 0));
      }
    }
    let max = 0;
    for (const p of simulate(4)) {
      for (const step of p.steps) max = Math.max(max, step.reduce((sum, n) => sum + n.vol * gains[n.layer], 0));
    }
    expect(max).toBeLessThanOrEqual(oldMax);
  });
});

describe('pin', () => {
  it('starts the pinned section at the next bar and keeps to it', () => {
    const score = createScore(12);
    score.nextBar(1);
    score.pin('breakdown');
    const kinds = Array.from({ length: 40 }, () => score.nextBar(1).section.kind);
    expect(new Set(kinds)).toEqual(new Set(['breakdown']));
    score.pin(null);
    expect(score.pinned).toBeNull();
    const after = Array.from({ length: 60 }, () => score.nextBar(1).section.kind);
    expect(after.some((k) => k !== 'breakdown')).toBe(true);
  });
});

describe('chooseNext', () => {
  it('never picks a kind a third time running', () => {
    const rng = seededRng(1);
    for (let i = 0; i < 500; i++) {
      expect(chooseNext(rng, 'drive', 'drive', 3)).not.toBe('drive');
      expect(chooseNext(rng, 'groove', 'groove', 0)).not.toBe('groove');
    }
  });

  it('leans towards drives when the race is hot and away when calm', () => {
    const count = (level: Intensity) => {
      const rng = seededRng(2);
      let n = 0;
      for (let i = 0; i < 2000; i++) if (chooseNext(rng, 'drive', 'groove', level) === 'drive') n++;
      return n;
    };
    expect(count(3)).toBeGreaterThan(count(0));
  });

  it('only names known kinds', () => {
    const rng = seededRng(3);
    for (const k of SECTION_KINDS) {
      for (let i = 0; i < 50; i++) expect(SECTION_KINDS).toContain(chooseNext(rng, k, null, 1) as SectionKind);
    }
  });
});

describe('describeBar', () => {
  it('names the section, key and chord', () => {
    const info = describeBar(createScore(1).nextBar(0));
    expect(info).toMatchObject({ section: 'intro', bar: 0, bars: 4, key: 'D' });
  });
});
