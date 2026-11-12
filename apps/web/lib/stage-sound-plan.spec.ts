import {
  DEFAULT_SETTINGS,
  EVENT_SOUNDS,
  MUSIC_BARS,
  MUSIC_BPM,
  RATE_LIMITS_MS,
  STEPS_PER_BAR,
  createRateLimiter,
  duckLevel,
  eventDuck,
  gainSize,
  layerLevels,
  parseSettings,
  planStep,
  tickLevel,
} from './stage-sound-plan';

const of = (bar: number, step: number, layer: string) =>
  planStep(bar, step).filter((e) => e.layer === layer);

describe('constants', () => {
  it('matches the picked pack', () => {
    expect(MUSIC_BPM).toBe(104);
    expect(MUSIC_BARS).toBe(8);
    expect(STEPS_PER_BAR).toBe(16);
  });
});

describe('EVENT_SOUNDS', () => {
  it('matches the Cinematic Arena table', () => {
    expect(EVENT_SOUNDS).toEqual({
      join: { len: 0.12, duck: 0.85 },
      score: { len: [0.35, 0.6, 1.1], duck: [0.85, 0.7, 0.5] },
      overtake: { len: 0.8, duck: 0.55 },
      lead: { len: 2.6, duck: 0.35 },
      sting: { len: 1.2, duck: 0.35 },
      scene: { len: 0.25, duck: 0.82 },
      start: { len: 2.2, duck: 0.45 },
      finish: { len: 1.9, duck: 0.4 },
      clock: { len: 2.8, duck: 0.6 },
    });
  });
});

describe('eventDuck', () => {
  it('resolves score per size', () => {
    expect(eventDuck('score', 0)).toEqual({ len: 0.35, duck: 0.85 });
    expect(eventDuck('score', 1)).toEqual({ len: 0.6, duck: 0.7 });
    expect(eventDuck('score', 2)).toEqual({ len: 1.1, duck: 0.5 });
  });

  it('ignores size for a scalar event', () => {
    expect(eventDuck('lead', 0)).toEqual({ len: 2.6, duck: 0.35 });
    expect(eventDuck('lead', 2)).toEqual({ len: 2.6, duck: 0.35 });
  });
});

describe('layerLevels', () => {
  it('returns the preview table', () => {
    expect(layerLevels(1)).toEqual({ drums: 0.7, hat: 0, bass: 1, chords: 0, lead: 0 });
    expect(layerLevels(2)).toEqual({ drums: 1, hat: 1, bass: 1, chords: 1, lead: 0 });
    expect(layerLevels(3)).toEqual({ drums: 1, hat: 1, bass: 1, chords: 1, lead: 1 });
  });
});

