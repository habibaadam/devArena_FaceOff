/// One source of truth for challenge taxonomy. A value in the database with no
/// label here renders as a raw enum string in front of an organizer.

/// Every member of the Prisma `Category` enum, in schema order.
///
/// This list was short of eleven values for a while — FRONTEND_ENGINEERING,
/// APIS, TESTING, DEBUGGING, PERFORMANCE and the rest. The effect was not a
/// missing dropdown entry but a silent one: `matchCategory('FRONTEND_ENGINEERING')`
/// found no exact match, found no prefix match, returned null, and an import
/// fell back to whatever bulk default happened to be selected. Questions landed
/// in the wrong category with no warning anywhere.
///
/// taxonomy.spec.ts now reads schema.prisma and fails if the two drift again.
/// A comment asking the next person to remember is exactly what failed the
/// first time, so the check is a test rather than a note.
export const CATEGORIES = [
  'PROGRAMMING_FUNDAMENTALS',
  'ALGORITHMS',
  'DATA_STRUCTURES',
  'BACKEND_ENGINEERING',
  'FRONTEND_ENGINEERING',
  'APIS',
  'DATABASES_SQL',
  'DEBUGGING',
  'TESTING',
  'GIT_GITHUB',
  'DEVOPS',
  'CLOUD',
  'SECURITY',
  'SYSTEM_DESIGN',
  'SOFTWARE_ARCHITECTURE',
  'ENGINEERING_PRACTICES',
  'PERFORMANCE',
] as const;

export type Category = (typeof CATEGORIES)[number];

/// Written out rather than derived by de-snake-casing, which produces
/// "Databases sql", "Git github", "Apis" and "Devops".
///
/// Typed as a complete `Record<Category, string>` on purpose: adding a value to
/// CATEGORIES without a label here is a compile error. That covers drift
/// *within* this file; the spec covers drift against the schema.
export const CATEGORY_LABELS: Record<Category, string> = {
  PROGRAMMING_FUNDAMENTALS: 'Programming fundamentals',
  ALGORITHMS: 'Algorithms',
  DATA_STRUCTURES: 'Data structures',
  BACKEND_ENGINEERING: 'Backend engineering',
  FRONTEND_ENGINEERING: 'Frontend engineering',
  APIS: 'APIs',
  DATABASES_SQL: 'Databases & SQL',
  DEBUGGING: 'Debugging',
  TESTING: 'Testing',
  GIT_GITHUB: 'Git & GitHub',
  DEVOPS: 'DevOps',
  CLOUD: 'Cloud',
  SECURITY: 'Security',
  SYSTEM_DESIGN: 'System design',
  SOFTWARE_ARCHITECTURE: 'Software architecture',
  ENGINEERING_PRACTICES: 'Engineering practices',
  PERFORMANCE: 'Performance',
};

/// Select options with the written labels. Use this rather than
/// `asOptions(CATEGORIES)`, which falls back to the derived spelling.
export const CATEGORY_OPTIONS: { value: Category; label: string }[] = CATEGORIES.map((value) => ({
  value,
  label: CATEGORY_LABELS[value],
}));

/// Form defaults, named rather than indexed. `CATEGORIES[0]` and `[1]` were
/// correct while the list was hand-ordered, but the order now follows the
/// schema — so a reordered enum would silently change which category a form
/// opens on.
export const DEFAULT_CATEGORY: Category = 'PROGRAMMING_FUNDAMENTALS';
export const DEFAULT_MCQ_CATEGORY: Category = 'ALGORITHMS';

/// Must match the Prisma `Difficulty` enum exactly.
///
/// EXPERT was added to the database in the Phase C taxonomy migration but never
/// here, so for a while the organizer selects could not offer it and
/// `matchDifficulty('Expert')` returned null — a bulk import of Expert
/// questions was silently downgraded to whatever the bulk default happened to
/// be. Adding a value in one place and not the other fails quietly, which is
/// why they are worth checking together.
export const DIFFICULTIES = ['BEGINNER', 'EASY', 'MEDIUM', 'HARD', 'EXPERT'] as const;

