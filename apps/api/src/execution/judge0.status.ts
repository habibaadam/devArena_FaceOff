import { ExecutionOutcome, Language } from '@prisma/client';

/// Judge0 status ids, mapped in one place so the rest of the codebase never deals
/// in magic numbers. Reference: Judge0 CE `GET /statuses`.
export const JUDGE0_STATUS = {
  IN_QUEUE: 1,
  PROCESSING: 2,
  ACCEPTED: 3,
  WRONG_ANSWER: 4,
  TIME_LIMIT_EXCEEDED: 5,
  COMPILATION_ERROR: 6,
  RUNTIME_ERROR_SIGSEGV: 7,
  RUNTIME_ERROR_SIGXFSZ: 8,
  RUNTIME_ERROR_SIGFPE: 9,
  RUNTIME_ERROR_SIGABRT: 10,
  RUNTIME_ERROR_NZEC: 11,
  RUNTIME_ERROR_OTHER: 12,
  INTERNAL_ERROR: 13,
  EXEC_FORMAT_ERROR: 14,
} as const;

const OUTCOME_BY_STATUS: Record<number, ExecutionOutcome> = {
  [JUDGE0_STATUS.ACCEPTED]: ExecutionOutcome.ACCEPTED,
  [JUDGE0_STATUS.WRONG_ANSWER]: ExecutionOutcome.WRONG_ANSWER,
  [JUDGE0_STATUS.TIME_LIMIT_EXCEEDED]: ExecutionOutcome.TIME_LIMIT_EXCEEDED,
  [JUDGE0_STATUS.COMPILATION_ERROR]: ExecutionOutcome.COMPILATION_ERROR,
  // Judge0 has no distinct out-of-memory status; an exhausted memory limit
  // surfaces as SIGSEGV or NZEC, so both map to a runtime error.
  [JUDGE0_STATUS.RUNTIME_ERROR_SIGSEGV]: ExecutionOutcome.RUNTIME_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_SIGXFSZ]: ExecutionOutcome.RUNTIME_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_SIGFPE]: ExecutionOutcome.RUNTIME_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_SIGABRT]: ExecutionOutcome.RUNTIME_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_NZEC]: ExecutionOutcome.RUNTIME_ERROR,
  [JUDGE0_STATUS.RUNTIME_ERROR_OTHER]: ExecutionOutcome.RUNTIME_ERROR,
  [JUDGE0_STATUS.INTERNAL_ERROR]: ExecutionOutcome.INTERNAL_ERROR,
  [JUDGE0_STATUS.EXEC_FORMAT_ERROR]: ExecutionOutcome.INTERNAL_ERROR,
};

export function toOutcome(statusId: number): ExecutionOutcome {
  return OUTCOME_BY_STATUS[statusId] ?? ExecutionOutcome.INTERNAL_ERROR;
}

export function isTerminal(statusId: number): boolean {
  return statusId !== JUDGE0_STATUS.IN_QUEUE && statusId !== JUDGE0_STATUS.PROCESSING;
}

/// Only a status of ACCEPTED counts as a passing test case.
export function isPass(statusId: number): boolean {
  return statusId === JUDGE0_STATUS.ACCEPTED;
}

/// A platform fault rather than a fault in the participant's code. These must not
/// count against the participant.
///
/// An unrecognised status counts as one too, and must: `toOutcome` already maps
/// anything unknown to INTERNAL_ERROR, but this predicate listed only the two
/// known ids. A status Judge0 added after this map was written was therefore
/// *recorded* as a platform error while being *scored* as a failed test — the
/// participant lost the points and nothing retried. The two functions now agree
/// by construction: a status with no outcome of its own is a fault on our side.
export function isPlatformFault(statusId: number): boolean {
  if (statusId === JUDGE0_STATUS.INTERNAL_ERROR) return true;
  if (statusId === JUDGE0_STATUS.EXEC_FORMAT_ERROR) return true;

  // Unknown, and not merely pending — IN_QUEUE and PROCESSING are absent from
  // the outcome map by design and are handled by isTerminal.
  return isTerminal(statusId) && !(statusId in OUTCOME_BY_STATUS);
}