describe('planStep', () => {
  it('plays the kick on steps 0, 8 and 10 only', () => {
    for (let s = 0; s < 16; s++) {
      const kicks = planStep(0, s).filter((e) => e.kind === 'kick');
      if ([0, 8, 10].includes(s)) {
        expect(kicks).toEqual([{ layer: 'drums', kind: 'kick', steps: 1, vol: 0.55 }]);
      } else {
        expect(kicks).toEqual([]);
      }
    }
  });

  it('plays snare and clap on steps 4 and 12', () => {
    for (const s of [4, 12]) {
      const d = of(0, s, 'drums');
      expect(d).toContainEqual({ layer: 'drums', kind: 'snare', steps: 1, vol: 0.28 });
      expect(d).toContainEqual({ layer: 'drums', kind: 'clap', steps: 1, vol: 0.2 });
    }
    expect(planStep(0, 5).some((e) => e.kind === 'snare' || e.kind === 'clap')).toBe(false);
  });

  it('adds the snare fill on bar 7 steps 13-15 only', () => {
    for (const s of [13, 14, 15]) {
      expect(of(7, s, 'drums')).toContainEqual({ layer: 'drums', kind: 'snare', steps: 1, vol: 0.2 });
      expect(of(6, s, 'drums').some((e) => e.kind === 'snare')).toBe(false);
    }
    expect(of(7, 12, 'drums').filter((e) => e.kind === 'snare')).toEqual([
      { layer: 'drums', kind: 'snare', steps: 1, vol: 0.28 },
    ]);
  });

  it('plays hats on even steps with accents on s % 4 === 2', () => {
    expect(of(0, 2, 'hat')).toEqual([{ layer: 'hat', kind: 'hat', steps: 1, vol: 0.13 }]);
    expect(of(0, 6, 'hat')[0].vol).toBe(0.13);
    expect(of(0, 0, 'hat')).toEqual([{ layer: 'hat', kind: 'hat', steps: 1, vol: 0.07 }]);
    expect(of(0, 4, 'hat')[0].vol).toBe(0.07);
    expect(of(0, 3, 'hat')).toEqual([]);
  });

  it('plays bass offsets over the per-bar root', () => {
    const offsets: Record<number, number> = { 0: 0, 3: 0, 6: 7, 8: 0, 11: 0, 14: 12 };
    const roots = [36, 36, 41, 41, 43, 45, 41, 43];
    for (let bar = 0; bar < 8; bar++) {
      for (let s = 0; s < 16; s++) {
        const b = of(bar, s, 'bass');
        if (offsets[s] !== undefined) {
          expect(b).toEqual([
            { layer: 'bass', kind: 'bass', midi: roots[bar] + offsets[s], steps: 2.2, vol: 0.42 },
          ]);
        } else {
          expect(b).toEqual([]);
        }
      }
    }
  });

  it('plays chord stabs on steps 0, 6, 10 over every bar of the table', () => {
    const chords = [
      [60, 64, 67], [60, 64, 67], [60, 65, 69], [60, 65, 69],
      [62, 67, 71], [60, 64, 69], [60, 65, 69], [62, 67, 71],
    ];
    for (let bar = 0; bar < 8; bar++) {
      for (let s = 0; s < 16; s++) {
        const c = of(bar, s, 'chords');
        if (s === 0 || s === 6 || s === 10) {
          expect(c).toEqual(
            chords[bar].map((midi) => ({ layer: 'chords', kind: 'chord', midi, steps: 2.5, vol: 0.22 })),
          );
        } else {
          expect(c).toEqual([]);
        }
      }
    }
  });

  it('keeps the fill and drum pattern off other bars', () => {
    for (const bar of [3, 5]) {
      expect(of(bar, 0, 'drums')).toEqual([{ layer: 'drums', kind: 'kick', steps: 1, vol: 0.55 }]);
      expect(of(bar, 4, 'drums').map((e) => e.kind)).toEqual(['snare', 'clap']);
      expect(of(bar, 14, 'drums')).toEqual([]);
      expect(of(bar, 2, 'hat')[0].vol).toBe(0.13);
    }
  });

  it('plays the lead hook only in bars 3 and 7', () => {
    const hook3: Record<number, number> = { 0: 72, 3: 72, 6: 69, 8: 72, 12: 77 };
    const hook7: Record<number, number> = { 0: 74, 3: 74, 6: 71, 8: 74, 12: 79 };
    for (let bar = 0; bar < 8; bar++) {
      for (let s = 0; s < 16; s++) {
        const l = of(bar, s, 'lead');
        const table = bar === 3 ? hook3 : bar === 7 ? hook7 : null;
        if (table && table[s] !== undefined) {
          expect(l).toEqual([{ layer: 'lead', kind: 'lead', midi: table[s], steps: 3, vol: 0.26 }]);
        } else {
          expect(l).toEqual([]);
        }
      }
    }
  });

  it('wraps modulo the loop', () => {
    expect(planStep(8, 16)).toEqual(planStep(0, 0));
    expect(planStep(-1, -1)).toEqual(planStep(7, 15));
  });
});

describe('duckLevel', () => {
  it('raises the base to the strength power', () => {
    expect(duckLevel(0.35, 'light')).toBe(0.35 ** 0.5);
    expect(duckLevel(0.35, 'medium')).toBe(0.35);
    expect(duckLevel(0.35, 'strong')).toBe(0.35 ** 1.5);
    expect(duckLevel(0.35, 'light')).toBeGreaterThan(duckLevel(0.35, 'medium'));
    expect(duckLevel(0.35, 'medium')).toBeGreaterThan(duckLevel(0.35, 'strong'));
  });
});

describe('gainSize', () => {
  it('buckets at 0.03 and 0.08', () => {
    expect(gainSize(0.0299)).toBe(0);
    expect(gainSize(0.03)).toBe(1);
    expect(gainSize(0.0799)).toBe(1);
    expect(gainSize(0.08)).toBe(2);
    expect(gainSize(NaN)).toBe(0);
    expect(gainSize(Infinity)).toBe(0);
    expect(gainSize(-Infinity)).toBe(0);
    expect(gainSize(-0.5)).toBe(0);
  });
});

