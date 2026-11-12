import { teamColor } from './team-color';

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
