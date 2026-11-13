import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { contrast, inkOn, TEAM_PALETTE, teamColor, teamInk } from './team-color';

describe('teamColor', () => {
  it('is stable for a name', () => {
    expect(teamColor('Rustaceans')).toBe(teamColor('Rustaceans'));
  });

  it('pins the colour chosen for a fixed name, so a palette reorder fails', () => {
    expect(teamColor('Rustaceans')).toBe('var(--color-brand)');
  });

  it('always returns a token variable, never a literal colour', () => {
    for (const n of ['', 'A', 'Team Rocket', 'ünïcode 🚀', 'x'.repeat(500)]) {
      expect(teamColor(n)).toMatch(/^var\(--color-[a-z-]+\)$/);
    }
  });

  it('spreads different names across the palette', () => {
    const seen = new Set(Array.from({ length: 40 }, (_, i) => teamColor(`team-${i}`)));
    expect(seen.size).toBeGreaterThan(3);
  });
});

describe('inkOn', () => {
  it('puts black on light fills and white on dark ones', () => {
    expect(inkOn('#ffffff')).toBe('#000000');
    expect(inkOn('#e0b252')).toBe('#000000');
    expect(inkOn('#000000')).toBe('#ffffff');
    expect(inkOn('#6e5414')).toBe('#ffffff');
  });

  it('computes the WCAG ratio', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
    expect(contrast('#777777', '#777777')).toBeCloseTo(1, 5);
  });

  it('rejects anything but #rrggbb', () => {
    expect(() => inkOn('var(--color-brand)')).toThrow();
  });
});

describe('teamInk', () => {
  it('pairs each name with the ink of its own palette slot', () => {
    for (const n of ['Rustaceans', 'Team Kestrel', 'Team Otter', 'x']) {
      const i = TEAM_PALETTE.indexOf(teamColor(n) as (typeof TEAM_PALETTE)[number]);
      expect(teamInk(n)).toBe(`var(--team-ink-${i})`);
    }
  });
});

describe('stage theme team inks', () => {
  const css = readFileSync(join(__dirname, '..', 'app', 'globals.css'), 'utf8');
  const block = (selector: string) => {
    const start = css.indexOf(`\n${selector} {\n`);
    if (start < 0) throw new Error(`no block ${selector}`);
    return css.slice(start, css.indexOf('\n}\n', start));
  };
  const read = (blocks: string[], name: string): string | undefined => {
    for (const b of blocks) {
      const m = new RegExp(`--${name}:\\s*([^;]+);`).exec(b);
      if (m) return m[1].trim();
    }
    return undefined;
  };
  const resolve = (blocks: string[], value: string): string => {
    const v = /^var\(--([a-z0-9-]+)\)$/.exec(value);
    if (!v) return value;
    const next = read(blocks, v[1]);
    if (!next) throw new Error(`unresolved ${value}`);
    return resolve(blocks, next);
  };
  const themes = {
    dark: [block('.stage-theme'), block('@theme')],
    light: [block("[data-theme='light'] .stage-theme"), block("[data-theme='light']"), block('@theme')],
  };

  it.each(Object.entries(themes))('gives every team fill its higher-contrast ink in the %s theme', (_, blocks) => {
    TEAM_PALETTE.forEach((fill, i) => {
      const hex = resolve(blocks, fill);
      const ink = read(blocks.slice(0, 1), `team-ink-${i}`);
      expect(ink).toBe(inkOn(hex));
      expect(contrast(hex, ink!)).toBeGreaterThanOrEqual(4.5);
    });
  });
});
