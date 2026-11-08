import { codingVerdict, debuggingVerdict, type DryRunOutcome } from './verdict';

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
