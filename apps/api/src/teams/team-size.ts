/// How many people a team may hold, platform-wide.
///
/// This replaced a per-competition cap, read as the smallest `maxTeamSize`
/// among every competition a team was playing. That rule made sense while a
/// team belonged to one competition. Once teams became platform objects it
/// meant any competition a single member had ever entered — a draft, an
/// archive, a throwaway test with `maxTeamSize: 1` — silently became the
/// binding constraint on a team playing six others, and the team could already
/// be over it, so the cap blocked the next change without describing the
/// current state.
///
/// The fairness argument for capping size has also gone. It was that team
/// scores summed every member's work, so a larger team scored more for being
/// larger. Team scores are now the best work per challenge, so an extra member
/// adds nothing unless they cover something nobody else did, and
/// `Round.{mcq,coding,debugging}TeamAttempts` caps how many members may attempt
/// each challenge — which is the control that actually equalises a team of five
/// against a team of two.
///
/// So this is a roster ceiling, not a fairness device: a number that keeps a
/// team a team.
export const MAX_TEAM_SIZE = 5
