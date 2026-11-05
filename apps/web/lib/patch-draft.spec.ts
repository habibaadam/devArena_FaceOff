import { patchDraft } from './patch-draft';

type Verdict = { state: 'unverified' | 'verifying' | 'passed' };
type Draft = { id: string; title: string; verdict: Verdict };

const DRAFTS: Draft[] = [
  { id: 'a', title: 'First', verdict: { state: 'unverified' } },
  { id: 'b', title: 'Second', verdict: { state: 'passed' } },
];

const UNVERIFIED: Verdict = { state: 'unverified' };

describe('patchDraft', () => {
  it('applies the verdict the caller passed', () => {
    // The regression: the verdict used to be overwritten by the one the item
    // already held, so Verify ran on the judge and nothing on screen moved.
    const next = patchDraft(DRAFTS, 0, { verdict: { state: 'verifying' } }, null);

    expect(next[0].verdict).toEqual({ state: 'verifying' });
  });

  it('carries a result through to a verdict of passed', () => {
    const next = patchDraft(DRAFTS, 0, { verdict: { state: 'passed' } }, null);

    expect(next[0].verdict.state).toBe('passed');
  });

  it('clears the verdict when the change invalidates it', () => {
    // Editing test cases or code must throw away a green badge, or an organizer
    // imports on the strength of a verdict describing code that was never run.
    const next = patchDraft(DRAFTS, 1, { title: 'Edited' }, UNVERIFIED);

    expect(next[1].title).toBe('Edited');
    expect(next[1].verdict).toEqual(UNVERIFIED);
  });

  it('lets invalidation win over a verdict in the same change', () => {
    const next = patchDraft(DRAFTS, 1, { verdict: { state: 'passed' } }, UNVERIFIED);

    expect(next[1].verdict).toEqual(UNVERIFIED);
  });

  it('leaves every other item untouched', () => {
    const next = patchDraft(DRAFTS, 0, { title: 'Changed' }, null);

    expect(next[1]).toBe(DRAFTS[1]);
  });
});
