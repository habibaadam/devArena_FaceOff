/// Building the create-request body for an imported challenge, and choosing
/// which endpoint it goes to.
///
/// This exists because a debugging question and a coding question arrive in the
/// *same* two files and differ only by the presence of `bugReport` in the
/// sidecar, but they are created through different endpoints with different
/// field names. The review screen used to POST every draft to
/// `/challenges/coding`, so a debugging question was created as a coding
/// challenge and its bug report, failing output and context files were dropped
/// on the floor with no error anywhere.
///
/// The input type is declared here rather than imported from the review page:
/// that page is a `'use client'` component, and importing from it would pull
/// React into what is otherwise a pure unit test.

export interface ImportCase {
  stdin: string;
  expectedOutput: string;
  isHidden: boolean;
  weight?: number;
}

export interface ImportDraft {
  index: number;
  id: string;
  prose: {
    title: string | null;
    points: number | null;
    statement: string | null;
    inputFormat: string | null;
    outputFormat: string | null;
    constraints: string | null;
  } | null;
  code: {
    starterCode: Record<string, string>;
    referenceSolution: Record<string, string>;
    limits?: { cpuTimeLimit?: number; memoryLimitKb?: number };
    testCases: ImportCase[];
    bugReport?: string;
    failingTestOutput?: string;
    contextFiles?: Record<string, string>;
  } | null;
  category: string | null;
  difficulty: string | null;
  languages: string[];
  debugging: boolean;
}

interface SharedFields {
  title?: string;
  category?: string;
  difficulty?: string;
  points?: number;
  competitionId?: string;
  cpuTimeLimit?: number;
  memoryLimitKb?: number;
  testCases?: ImportCase[];
}

export interface CodingBody extends SharedFields {
  statement?: string;
  inputFormat?: string;
  outputFormat?: string;
  constraints?: string;
  starterCode?: Record<string, string>;
  maxFileSizeKb?: number;
}

export interface DebuggingBody extends SharedFields {
  bugReport?: string;
  failingTestOutput?: string;
  brokenCode?: Record<string, string>;
  contextFiles?: Record<string, string>;
}

/// `joinCodingImport` has already decided this, by the presence of a bug
/// report. Reading its answer rather than re-deriving it keeps one definition.
export function challengeRoute(draft: ImportDraft): '/challenges/coding' | '/challenges/debugging' {
  return draft.debugging ? '/challenges/debugging' : '/challenges/coding';
}

const cases = (draft: ImportDraft): ImportCase[] | undefined =>
  draft.code?.testCases.map((c) => ({
    stdin: c.stdin,
    expectedOutput: c.expectedOutput,
    isHidden: c.isHidden,
    ...(c.weight ? { weight: c.weight } : {}),
  }));

const shared = (draft: ImportDraft, competitionId: string | undefined): SharedFields => ({
  title: draft.prose?.title ?? undefined,
  category: draft.category ?? undefined,
  difficulty: draft.difficulty ?? undefined,
  points: draft.prose?.points ?? undefined,
  ...(competitionId ? { competitionId } : {}),
  ...(draft.code?.limits ?? {}),
  testCases: cases(draft),
});

export function codingBody(draft: ImportDraft, competitionId: string | undefined): CodingBody {
  return {
    ...shared(draft, competitionId),
    statement: draft.prose?.statement ?? undefined,
    ...(draft.prose?.inputFormat ? { inputFormat: draft.prose.inputFormat } : {}),
    ...(draft.prose?.outputFormat ? { outputFormat: draft.prose.outputFormat } : {}),
    ...(draft.prose?.constraints ? { constraints: draft.prose.constraints } : {}),
    ...(draft.code && Object.keys(draft.code.starterCode).length > 0
      ? { starterCode: draft.code.starterCode }
      : {}),
  };
}

/// `brokenCode` is the API's name for what the sidecar calls `starterCode`. The
/// spec is explicit that a debugging question's starter code IS the broken
/// source, not a scaffold, so this is a rename and not a different field.
///
/// An empty `contextFiles` is omitted rather than sent as `{}`: the column is
/// nullable and an empty object would record "this question has context files"
/// when it has none.
export function debuggingBody(
  draft: ImportDraft,
  competitionId: string | undefined,
): DebuggingBody {
  const contextFiles = draft.code?.contextFiles;
  return {
    ...shared(draft, competitionId),
    bugReport: draft.code?.bugReport,
    failingTestOutput: draft.code?.failingTestOutput,
    brokenCode: draft.code?.starterCode,
    ...(contextFiles && Object.keys(contextFiles).length > 0 ? { contextFiles } : {}),
  };
}
