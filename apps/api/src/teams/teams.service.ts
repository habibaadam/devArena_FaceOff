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
import type { CreateTeamDto, JoinTeamDto } from './dto/team.dto'

const TEAM_SELECT = {
    id: true,
    name: true,
    code: true,
    avatarUrl: true,
    captainId: true,
    competitionId: true,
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

/// Competitions that no longer count towards the one-team-at-a-time rule.
///
/// Captaining last season's team must not lock someone out of this season.
const FINISHED_COMPETITION_STATES: CompetitionState[] = [
    CompetitionState.COMPLETED,
    CompetitionState.ARCHIVED,
]

const LOCKED_STATES: CompetitionState[] = [
    CompetitionState.LIVE,
    CompetitionState.COMPLETED,
    CompetitionState.ARCHIVED,
]

@Injectable()
export class TeamsService {
    private readonly logger = new Logger(TeamsService.name)

    constructor(
        private readonly prisma: PrismaService,
        private readonly notifications: NotificationsService
    ) {}

    async create(competitionId: string, userId: string, dto: CreateTeamDto) {
        await this.assertJoinable(competitionId, userId)

        const team = await this.withUniqueCode((code) =>
            this.prisma.team.create({
                data: {
                    competitionId,
                    name: dto.name,
                    code,
                    avatarUrl: dto.avatarUrl,
                    captainId: userId,

                    members: { create: { userId, competitionId } },
                },
                select: TEAM_SELECT,
            })
        )

        return team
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
                    // TeamMember carries competitionId, so membership in *this*
                    // competition is one join rather than a second query.
                    user: { teamMemberships: { none: { competitionId } } },
                },
                select: {
                    userId: true,
                    user: { select: { profile: { select: { displayName: true } } } },
                },
            })

            if (teamless.length === 0) return { created: 0 }

            // Ids are generated here because `createMany` does not return them
            // and the member rows need them inside the same transaction.
            const teams = teamless.map((participant) => ({
                id: randomUUID(),
                competitionId,
                name: participant.user.profile?.displayName ?? 'Solo competitor',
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
                            competitionId,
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

    async joinByCode(userId: string, dto: JoinTeamDto) {
        const code = normalizeTeamCode(dto.code)

        const team = await this.prisma.team.findUnique({
            where: { code },
            select: { id: true, competitionId: true, name: true, captainId: true },
        })

        if (!team) throw new NotFoundException('No team found with that code')

        await this.addMember(team, userId)
        await this.settleJoin(team, userId)

        return this.findOne(team.id, userId)
    }

    /// The only way anyone becomes a team member. Shared by `joinByCode` and by
    /// an approved request, so the two doors cannot drift apart.
    private async addMember(
        team: { id: string; competitionId: string; name: string; captainId: string },
        userId: string
    ): Promise<void> {
        // Everything except capacity. Capacity cannot be judged out here: between
        // reading the count and inserting, any number of other joins can land.
        this.assertCanJoin(await this.loadJoinContext(team.competitionId, userId, team.id), false)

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

                const competition = await tx.competition.findUnique({
                    where: { id: team.competitionId },
                    select: { maxTeamSize: true },
                })

                if (competition?.maxTeamSize) {
                    const members = await tx.teamMember.count({ where: { teamId: team.id } })

                    if (members >= competition.maxTeamSize) {
                        throw new ForbiddenException(
                            `This team is full (${competition.maxTeamSize} members)`
                        )
                    }
                }

                await tx.teamMember.create({
                    data: { teamId: team.id, userId, competitionId: team.competitionId },
                })
            })
        } catch (error) {
            // The unique on (competitionId, userId) is what actually prevents a double
            // join under concurrency; assertJoinable only gives a nicer message first.
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
                throw new ConflictException('You are already in a team for this competition')
            }
            throw error
        }
    }

    /// Side effects of a join, run together. Only reached once the membership
    /// row exists, so the captain is never told about a rejected join.
    private async settleJoin(
        team: { id: string; competitionId: string; name: string; captainId: string },
        userId: string
    ): Promise<void> {
        await Promise.all([
            // Their requests to other teams in this competition can no longer
            // succeed, so captains are not left answering them.
            this.prisma.teamJoinRequest.updateMany({
                where: {
                    competitionId: team.competitionId,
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

        await this.assertMembershipMutable(teamId)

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

        if (team._count.members === 1) {
            await this.prisma.team.delete({ where: { id: teamId } })
            return { left: true, disbanded: true }
        }

        await this.prisma.teamMember.delete({ where: { id: membership.id } })
        return { left: true, disbanded: false }
    }

    async disband(teamId: string, captainId: string) {
        const team = await this.requireCaptain(teamId, captainId)
        await this.assertMembershipMutable(teamId)

        const memberCount = await this.prisma.teamMember.count({ where: { teamId } })

        await this.prisma.team.delete({ where: { id: team.id } })

        return { disbanded: true, membersRemoved: memberCount }
    }

    async removeMember(teamId: string, captainId: string, targetUserId: string) {
        const team = await this.requireCaptain(teamId, captainId)
        await this.assertMembershipMutable(teamId)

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
        const team = await this.prisma.team.findUnique({
            where: { id: teamId },
            select: TEAM_SELECT,
        })

        if (!team) throw new NotFoundException('Team not found')

        const isMember = team.members.some((m) => m.userId === viewerId)
        if (isMember) return team

        // Omit the key rather than null it, so a client cannot tell "no code"
        // from "code withheld" — and cannot accidentally render an empty badge.
        const { code: _withheld, ...withoutCode } = team
        void _withheld
        return withoutCode
    }

    /// Teams in a competition, with this viewer's own request state. Never
    /// includes the join code — it is a bearer credential.
    async listForCompetition(competitionId: string, viewerId: string) {
        const teams = await this.prisma.team.findMany({
            where: { competitionId },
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

        const pending = await this.prisma.teamJoinRequest.findMany({
            where: {
                competitionId,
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

    /// Every team this participant belongs to, most relevant first, so a caller
    /// never has to guess which competition to ask about.
    async myTeams(userId: string) {
        // Every team, archived competitions included.
        //
        // They used to be filtered out, which made the sidebar disagree with
        // the rest of the app: `findOne` has no such filter, so a member could
        // open their team from a notification, read the whole roster, and still
        // have no link to it in the nav. The ordering below is what keeps
        // archived teams from getting in the way, rather than hiding them.
        const memberships = await this.prisma.teamMember.findMany({
            where: { userId },
            orderBy: { joinedAt: 'desc' },
            select: {
                team: {
                    select: {
                        id: true,
                        name: true,
                        avatarUrl: true,
                        competitionId: true,
                        competition: { select: { name: true, state: true } },
                    },
                },
            },
        })

        /// Complete on purpose, with no fallback: every state has a defined
        /// place, so adding one to the enum is a type error here rather than a
        /// silent tie. Most urgent first — a competition being played outranks
        /// one taking entries, which outranks anything already over.
        const rank: Record<CompetitionState, number> = {
            [CompetitionState.LIVE]: 0,
            [CompetitionState.REGISTRATION]: 1,
            [CompetitionState.DRAFT]: 2,
            [CompetitionState.COMPLETED]: 3,
            [CompetitionState.ARCHIVED]: 4,
        }

        return memberships
            .map(({ team }) => ({
                id: team.id,
                name: team.name,
                avatarUrl: team.avatarUrl,
                competitionId: team.competitionId,
                competitionName: team.competition.name,
                competitionState: team.competition.state,
            }))
            // Stable, so within one state the `joinedAt: desc` the database
            // applied still holds and the newest team comes first.
            .sort((a, b) => rank[a.competitionState] - rank[b.competitionState])
    }

    /// The requesting participant's team for a competition, or null. Used by the UI
    /// to decide between "join a team" and "your team".
    async myTeam(competitionId: string, userId: string) {
        const membership = await this.prisma.teamMember.findUnique({
            where: { competitionId_userId: { competitionId, userId } },
            select: { teamId: true },
        })

        return membership ? this.findOne(membership.teamId, userId) : null
    }

    // ── Join requests ───────────────────────────────────────────────────────

    /// Runs the same checks as joining, so a request that could never be
    /// approved is refused at the point of asking.
    async requestToJoin(teamId: string, userId: string, message?: string) {
        const team = await this.prisma.team.findUnique({
            where: { id: teamId },
            select: { id: true, competitionId: true, name: true, captainId: true },
        })

        if (!team) throw new NotFoundException('Team not found')

        const [context, existing] = await Promise.all([
            this.loadJoinContext(team.competitionId, userId, team.id),
            this.prisma.teamJoinRequest.findUnique({
                where: { teamId_userId: { teamId, userId } },
                select: { status: true },
            }),
        ])

        this.assertCanJoin(context, true)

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
                competitionId: team.competitionId,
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
                    select: { id: true, competitionId: true, name: true, captainId: true },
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
        team: { id: string; name: string; competitionId: string },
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

    /// Leaving, disbanding and removing are refused once the competition is live.
    ///
    /// Deleting a team sets `ScoreEvent.teamId` to null, so a disband mid-round
    /// silently erases the team from the standings — points the members earned
    /// together simply vanish from the team board. Joining is still allowed (a
    /// latecomer does no harm), and captaincy can still be transferred, which is
    /// what an organizer needs when a captain goes missing mid-event.
    private async assertMembershipMutable(teamId: string): Promise<void> {
        const team = await this.prisma.team.findUnique({
            where: { id: teamId },
            select: { competition: { select: { state: true } } },
        })

        if (!team) return

        if (LOCKED_STATES.includes(team.competition.state)) {
            throw new ForbiddenException(
                team.competition.state === CompetitionState.LIVE ?
                    'Team membership is locked while the competition is live' :
                'This competition has finished, so its teams can no longer be changed')
        }
    }

    /// Everything the join rules need, in one round trip. Read in parallel and
    /// asserted in memory — the database is ~370ms away, so five sequential
    /// queries here was most of the wait on every join.
    private async loadJoinContext(competitionId: string, userId: string, teamId?: string) {
        const [competition, enrolled, existing, memberCount] = await Promise.all([
            this.prisma.competition.findUnique({
                where: { id: competitionId },
                select: { id: true, state: true, maxTeamSize: true },
            }),
            this.prisma.competitionParticipant.findUnique({
                where: { competitionId_userId: { competitionId, userId } },
                select: { id: true },
            }),
            // Deliberately NOT scoped to this competition.
            //
            // The database guarantees one team per competition; the rule people
            // actually expect is one team at a time. With four competitions
            // taking registrations at once, the narrower rule let somebody
            // captain two teams simultaneously, which nobody reading "your
            // team" on the dashboard would guess.
            //
            // Finished competitions are excluded by `notIn` rather than active
            // ones by `in`: a state added later then counts as active, which
            // errs towards refusing a join rather than silently allowing a
            // second team.
            this.prisma.teamMember.findFirst({
                where: {
                    userId,
                    team: {
                        competition: { state: { notIn: FINISHED_COMPETITION_STATES } },
                    },
                },
                select: {
                    teamId: true,
                    competitionId: true,
                    team: {
                        select: { name: true, competition: { select: { name: true } } },
                    },
                },
            }),
            teamId ? this.prisma.teamMember.count({ where: { teamId } }) : Promise.resolve(0),
        ])

        return { competition, enrolled: Boolean(enrolled), existing, memberCount }
    }

    /// Pure, so the checks keep one readable order however the data was read.
    private assertCanJoin(
        ctx: Awaited<ReturnType<TeamsService['loadJoinContext']>>,
        checkCapacity: boolean
    ): void {
        const { competition } = ctx

        if (!competition || competition.state === CompetitionState.DRAFT) {
            throw new NotFoundException('Competition not found')
        }

        if (
            competition.state === CompetitionState.COMPLETED ||
            competition.state === CompetitionState.ARCHIVED
        ) {
            throw new ForbiddenException('This competition has already finished')
        }

        if (!ctx.enrolled) {
            throw new ForbiddenException('Join the competition before joining a team')
        }

        if (ctx.existing) {
            // Naming the team and the competition matters here: the whole
            // reason this rule was missed is that somebody in three teams
            // across three competitions could not tell which one was blocking
            // them.
            const sameCompetition = ctx.existing.competitionId === competition.id

            throw new ConflictException(
                sameCompetition
                    ? `You are already in ${ctx.existing.team.name} for this competition`
                    : `You are in ${ctx.existing.team.name} for ${ctx.existing.team.competition.name}. ` +
                          `Leave that team before joining another.`
            )
        }

        if (
            checkCapacity &&
            competition.maxTeamSize &&
            ctx.memberCount >= competition.maxTeamSize
        ) {
            throw new ForbiddenException(`This team is full (${competition.maxTeamSize} members)`)
        }
    }

    private async assertJoinable(competitionId: string, userId: string): Promise<void> {
        this.assertCanJoin(await this.loadJoinContext(competitionId, userId), false)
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
