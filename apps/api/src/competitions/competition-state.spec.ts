import { CompetitionState } from '@prisma/client';
import { allowedTransitions, canTransition } from './competition-state';

/// The property this table exists for.
///
/// `remove()` deletes only a DRAFT competition, so any route back to DRAFT from
/// a state that has produced results is a route to deleting them. Everything
/// else here is ordinary organizer workflow and stays permissive.
describe('competition state transitions', () => {
  it.each([CompetitionState.LIVE, CompetitionState.COMPLETED, CompetitionState.ARCHIVED])(
    'refuses %s back to DRAFT',
    (from) => {
      expect(canTransition(from, CompetitionState.DRAFT)).toBe(false);
    },
  );

  it('still allows REGISTRATION back to DRAFT, where nothing has happened yet', () => {
    expect(canTransition(CompetitionState.REGISTRATION, CompetitionState.DRAFT)).toBe(true);
  });

  it('allows the ordinary forward path', () => {
    expect(canTransition(CompetitionState.DRAFT, CompetitionState.REGISTRATION)).toBe(true);
    expect(canTransition(CompetitionState.REGISTRATION, CompetitionState.LIVE)).toBe(true);
    expect(canTransition(CompetitionState.LIVE, CompetitionState.COMPLETED)).toBe(true);
    expect(canTransition(CompetitionState.COMPLETED, CompetitionState.ARCHIVED)).toBe(true);
  });

  it('allows calling off an event that never ran', () => {
    expect(canTransition(CompetitionState.REGISTRATION, CompetitionState.COMPLETED)).toBe(true);
    expect(canTransition(CompetitionState.REGISTRATION, CompetitionState.ARCHIVED)).toBe(true);
  });

  // A premature close should be correctable; that is not the same as a route
  // back to a deletable state.
  it('allows COMPLETED to reopen to LIVE', () => {
    expect(canTransition(CompetitionState.COMPLETED, CompetitionState.LIVE)).toBe(true);
  });

  it('treats ARCHIVED as terminal', () => {
    expect(allowedTransitions(CompetitionState.ARCHIVED)).toEqual([]);
  });

  it('refuses skipping straight from DRAFT to LIVE', () => {
    expect(canTransition(CompetitionState.DRAFT, CompetitionState.LIVE)).toBe(false);
  });
});
