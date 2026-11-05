import { Category, Difficulty, Language } from '@prisma/client';
import type { CodingDraft, CodingWarning } from './coding-parser';
import type { SidecarQuestion } from './coding-sidecar';

/// Joins the PDF prose to the JSON sidecar on question id, and reports every
/// disagreement between them.
///
/// This is where most of the value of the two-file format is realised. A missing
/// half, a language declared but not supplied, a test case that would be refused
/// at create time: all of it is visible here, before anything is written.

export type JoinWarning =
  | CodingWarning
  | 'NO_SIDECAR_ENTRY'
  | 'ORPHAN_SIDECAR_ENTRY'
  | 'NO_VISIBLE_TEST'
  | 'NO_HIDDEN_TEST'
  | 'LANGUAGE_WITHOUT_STARTER'
  | 'LANGUAGE_WITHOUT_SOLUTION'
  | 'STARTER_WITHOUT_LANGUAGE'
  | 'TRAILING_WHITESPACE'
  | 'NONDETERMINISM_SUSPECTED';

export interface JoinedQuestion {
  index: number;
  id: string;
  /// From the PDF. Null for an orphan sidecar entry.
  prose: CodingDraft | null;
  /// From the JSON. Null when the PDF named a question the sidecar lacks.
  code: SidecarQuestion | null;
  /// Resolved against the Prisma enums. Null means the document's value did not
  /// match one, which is reported as UNKNOWN_CATEGORY or UNKNOWN_DIFFICULTY.
  category: Category | null;
  difficulty: Difficulty | null;
  languages: Language[];
  /// True when this is a debugging challenge, decided by the sidecar carrying a
  /// bug report rather than by anything in the prose.
  debugging: boolean;
  warnings: JoinWarning[];
}

export interface CodingImportPreview {
  questions: JoinedQuestion[];
  summary: {
    found: number;
    ready: number;
    needingAttention: number;
    skippedLines: number;
  };
}

/// Values that cannot be a function of stdin. Advisory: a question mentioning
/// `random` in a comment is flagged and is probably fine, which is the right
/// trade for the mistake that most often reaches a live round.
const NONDETERMINISM = /\b(?:time\(|now\(|uuid|random|Math\.random|Date\.|datetime\.)/i;

export function joinCodingImport(
  drafts: CodingDraft[],
  sidecarQuestions: SidecarQuestion[],
  skippedLines: number,
): CodingImportPreview {
  const byId = new Map(sidecarQuestions.map((q) => [q.id.toLowerCase(), q]));
  const claimed = new Set<string>();

  const questions: JoinedQuestion[] = drafts.map((draft) => {
    const key = draft.id.toLowerCase();
    const code = byId.get(key) ?? null;
    if (code) claimed.add(key);
    return build(draft.index, draft.id, draft, code);
  });

  // Sidecar entries the PDF never named. Kept rather than dropped: an author who
  // mistyped one id should see both halves, not silently lose one.
  for (const entry of sidecarQuestions) {
    if (claimed.has(entry.id.toLowerCase())) continue;
    questions.push(build(questions.length, entry.id, null, entry));
  }

  const needingAttention = questions.filter((q) => q.warnings.length > 0).length;

  return {
    questions,
    summary: {
      found: questions.length,
      ready: questions.length - needingAttention,
      needingAttention,
      skippedLines,
    },
  };
}

function build(
  index: number,
  id: string,
  prose: CodingDraft | null,
  code: SidecarQuestion | null,
): JoinedQuestion {
  const warnings: JoinWarning[] = prose ? [...prose.warnings] : [];

  if (prose && !code) warnings.push('NO_SIDECAR_ENTRY');
  if (code && !prose) warnings.push('ORPHAN_SIDECAR_ENTRY');

  // A debugging question is recognised by its bug report, and needs a different
  // set of fields: the report and the failing output ARE its contract, so it
  // has no input or output format to state. A coding question needs both.
  //
  // Assumed to be coding when the sidecar half is missing, which is the common
  // case; NO_SIDECAR_ENTRY already says the question is incomplete.
  const debugging = Boolean(code?.bugReport);

  const hasCommon =
    prose?.title &&
    prose.category &&
    prose.difficulty &&
    prose.points !== null &&
    prose.languages.length > 0;

  const hasFormat = debugging
    ? Boolean(code?.bugReport && code.failingTestOutput)
    : Boolean(prose?.statement && prose.inputFormat && prose.outputFormat);

  if (prose && !(hasCommon && hasFormat)) warnings.push('MISSING_FIELD');

  const category = prose ? matchEnum(Category, prose.category) : null;
  const difficulty = prose ? matchEnum(Difficulty, prose.difficulty) : null;

  if (prose?.category && !category) warnings.push('UNKNOWN_CATEGORY');
  if (prose?.difficulty && !difficulty) warnings.push('UNKNOWN_DIFFICULTY');

  // Exact matching, unlike the MCQ importer's forgiving prefix match. The
  // delivery format states the literal enum name, so a near-miss is an author's
  // mistake to be told about rather than a prose variant to resolve.
  const languages: Language[] = [];
  for (const name of prose?.languages ?? []) {
    const language = matchEnum(Language, name);
    if (language) languages.push(language);
    else warnings.push('UNKNOWN_LANGUAGE');
  }

  if (code) {
    for (const language of languages) {
      if (!code.starterCode[language]) warnings.push('LANGUAGE_WITHOUT_STARTER');
      if (!code.referenceSolution[language]) warnings.push('LANGUAGE_WITHOUT_SOLUTION');
    }

    // The reverse: code supplied for a language the round will never offer,
    // which usually means the LANGUAGES line is wrong rather than the code.
    for (const supplied of Object.keys(code.starterCode)) {
      if (!languages.includes(supplied as Language)) warnings.push('STARTER_WITHOUT_LANGUAGE');
    }

    if (!code.testCases.some((c) => !c.isHidden)) warnings.push('NO_VISIBLE_TEST');
    if (!code.testCases.some((c) => c.isHidden)) warnings.push('NO_HIDDEN_TEST');

    // The commonest cause of a correct-looking solution failing. The judge
    // forgives a trailing newline but nothing else, and an author cannot see
    // the difference in their editor.
    if (code.testCases.some((c) => c.expectedOutput !== c.expectedOutput.replace(/[ \t]+$/gm, ''))) {
      warnings.push('TRAILING_WHITESPACE');
    }

    const surfaces = [
      ...Object.values(code.starterCode),
      ...Object.values(code.referenceSolution),
      ...code.testCases.map((c) => c.expectedOutput),
    ];
    if (surfaces.some((text) => NONDETERMINISM.test(text))) {
      warnings.push('NONDETERMINISM_SUSPECTED');
    }
  }

  return {
    index,
    id,
    prose,
    code,
    category,
    difficulty,
    languages,
    debugging,
    // De-duplicated: a question declaring three languages with no starter code
    // should say so once, not three times.
    warnings: [...new Set(warnings)],
  };
}

/// Exact match against a Prisma enum, case-insensitively and ignoring
/// surrounding space. Returns null rather than guessing.
function matchEnum<T extends Record<string, string>>(
  members: T,
  value: string | null,
): T[keyof T] | null {
  if (!value) return null;
  const candidate = value.trim().toUpperCase();
  const hit = Object.values(members).find((member) => member === candidate);
  return (hit as T[keyof T]) ?? null;
}
