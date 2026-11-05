/// Applies a change to one item of a review list, optionally forcing its
/// verdict back to a given value.
///
/// Extracted from the coding importer because of the bug it is now shaped to
/// prevent. The original wrote the reset key AFTER spreading the change:
///
/// ```ts
/// { ...item, ...change, verdict: invalidates ? unverified : item.verdict }
/// ```
///
/// A later key wins in an object literal, so a caller passing
/// `{ verdict: 'verifying' }` had it replaced by the verdict the item already
/// held. Every verification result was discarded on arrival: the judge ran, and
/// the screen never moved.
///
/// Here the reset is applied only when asked for, so a caller's own verdict
/// stands, and an edit to graded content still clears it.
/// The verdict type comes from `items`, not from the last argument — inferring
/// it from both let `null` narrow the whole list's type to `{ verdict: null }`.
/// This also means null is only usable as a sentinel while a verdict is never
/// itself null, which holds: a verdict is always a tagged object.
export function patchDraft<T extends { verdict: unknown }>(
  items: T[],
  index: number,
  change: Partial<T>,
  /// The verdict to force, or null to keep whatever the change decided.
  invalidatedTo: T['verdict'] | null,
): T[] {
  return items.map((item, i) => {
    if (i !== index) return item;

    const next = { ...item, ...change };
    if (invalidatedTo !== null) next.verdict = invalidatedTo;
    return next;
  });
}
