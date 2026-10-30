import type { Matchup, RoundSummary } from './types';

/// A fixture as one team sees it: oriented so that team is side `a`, and
/// labelled with the round it belongs to.
export interface TeamFixture {
  /// Oriented, not as stored. The database row is untouched — which team sits
  /// in `teamAId` was decided by the draw, and reading your own score off the
  /// right half of a card costs a beat every single time.
  matchup: Matchup;
  label: string;
  live: boolean;
}

/// How a round's state reads next to a fixture. LIVE is deliberately absent:
/// the card already carries a Live badge, and saying it twice is noise.
const STATE_NOTE: Partial<Record<RoundSummary['state'], string>> = {
  DRAFT: 'Not scheduled',
  SCHEDULED: 'Scheduled',
  PAUSED: 'Paused',
  COMPLETED: 'Finished',
  FINALIZED: 'Final',
  ARCHIVED: 'Archived',
};

/// Every fixture this team is in, most relevant first.
///
/// Order: the round being played, then the competition-wide fixture (the
/// standing arrangement for when no round names its own), then the remaining
/// rounds in the order they are played.
///
/// A fixture is returned **whatever state its round is in**. An earlier version
/// only looked at the LIVE round and fell back to the competition-wide card, so
/// a fixture set for a scheduled round was invisible until that round started —
/// which is most of a competition's life, and all of it before the event.
export function fixturesForTeam(
  matchups: Matchup[],
  teamId: string,
  rounds: RoundSummary[],
): TeamFixture[] {
  const roundById = new Map(rounds.map((round) => [round.id, round]));

  return matchups
    .filter((m) => m.a.teamId === teamId || m.b.teamId === teamId)
    .map((m) => {
      const round = m.roundId ? roundById.get(m.roundId) : undefined;
      const live = round?.state === 'LIVE';
      const note = round ? STATE_NOTE[round.state] : undefined;

      return {
        matchup: m.a.teamId === teamId ? m : { ...m, a: m.b, b: m.a },
        label: round
          ? note
            ? `${round.name} · ${note}`
            : round.name
          : 'Whole competition',
        live,
        // Sort key only. Live first, then the competition-wide fixture, then
        // rounds in playing order. Fractional so a round with orderIndex 0
        // still sorts after the competition-wide card.
        rank: live ? -1 : round ? round.orderIndex : -0.5,
      };
    })
    .sort((x, y) => x.rank - y.rank)
    .map(({ rank: _rank, ...fixture }) => fixture);
}
