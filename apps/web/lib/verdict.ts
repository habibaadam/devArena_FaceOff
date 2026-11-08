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
