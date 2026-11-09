import {
  codingVerdict,
  countUnavailable,
  debuggingVerdict,
  needsBrokenRun,
  retryAfterMs,
  type DryRunOutcome,
  type Verdict,
} from './verdict';

const run = (...passed: boolean[]): DryRunOutcome => ({
  available: true,
  results: passed.map((p, index) => ({ index, passed: p, outcome: p ? 'ACCEPTED' : 'WRONG_ANSWER' })),
});

const down = (reason: string): DryRunOutcome => ({ available: false, reason });

describe('debuggingVerdict', () => {
  it('passes when the fix passes every case and the broken code fails one', () => {
    expect(debuggingVerdict(run(true, true, true), run(true, false, true))).toEqual({
      state: 'passed',
      passed: 3,
      total: 3,
    });
  });

  it('bug-absent when the broken code passes every case', () => {
    // The whole point of the gate: if the broken code passes, a participant
    // submits it untouched and scores full marks.
    expect(debuggingVerdict(run(true, true), run(true, true))).toEqual({
      state: 'bug-absent',
      total: 2,
    });
  });

  it('failed when the fix does not pass', () => {
    expect(debuggingVerdict(run(true, false), run(false, false))).toEqual({
      state: 'failed',
      passed: 1,
      total: 2,
      firstFailure: 'case 2: WRONG_ANSWER',
    });
  });

  it('bug-absent takes precedence over a passing fix', () => {
    // A green fixed run must not let the question through on its own.
    expect(debuggingVerdict(run(true, true), run(true, true)).state).not.toBe('passed');
  });

  it('unavailable when the judge is unreachable for either run', () => {
    expect(debuggingVerdict(down('tunnel closed'), run(false))).toEqual({
      state: 'unavailable',
      reason: 'tunnel closed',
    });
    expect(debuggingVerdict(run(true), down('tunnel closed'))).toEqual({
      state: 'unavailable',
      reason: 'tunnel closed',
    });
  });

  it('unavailable when a run came back with no cases', () => {
    // An empty result set would otherwise read as "the broken code failed
    // nothing", which is the bug-absent verdict for the wrong reason.
    expect(debuggingVerdict(run(), run()).state).toBe('unavailable');
    expect(debuggingVerdict(run(true), run()).state).toBe('unavailable');
  });
});

describe('codingVerdict', () => {
  it('passes when every case passes', () => {
    expect(codingVerdict(run(true, true))).toEqual({ state: 'passed', passed: 2, total: 2 });
  });

  it('fails naming the first failing case, numbered from one', () => {
    expect(codingVerdict(run(true, false, false))).toEqual({
      state: 'failed',
      passed: 1,
      total: 3,
      firstFailure: 'case 2: WRONG_ANSWER',
    });
  });

  it('is unavailable when the judge is down', () => {
    expect(codingVerdict(down('no judge'))).toEqual({ state: 'unavailable', reason: 'no judge' });
  });
});

describe('needsBrokenRun', () => {
  // The defect this closes: the broken run used to be issued whenever the fixed
  // run was merely *available*, including when it was FAILING. A throw on that
  // second call (a 429, a dropped tunnel) landed in the catch as `unavailable`,
  // which is importable -- so a question whose own reference solution provably
  // fails its own tests could be created, and nothing in the challenges API can
  // edit it afterwards.
  it('is false when the fix failed, so a failing verdict is never overwritten', () => {
    expect(needsBrokenRun(run(true, false), true)).toBe(false);
  });

  it('is false when the judge was unreachable for the fix', () => {
    expect(needsBrokenRun(down('tunnel closed'), true)).toBe(false);
  });

  it('is false for a coding draft, which has no broken code', () => {
    expect(needsBrokenRun(run(true, true), false)).toBe(false);
  });

  it('is true only when the fix passed and there is broken code to run', () => {
    expect(needsBrokenRun(run(true, true), true)).toBe(true);
  });

  it('is false when the fix run came back with no cases', () => {
    expect(needsBrokenRun(run(), true)).toBe(false);
  });
});

describe('retryAfterMs', () => {
  // 25 debugging drafts cost 50 dry-runs against a 20-a-minute limit, so a
  // mid-batch 429 is the expected path for this bank, not an edge case. Each
  // one used to be recorded as `unavailable`, which is importable -- so the bug
  // gate silently did not run on most of the bank.
  it('reads the Retry-After seconds off a 429', () => {
    expect(retryAfterMs({ status: 429, retryAfterSeconds: 12 })).toBe(12_000);
  });

  // The path that actually runs. Retry-After is not a CORS-safelisted response
  // header, so unless the API exposes it explicitly the browser hides it from
  // script and retryAfterSeconds is always undefined. The fallback therefore
  // has to outlast the server's own window on its own: /execution/dry-run
  // blocks for 60s and waiting does not shorten it, so a 5s retry simply 429s
  // again, propagates, and records the draft as importable `unavailable`.
  it('waits out the whole window when a 429 carries no Retry-After', () => {
    expect(retryAfterMs({ status: 429 })).toBeGreaterThanOrEqual(60_000);
  });

  it('waits out the window when the header was hidden by CORS', () => {
    // What ApiError actually looks like in a browser: the field exists on the
    // class and is undefined, because headers.get('Retry-After') returned null.
    expect(retryAfterMs({ status: 429, retryAfterSeconds: undefined }))
      .toBeGreaterThanOrEqual(60_000);
  });

  it('is null for anything that is not a rate limit', () => {
    expect(retryAfterMs({ status: 500 })).toBeNull();
    expect(retryAfterMs(new Error('socket hang up'))).toBeNull();
    expect(retryAfterMs(undefined)).toBeNull();
  });

  it('ignores a nonsensical Retry-After rather than waiting forever', () => {
    // A negative wait is not a wait; fall back rather than skipping the pause.
    expect(retryAfterMs({ status: 429, retryAfterSeconds: -1 })).toBeGreaterThanOrEqual(60_000);

    // Asserted against the intent, not against the constant: a server asking
    // for nearly three hours must be clamped to something an organizer can sit
    // through, while still outlasting the window it is waiting out.
    const absurd = retryAfterMs({ status: 429, retryAfterSeconds: 10_000 });
    expect(absurd).toBeLessThan(10_000 * 1000);
    expect(absurd).toBeLessThanOrEqual(2 * 60_000);
    expect(absurd).toBeGreaterThanOrEqual(60_000);
  });
});

describe('countUnavailable', () => {
  // The footer counted an unjudged draft as "ready to import". For a coding
  // question `unavailable` means "we did not confirm the fix works"; for a
  // debugging question it also means "we did not confirm a bug exists", and the
  // organizer was never told the difference.
  it('counts the verdicts that were never judged', () => {
    const verdicts: Verdict[] = [
      { state: 'passed', passed: 2, total: 2 },
      { state: 'unavailable', reason: 'rate limited' },
      { state: 'unavailable', reason: 'tunnel closed' },
      { state: 'unverified' },
    ];
    expect(countUnavailable(verdicts)).toBe(2);
  });

  it('is zero when everything was judged', () => {
    expect(countUnavailable([{ state: 'passed', passed: 1, total: 1 }])).toBe(0);
  });
});
