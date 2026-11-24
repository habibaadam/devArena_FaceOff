import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    Logger,
    NotFoundException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { CompetitionState, Prisma, TeamJoinRequestStatus } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'
import {
    teamJoinRequested,
    teamJoined,
    teamRequestApproved,
    teamRequestDeclined,
} from '../notifications/notification-templates'
import { generateTeamCode, normalizeTeamCode } from './team-code'
import { MAX_TEAM_SIZE } from './team-size'
import { competitionsOfTeam, teamsInCompetition } from './team-scope'
import type { CreateTeamDto, JoinTeamDto } from './dto/team.dto'

const TEAM_SELECT = {
    id: true,
    name: true,
    code: true,
    avatarUrl: true,
    captainId: true,
    createdAt: true,
    members: {
        orderBy: { joinedAt: 'asc' as const },
        select: {
            userId: true,
            joinedAt: true,
            user: {
                select: {
                    id: true,
                    profile: { select: { displayName: true, country: true, avatarUrl: true } },
                },
            },
        },
    },
} satisfies Prisma.TeamSelect

/// A short, stable discriminator for a team name that would otherwise collide.
///
/// Team names are unique platform-wide now, which turned the solo-team sweep
/// into something that could deadlock: two participants with the same display
/// name, or two with none at all, both wanted the same team name, and the
/// sweep's retry loop would regenerate exactly the same pair for ever.
const nameSuffix = (userId: string) => userId.replace(/-/g, '').slice(0, 6)

/// How relevant a competition is to a team right now.
///
/// Complete on purpose, with no fallback: every state has a defined place, so
/// adding one to the enum is a type error here rather than a silent tie. Most
/// urgent first — a competition being played outranks one taking entries, which
/// outranks anything already over.
const COMPETITION_RANK: Record<CompetitionState, number> = {
    [CompetitionState.LIVE]: 0,
    [CompetitionState.REGISTRATION]: 1,
    [CompetitionState.DRAFT]: 2,
    [CompetitionState.COMPLETED]: 3,
    [CompetitionState.ARCHIVED]: 4,
}

@Injectable()
export class TeamsService {
    private readonly logger = new Logger(TeamsService.name)

    constructor(
        private readonly prisma: PrismaService,
        private readonly notifications: NotificationsService
    ) {}

    /// Create a team, from the competition the participant is entering.
    ///
    /// The competition is still the context — it is where the button lives, and
    /// it is what the enrolment and state checks are about — but the team that
    /// comes out belongs to the platform and carries into every competition
    /// this person enters afterwards.
    async create(competitionId: string, userId: string, dto: CreateTeamDto) {
        await this.assertCanCreate(competitionId, userId)

        try {
            return await this.withUniqueCode((code) =>
                this.prisma.team.create({
                    data: {
                        name: dto.name,
                        code,
                        avatarUrl: dto.avatarUrl,
                        captainId: userId,

                        members: { create: { userId } },
                    },
                    select: TEAM_SELECT,
                })
            )
        } catch (error) {
            // Names are unique across the platform now, not per competition, so
            // this is reachable in a way it was not before: a team called Nexus
            // in last season blocks the name this season. Worth naming
            // precisely, because "a record with those values already exists"
            // gives no clue which field is at fault.
            if (
                error instanceof Prisma.PrismaClientKnownRequestError &&
                error.code === 'P2002' &&
                (error.meta?.target as string[] | undefined)?.includes('name')
            ) {
                throw new ConflictException(
                    `A team called ${dto.name} already exists. Teams carry across ` +
                        `competitions now, so names are shared platform-wide.`
                )
            }
            throw error
        }
    }