export type Difficulty = (typeof DIFFICULTIES)[number];

/// Enum values are SCREAMING_SNAKE; people are not.
export const label = (value: string): string =>
  value
    .toLowerCase()
    .replace(/_/g, ' ')
    .replace(/^\w/, (c) => c.toUpperCase());

export const asOptions = (values: readonly string[]) =>
  values.map((value) => ({ value, label: label(value) }));

/// A category's written label, for values that arrive from the API as plain
/// strings rather than as the `Category` union.
///
/// Falls back to the derived spelling rather than rendering `undefined`, which
/// is the behaviour this file's opening comment promises: a value in the
/// database with no label here shows as a raw enum string in front of an
/// organizer. Ugly, but legible, and it cannot crash the list.
export const categoryLabel = (value: string): string =>
  CATEGORY_LABELS[value as Category] ?? label(value);

/// Maps free text from an imported document onto an enum value. Forgiving,
/// because papers say "Algorithms"; returns null rather than guessing, so an
/// unrecognised category falls back to the organizer's bulk selection.
///
/// Prefix matching is order-dependent, and the list is now seventeen long
/// rather than six. The one ambiguity worth knowing: "Data" reaches
/// DATA_STRUCTURES rather than DATABASES_SQL, because it comes first in schema
/// order. That is the likelier reading of the bare word, and "Databases"
/// reaches DATABASES_SQL as you would expect — both are pinned in the spec.
/// What a paper calls a topic, against what the platform calls it.
///
/// Prefix matching gets "Databases" to DATABASES_SQL, but it cannot get
/// "Version Control" to GIT_GITHUB — there is no shared prefix. Every one of
/// these was found in a real submitted question bank, where five of the eight
/// topic names matched nothing and silently took the organizer's bulk default
/// instead. An alias is a judgement about someone else's taxonomy, so the
/// review screen still shows what was chosen and lets it be changed.
const CATEGORY_ALIASES: Record<string, Category> = {
  version_control: 'GIT_GITHUB',
  git: 'GIT_GITHUB',
  software_design: 'SOFTWARE_ARCHITECTURE',
  design_patterns: 'SOFTWARE_ARCHITECTURE',
  oop: 'PROGRAMMING_FUNDAMENTALS',
  object_oriented_programming: 'PROGRAMMING_FUNDAMENTALS',
  programming_languages: 'PROGRAMMING_FUNDAMENTALS',
  sdlc: 'ENGINEERING_PRACTICES',
  software_development_lifecycle: 'ENGINEERING_PRACTICES',
  agile: 'ENGINEERING_PRACTICES',
  linux: 'DEVOPS',
  shell: 'DEVOPS',
  networking: 'CLOUD',
};

export function matchCategory(input: string | null): Category | null {
  if (!input) return null;

  const normalized = input.trim().toLowerCase().replace(/[\s&-]+/g, '_');

  const exact = CATEGORIES.find((c) => c.toLowerCase() === normalized);
  if (exact) return exact;

  const alias = CATEGORY_ALIASES[normalized];
  if (alias) return alias;

  // "Databases" should reach DATABASES_SQL, "Backend" reach BACKEND_ENGINEERING.
  const partial = CATEGORIES.find(
    (c) => c.toLowerCase().startsWith(normalized) || normalized.startsWith(c.toLowerCase()),
  );
  return partial ?? null;
}

/// Exact enum matching, for the coding-question importer.
///
/// Separate from matchCategory on purpose. Forgiving matching is right for a
/// prose document somebody typed by hand, and wrong for a field whose delivery
/// format spells out the literal enum name: there, a near-miss means the author
/// made a mistake and should be told, not quietly resolved to a neighbour.
/// Returns null so the caller can raise UNKNOWN_CATEGORY.
export function exactCategory(input: string | null): Category | null {
  if (!input) return null;

  const candidate = input.trim().toUpperCase();
  return CATEGORIES.find((c) => c === candidate) ?? null;
}

