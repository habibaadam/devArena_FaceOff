import { settleVerdict, verifiedInputs, type Verifiable } from './verified-inputs';
import type { Verdict } from './verdict';

const draft = (over: Partial<Verifiable> = {}): Verifiable => ({
  id: 'dbg-1',
  languages: ['PYTHON', 'GO'],
  debugging: true,
  code: {
    starterCode: { PYTHON: 'if grams < 500:', GO: 'if grams < 500 {' },
    referenceSolution: { PYTHON: 'if grams <= 500:', GO: 'if grams <= 500 {' },
    limits: { cpuTimeLimit: 2, memoryLimitKb: 128000 },
    testCases: [
      { stdin: '1\n500\n', expectedOutput: 'PARCEL 500 300', isHidden: false },
      { stdin: '1\n501\n', expectedOutput: 'PARCEL 501 550', isHidden: true },
    ],
  },
  verdict: { state: 'verifying' },
  ...over,
});

const passed: Verdict = { state: 'passed', passed: 2, total: 2 };

describe('verifiedInputs', () => {
  it('is stable for an unchanged draft', () => {
    expect(verifiedInputs(draft())).toBe(verifiedInputs(draft()));
  });

  // Each of these is something the judge actually ran, so a verdict earned
  // before the change says nothing about the draft after it.
  it.each([
    ['a test case expectation', (d: Verifiable) => (d.code!.testCases[0].expectedOutput = 'X')],
    ['a test case input', (d: Verifiable) => (d.code!.testCases[1].stdin = '1\n999\n')],
    ['a test case being removed', (d: Verifiable) => d.code!.testCases.pop()],
    ['the reference solution', (d: Verifiable) => (d.code!.referenceSolution.PYTHON = 'pass')],
    ['the broken code', (d: Verifiable) => (d.code!.starterCode.PYTHON = 'pass')],
    ['a resource limit', (d: Verifiable) => (d.code!.limits = { cpuTimeLimit: 9 })],
    ['the first declared language', (d: Verifiable) => (d.languages = ['GO', 'PYTHON'])],
  ])('changes when %s changes', (_label, edit) => {
    const edited = draft();
    edit(edited);
    expect(verifiedInputs(edited)).not.toBe(verifiedInputs(draft()));
  });

  it('changes when a different question sits at the same index', () => {
    expect(verifiedInputs(draft({ id: 'dbg-2' }))).not.toBe(verifiedInputs(draft()));
  });

  // Not executed, so editing them must not throw away a verdict.
  it('ignores the code in languages that were not run', () => {
    const edited = draft();
    edited.code!.starterCode.GO = 'something else entirely';
    expect(verifiedInputs(edited)).toBe(verifiedInputs(draft()));
  });

  it('does not throw for a draft with no code half', () => {
    expect(() => verifiedInputs(draft({ code: null }))).not.toThrow();
  });
});

describe('settleVerdict', () => {
  it('applies the verdict when the draft is unchanged since the run began', () => {
    const items = [draft()];
    const out = settleVerdict(items, 0, verifiedInputs(items[0]), passed);
    expect(out[0].verdict).toEqual(passed);
  });

  // The defect. verify() awaits up to a minute (a 429 wait), and an edit in that
  // window correctly resets the card to unverified. The late result then
  // stamped `passed` on top of it, for code that was never run.
  it('drops the verdict when the draft was edited during the wait', () => {
    const before = draft();
    const fingerprint = verifiedInputs(before);

    const edited = draft({ verdict: { state: 'unverified' } });
    edited.code!.testCases[0].expectedOutput = 'PARCEL 500 999';

    const out = settleVerdict([edited], 0, fingerprint, passed);
    expect(out[0].verdict).toEqual({ state: 'unverified' });
  });

  it('returns the same list untouched when it drops a verdict', () => {
    const edited = draft({ verdict: { state: 'unverified' } });
    edited.code!.testCases[0].stdin = 'changed';
    const items = [edited];
    expect(settleVerdict(items, 0, verifiedInputs(draft()), passed)).toBe(items);
  });

  // patchDraft writes by array index. Re-reading the files replaces the list,
  // and the in-flight run then landed on whichever question now sat there.
  it('drops the verdict when a different question now sits at that index', () => {
    const fingerprint = verifiedInputs(draft({ id: 'dbg-1' }));
    const replaced = draft({ id: 'dbg-7', verdict: { state: 'unverified' } });
    const out = settleVerdict([replaced], 0, fingerprint, passed);
    expect(out[0].verdict).toEqual({ state: 'unverified' });
  });

  // A dropped verdict must never strand a card on `verifying`. Create is blocked
  // while anything is verifying, so a card that never leaves that state would
  // lock the organizer out of importing at all. Ordinarily the edit that made
  // the result stale has already reset the card, but nothing guarantees every
  // edit path does, so the drop itself has to be safe.
  it('releases a card still marked verifying when its result is dropped', () => {
    const fingerprint = verifiedInputs(draft());
    const edited = draft({ verdict: { state: 'verifying' } });
    edited.code!.testCases[0].expectedOutput = 'edited without a reset';

    const out = settleVerdict([edited], 0, fingerprint, passed);
    expect(out[0].verdict).toEqual({ state: 'unverified' });
  });

  it('does not touch a card that is already unverified, passed or failed', () => {
    const fingerprint = verifiedInputs(draft());
    for (const verdict of [
      { state: 'unverified' },
      passed,
      { state: 'failed', passed: 1, total: 2, firstFailure: 'case 2' },
    ] as Verdict[]) {
      const edited = draft({ verdict });
      edited.code!.testCases[0].stdin = 'changed';
      const items = [edited];
      expect(settleVerdict(items, 0, fingerprint, passed)).toBe(items);
    }
  });

  it('is a no-op when the list was cleared while the run was in flight', () => {
    expect(settleVerdict([], 0, 'anything', passed)).toEqual([]);
  });

  it('only ever touches the one draft', () => {
    const a = draft({ id: 'dbg-1' });
    const b = draft({ id: 'dbg-2', verdict: { state: 'unverified' } });
    const out = settleVerdict([a, b], 0, verifiedInputs(a), passed);
    expect(out[0].verdict).toEqual(passed);
    expect(out[1]).toBe(b);
  });
});