describe('createRateLimiter', () => {
  it('blocks inside the gap and allows after it', () => {
    const allow = createRateLimiter({ score: 220 });
    expect(allow('score', 1000)).toBe(true);
    expect(allow('score', 1100)).toBe(false);
    expect(allow('score', 1219)).toBe(false);
    expect(allow('score', 1220)).toBe(true);
  });

  it('does not record blocked attempts', () => {
    const allow = createRateLimiter({ score: 220 });
    allow('score', 1000);
    allow('score', 1200);
    expect(allow('score', 1220)).toBe(true);
  });

  it('is independent per event and always allows unruled events', () => {
    const allow = createRateLimiter({ score: 220, join: 350 });
    expect(allow('score', 0)).toBe(true);
    expect(allow('join', 10)).toBe(true);
    expect(allow('score', 20)).toBe(false);
    expect(allow('finish', 20)).toBe(true);
    expect(allow('finish', 21)).toBe(true);
  });

  it('refuses a non-finite clock without recording it', () => {
    const allow = createRateLimiter({ score: 220 });
    expect(allow('score', NaN)).toBe(false);
    expect(allow('score', Infinity)).toBe(false);
    expect(allow('score', 1000)).toBe(true);
    expect(allow('score', NaN)).toBe(false);
    expect(allow('score', 1100)).toBe(false);
    expect(allow('finish', NaN)).toBe(false);
  });

  it('exposes the configured limits', () => {
    expect(RATE_LIMITS_MS).toEqual({
      join: 350, score: 220, overtake: 2000, lead: 6000, sting: 6000, scene: 1500,
    });
  });
});

describe('parseSettings', () => {
  it('returns defaults for null, undefined and garbage', () => {
    expect(parseSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{nope')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('42')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('null')).toEqual(DEFAULT_SETTINGS);
  });

  it('has the documented defaults', () => {
    expect(DEFAULT_SETTINGS).toEqual({
      master: 0.6, music: 0.5, effects: 0.8, muted: false, musicOn: true,
      intensity: 2, ducking: 'light', tick: 0.35,
    });
  });

  it('defaults for non-object JSON and bad values', () => {
    expect(parseSettings('[1,2]')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('7')).toEqual(DEFAULT_SETTINGS);
    expect(parseSettings('{"intensity":"2"}').intensity).toBe(2);
    expect(parseSettings('{"intensity":"3"}').intensity).toBe(DEFAULT_SETTINGS.intensity);
    const huge = parseSettings('{"master":1e999,"music":-1e999,"tick":1e999}');
    expect(huge.master).toBe(DEFAULT_SETTINGS.master);
    expect(huge.music).toBe(DEFAULT_SETTINGS.music);
    expect(huge.tick).toBe(DEFAULT_SETTINGS.tick);
  });

  it('keeps valid fields of a partial object and defaults the rest', () => {
    expect(parseSettings('{"master":0.2,"muted":true,"intensity":3}')).toEqual({
      ...DEFAULT_SETTINGS, master: 0.2, muted: true, intensity: 3,
    });
  });

  it('clamps numbers to [0,1]', () => {
    const s = parseSettings('{"master":5,"music":-2,"effects":1.5,"tick":-0.1}');
    expect(s.master).toBe(1);
    expect(s.music).toBe(0);
    expect(s.effects).toBe(1);
    expect(s.tick).toBe(0);
  });

  it('falls back per field on bad types and enums', () => {
    const s = parseSettings(
      '{"master":"loud","muted":"yes","musicOn":0,"intensity":4,"ducking":"huge","tick":null}',
    );
    expect(s).toEqual(DEFAULT_SETTINGS);
  });

  it('accepts valid enums and ignores extra fields', () => {
    const s = parseSettings('{"ducking":"strong","intensity":1,"musicOn":false,"extra":1}');
    expect(s).toEqual({ ...DEFAULT_SETTINGS, ducking: 'strong', intensity: 1, musicOn: false });
    expect(s).not.toHaveProperty('extra');
  });
});

describe('tickLevel', () => {
  it('passes the tick setting through, clamped, with the default for non-finite input', () => {
    expect(tickLevel(0.35)).toBe(0.35);
    expect(tickLevel(2)).toBe(1);
    expect(tickLevel(-1)).toBe(0);
    expect(tickLevel(NaN)).toBe(DEFAULT_SETTINGS.tick);
  });
});