/// Already exact — it upper-cases and then compares whole strings, with no
/// prefix fallback. So there is no `exactDifficulty` counterpart to
/// `exactCategory`; the coding importer can call this one directly.
export function matchDifficulty(input: string | null): Difficulty | null {
  if (!input) return null;

  const normalized = input.trim().toUpperCase();
  return DIFFICULTIES.find((d) => d === normalized) ?? null;
}

/// Participant-facing language names, mirroring LANGUAGE_LABELS in
/// apps/api/src/execution/judge0.status.ts.
export const LANGUAGE_LABELS: Record<string, string> = {
  PYTHON: 'Python 3',
  JAVASCRIPT: 'JavaScript',
  TYPESCRIPT: 'TypeScript',
  JAVA: 'Java',
  CPP: 'C++',
  C: 'C',
  GO: 'Go',
  CSHARP: 'C#',
};

export const ALL_LANGUAGES = [
  'PYTHON',
  'JAVASCRIPT',
  'TYPESCRIPT',
  'JAVA',
  'CPP',
  'C',
  'GO',
  'CSHARP',
] as const;

/// What each kind of challenge is called in the interface, rather than its enum
/// name. A round holds challenges of any kind, so this labels the challenge,
/// never the round: a round is named by the organizer.
export const CHALLENGE_TYPE_NAME: Record<string, string> = {
  MCQ: 'Question',
  CODING: 'Coding problem',
  DEBUGGING: 'Bug hunt',
};

/// What a PART of a round is called: the group of challenges of one kind that
/// a participant starts, and times, together.
///
/// Distinct from CHALLENGE_TYPE_NAME, which names one challenge. A round holds
/// up to three parts, each with its own clock, so the plural is what a
/// participant reads on the hub and on a Start panel.
export const SEGMENT_LABEL: Record<string, string> = {
  MCQ: 'Question set',
  CODING: 'Coding problems',
  DEBUGGING: 'Bug hunts',
};

/// Which workspace serves each kind of challenge. The round hub links out to
/// these; nothing else should need to know the mapping.
export const CHALLENGE_PATH: Record<string, string> = {
  MCQ: 'mcq',
  CODING: 'coding',
  DEBUGGING: 'debugging',
};

/// What a round holds, in words: "6 questions · 2 coding problems".
///
/// A round is a list of challenges of any kind, so there is no single noun for
/// its contents any more. Falls back to a bare count when the server has not
/// sent the breakdown, which keeps older cached responses readable rather than
/// rendering "undefined".
///
/// Keyed on strings rather than ChallengeType because lib/types.ts imports from
/// this file, and the other direction would be a cycle.
export function describeContents(
  counts: Partial<Record<string, number>> | undefined,
  total: number,
): string {
  const parts: string[] = [];

  const push = (n: number | undefined, one: string, many: string) => {
    if (!n) return;
    parts.push(`${n} ${n === 1 ? one : many}`);
  };

  push(counts?.MCQ, 'question', 'questions');
  push(counts?.CODING, 'coding problem', 'coding problems');
  push(counts?.DEBUGGING, 'bug hunt', 'bug hunts');

  if (parts.length === 0) return `${total} ${total === 1 ? 'challenge' : 'challenges'}`;

  return parts.join(' · ');
}

/// How many people a team may hold.
///
/// Duplicated from `apps/api/src/teams/team-size.ts`, which is the source of
/// truth and the only place that enforces it; there is no shared package to put
/// it in. `taxonomy.spec.ts` reads that file and fails if the two drift, the
/// same way it guards the enums against `schema.prisma`.
export const MAX_TEAM_SIZE = 5;
