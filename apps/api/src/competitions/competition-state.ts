import { CompetitionState } from '@prisma/client';

/// Legal moves between competition states.
///
/// Rounds have had this since they were built (`rounds/round-state.ts`);
/// competitions accepted any value, which made `remove()` unsafe: that guard
/// permits deletion while the state is DRAFT, and the same role that calls it
/// could set the state. A finished competition could be wound back to DRAFT and
/// then deleted, cascading its rounds, participants, teams and score events.
///
/// The property that matters is narrow: **nothing returns to DRAFT once an
/// event has gone live.** DRAFT is the only state `remove()` will delete, so a
/// route back to it is a route to deletion.
///
/// Everything else stays as permissive as it was. REGISTRATION may step back to
/// DRAFT (nobody has competed yet, so there is nothing to destroy) and may also
/// end early as COMPLETED or ARCHIVED, which is how an event that never ran is
/// called off. COMPLETED may reopen to LIVE so a premature close can be
/// corrected. ARCHIVED is terminal.
///
/// Deliberately not a tighter model than that: the vulnerability was the
/// backwards move, and a state machine that forbids legitimate organizer
/// workflows would be worked around rather than used.
const ALLOWED: Record<CompetitionState, CompetitionState[]> = {
  [CompetitionState.DRAFT]: [CompetitionState.REGISTRATION, CompetitionState.ARCHIVED],
  [CompetitionState.REGISTRATION]: [
    CompetitionState.DRAFT,
    CompetitionState.LIVE,
    CompetitionState.COMPLETED,
    CompetitionState.ARCHIVED,
  ],
  [CompetitionState.LIVE]: [CompetitionState.COMPLETED, CompetitionState.ARCHIVED],
  [CompetitionState.COMPLETED]: [CompetitionState.LIVE, CompetitionState.ARCHIVED],
  [CompetitionState.ARCHIVED]: [],
};

export function canTransition(from: CompetitionState, to: CompetitionState): boolean {
  return ALLOWED[from].includes(to);
}

export function allowedTransitions(from: CompetitionState): CompetitionState[] {
  return ALLOWED[from];
}
