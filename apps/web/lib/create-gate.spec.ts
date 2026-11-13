import { createGate } from './create-gate';

describe('createGate', () => {
  // Create used to stay live during Verify all. It took a snapshot of whatever
  // had been verified so far, while the pass kept writing verdicts underneath
  // it, so what was created and what the screen then showed could disagree.
  it('blocks while a verification is running', () => {
    expect(createGate({ verifying: true, unchecked: 0, importable: 25 })).toEqual({
      blocked: true,
      confirm: null,
    });
  });

  it('blocks when there is nothing to create', () => {
    expect(createGate({ verifying: false, unchecked: 0, importable: 0 }).blocked).toBe(true);
  });

  it('lets a fully judged batch through with no questions asked', () => {
    expect(createGate({ verifying: false, unchecked: 0, importable: 25 })).toEqual({
      blocked: false,
      confirm: null,
    });
  });

  // `unavailable` imports on purpose, because the judge is often unreachable.
  // But for a bug hunt it means more than "the fix was not checked": it means
  // nothing confirmed that a bug exists, and there is no edit-after-create. The
  // residual case is a double 429 on the fix call, which records `unavailable`
  // and never grades the fix at all.
  it('asks first when some drafts were never run on the judge', () => {
    const gate = createGate({ verifying: false, unchecked: 3, importable: 25 });
    expect(gate.blocked).toBe(false);
    expect(gate.confirm).toMatch(/3 of 25/);
    expect(gate.confirm).toMatch(/never run on the judge/i);
  });

  it('says what the consequence is, not only the count', () => {
    const gate = createGate({ verifying: false, unchecked: 1, importable: 25 });
    expect(gate.confirm).toMatch(/bug/i);
    expect(gate.confirm).toMatch(/cannot be edited|no way to edit|delete/i);
  });

  it('uses the singular for one', () => {
    const gate = createGate({ verifying: false, unchecked: 1, importable: 25 });
    expect(gate.confirm).toMatch(/1 of 25/);
    expect(gate.confirm).toMatch(/\bwas\b/);
  });

  it('prefers blocking over asking while a pass is running', () => {
    expect(createGate({ verifying: true, unchecked: 5, importable: 25 }).confirm).toBeNull();
  });
});