/// Judge0 CE language ids. Verify against `GET /languages` on the deployed
/// instance — ids differ between Judge0 releases.
/// Judge0 CE language ids, each paired with the name it must resolve to on the
/// deployed instance.
///
/// The name is here as DATA, not as a comment. It used to be a comment, next to
/// an instruction to verify the ids by hand against `GET /languages` — and
/// nothing could act on either. `Judge0Client.languages()` existed with zero
/// callers for exactly that reason.
///
/// Why it matters: ids are positions in one instance's language table, not
/// stable identifiers. After a Judge0 upgrade a stale id either stops existing
/// or, worse, points at a different language. Judge0 answers a bad id with a
/// 4xx, which `Judge0Client.request()` turns into a deliberately non-retryable
/// `Judge0RequestError` — so every submission in the round fails instantly and
/// nothing warned anyone. The health check now reads this map and compares.
///
/// Verified against the deployed instance (CE 1.13.1) on 2026-11-01: all eight
/// resolve to the names below.
const JUDGE0_LANGUAGES: Record<Language, { id: number; name: string }> = {
  [Language.PYTHON]: { id: 71, name: 'Python (3.8.1)' },
  [Language.JAVASCRIPT]: { id: 63, name: 'JavaScript (Node.js 12.14.0)' },
  [Language.TYPESCRIPT]: { id: 74, name: 'TypeScript (3.7.4)' },
  [Language.JAVA]: { id: 62, name: 'Java (OpenJDK 13.0.1)' },
  [Language.CPP]: { id: 54, name: 'C++ (GCC 9.2.0)' },
  [Language.C]: { id: 50, name: 'C (GCC 9.2.0)' },
  [Language.GO]: { id: 60, name: 'Go (1.13.5)' },
  [Language.CSHARP]: { id: 51, name: 'C# (Mono 6.6.0.161)' },
};

/// What the execution path actually submits. Derived rather than written twice,
/// so an id cannot be corrected in one place and left stale in the other.
export const LANGUAGE_IDS: Record<Language, number> = Object.fromEntries(
  Object.entries(JUDGE0_LANGUAGES).map(([language, { id }]) => [language, id]),
) as Record<Language, number>;

/// The family of a Judge0 language name: everything before the version
/// parenthesis. "Python (3.8.1)" is the Python family.
///
/// The distinction carries the severity. A changed family means an id now points
/// at a different language, which breaks every submission and must take the
/// health check down. A changed version is a real change worth surfacing — the
/// question bank is written against specific runtimes — but code still compiles
/// and runs, so it is reported rather than treated as an outage.
const family = (name: string): string => name.split('(')[0].trim().toLowerCase();

export interface LanguageDrift {
  language: Language;
  id: number;
  expected: string;
  /// Absent when the id no longer exists on the instance at all.
  actual: string | null;
  kind: 'missing' | 'wrong-language' | 'version-changed';
}

/// Compares the pinned ids against an instance's `GET /languages` response.
///
/// Returns every disagreement, so one call reports all of them rather than
/// stopping at the first.
export function languageDrift(
  live: readonly { id: number; name: string }[],
): LanguageDrift[] {
  const byId = new Map(live.map((entry) => [entry.id, entry.name]));
  const drift: LanguageDrift[] = [];

  for (const [language, { id, name }] of Object.entries(JUDGE0_LANGUAGES) as [
    Language,
    { id: number; name: string },
  ][]) {
    const actual = byId.get(id) ?? null;

    if (actual === null) {
      drift.push({ language, id, expected: name, actual, kind: 'missing' });
    } else if (family(actual) !== family(name)) {
      drift.push({ language, id, expected: name, actual, kind: 'wrong-language' });
    } else if (actual !== name) {
      drift.push({ language, id, expected: name, actual, kind: 'version-changed' });
    }
  }

  return drift;
}

/// Drift that stops code running at all, as opposed to drift worth knowing.
export const isBreaking = (drift: LanguageDrift): boolean => drift.kind !== 'version-changed';

/// What a participant sees in the language picker.
export const LANGUAGE_LABELS: Record<Language, string> = {
  [Language.PYTHON]: 'Python 3',
  [Language.JAVASCRIPT]: 'JavaScript',
  [Language.TYPESCRIPT]: 'TypeScript',
  [Language.JAVA]: 'Java',
  [Language.CPP]: 'C++',
  [Language.C]: 'C',
  [Language.GO]: 'Go',
  [Language.CSHARP]: 'C#',
};

export function humanMessage(outcome: ExecutionOutcome): string {
  switch (outcome) {
    case ExecutionOutcome.ACCEPTED:
      return 'Passed';
    case ExecutionOutcome.WRONG_ANSWER:
      return 'Output did not match the expected result';
    case ExecutionOutcome.TIME_LIMIT_EXCEEDED:
      return 'Took too long — check for an infinite loop or an inefficient algorithm';
    case ExecutionOutcome.MEMORY_LIMIT_EXCEEDED:
      return 'Used too much memory';
    case ExecutionOutcome.COMPILATION_ERROR:
      return 'Your code failed to compile';
    case ExecutionOutcome.RUNTIME_ERROR:
      return 'Your code crashed while running';
    case ExecutionOutcome.INTERNAL_ERROR:
      return 'The grading service hit a problem — this is not your fault';
  }
}
