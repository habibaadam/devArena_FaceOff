import { Prisma } from '@prisma/client'

/// Teams taking part in a competition.
///
/// This is the question that replaced `where: { competitionId }` once a team
/// stopped belonging to a competition. A team takes part when at least one of
/// its members has enrolled.
///
/// Derived rather than stored. A `CompetitionTeam` join table was the other
/// option and was rejected: it would have to be written whenever somebody
/// enrols, un-written when the last enrolled member leaves, and any gap between
/// the two tables shows up as a team in a competition nobody on it entered.
/// Enrolment already records the fact, so this reads it rather than copying it.
export const teamsInCompetition = (competitionId: string): Prisma.TeamWhereInput => ({
    members: { some: { user: { participations: { some: { competitionId } } } } },
})

/// Competitions a team takes part in, by the same rule read the other way
/// round. Used to find the roster rules that apply to a team -- whether any of
/// its competitions is live, which is what locks the roster.
///
/// It used to serve the size cap too, as the smallest maxTeamSize among them.
/// That reader is gone: the roster ceiling is platform-wide now, in
/// team-size.ts, because the tightest-cap rule let an archived competition set
/// to 1 cap a team playing six others.
export const competitionsOfTeam = (teamId: string): Prisma.CompetitionWhereInput => ({
    participants: { some: { user: { teamMemberships: { some: { teamId } } } } },
})
