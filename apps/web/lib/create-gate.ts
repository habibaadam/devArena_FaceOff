/// Whether the Create button may be pressed, and whether it should ask first.

export interface CreateGate {
  blocked: boolean;
  /// A question to put to the organizer before creating, or null to go straight
  /// ahead. Never set while blocked: there is nothing to confirm yet.
  confirm: string | null;
}

/// Two separate protections, because they fail differently.
///
/// **Blocked while a verification runs.** Create used to stay live during
/// Verify all. It took a snapshot of whatever had been checked so far while the
/// pass kept writing verdicts underneath it, so what was created and what the
/// screen then showed could disagree.
///
/// **Asks when drafts were never run on the judge.** `unavailable` imports on
/// purpose, because the judge is often unreachable and blocking on that would
/// make the importer unusable without the tunnel. But for a bug hunt it means
/// more than "the fix was not checked": nothing confirmed that a bug exists, and
/// the challenges API has no edit-after-create, so the only correction is delete
/// and re-import. One path lands there even with the judge healthy: a double 429
/// on the fix call records `unavailable` without ever grading the fix.
export function createGate(state: {
  verifying: boolean;
  unchecked: number;
  importable: number;
}): CreateGate {
  if (state.verifying || state.importable === 0) {
    return { blocked: true, confirm: null };
  }

  if (state.unchecked === 0) {
    return { blocked: false, confirm: null };
  }

  const n = state.unchecked;
  return {
    blocked: false,
    confirm:
      `${n} of ${state.importable} ${n === 1 ? 'was' : 'were'} never run on the judge. ` +
      `For a bug hunt that means nothing has confirmed there is a bug to find: ` +
      `starter code that happens to pass every test would give full marks to ` +
      `anyone who submits it untouched. A challenge cannot be edited once created, ` +
      `only deleted and imported again. Verify the rest first, or create them anyway.`,
  };
}
