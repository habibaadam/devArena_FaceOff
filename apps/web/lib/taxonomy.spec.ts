import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import {
  ALL_LANGUAGES,
  CATEGORIES,
  MAX_TEAM_SIZE,
  CATEGORY_LABELS,
  CATEGORY_OPTIONS,
  DEFAULT_CATEGORY,
  DEFAULT_MCQ_CATEGORY,
  DIFFICULTIES,
  categoryLabel,
  exactCategory,
  matchCategory,
  matchDifficulty,
} from './taxonomy';

/// The web app cannot import the Prisma enums: @prisma/client is a dependency of
/// apps/api only, and adding it here to borrow its types would tie `next build`
/// and `tsc` to having run `prisma generate` first. So the schema is read as
/// text instead.
///
/// This is the enforcement the comments in taxonomy.ts used to ask for. EXPERT
/// went missing from DIFFICULTIES once and eleven values went missing from
/// CATEGORIES, both silently, both for the same reason: a value added in one
/// place and not the other fails quietly. A failing test is the only version of
/// "remember to update both" that works.
const SCHEMA = readFileSync(
  join(__dirname, '..', '..', 'api', 'prisma', 'schema.prisma'),
  'utf8',
);

/// Pulls the members out of one `enum Name { ... }` block.
///
/// Deliberately simple: the block is matched up to the first closing brace,
/// and comment lines are dropped. Prisma enums cannot nest braces, so there is
/// nothing subtler to handle here.
function enumMembers(name: string): string[] {
  const block = new RegExp(`enum\\s+${name}\\s*\\{([^}]*)\\}`).exec(SCHEMA);
  if (!block) throw new Error(`enum ${name} not found in schema.prisma`);

  return block[1]
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('//') && !line.startsWith('///'));
}

describe('taxonomy matches the Prisma schema', () => {
  it('finds the schema at all', () => {
    // If the path breaks, every assertion below would throw rather than fail
    // with anything readable. Fail here instead, with the reason.
    expect(SCHEMA).toContain('enum Category');
  });

  it('lists every Category, in schema order', () => {
    expect(CATEGORIES).toEqual(enumMembers('Category'));
  });

  it('lists every Difficulty, in schema order', () => {
    expect(DIFFICULTIES).toEqual(enumMembers('Difficulty'));
  });

  it('lists every Language, in schema order', () => {
    expect(ALL_LANGUAGES).toEqual(enumMembers('Language'));
  });
});

describe('category labels', () => {
  it('labels every category', () => {
    // Belt and braces: Record<Category, string> already makes a missing key a
    // compile error, but that only holds while the key is literally absent. A
    // stray empty string would typecheck.
    for (const category of CATEGORIES) {
      expect(CATEGORY_LABELS[category]?.trim()).toBeTruthy();
    }
  });

  it('labels nothing that is not a category', () => {
    expect(Object.keys(CATEGORY_LABELS).sort()).toEqual([...CATEGORIES].sort());
  });

  it('writes out the spellings that de-snake-casing gets wrong', () => {
    expect(CATEGORY_LABELS.DATABASES_SQL).toBe('Databases & SQL');
    expect(CATEGORY_LABELS.GIT_GITHUB).toBe('Git & GitHub');
    expect(CATEGORY_LABELS.APIS).toBe('APIs');
    expect(CATEGORY_LABELS.DEVOPS).toBe('DevOps');
  });

  it('resolves a label for a plain string from the API', () => {
    expect(categoryLabel('DATABASES_SQL')).toBe('Databases & SQL');
    expect(categoryLabel('FRONTEND_ENGINEERING')).toBe('Frontend engineering');
  });

  it('falls back to the derived spelling rather than undefined', () => {
    // The scenario this file's opening comment promises: a category in the
    // database that this list has not caught up with must still render, and
    // must not crash the challenge list.
    expect(categoryLabel('SOMETHING_NEW')).toBe('Something new');
    expect(categoryLabel('')).toBe('');
  });

  it('offers one option per category, in the same order', () => {
    expect(CATEGORY_OPTIONS.map((o) => o.value)).toEqual([...CATEGORIES]);
    expect(CATEGORY_OPTIONS.map((o) => o.label)).toEqual(
      CATEGORIES.map((c) => CATEGORY_LABELS[c]),
    );
  });
});