    /// Give every participant without a team one of their own.
    ///
    /// Somebody who enters alone still competes in the team standings, so a
    /// competition going live sweeps up whoever never joined anybody. The teams
    /// are made at that moment rather than at enrolment on purpose: a team
    /// created on arrival would be the one team the one-team rule then blocks
    /// them from leaving, so nobody could ever join a real team afterwards.
    ///
    /// Idempotent, which is what makes it safe to call from both the LIVE
    /// transition and a late enrolment.
    ///
    /// Two `createMany` calls in one transaction rather than a create each. The
    /// database is ~370ms away, so two hundred sequential creates would be a
    /// minute and a half of an organizer watching a button.
    async ensureSoloTeams(competitionId: string): Promise<{ created: number }> {
        // The state is read here rather than taken from the caller, so there is
        // no way to run this against a competition that is still forming teams.
        // Both callers already check, which makes this redundant for them and
        // the only protection against the next one — and it closes the gap
        // where the state changes between their check and this sweep.
        const competition = await this.prisma.competition.findUnique({
            where: { id: competitionId },
            select: { state: true },
        })

        if (competition?.state !== CompetitionState.LIVE) {
            // A caller bug rather than a user error, so it is logged loudly and
            // returns nothing instead of throwing: the transition that invoked
            // it has already been written.
            this.logger.warn(
                `Not assigning solo teams for competition ${competitionId}: state is ` +
                    `${competition?.state ?? 'MISSING'}, and teams are only sealed at LIVE`
            )
            return { created: 0 }
        }

        for (let attempt = 0; attempt < 5; attempt += 1) {
            const teamless = await this.prisma.competitionParticipant.findMany({
                where: {
                    competitionId,
                    // Any team at all, not a team in this competition. A team
                    // carries across competitions, so somebody swept up in a
                    // previous one already has one and must not be given a
                    // second.
                    user: { teamMemberships: { none: {} } },
                },
                select: {
                    userId: true,
                    user: { select: { profile: { select: { displayName: true } } } },
                },
            })

            if (teamless.length === 0) return { created: 0 }

            // Ids are generated here because `createMany` does not return them
            // and the member rows need them inside the same transaction.
            // The suffix is not decoration. Team names are unique
            // platform-wide, and two participants sharing a display name — or
            // two with no profile, both falling back to the same phrase — would
            // collide, be caught by the retry below, and be regenerated
            // identically for ever.
            const teams = teamless.map((participant) => ({
                id: randomUUID(),
                name: `${participant.user.profile?.displayName ?? 'Solo competitor'} ${nameSuffix(
                    participant.userId
                )}`,
                code: generateTeamCode(),
                captainId: participant.userId,
            }))

            try {
                await this.prisma.$transaction([
                    this.prisma.team.createMany({ data: teams }),
                    this.prisma.teamMember.createMany({
                        data: teams.map((team) => ({
                            teamId: team.id,
                            userId: team.captainId,
                        })),
                    }),
                ])

                this.logger.log(
                    `Competition ${competitionId}: created ${teams.length} solo team(s)`
                )

                return { created: teams.length }
            } catch (error) {
                // Two ways this collides: a generated code already exists, or
                // somebody joined a real team while this was reading. Reading
                // again fixes both — the transaction rolled back, so there is no
                // half-built team to clear up first.
                const isCollision =
                    error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002'

                if (!isCollision) throw error
            }
        }

        throw new ConflictException('Could not assign solo teams. Please try again.')
    }

    /// Join a team by its code.
    ///
    /// No competition is named, and none is needed: the team is a platform
    /// object. Which competitions it is playing only matters for the size cap,
    /// which `addMember` reads from the team rather than from a caller.
    async joinByCode(userId: string, dto: JoinTeamDto) {
        const code = normalizeTeamCode(dto.code)

        const team = await this.prisma.team.findUnique({
            where: { code },
            select: { id: true, name: true, captainId: true },
        })

        if (!team) throw new NotFoundException('No team found with that code')

        await this.addMember(team, userId)
        await this.settleJoin(team, userId)

        return this.findOne(team.id, userId)
    }

