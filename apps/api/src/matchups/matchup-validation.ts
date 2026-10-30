/// Whether a set of pairings is allowed to be saved.
///
/// Kept out of the service so it is a pure function over plain data: no Prisma,
/// no request context, so it can be unit-tested directly.

export interface PairInput {
  teamAId: string;
  teamBId: string;
}

export interface ValidationContext {
  /// Every team id that belongs to this competition.
  competitionTeamIds: string[];
  /// The pairs the organizer is trying to save, in order.
  pairs: PairInput[];
}

export interface ValidationResult {
  ok: boolean;
  /// Reader-facing reason, shown directly in the organizer console.
  error?: string;
}

export function validatePairings(ctx: ValidationContext): ValidationResult {
  const { competitionTeamIds, pairs } = ctx;

  // An empty card is a legitimate instruction: it clears the round's fixtures.
  // Refusing it would leave an organizer unable to undo a mistaken set.
  if (pairs.length === 0) return { ok: true };

  const teamsInCompetition = new Set(competitionTeamIds);

  // teamId -> the fixture number it was first used in, so the error can name
  // both places rather than just saying "duplicate".
  const usedIn = new Map<string, number>();

  for (let i = 0; i < pairs.length; i += 1) {
    const { teamAId, teamBId } = pairs[i];
    const fixture = i + 1;

    if (teamAId === teamBId) {
      return { ok: false, error: `Fixture ${fixture} pairs a team with itself.` };
    }

    for (const teamId of [teamAId, teamBId]) {
      if (!teamsInCompetition.has(teamId)) {
        return {
          ok: false,
          error: `Fixture ${fixture} uses a team that is not in this competition.`,
        };
      }

      // One team, one opponent per round. This is the strict reading, and it
      // matches the head-to-head card the dashboard shows: a team with two
      // fixtures has two margins and no single answer to "are we ahead?".
      // Relax this if round-robin is ever wanted; widening a rule later is
      // safe, narrowing one after organizers have saved data is not.
      const earlier = usedIn.get(teamId);
      if (earlier !== undefined) {
        return {
          ok: false,
          error: `A team appears in both fixture ${earlier} and fixture ${fixture}.`,
        };
      }
      usedIn.set(teamId, fixture);
    }
  }

  return { ok: true };
}
