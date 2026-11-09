/// Making sure a verification result lands on the thing it verified.
///
/// `verify()` awaits for a long time. A rate-limited dry run waits out a full
/// 61 second window, and a bank of 25 hits that wait twice, so the interval
/// between "start checking this draft" and "write the result" is now long enough
/// for an organizer to do something in. They can edit a test case, which
/// correctly resets the card to `unverified`, and the late result then wrote
/// `passed` on top of it: a green badge on code the judge never ran, in a
/// screen whose whole job is to say which questions the judge has seen.
///
/// Re-reading the files in that window was worse. `patchDraft` writes by array
/// index, so the in-flight result landed on whichever question now sat there.
///
/// The cure is not to forbid editing, which would make a minute-long wait feel
/// like a locked screen. It is to remember exactly what was run and refuse to
/// write the verdict onto anything else.

import type { Verdict } from './verdict';

/// The part of a draft this module needs. Declared here rather than imported
/// from the review page, which is a `'use client'` component: `lib/` does not
/// depend on `app/`.
export interface Verifiable {
  id: string;
  languages: string[];
  debugging: boolean;
  code: {
    starterCode: Record<string, string>;
    referenceSolution: Record<string, string>;
    limits?: { cpuTimeLimit?: number; memoryLimitKb?: number };
    testCases: { stdin: string; expectedOutput: string; isHidden: boolean }[];
  } | null;
  verdict: Verdict;
}

/// Everything the judge is actually given for this draft, and nothing else.
///
/// Deliberately narrow. The bug report, the failing output and the context
/// files are shown to participants but never executed, so editing one must not
/// throw away a verdict. Only the language that is run, its two sources, the
/// cases and the limits count, plus the id so that a different question at the
/// same index never matches.
export function verifiedInputs(draft: Verifiable): string {
  const language = draft.languages[0];
  const code = draft.code;

  return JSON.stringify([
    draft.id,
    language,
    code?.referenceSolution?.[language] ?? null,
    draft.debugging ? (code?.starterCode?.[language] ?? null) : null,
    code?.limits ?? null,
    code?.testCases.map((c) => [c.stdin, c.expectedOutput]) ?? null,
  ]);
}

/// Writes `verdict` onto the draft at `index` only if it is still the draft that
/// was run. Otherwise returns the list untouched.
///
/// A dropped verdict is not an error and not a loss: whatever changed the draft
/// has already reset it to `unverified`, which is the honest state for code that
/// was edited after it was last checked.
export function settleVerdict<T extends Verifiable>(
  items: T[],
  index: number,
  fingerprint: string,
  verdict: Verdict,
): T[] {
  const current = items[index];
  if (!current) return items;

  if (verifiedInputs(current) !== fingerprint) {
    // Stale. Normally the edit that made it stale has already reset the card, so
    // there is nothing to do. But a card still marked `verifying` would stay
    // that way for good, since the result that was going to move it on has just
    // been dropped, and Create is blocked while anything is verifying. Release
    // it. Any other state is left exactly as the edit put it.
    if (current.verdict.state !== 'verifying') return items;
    return items.map((item, i) =>
      i === index ? { ...item, verdict: { state: 'unverified' } as Verdict } : item,
    );
  }

  return items.map((item, i) => (i === index ? { ...item, verdict } : item));
}