    /// The only way anyone becomes a team member. Shared by `joinByCode` and by
    /// an approved request, so the two doors cannot drift apart.
    private async addMember(
        team: { id: string; name: string; captainId: string },
        userId: string
    ): Promise<void> {
        // Everything except capacity. Capacity cannot be judged out here: between
        // reading the count and inserting, any number of other joins can land.
        await this.assertNoExistingTeam(userId)

        try {
            await this.prisma.$transaction(async (tx) => {
                // Locks the team row for the life of the transaction, so two joins
                // cannot both read a count that still leaves room for one. Without
                // it, five simultaneous joins into a team capped at two all passed
                // the check and all inserted.
                //
                // The unique constraints on team_members stop one user joining
                // twice; capacity is not a uniqueness property, so nothing in the
                // schema can enforce it.
                await tx.$queryRaw`SELECT id FROM teams WHERE id = ${team.id}::uuid FOR UPDATE`

                await this.assertRosterHasRoom(team.id, tx)

                await tx.teamMember.create({ data: { teamId: team.id, userId } })
            })
        } catch (error) {
            // The unique on team_members.userId is what actually prevents a
            // double join under concurrency; assertNoExistingTeam only gives a
            // nicer message first.
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                throw new ConflictException('You are already in a team')
            }
            throw error
        }
    }

    /// Side effects of a join, run together. Only reached once the membership
    /// row exists, so the captain is never told about a rejected join.
    private async settleJoin(
        team: { id: string; name: string; captainId: string },
        userId: string
    ): Promise<void> {
        await Promise.all([
            // Their requests to any other team can no longer succeed, so
            // captains are not left answering them. Not scoped to a competition
            // any more, because a person has one team across all of them and so
            // every other request is now dead rather than just the ones in this
            // competition.
            this.prisma.teamJoinRequest.updateMany({
                where: {
                    userId,
                    status: TeamJoinRequestStatus.PENDING,
                    teamId: { not: team.id },
                },
                data: { status: TeamJoinRequestStatus.WITHDRAWN, respondedAt: new Date() },
            }),
            this.notifyCaptainOfJoin(team, userId),
        ])
    }

    /// Tells the captain that someone joined.
    ///
    /// Joining by code is the one team change that happens without the captain
    /// doing anything, so it is the one they would otherwise only discover by
    /// reloading the team page.
    private async notifyCaptainOfJoin(
        team: { id: string; name: string; captainId: string },
        userId: string
    ): Promise<void> {
        // The captain joining their own team is not news. Unreachable through
        // this path today, since a captain is already a member, but the guard
        // costs nothing and the alternative is a confusing row if that changes.
        if (team.captainId === userId) return

        // Wrapped, lookup included. The join itself has already committed; a
        // failure to look up a display name must not turn a successful join
        // into an error response, which would leave the participant believing
        // they are not on the team they just joined.
        try {
            const profile = await this.prisma.profile.findUnique({
                where: { userId },
                select: { displayName: true },
            })

            // Falls back to a generic phrase rather than the email address. A
            // profile is optional, and the team payload deliberately does not
            // carry member emails, so putting one in a notification would leak
            // more than the page it links to shows.
            const label = profile?.displayName ?? 'A new member'

            await this.notifications.notifyUser(
                team.captainId,
                teamJoined(team, { id: userId, label })
            )
        } catch (error) {
            this.logger.error(
                `${userId} joined team ${team.id} but the captain was not notified: ${
                    (error as Error).message
                }`
            )
        }
    }

    async leave(teamId: string, userId: string) {
        const team = await this.prisma.team.findUnique({
            where: { id: teamId },
            select: { id: true, captainId: true, _count: { select: { members: true } } },
        })

        if (!team) throw new NotFoundException('Team not found')

        await this.assertRosterMutable(teamId)

        if (team.captainId === userId && team._count.members > 1) {
            throw new ForbiddenException(
                'Transfer captaincy to another member before leaving the team'
            )
        }

        const membership = await this.prisma.teamMember.findUnique({
            where: { teamId_userId: { teamId, userId } },
            select: { id: true },
        })

        if (!membership) throw new NotFoundException('You are not a member of this team')

        // The last member out takes the team with them, UNLESS it has scored.
        //
        // A team that scored stays as an empty row, because deleting it would
        // null those score events and drop it from standings already published.
        // Nobody is kept in it: the membership goes either way, which is what
        // lets somebody who competed alone last season join a real team this
        // one.
        if (team._count.members === 1) {
            const scored = await this.prisma.scoreEvent.count({ where: { teamId } })

            if (scored === 0) {
                await this.prisma.team.delete({ where: { id: teamId } })
                return { left: true, disbanded: true }
            }
        }

        await this.prisma.teamMember.delete({ where: { id: membership.id } })
        return { left: true, disbanded: false }
    }

    async disband(teamId: string, captainId: string) {
        const team = await this.requireCaptain(teamId, captainId)
        await this.assertTeamDeletable(teamId)

        const memberCount = await this.prisma.teamMember.count({ where: { teamId } })

        await this.prisma.team.delete({ where: { id: team.id } })

        return { disbanded: true, membersRemoved: memberCount }
    }

    async removeMember(teamId: string, captainId: string, targetUserId: string) {
        const team = await this.requireCaptain(teamId, captainId)
        await this.assertRosterMutable(teamId)

        if (targetUserId === team.captainId) {
            throw new ForbiddenException('Transfer captaincy before removing yourself')
        }

        const membership = await this.prisma.teamMember.findUnique({
            where: { teamId_userId: { teamId, userId: targetUserId } },
            select: { id: true },
        })

        if (!membership) throw new NotFoundException('That participant is not in this team')

        await this.prisma.teamMember.delete({ where: { id: membership.id } })
        return this.findOne(teamId, captainId)
    }

    async transferCaptaincy(teamId: string, captainId: string, targetUserId: string) {
        await this.requireCaptain(teamId, captainId)

        const membership = await this.prisma.teamMember.findUnique({
            where: { teamId_userId: { teamId, userId: targetUserId } },
            select: { id: true },
        })

        if (!membership) {
            throw new BadRequestException('The new captain must already be a member of the team')
        }

        await this.prisma.team.update({
            where: { id: teamId },
            data: { captainId: targetUserId },
        })

        return this.findOne(teamId, captainId)
    }

    /// A team as seen by `viewerId`.
    ///
    /// The join code is a bearer credential: anyone holding it can join. It used
    /// to be returned to every authenticated caller, and team ids are listable,
    /// so a rival could read any team's code and fill a capped team with their
    /// own people. Members (and staff, who reach this through other paths) still
    /// see it; everyone else gets the team without it.
    async findOne(teamId: string, viewerId: string) {
        const [team, competitions] = await Promise.all([
            this.prisma.team.findUnique({
                where: { id: teamId },
                select: TEAM_SELECT,
            }),
            // The competitions this team is taking part in, most relevant
            // first. A second query because this is derived from member
            // enrolment rather than a relation Prisma can select through.
            //
            // It replaces the single `competitionId` the team used to carry,
            // which every caller read as "the team's competition". A team plays
            // several now, so the question became which one to show, and the
            // answer is the one being played.
            this.prisma.competition.findMany({
                where: competitionsOfTeam(teamId),
                select: { id: true, name: true, slug: true, state: true },
            }),
        ])

        if (!team) throw new NotFoundException('Team not found')

        const ranked = [...competitions].sort(
            (a, b) => COMPETITION_RANK[a.state] - COMPETITION_RANK[b.state]
        )

        const isMember = team.members.some((m) => m.userId === viewerId)
        if (isMember) return { ...team, competitions: ranked }

        // Omit the key rather than null it, so a client cannot tell "no code"
        // from "code withheld" — and cannot accidentally render an empty badge.
        const { code: _withheld, ...withoutCode } = team
        void _withheld
        return { ...withoutCode, competitions: ranked }
    }

    /// Teams in a competition, with this viewer's own request state. Never
    /// includes the join code — it is a bearer credential.
    async listForCompetition(competitionId: string, viewerId: string) {
        const teams = await this.prisma.team.findMany({
            // Teams with at least one enrolled member, which is what taking
            // part in a competition now means.
            where: teamsInCompetition(competitionId),
            orderBy: { createdAt: 'asc' },
            select: {
                id: true,
                name: true,
                avatarUrl: true,
                captainId: true,
                captain: { select: { profile: { select: { displayName: true } } } },
                _count: { select: { members: true } },
            },
        })

        // Scoped to the teams just listed rather than to the competition: a
        // request belongs to a team, and a team is no longer in one
        // competition, so there is no competitionId left to filter on.
        const pending = await this.prisma.teamJoinRequest.findMany({
            where: {
                teamId: { in: teams.map((team) => team.id) },
                userId: viewerId,
                status: TeamJoinRequestStatus.PENDING,
            },
            select: { teamId: true },
        })

        const requested = new Set(pending.map((r) => r.teamId))

        return teams.map(({ captain, ...team }) => ({
            ...team,
            captainName: captain?.profile?.displayName ?? null,
            pendingRequest: requested.has(team.id),
        }))
    }

    /// This participant's team, as a list of nought or one.
    ///
    /// It used to be a list because a person had one team per competition, and
    /// it was sorted by how urgent each competition was so a caller did not
    /// have to guess which to show. A person now has one team full stop, so
    /// there is nothing to rank — the shape is kept because the route and every
    /// caller read a list, and because "do I have a team" is now answered by
    /// the length rather than by searching it for a competitionId.
    async myTeams(userId: string) {
        const membership = await this.prisma.teamMember.findUnique({
            where: { userId },
            select: {
                team: { select: { id: true, name: true, avatarUrl: true } },
            },
        })

        return membership ? [membership.team] : []
    }

    /// The requesting participant's team, or null. Used by the UI to decide
    /// between "join a team" and "your team".
    ///
    /// Takes no competition. The route still carries one, because the button is
    /// on a competition page, but the answer no longer depends on it: that
    /// dependence is exactly what told somebody with a team that they had none.
    async myTeam(userId: string) {
        const membership = await this.prisma.teamMember.findUnique({
            where: { userId },
            select: { teamId: true },
        })

        return membership ? this.findOne(membership.teamId, userId) : null
    }

    /// Who carried what, for one competition.
    ///
    /// This is what replaced putting individual excellence into the team score.
    /// Averaging or maxing over members taxes division of labour, because under
    /// division every member's own total is necessarily low — so the question
    /// "is this team carrying a passenger?" is answered by showing the split
    /// rather than by bending the ranking.
    ///
    /// `carried` is the number of challenges where this member's result was the
    /// team's best, which is the figure that matters under best-per-challenge
    /// scoring: it is what they contributed, not merely what they attempted.
    async contribution(teamId: string, viewerId: string, competitionId?: string) {
        const team = await this.prisma.team.findUnique({
            where: { id: teamId },
            select: {
                id: true,
                members: {
                    orderBy: { joinedAt: 'asc' },
                    select: {
                        userId: true,
                        user: {
                            select: { profile: { select: { displayName: true, avatarUrl: true } } },
                        },
                    },
                },
            },
        })

        if (!team) throw new NotFoundException('Team not found')

        // Members only. A rival reading who on a team is weak is not
        // information this platform should hand out.
        if (!team.members.some((m) => m.userId === viewerId)) {
            throw new ForbiddenException('Only members of this team can see its contributions')
        }

        const competitions = await this.prisma.competition.findMany({
            where: competitionsOfTeam(teamId),
            select: { id: true, name: true, state: true },
        })

        const ranked = [...competitions].sort(
            (a, b) => COMPETITION_RANK[a.state] - COMPETITION_RANK[b.state]
        )

        const scope = competitionId
            ? ranked.find((c) => c.id === competitionId)
            : ranked[0]

        if (!scope) return { competition: null, organizerAdjustment: 0, members: [], unattributed: 0 }

        const events = await this.prisma.scoreEvent.findMany({
            where: { teamId, competitionId: scope.id },
            select: {
                userId: true,
                roundId: true,
                challengeId: true,
                weightedScore: true,
                timeToSolveMs: true,
            },
            // Ordered so the winner of a tie is the same here as on the board.
            // Reducing over an unordered findMany meant ties resolved by
            // whatever order Postgres happened to return, which could change
            // between polls -- so the panel could credit a challenge to one
            // member and then to another while nothing had changed.
            orderBy: [
                { weightedScore: 'desc' },
                { timeToSolveMs: 'asc' },
                { updatedAt: 'asc' },
            ],
        })

        // The best result per (round, challenge), and whose it was. Same rule
        // as the board, including the round in the key: the same challenge in
        // two rounds is two scoring opportunities, and collapsing them would
        // credit a member for one and hide the other.
        const bestBy = new Map<string, { userId: string; score: number }>()
        for (const event of events) {
            const score = event.weightedScore.toNumber()
            const key = `${event.roundId}:${event.challengeId}`
            const current = bestBy.get(key)
            if (!current || score > current.score) {
                bestBy.set(key, { userId: event.userId, score })
            }
        }

        const departed = [...bestBy.values()].filter(
            (best) => !team.members.some((m) => m.userId === best.userId)
        )

        const carried = new Map<string, { challenges: number; score: number }>()
        for (const best of bestBy.values()) {
            const row = carried.get(best.userId) ?? { challenges: 0, score: 0 }
            row.challenges += 1
            row.score += best.score
            carried.set(best.userId, row)
        }

        const attempted = new Map<string, Set<string>>()
        for (const event of events) {
            const set = attempted.get(event.userId) ?? new Set<string>()
            set.add(`${event.roundId}:${event.challengeId}`)
            attempted.set(event.userId, set)
        }

        // Organizer corrections are in the team's standing but in no member's
        // row, so they are reported on their own, in percentage points of the
        // final score, as the board shows them.
        const adjustments = await this.prisma.scoreAdjustment.findMany({
            where: { teamId, competitionId: scope.id },
            select: { points: true },
        })
        const organizerAdjustment = adjustments.reduce((sum, a) => sum + Number(a.points), 0)

        return {
            competition: scope,
            organizerAdjustment,
            members: team.members.map((member) => ({
                userId: member.userId,
                displayName: member.user.profile?.displayName ?? null,
                avatarUrl: member.user.profile?.avatarUrl ?? null,
                /// Challenges where this member's result was the team's best.
                carried: carried.get(member.userId)?.challenges ?? 0,
                /// Their share of the team's score, which sums to the team total.
                contributed: carried.get(member.userId)?.score ?? 0,
                /// Everything they worked on, best or not. Shown beside
                /// `carried` so duplicated effort is visible as effort rather
                /// than reading as nothing.
                attempted: attempted.get(member.userId)?.size ?? 0,
            })),
            /// Challenges covered by somebody no longer on the team. Their
            /// score still counts for the team, so without these the member
            /// rows do not add up to the total.
            unattributed: departed.length,
            /// And their score, so the panel can state a total that matches the
            /// board. The count alone could not: a departed member's points are
            /// in the team's score and in none of the member rows.
            unattributedScore: departed.reduce((sum, best) => sum + best.score, 0),
        }
    }

    // ── Join requests ───────────────────────────────────────────────────────

    /// Runs the same checks as joining, so a request that could never be
    /// approved is refused at the point of asking.
    async requestToJoin(teamId: string, userId: string, message?: string) {
        const team = await this.prisma.team.findUnique({
            where: { id: teamId },
            select: { id: true, name: true, captainId: true },
        })

        if (!team) throw new NotFoundException('Team not found')

        const existing = await this.prisma.teamJoinRequest.findUnique({
            where: { teamId_userId: { teamId, userId } },
            select: { status: true },
        })

        // The same checks joining runs, so a request that could never be
        // approved is refused at the point of asking rather than left for a
        // captain to decline. Capacity is checked again at approval, because a
        // team can fill up while a request waits.
        await this.assertNoExistingTeam(userId)

        // Checked before the request is recorded as well as at approval, so
        // nobody waits on a request that cannot be granted.
        await this.assertRosterHasRoom(teamId)

        if (existing?.status === TeamJoinRequestStatus.PENDING) {
            throw new ConflictException('You have already asked to join this team')
        }

        // Upsert rather than insert: the unique is on (teamId, userId), so
        // asking again after a decline moves that row back to PENDING.
        const request = await this.prisma.teamJoinRequest.upsert({
            where: { teamId_userId: { teamId, userId } },
            create: {
                teamId,
                userId,
                message: message?.trim() || null,
            },
            update: {
                status: TeamJoinRequestStatus.PENDING,
                message: message?.trim() || null,
                createdAt: new Date(),
                respondedAt: null,
                respondedById: null,
            },
            select: { id: true, status: true, createdAt: true },
        })

        await this.notifyCaptainOfRequest(team, userId)

        return request
    }

    /// Take back your own request. Only PENDING ones, and only your own.
    async withdrawRequest(teamId: string, userId: string) {
        const { count } = await this.prisma.teamJoinRequest.updateMany({
            where: { teamId, userId, status: TeamJoinRequestStatus.PENDING },
            data: { status: TeamJoinRequestStatus.WITHDRAWN, respondedAt: new Date() },
        })

        if (count === 0) throw new NotFoundException('No pending request to withdraw')

        return { withdrawn: true }
    }

    /// Pending requests for a team. Captain only.
    async listRequests(teamId: string, captainId: string) {
        await this.requireCaptain(teamId, captainId)

        return this.prisma.teamJoinRequest.findMany({
            where: { teamId, status: TeamJoinRequestStatus.PENDING },
            orderBy: { createdAt: 'asc' },
            select: {
                id: true,
                createdAt: true,
                message: true,
                user: {
                    select: {
                        id: true,
                        profile: { select: { displayName: true, avatarUrl: true, country: true } },
                    },
                },
            },
        })
    }

    /// Checks run at approval, not at request time: a team can fill up or the
    /// requester can join elsewhere in between.
    async approveRequest(requestId: string, captainId: string) {
        const request = await this.requireAnswerableRequest(requestId, captainId)

        await this.addMember(request.team, request.userId)

        // Independent of each other, so one round trip instead of four.
        await Promise.all([
            this.prisma.teamJoinRequest.update({
                where: { id: requestId },
                data: {
                    status: TeamJoinRequestStatus.APPROVED,
                    respondedAt: new Date(),
                    respondedById: captainId,
                },
            }),
            this.settleJoin(request.team, request.userId),
            this.notifyRequester(request.userId, request.team, true),
        ])

        // Not the full team: the caller refetches it anyway.
        return { approved: true, teamId: request.team.id, userId: request.userId }
    }

    async declineRequest(requestId: string, captainId: string) {
        const request = await this.requireAnswerableRequest(requestId, captainId)

        // Guarded on PENDING so two captains — or a double-click — cannot both
        // answer the same request.
        const { count } = await this.prisma.teamJoinRequest.updateMany({
            where: { id: requestId, status: TeamJoinRequestStatus.PENDING },
            data: {
                status: TeamJoinRequestStatus.DECLINED,
                respondedAt: new Date(),
                respondedById: captainId,
            },
        })

        if (count === 0) throw new ConflictException('That request has already been answered')

        await this.notifyRequester(request.userId, request.team, false)

        return { declined: true, userId: request.userId }
    }

    /// Captaincy is checked against the request's OWN team, so captaining one
    /// team is not authority over another's requests.
    private async requireAnswerableRequest(requestId: string, captainId: string) {
        const request = await this.prisma.teamJoinRequest.findUnique({
            where: { id: requestId },
            select: {
                id: true,
                userId: true,
                status: true,
                team: {
                    select: { id: true, name: true, captainId: true },
                },
            },
        })

        // 404 rather than 403 for someone else's request: a 403 would confirm
        // the id exists.
        if (!request || request.team.captainId !== captainId) {
            throw new NotFoundException('Join request not found')
        }

        if (request.status !== TeamJoinRequestStatus.PENDING) {
            throw new ConflictException('That request has already been answered')
        }

        return request
    }

    private async notifyCaptainOfRequest(
        team: { id: string; name: string; captainId: string },
        userId: string
    ): Promise<void> {
        try {
            const profile = await this.prisma.profile.findUnique({
                where: { userId },
                select: { displayName: true },
            })

            await this.notifications.notifyUser(
                team.captainId,
                teamJoinRequested(team, { id: userId, label: profile?.displayName ?? 'Someone' })
            )
        } catch (error) {
            this.logger.error(
                `${userId} asked to join team ${team.id} but the captain was not notified: ${
                    (error as Error).message
                }`
            )
        }
    }

    private async notifyRequester(
        userId: string,
        team: { id: string; name: string },
        approved: boolean
    ): Promise<void> {
        try {
            await this.notifications.notifyUser(
                userId,
                approved ? teamRequestApproved(team) : teamRequestDeclined(team)
            )
        } catch (error) {
            this.logger.error(
                `Request for team ${team.id} was answered but ${userId} was not notified: ${
                    (error as Error).message
                }`
            )
        }
    }

    private async requireCaptain(teamId: string, userId: string) {
        const team = await this.prisma.team.findUnique({
            where: { id: teamId },
            select: { id: true, captainId: true },
        })

        if (!team) throw new NotFoundException('Team not found')

        if (team.captainId !== userId) {
            throw new ForbiddenException('Only the team captain can do that')
        }

        return team
    }

    /// Whether the roster may change at all.
    ///
    /// Only a LIVE competition blocks it, because only a live competition is
    /// still deciding who a team's score is made of. Removing a membership
    /// touches no `ScoreEvent` — the rows keep their `teamId` — so a finished
    /// competition's standings are unaffected by somebody leaving afterwards.
    /// Deleting the team is the operation that would damage them, and
    /// `assertTeamDeletable` is what guards that.
    ///
    /// Joining stays open even while live (a latecomer does no harm), and so
    /// does captaincy transfer, which is what an organizer needs when a captain
    /// goes missing mid-event.
    private async assertRosterMutable(teamId: string): Promise<void> {
        const live = await this.prisma.competition.findFirst({
            where: { ...competitionsOfTeam(teamId), state: CompetitionState.LIVE },
            select: { name: true },
        })

        if (live) {
            throw new ForbiddenException(
                `Team membership is locked while ${live.name} is live`
            )
        }
    }

    /// Whether the team itself may be deleted.
    ///
    /// Stricter than a roster change, and tested against the scores rather than
    /// against competition states. `ScoreEvent.teamId` is `onDelete: SetNull`,
    /// so deleting a team erases it from every standing it ever appeared in —
    /// which is the harm. A team that never scored has nothing to erase and can
    /// go freely, whatever its competitions have been doing.
    ///
    /// Asking about the scores rather than the states is what unlocks the case
    /// the per-competition rule got wrong: a person whose team only ever played
    /// a finished competition could not change it, and since a team now carries
    /// across competitions that meant they were stuck with it for ever.
    private async assertTeamDeletable(teamId: string): Promise<void> {
        await this.assertRosterMutable(teamId)

        const scored = await this.prisma.scoreEvent.count({ where: { teamId } })

        if (scored > 0) {
            throw new ForbiddenException(
                'This team has scored in a competition, so it cannot be deleted — its ' +
                    'standings would lose it. Leave the team instead; it stays in the ' +
                    'results it earned.'
            )
        }
    }

    /// Refuses once a team is at the platform ceiling.
    ///
    /// Takes a client so the join path can run it inside its transaction, where
    /// `addMember` has already taken SELECT ... FOR UPDATE on the team row --
    /// security fix F-03, which exists because five simultaneous joins into a
    /// team capped at two all passed. Inside that lock the count and the insert
    /// ARE serialised, so concurrent joins queue.
    ///
    /// The exception is `requestToJoin`, which calls this outside any
    /// transaction. That one is a pre-check with no write -- it exists so
    /// nobody waits on a request that could never be granted -- and the
    /// authoritative check still runs under the lock when it is approved.
    private async assertRosterHasRoom(
        teamId: string,
        client: Prisma.TransactionClient | PrismaService = this.prisma
    ): Promise<void> {
        const members = await client.teamMember.count({ where: { teamId } })

        if (members >= MAX_TEAM_SIZE) {
            throw new ForbiddenException(`This team is full (${MAX_TEAM_SIZE} members)`)
        }
    }

    /// Refuses when this person is already in a team.
    ///
    /// The one rule that survived from the old join context, and the only one
    /// that was ever really about the person rather than about a competition.
    /// Teams used to be per competition, so this had to say WHICH team was in
    /// the way and whether it belonged to the competition being joined. A
    /// person now has one team across everything, so there is one message.
    private async assertNoExistingTeam(userId: string): Promise<void> {
        const existing = await this.prisma.teamMember.findUnique({
            where: { userId },
            select: { team: { select: { name: true } } },
        })

        if (existing) {
            throw new ConflictException(
                `You are already in ${existing.team.name}. A team carries across ` +
                    `competitions, so leave it before joining another.`
            )
        }
    }

    /// Whether this person may create a team while entering a competition.
    ///
    /// The competition checks are unchanged — it must exist, be open, and they
    /// must be enrolled. What is gone is the rule that made a team from another
    /// competition a blocker worth explaining: having a team now simply means
    /// there is nothing to create.
    private async assertCanCreate(competitionId: string, userId: string): Promise<void> {
        const [competition, enrolled] = await Promise.all([
            this.prisma.competition.findUnique({
                where: { id: competitionId },
                select: { id: true, state: true },
            }),
            this.prisma.competitionParticipant.findUnique({
                where: { competitionId_userId: { competitionId, userId } },
                select: { id: true },
            }),
        ])

        if (!competition || competition.state === CompetitionState.DRAFT) {
            throw new NotFoundException('Competition not found')
        }

        if (
            competition.state === CompetitionState.COMPLETED ||
            competition.state === CompetitionState.ARCHIVED
        ) {
            throw new ForbiddenException('This competition has already finished')
        }

        if (!enrolled) {
            throw new ForbiddenException('Join the competition before creating a team')
        }

        await this.assertNoExistingTeam(userId)
    }

    /// Retries on a code collision rather than pre-checking, which would still race.
    private async withUniqueCode<T>(create: (code: string) => Promise<T>): Promise<T> {
        for (let attempt = 0; attempt < 5; attempt += 1) {
            try {
                return await create(generateTeamCode())
            } catch (error) {
                const isCodeCollision =
                    error instanceof Prisma.PrismaClientKnownRequestError &&
                    error.code === 'P2002' &&
                    (error.meta?.target as string[] | undefined)?.includes('code')

                if (!isCodeCollision) throw error
            }
        }

        throw new ConflictException('Could not allocate a team code. Please try again.')
    }
}
