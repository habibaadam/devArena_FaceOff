import { contextFileNameError, MAX_CONTEXT_FILES } from './context-files';

describe('contextFileNameError', () => {
  // The destructive case: every question in the debugging bank carries exactly
  // one context file called RULES.md, and RULES.md is the placeholder the Add
  // field itself suggests. Typing it overwrote the whole explanation with an
  // empty string -- no confirmation, no undo, and no edit-after-create in the
  // challenges API. The draft stayed `passed` and importable, because evidence
  // edits deliberately do not invalidate a verdict.
  it('refuses a name that is already there', () => {
    expect(contextFileNameError('RULES.md', { 'RULES.md': 'the rules' })).toMatch(/already/i);
  });

  it('accepts a new name alongside an existing one', () => {
    expect(contextFileNameError('NOTES.md', { 'RULES.md': 'the rules' })).toBeNull();
  });

  // The server's own pattern, from common/validators/context-files.validator.ts.
  // Without this the organizer learns at the end of the batch, in a toast that
  // prints only the first three failures.
  it('refuses a name the server would reject', () => {
    expect(contextFileNameError('my rules.md', {})).toMatch(/letter|digit|dot|dash|underscore/i);
    expect(contextFileNameError('../escape', {})).not.toBeNull();
    expect(contextFileNameError('.hidden', {})).not.toBeNull();
    expect(contextFileNameError('a'.repeat(101), {})).not.toBeNull();
  });

  it('accepts the names the server accepts', () => {
    expect(contextFileNameError('RULES.md', {})).toBeNull();
    expect(contextFileNameError('order_service.py', {})).toBeNull();
    expect(contextFileNameError('a-b.c', {})).toBeNull();
    expect(contextFileNameError('a'.repeat(100), {})).toBeNull();
  });

  it('refuses an empty name without blaming the pattern', () => {
    expect(contextFileNameError('   ', {})).toMatch(/name/i);
  });

  it('refuses a file past the server cap', () => {
    const full: Record<string, string> = {};
    for (let i = 0; i < MAX_CONTEXT_FILES; i += 1) {
      full[`f${i}.md`] = 'x';
    }
    expect(contextFileNameError('one-more.md', full)).toMatch(/20|most/i);
  });
});
