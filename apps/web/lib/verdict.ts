/// Turning a dry run into a verdict on an imported question.
///
/// A coding question needs one thing proven: the reference solution passes
/// every case. A debugging question needs two, and the second is the one that
/// was missing everywhere — `tools/verify_coding_questions.py` runs only the
/// reference solution, and the review screen only ever ran that too. If the
/// broken code happens to pass every case, the question hands out full marks
/// to anyone who submits the starter untouched, and nothing anywhere said so.

export type DryRunOutcome =
  | { available: true; results: { index: number; passed: boolean; outcome: string }[] }
  | { available: false; reason: string };

/// `unavailable` is deliberately distinct from `failed`: Judge0 does not run
/// locally and the tunnel can drop, so "could not check" must not read as "this
/// question is broken". Import is allowed on `unavailable` and refused on
/// `failed` and on `bug-absent`.
export type Verdict =
  | { state: 'unverified' }
  | { state: 'verifying' }
  | { state: 'passed'; passed: number; total: number }
  | { state: 'failed'; passed: number; total: number; firstFailure: string }
  | { state: 'bug-absent'; total: number }
  | { state: 'unavailable'; reason: string };

function graded(run: Extract<DryRunOutcome, { available: true }>): Verdict {
  const failures = run.results.filter((r) => !r.passed);
  if (failures.length === 0) {
    return { state: 'passed', passed: run.results.length, total: run.results.length };
  }
  return {
    state: 'failed',
    passed: run.results.length - failures.length,
    total: run.results.length,
    // Numbered from one, because that is how the cases are labelled on screen.
    firstFailure: `case ${failures[0].index + 1}: ${failures[0].outcome}`,
  };
}

export function codingVerdict(run: DryRunOutcome): Verdict {
  if (!run.available) return { state: 'unavailable', reason: run.reason };
  if (run.results.length === 0) {
    return { state: 'unavailable', reason: 'The judge returned no results.' };
  }
  return graded(run);
}

/// `fixed` is the reference solution, `broken` is the starter code the
/// participant opens the editor to.
///
/// The fixed run is judged first. A question whose own fix does not pass is
/// wrong whatever the broken code does, and `failed` carries the failing case,
/// which is what an author needs in order to repair it. Only once the fix is
/// green does a fully passing broken run mean what `bug-absent` says it means.
export function debuggingVerdict(fixed: DryRunOutcome, broken: DryRunOutcome): Verdict {
  if (!fixed.available) return { state: 'unavailable', reason: fixed.reason };
  if (!broken.available) return { state: 'unavailable', reason: broken.reason };
  if (fixed.results.length === 0 || broken.results.length === 0) {
    return { state: 'unavailable', reason: 'The judge returned no results.' };
  }

  const onTheFix = graded(fixed);
  if (onTheFix.state !== 'passed') return onTheFix;

  // Every case passing on the BROKEN code means there is no bug to find.
  const bites = broken.results.some((r) => !r.passed);
  return bites ? onTheFix : { state: 'bug-absent', total: broken.results.length };
}

/// Whether the broken code is worth a second dry run.
///
/// The broken run used to be issued whenever the fixed run was merely
/// *available*, which included when it was FAILING. A throw on that second call
/// -- a 429, a dropped tunnel -- landed in the caller's catch as `unavailable`,
/// and `unavailable` is importable. So a question whose own reference solution
/// provably fails its own tests could be created, and nothing in the challenges
/// API can edit a challenge afterwards.
///
/// Grading the fix first also means a failing question keeps the verdict that
/// names the failing case, which is what an author needs to repair it.
export function needsBrokenRun(fixed: DryRunOutcome, hasBroken: boolean): boolean {
  if (!hasBroken) return false;
  return codingVerdict(fixed).state === 'passed';
}

/// How long to wait before retrying a rate-limited dry run, or null if the
/// failure was not a rate limit.
///
/// `/execution/dry-run` allows 20 a minute, and a debugging draft spends two of
/// them. A bank of 25 therefore costs 50 calls, so a mid-batch 429 is the
/// expected path rather than an edge case -- and every one of them used to be
/// recorded as `unavailable`, which imports. The API client already surfaces
/// the response's Retry-After, so the wait does not have to be guessed.
/// The wait when the server did not tell us how long to wait.
///
/// This is the path that actually runs in a browser, not a rare fallback.
/// Retry-After is not a CORS-safelisted response header, so a cross-origin
/// caller sees it only if the API publishes it through Access-Control-Expose-
/// Headers. The API now does, but this value must still survive on its own:
/// a deployment that forgets the header, or a proxy that strips it, would
/// otherwise silently reduce the retry to a nap.
///
/// /execution/dry-run blocks for 60s and the block is not shortened by
/// waiting, so anything less than a full window simply 429s again, propagates,
/// and records the draft as `unavailable` -- which imports. One second of
/// slack past the window rather than exactly on its boundary.
const DEFAULT_RETRY_MS = 61_000;

/// A server asking for an hour would otherwise hang the batch with no way for
/// the organizer to tell it apart from a stall. Two minutes is past any window
/// this API sets and still visibly finite.
const MAX_RETRY_MS = 120_000;

export function retryAfterMs(error: unknown): number | null {
  if (typeof error !== 'object' || error === null) return null;
  if ((error as { status?: unknown }).status !== 429) return null;

  const seconds = (error as { retryAfterSeconds?: unknown }).retryAfterSeconds;
  if (typeof seconds !== 'number' || !Number.isFinite(seconds) || seconds <= 0) {
    return DEFAULT_RETRY_MS;
  }
  // Clamped: a server that asks for an hour would otherwise hang the batch with
  // no way for the organizer to tell the difference from a stall.
  return Math.min(seconds * 1000, MAX_RETRY_MS);
}

/// How many of these verdicts were never judged.
///
/// The footer counted an unjudged draft as ready to import. For a coding
/// question `unavailable` means "we did not confirm the fix works"; for a
/// debugging question it also means "we did not confirm a bug exists", and the
/// organizer was never shown that difference.
export function countUnavailable(verdicts: readonly Verdict[]): number {
  return verdicts.filter((v) => v.state === 'unavailable').length;
}
