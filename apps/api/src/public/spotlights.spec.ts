import { buildSpotlights, type SpotRow } from './spotlights';

const NOW = new Date('2026-01-01T12:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);

const row = (over: Partial<SpotRow> = {}): SpotRow => ({
  userName: 'Ama',
  teamName: 'Team A',
  challengeId: 'c1',
  challengeTitle: 'Two Sum',
  rawScore: 1,
  timeToSolveMs: 252_000,
  updatedAt: ago(1),
  ...over,
});

const kinds = (rows: SpotRow[]) => buildSpotlights(rows, NOW).map((s) => s.kind);

describe('buildSpotlights', () => {
  it('returns nothing for no rows', () => {
    expect(buildSpotlights([], NOW)).toEqual([]);
  });

  it('gives a single solve only a fastest spotlight', () => {
    const out = buildSpotlights([row({ updatedAt: ago(60) })], NOW);
    expect(out).toEqual([
      {
        kind: 'fastest',
        who: 'Ama',
        team: 'Team A',
        headline: '4m 12s',
        detail: 'Two Sum, quickest on the field',
      },
    ]);
  });

  it('formats sub-minute and zero-padded times', () => {
    expect(buildSpotlights([row({ timeToSolveMs: 42_000 })], NOW)[0].headline).toBe('42s');
    expect(buildSpotlights([row({ timeToSolveMs: 125_000 })], NOW)[0].headline).toBe('2m 05s');
  });

  it('skips rows without a solve time for fastest', () => {
    expect(kinds([row({ timeToSolveMs: null })])).toEqual(['hot']);
  });

  it('breaks fastest ties by the earlier updatedAt', () => {
    const out = buildSpotlights(
      [
        row({ userName: 'Late', timeToSolveMs: 60_000, updatedAt: ago(2) }),
        row({ userName: 'Early', timeToSolveMs: 60_000, updatedAt: ago(5) }),
      ],
      NOW,
    );
    expect(out.find((s) => s.kind === 'fastest')?.who).toBe('Early');
  });

  it('requires two solves in 30 minutes for a streak', () => {
    expect(kinds([row({ updatedAt: ago(5) }), row({ updatedAt: ago(40) })])).not.toContain('streak');
    const out = buildSpotlights(
      [row({ updatedAt: ago(5) }), row({ updatedAt: ago(1), challengeId: 'c2' })],
      NOW,
    );
    expect(out.find((s) => s.kind === 'streak')).toMatchObject({
      headline: '2 solves',
      detail: 'in 4 minutes',
    });
  });

  it('says "minute" for a one-minute streak and "minutes" otherwise', () => {
    const streak = (first: number, last: number) =>
      buildSpotlights(
        [row({ updatedAt: ago(first) }), row({ updatedAt: ago(last), challengeId: 'c2' })],
        NOW,
      ).find((s) => s.kind === 'streak')?.detail;
    expect(streak(2, 1)).toBe('in 1 minute');
    expect(streak(3, 1)).toBe('in 2 minutes');
  });

  it('counts a solve exactly at the window edge', () => {
    expect(kinds([row({ updatedAt: ago(30) }), row({ updatedAt: ago(1) })])).toContain('streak');
    const hot = buildSpotlights([row({ updatedAt: ago(10), timeToSolveMs: null })], NOW);
    expect(hot[0]).toMatchObject({ kind: 'hot', headline: '+1 pts' });
  });

  it('breaks streak ties toward the person whose latest solve is earlier', () => {
    const out = buildSpotlights(
      [
        row({ userName: 'B', updatedAt: ago(1) }),
        row({ userName: 'B', updatedAt: ago(2) }),
        row({ userName: 'A', updatedAt: ago(4) }),
        row({ userName: 'A', updatedAt: ago(3) }),
      ],
      NOW,
    );
    expect(out.find((s) => s.kind === 'streak')?.who).toBe('A');
  });

  it('ignores rows older than 10 minutes for hot', () => {
    expect(kinds([row({ updatedAt: ago(11), timeToSolveMs: null })])).toEqual([]);
  });

  it('sums points for hot, with one decimal when fractional, and orders output', () => {
    const out = buildSpotlights(
      [
        row({ rawScore: 1.5, updatedAt: ago(2) }),
        row({ rawScore: 1, updatedAt: ago(1), challengeId: 'c2' }),
      ],
      NOW,
    );
    expect(out.map((s) => s.kind)).toEqual(['fastest', 'streak', 'hot']);
    expect(out[2]).toMatchObject({ headline: '+2.5 pts', detail: 'in the last 10 minutes' });
  });

  it('identifies a person by name and team together', () => {
    const out = buildSpotlights(
      [
        row({ userName: 'Ama', teamName: 'A', updatedAt: ago(1) }),
        row({ userName: 'Ama', teamName: 'B', updatedAt: ago(2) }),
      ],
      NOW,
    );
    expect(out.map((s) => s.kind)).not.toContain('streak');
  });

  it('breaks hot ties by the earlier latest updatedAt', () => {
    const out = buildSpotlights(
      [
        row({ userName: 'B', updatedAt: ago(1), timeToSolveMs: null }),
        row({ userName: 'A', updatedAt: ago(3), timeToSolveMs: null }),
      ],
      NOW,
    );
    expect(out[0].who).toBe('A');
  });
});
