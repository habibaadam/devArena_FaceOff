import { Language } from '@prisma/client';
import { isBreaking, LANGUAGE_IDS, languageDrift } from './judge0.status';

/// The language table of Judge0 CE 1.13.1, reduced to the eight entries this
/// platform pins plus a couple of neighbours.
///
/// Captured from the deployed instance's `GET /languages` on 2026-11-01. The
/// point of a fixture rather than a live call is that this must fail in CI,
/// where there is no tunnel to the EC2 box.
const LIVE_1_13_1 = [
  { id: 50, name: 'C (GCC 9.2.0)' },
  { id: 51, name: 'C# (Mono 6.6.0.161)' },
  { id: 54, name: 'C++ (GCC 9.2.0)' },
  { id: 60, name: 'Go (1.13.5)' },
  { id: 62, name: 'Java (OpenJDK 13.0.1)' },
  { id: 63, name: 'JavaScript (Node.js 12.14.0)' },
  { id: 68, name: 'PHP (7.4.1)' },
  { id: 71, name: 'Python (3.8.1)' },
  { id: 72, name: 'Ruby (2.7.0)' },
  { id: 74, name: 'TypeScript (3.7.4)' },
];

describe('LANGUAGE_IDS', () => {
  it('covers every Language in the enum', () => {
    // Derived from a complete Record, so a new enum member is a compile error.
    // This asserts the derivation did not drop anything.
    for (const language of Object.values(Language)) {
      expect(LANGUAGE_IDS[language]).toEqual(expect.any(Number));
    }
    expect(Object.keys(LANGUAGE_IDS)).toHaveLength(Object.values(Language).length);
  });

  it('agrees with the instance we actually deploy against', () => {
    expect(languageDrift(LIVE_1_13_1)).toEqual([]);
  });
});

describe('languageDrift', () => {
  it('reports an id that no longer exists', () => {
    const without71 = LIVE_1_13_1.filter((l) => l.id !== 71);

    expect(languageDrift(without71)).toEqual([
      {
        language: Language.PYTHON,
        id: 71,
        expected: 'Python (3.8.1)',
        actual: null,
        kind: 'missing',
      },
    ]);
  });

  it('reports an id that now points at a different language', () => {
    // The failure that matters. After an upgrade, 71 pointing at Ruby means
    // every Python submission is compiled as Ruby and fails, while /about and
    // /workers both report healthy.
    const swapped = LIVE_1_13_1.map((l) =>
      l.id === 71 ? { id: 71, name: 'Ruby (3.2.0)' } : l,
    );

    const drift = languageDrift(swapped);

    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({
      language: Language.PYTHON,
      kind: 'wrong-language',
      actual: 'Ruby (3.2.0)',
    });
    expect(isBreaking(drift[0])).toBe(true);
  });

  it('separates a version bump from a wrong language', () => {
    const bumped = LIVE_1_13_1.map((l) =>
      l.id === 71 ? { id: 71, name: 'Python (3.11.2)' } : l,
    );

    const drift = languageDrift(bumped);

    expect(drift).toHaveLength(1);
    expect(drift[0]).toMatchObject({ kind: 'version-changed', actual: 'Python (3.11.2)' });
    // Code still compiles and runs, so this must not take the health check down.
    // It is reported instead: the question bank is written against 3.8, so a
    // silent move to 3.11 would quietly invalidate the runtime table authors
    // were given.
    expect(isBreaking(drift[0])).toBe(false);
  });

  it('reports every disagreement, not just the first', () => {
    const broken = LIVE_1_13_1.filter((l) => l.id !== 71 && l.id !== 63);

    const drift = languageDrift(broken);

    expect(drift.map((d) => d.language).sort()).toEqual([
      Language.JAVASCRIPT,
      Language.PYTHON,
    ]);
  });

  it('ignores languages the instance has that we do not use', () => {
    // 47 languages are available; we pin eight. The other 39 are not drift.
    expect(languageDrift([...LIVE_1_13_1, { id: 99, name: 'Zig (0.11)' }])).toEqual([]);
  });

  it('compares family case-insensitively and tolerates spacing', () => {
    const noisy = LIVE_1_13_1.map((l) =>
      l.id === 71 ? { id: 71, name: 'python  (3.8.1)' } : l,
    );

    // Only the version-formatting differs, so this is at worst a version
    // change, never a wrong-language outage.
    expect(languageDrift(noisy).every((d) => !isBreaking(d))).toBe(true);
  });
});
