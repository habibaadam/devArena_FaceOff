/// Which board a competition opens on.
///
/// The Face-Off is a team contest, so the team standings are the headline and
/// the individual board is the detail behind it. But the platform still hosts
/// purely individual competitions, and opening one of those on an empty team
/// board would be worse than opening it on the right board by accident.
///
/// So this is derived from the rounds rather than configured. A round declares
/// `participationMode`, which is already the thing that decides whether a score
/// is attributed to a team at all — meaning a competition with no team rounds
/// *cannot* have team standings, and asking an organizer to set a second flag
/// saying so would only create a way for the two to disagree.
export interface RoundModeMix {
    /// Rounds scored TEAM or HYBRID — the ones that write `ScoreEvent.teamId`.
    teamRounds: number
    /// Every round of the competition, whatever its mode.
    totalRounds: number
}

/// Whether a mixed competition — some team rounds, some individual — leads with
/// the team board.
///
/// True, because a mix is what a team contest in progress actually looks like:
/// practice rounds and warm-ups are individual, and the rounds that count are
/// team. Were this false, a single individual round would knock the headline
/// back to individual.
const MIXED_LEADS_WITH_TEAMS = true

export function prefersTeamBoard({ teamRounds, totalRounds }: RoundModeMix): boolean {
    // No rounds yet: an organizer still building a competition has declared
    // nothing, and a team board with nothing in it says less than an individual
    // one with nothing in it.
    if (totalRounds === 0) return false

    // Nothing is attributed to a team, so there is no team board to lead with.
    if (teamRounds === 0) return false

    if (teamRounds === totalRounds) return true

    return MIXED_LEADS_WITH_TEAMS
}