describe('form defaults', () => {
  it('names categories that exist', () => {
    expect(CATEGORIES).toContain(DEFAULT_CATEGORY);
    expect(CATEGORIES).toContain(DEFAULT_MCQ_CATEGORY);
  });
});

describe('exactCategory', () => {
  it('accepts the literal enum name', () => {
    expect(exactCategory('FRONTEND_ENGINEERING')).toBe('FRONTEND_ENGINEERING');
    expect(exactCategory('  APIS  ')).toBe('APIS');
    expect(exactCategory('frontend_engineering')).toBe('FRONTEND_ENGINEERING');
  });

  it('refuses a near miss rather than resolving it', () => {
    // The whole point of having this alongside matchCategory. In the coding
    // importer these must be reported to the organizer, not guessed at.
    expect(exactCategory('Backend')).toBeNull();
    expect(exactCategory('Frontend Engineering')).toBeNull();
    expect(exactCategory('Databases')).toBeNull();
    expect(exactCategory('')).toBeNull();
    expect(exactCategory(null)).toBeNull();
  });
});

describe('matchCategory stays forgiving for hand-written documents', () => {
  it('resolves the categories that were previously unreachable', () => {
    // Each of these returned null before the list was completed, which is how
    // an import silently filed a question under the bulk default.
    expect(matchCategory('FRONTEND_ENGINEERING')).toBe('FRONTEND_ENGINEERING');
    expect(matchCategory('Frontend Engineering')).toBe('FRONTEND_ENGINEERING');
    expect(matchCategory('Testing')).toBe('TESTING');
    expect(matchCategory('APIs')).toBe('APIS');
    expect(matchCategory('Performance')).toBe('PERFORMANCE');
  });

  it('still resolves the ones it always did', () => {
    expect(matchCategory('Algorithms')).toBe('ALGORITHMS');
    expect(matchCategory('Databases')).toBe('DATABASES_SQL');
    expect(matchCategory('Backend')).toBe('BACKEND_ENGINEERING');
  });

  it('pins the one prefix ambiguity in the longer list', () => {
    // "Data" is a prefix of both DATA_STRUCTURES and DATABASES_SQL. Schema
    // order decides, and the bare word more likely means the former. Pinned so
    // that reordering the enum cannot change it unnoticed.
    expect(matchCategory('Data')).toBe('DATA_STRUCTURES');
    expect(matchCategory('Dev')).toBe('DEVOPS');
    expect(matchCategory('Debug')).toBe('DEBUGGING');
  });

  it('returns null for nonsense', () => {
    expect(matchCategory('Quantum Basket Weaving')).toBeNull();
    expect(matchCategory(null)).toBeNull();
  });
});

describe('matchDifficulty', () => {
  it('accepts every level, including EXPERT', () => {
    for (const level of DIFFICULTIES) {
      expect(matchDifficulty(level)).toBe(level);
      expect(matchDifficulty(level.toLowerCase())).toBe(level);
    }
  });

  it('does not prefix-match', () => {
    // Unlike matchCategory. "Exp" must not reach EXPERT, because a difficulty
    // is a short closed set where a near miss is a typo, not an abbreviation.
    expect(matchDifficulty('Exp')).toBeNull();
    expect(matchDifficulty('Very hard')).toBeNull();
  });
});

describe('MAX_TEAM_SIZE', () => {
  it('matches the ceiling the API enforces', () => {
    // The web only displays it — the API is what refuses a sixth member — so a
    // drift here shows a team "4 / 5" while the server rejects a fifth.
    const source = readFileSync(
      join(__dirname, '..', '..', 'api', 'src', 'teams', 'team-size.ts'),
      'utf8',
    );

    const match = source.match(/export const MAX_TEAM_SIZE = (\d+)/);
    if (!match) throw new Error('MAX_TEAM_SIZE not found in team-size.ts');

    expect(MAX_TEAM_SIZE).toBe(Number(match[1]));
  });
});
