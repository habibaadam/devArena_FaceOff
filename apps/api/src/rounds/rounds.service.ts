import {
    BadRequestException,
    ConflictException,
    ForbiddenException,
    Injectable,
    Logger,
    NotFoundException,
} from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { ChallengeType, Difficulty, Prisma, RoundState } from '@prisma/client'
import { PrismaService } from '../prisma/prisma.service'
import { NotificationsService } from '../notifications/notifications.service'
import { StageActivity } from '../public/stage-activity'
import { roundEnded, roundStarted } from '../notifications/notification-templates'
import { seededShuffle, withShuffledOptions } from '../common/shuffle'
import { PARTICIPANT_CHALLENGE_SELECT } from '../challenges/challenge.selectors'
import { canTransition, scoresAreLocked, SUBMIT_GRACE_MS } from './round-state'
import { SEGMENT_NAME, SEGMENT_ORDER, durationForSegment } from './challenge-counts'
import { assertPartOpen } from './ordered-parts'
import { libraryPool } from './library-pool'
import { weightedContribution } from '../scoring/scoring'
import type { CreateRoundDto, SetRoundChallengesDto, UpdateRoundDto } from './dto/round.dto'

@Injectable()
export class RoundsService {
    private readonly logger = new Logger(RoundsService.name)

    constructor(
        private readonly prisma: PrismaService,
        private readonly notifications: NotificationsService,
        private readonly stageActivity: StageActivity
    ) {}

    async create(competitionId: string, dto: CreateRoundDto) {
        const competition = await this.prisma.competition.findUnique({
            where: { id: competitionId },
            select: { id: true },
        })
        if (!competition) throw new NotFoundException('Competition not found')

        await this.assertWeightBudget(competitionId, null, dto.weight)

        const orderIndex = await this.placeInOrder(competitionId, dto.orderIndex)

        const round = await this.prisma.round.create({
            data: {
                competitionId,
                name: dto.name,
                description: dto.description,
                orderIndex,
                weight: new Prisma.Decimal(dto.weight),
                durationSeconds: dto.durationSeconds ?? null,
                difficulty: dto.difficulty ?? null,
                allowedLanguages: dto.allowedLanguages ?? [],
                revealMode: dto.revealMode,
                participationMode: dto.participationMode,
                attemptLimit: dto.attemptLimit,
                negativeMarking: dto.negativeMarking,
                plannedMcqCount: dto.plannedMcqCount ?? null,
                plannedCodingCount: dto.plannedCodingCount ?? null,
                plannedDebuggingCount: dto.plannedDebuggingCount ?? null,
                mcqDurationSeconds: dto.mcqDurationSeconds ?? null,
                codingDurationSeconds: dto.codingDurationSeconds ?? null,
                debuggingDurationSeconds: dto.debuggingDurationSeconds ?? null,
                mcqQuestionSeconds: dto.mcqQuestionSeconds ?? null,
                mcqLateCapPercent: dto.mcqLateCapPercent,
                partsOrdered: dto.partsOrdered,
                integrityPenaltyPercent: dto.integrityPenaltyPercent ?? null,
                integrityFreeWarnings: dto.integrityFreeWarnings,
                mcqTeamAttempts: dto.mcqTeamAttempts ?? null,
                codingTeamAttempts: dto.codingTeamAttempts ?? null,
                debuggingTeamAttempts: dto.debuggingTeamAttempts ?? null,
            },
        })

        if (dto.autoFillFromLibrary) {
            // Reported back rather than only logged. A library with four Hard
            // questions cannot satisfy a plan for six, and the organizer had no
            // way to tell: they got a short round and a server log they never
            // see. The picker is where they fix it, so they need to know.
            const libraryDraw = await this.autoFillFromLibrary(round.id, competitionId, dto)
            return { ...round, libraryDraw }
        }

        return round
    }

    /// Draws the round's challenges at random from the published library,
    /// matching the counts the organizer planned.
    ///
    /// Best effort by design. It runs after the round exists, and a library
    /// with four published questions cannot satisfy a plan for six — reporting
    /// that as a failure would mean the organizer loses a round they correctly
    /// created, over something they can fix by hand in the picker. So it takes
    /// what it can and leaves the rest for them.
    ///
    /// What it may draw is decided by `libraryPool`.
    private async autoFillFromLibrary(
        roundId: string,
        competitionId: string,
        plan: {
            plannedMcqCount?: number | null
            plannedCodingCount?: number | null
            plannedDebuggingCount?: number | null
            difficulty?: Difficulty | null
        }
    ): Promise<{
        wanted: Partial<Record<ChallengeType, number>>
        drawn: Partial<Record<ChallengeType, number>>
    }> {
        const wanted: Partial<Record<ChallengeType, number>> = {
            [ChallengeType.MCQ]: plan.plannedMcqCount ?? 0,
            [ChallengeType.CODING]: plan.plannedCodingCount ?? 0,
            [ChallengeType.DEBUGGING]: plan.plannedDebuggingCount ?? 0,
        }

        const drawnByType: Partial<Record<ChallengeType, number>> = {}
        const summary = () => ({ wanted, drawn: drawnByType })

        const total = Object.values(wanted).reduce((sum, n) => sum + (n ?? 0), 0)
        if (total === 0) return summary()

        try {
            // The tier, ENFORCED here. It used to suggest a duration and
            // nothing else, which made "Hard" a label on a round that could be
            // filled with easy questions. Where it has teeth is the draw: if an
            // organizer says the round is Hard, the library only offers Hard
            // challenges.
            //
            // It stays advisory for a hand-picked round. An organizer choosing
            // each challenge themselves can see its difficulty and has reasons
            // this cannot know — a deliberately gentle opener, a single hard
            // closer. Refusing those would be policing a judgement rather than
            // helping with one.
            const pool = await libraryPool(this.prisma, competitionId, {
                difficulty: plan.difficulty,
            })

            if (pool.length === 0 && plan.difficulty) {
                this.logger.warn(
                    `Round ${roundId}: no unused ${plan.difficulty} challenges filed under the competition, ` +
                        `so nothing was drawn`
                )
                return summary()
            }

            // Seeded on a fresh uuid rather than on the round, so creating two
            // rounds from the same library gives two different draws.
            const drawn = seededShuffle(pool, randomUUID())

            const picked: string[] = []
            for (const [type, n] of Object.entries(wanted) as [ChallengeType, number][]) {
                if (!n) continue
                const forType = drawn
                    .filter((c) => c.type === type)
                    .slice(0, n)
                    .map((c) => c.id)
                drawnByType[type] = forType.length
                picked.push(...forType)
            }

            if (picked.length === 0) return summary()

            await this.prisma.roundChallenge.createMany({
                data: picked.map((challengeId, orderIndex) => ({
                    roundId,
                    challengeId,
                    orderIndex,
                })),
            })

            this.logger.log(
                `Round ${roundId}: drew ${picked.length} of ${total} planned challenge(s) ` +
                    `from the library${plan.difficulty ? ` at ${plan.difficulty}` : ''}`
            )

            return summary()
        } catch (error) {
            // The round is already created and is perfectly usable; the
            // organizer picks its challenges by hand. Failing the request here
            // would destroy work over an optional convenience.
            this.logger.error(
                `Round ${roundId}: could not draw challenges from the library: ${
                    (error as Error).message
                }`
            )

            return summary()
        }
    }

    /// The same pool for the picker's "fill at random", so the button and the
    /// automatic draw cannot disagree. The round's own challenges do not count
    /// as used, and its tier applies as it does to the automatic draw.
    async drawPool(roundId: string) {
        const round = await this.prisma.round.findUnique({
            where: { id: roundId },
            select: { id: true, competitionId: true, difficulty: true },
        })
        if (!round) throw new NotFoundException('Round not found')

        const pool = await libraryPool(this.prisma, round.competitionId, {
            exceptRoundId: round.id,
            difficulty: round.difficulty,
        })

        return { challengeIds: pool.map((c) => c.id) }
    }

    async update(roundId: string, dto: UpdateRoundDto) {
        const round = await this.requireRound(roundId)
        if (round.state !== RoundState.DRAFT && round.state !== RoundState.SCHEDULED) {
            throw new ForbiddenException('A round can only be edited before it goes live')
        }

        if (dto.weight !== undefined) {
            await this.assertWeightBudget(round.competitionId, roundId, dto.weight)
        }

        return this.prisma.round.update({
            where: { id: roundId },
            data: {
                name: dto.name,
                description: dto.description,
                weight: dto.weight !== undefined ? new Prisma.Decimal(dto.weight) : undefined,
                durationSeconds: dto.durationSeconds,
                difficulty: dto.difficulty,
                allowedLanguages: dto.allowedLanguages,
                revealMode: dto.revealMode,
                participationMode: dto.participationMode,
                attemptLimit: dto.attemptLimit,
                negativeMarking: dto.negativeMarking,
                // Passed through as given, so absent leaves the plan alone and
                // an explicit null drops a kind from it.
                plannedMcqCount: dto.plannedMcqCount,
                plannedCodingCount: dto.plannedCodingCount,
                plannedDebuggingCount: dto.plannedDebuggingCount,
                // Absent leaves a part's clock alone; an explicit null makes
                // that part untimed.
                mcqDurationSeconds: dto.mcqDurationSeconds,
                codingDurationSeconds: dto.codingDurationSeconds,
                debuggingDurationSeconds: dto.debuggingDurationSeconds,
                // Absent leaves the per-question clock alone; null removes it.
                mcqQuestionSeconds: dto.mcqQuestionSeconds,
                mcqLateCapPercent: dto.mcqLateCapPercent,
                partsOrdered: dto.partsOrdered,
                // Absent leaves leaving-the-round checks alone; null turns them off.
                integrityPenaltyPercent: dto.integrityPenaltyPercent,
                integrityFreeWarnings: dto.integrityFreeWarnings,
                mcqTeamAttempts: dto.mcqTeamAttempts,
                codingTeamAttempts: dto.codingTeamAttempts,
                debuggingTeamAttempts: dto.debuggingTeamAttempts,
            },
        })
    }

    async transition(roundId: string, to: RoundState) {
        const round = await this.requireRound(roundId)

        if (!canTransition(round.state, to)) {
            throw new ConflictException(`A round in ${round.state} cannot move to ${to}`)
        }

        if (to === RoundState.LIVE) {
            const challengeCount = await this.prisma.roundChallenge.count({
                where: { roundId },
            })
            if (challengeCount === 0) {
                throw new BadRequestException(
                    'Add at least one challenge before starting the round'
                )
            }


            // await this.prisma.warm()
        }

        const now = new Date()

        // An ordered round opens its first part the moment it goes live, so
        // nobody sits on a screen with nothing open. Only when nothing is open
        // yet: resuming a paused round must not rewind it to the first part.
        let firstPart: ChallengeType | undefined
        // Only on the first start. A resume from pause keeps whatever the organizer
        // left open, including nothing: an empty list there is a choice, not a gap.
        if (
            to === RoundState.LIVE &&
            round.state !== RoundState.PAUSED &&
            round.partsOrdered &&
            round.openSegments.length === 0
        ) {
            const links = await this.prisma.roundChallenge.findMany({
                where: { roundId },
                select: { challenge: { select: { type: true } } },
            })
            const held = new Set(links.map((l) => l.challenge.type))
            firstPart = SEGMENT_ORDER.find((kind) => held.has(kind))
        }

        const updated = await this.prisma.round.update({
            where: { id: roundId },
            data: {
                state: to,
                openSegments: firstPart ? [firstPart] : undefined,
                startsAt: to === RoundState.LIVE && !round.startsAt ? now : undefined,
                // `&& !round.endsAt` matters for the FINALIZED -> COMPLETED
                // unlock: without it, unlocking a round to correct its scores
                // would stamp a fresh end time over the moment it actually
                // ended, and the recorded timeline would be a lie.
                endsAt: this.nextEndsAt(round, to, now),
            },
        })

        // After the write, and never in a way that can fail it. An organizer
        // pressing Start must not see an error because a fan-out query timed
        // out — `notifyCompetition` swallows and logs, which is the same
        // contract AuditService.record has had all along.
        //
        // Only these two transitions are announced. PAUSED is not an ending
        // (the round is coming back), and FINALIZED and ARCHIVED are
        // bookkeeping that happen after the participant has already been told
        // the round closed. Resuming a paused round transitions to LIVE a
        // second time, which `dedupeKey` absorbs.
        if (to === RoundState.LIVE || to === RoundState.COMPLETED) {
            await this.announceTransition(round, to)
        }

        return updated
    }

    /// Opens one part of a round that runs its parts one at a time. Other open
    /// parts stay open: closing one is a separate, deliberate act (`closePart`).
    ///
    /// Only moves the list. A clock a participant already has is left alone.
    async openPart(roundId: string, segment: ChallengeType) {
        const round = await this.requireOrderedRound(roundId, segment)
        return this.setOpenSegments(roundId, [...round.openSegments, segment])
    }

    /// Closes one part. Participants can no longer start it or submit to it, but
    /// a clock they already have keeps running and nothing they submitted is
    /// touched. Closing a part that is not open changes nothing.
    async closePart(roundId: string, segment: ChallengeType) {
        const round = await this.requireOrderedRound(roundId, segment)
        return this.setOpenSegments(
            roundId,
            round.openSegments.filter((kind) => kind !== segment)
        )
    }

    private async requireOrderedRound(roundId: string, segment: ChallengeType) {
        const round = await this.requireRound(roundId)

        if (round.state !== RoundState.LIVE && round.state !== RoundState.PAUSED) {
            throw new BadRequestException('Parts can only be changed while the round is live or paused')
        }
        if (!round.partsOrdered) {
            throw new BadRequestException('This round does not open its parts one at a time')
        }

        const held = await this.prisma.roundChallenge.count({
            where: { roundId, challenge: { type: segment } },
        })
        if (held === 0) {
            throw new BadRequestException('This round holds no challenges of that kind')
        }
        return round
    }

    /// Stored once each and in the running order, whichever order the organizer
    /// acted in, so the list reads the same everywhere.
    private setOpenSegments(roundId: string, segments: ChallengeType[]) {
        const unique = SEGMENT_ORDER.filter((kind) => segments.includes(kind))
        return this.prisma.round.update({
            where: { id: roundId },
            data: { openSegments: unique },
        })
    }

    /// Each part of the round, how long it gets, and this participant's clock
    /// for it. Shown before any Start button, so nobody commits to a clock
    /// without being told how long it is.
    ///
    /// Returns a part per kind of challenge the round actually holds, in a
    /// fixed order. `durationSeconds: null` on a part means that part is
    /// untimed, which is a setting rather than an absence — a round may hold
    /// untimed questions and a timed coding problem.
    async attemptPreview(roundId: string, userId: string) {
        const round = await this.requireRound(roundId)

        const [links, attempts] = await Promise.all([
            this.prisma.roundChallenge.findMany({
                where: { roundId },
                select: { challenge: { select: { type: true } } },
            }),
            this.prisma.roundAttempt.findMany({ where: { roundId, userId } }),
        ])

        const held = new Set(links.map((l) => l.challenge.type))
        const now = new Date()

        const segments = SEGMENT_ORDER.filter((kind) => held.has(kind)).map((kind) => {
            const attempt = attempts.find((a) => a.segment === kind) ?? null
            const durationSeconds = durationForSegment(round, kind)

            return {
                segment: kind,
                challengeCount: links.filter((l) => l.challenge.type === kind).length,
                durationSeconds,
                attempt,
                /// Null once they have started, or when the part is untimed.
                wouldExpireAt:
                    attempt || !durationSeconds
                        ? null
                        : new Date(now.getTime() + durationSeconds * 1000),
                /// Whether this part is finished for them: the clock ran out or
                /// they were marked done.
                closed: attempt
                    ? Boolean(attempt.endedAt) || attempt.expiresAt.getTime() <= now.getTime()
                    : false,
            }
        })

        return {
            segments,
            /// Whether the organizer opens parts one at a time, and which are
            /// open. Only meaningful when `partsOrdered` is true.
            partsOrdered: round.partsOrdered,
            openSegments: round.openSegments,
            /// The part whose clock is running, if any. Only one may run at a
            /// time, so this is what blocks starting another.
            runningSegment: segments.find((s) => s.attempt && !s.closed)?.segment ?? null,
            serverNow: now,
        }
    }

    /// Starts this participant's clock for one part of the round, or hands back
    /// the one already running for it.
    ///
    /// Idempotent on purpose. A double click, a refresh, or a reconnect must
    /// never mint a second attempt — that would hand out a fresh deadline and
    /// make the time limit worthless. The unique index on
    /// (roundId, userId, segment) is the backstop if two requests race.
    async startAttempt(roundId: string, userId: string, segment: ChallengeType) {
        const round = await this.requireLiveRound(roundId)

        const held = await this.prisma.roundChallenge.count({
            where: { roundId, challenge: { type: segment } },
        })
        if (held === 0) {
            throw new BadRequestException('This round holds no challenges of that kind')
        }

        // Before the idempotent return below: handing back a running attempt
        // for a part the organizer has since closed would be a way round the gate.
        assertPartOpen(round, segment)

        const attempts = await this.prisma.roundAttempt.findMany({
            where: { roundId, userId },
        })

        const mine = attempts.find((a) => a.segment === segment)
        if (mine) return mine

        const now = new Date()

        // One clock at a time. Nobody can work on two parts at once, so a
        // second running clock would be spending time they are not using — and
        // a participant who opened the coding part "to look at it" would come
        // back to find it half gone.
        const running = attempts.find(
            (a) => !a.endedAt && a.expiresAt.getTime() > now.getTime()
        )
        if (running) {
            throw new ConflictException(
                `Finish the ${SEGMENT_NAME[running.segment]} part before starting another. ` +
                    `Only one part of a round is timed at a time.`
            )
        }

        const durationSeconds = durationForSegment(round, segment)
        if (!durationSeconds) {
            throw new BadRequestException(
                'That part of this round is untimed and does not need to be started'
            )
        }

        const attempt = await this.prisma.roundAttempt.create({
            data: {
                roundId,
                userId,
                segment,
                startedAt: now,
                expiresAt: new Date(now.getTime() + durationSeconds * 1000),
            },
        })

        this.stageActivity.started(round.competitionId, userId, attempt.id, roundId, segment)
        return attempt
    }

    /// Ends this participant's clock for a part, early and deliberately.
    ///
    /// Without it, somebody who finishes the questions in ten minutes of their
    /// thirty cannot start the coding part for twenty minutes — the
    /// one-at-a-time rule would hold them there. Submitting the last question
    /// closes the part automatically (see `McqService.closeAttemptIfFinished`);
    /// this is the manual door, for a part they do not intend to finish.
    async finishSegment(roundId: string, userId: string, segment: ChallengeType) {
        const { count } = await this.prisma.roundAttempt.updateMany({
            where: { roundId, userId, segment, endedAt: null },
            data: { endedAt: new Date() },
        })

        if (count === 0) {
            // Nothing was running. If the part was started and has already ended
            // (the last answer closes it by itself) the participant's goal is met,
            // so it is not an error. Only a part they never started is refused.
            const attempt = await this.prisma.roundAttempt.findUnique({
                where: { roundId_userId_segment: { roundId, userId, segment } },
                select: { id: true },
            })
            if (!attempt) {
                throw new NotFoundException('You have not started that part of the round')
            }
        }

        return { finished: true, segment }
    }

    /// The round and this participant's clock for the part a challenge belongs
    /// to, both judged, in one pass.
    ///
    /// Returns the round as well as the attempt so callers do not look it up a
    /// second time. They did at first, and on a database 200ms away that
    /// duplicate round-trip was pure waste on the hottest path in the product.
    async requireRunningAttempt(roundId: string, userId: string, segment: ChallengeType) {
        const round = await this.requireLiveRound(roundId)

        // First, ahead of the untimed shortcut below: an untimed part has no
        // attempt row, so a gate placed after it would never see that part.
        assertPartOpen(round, segment)

        // An untimed part has no attempt and needs none. Judged per part, not
        // per round: a round with timed questions and untimed coding problems
        // enforces a clock on the first and not the second.
        if (!durationForSegment(round, segment)) return { round, attempt: null }

        const attempt = await this.prisma.roundAttempt.findUnique({
            where: { roundId_userId_segment: { roundId, userId, segment } },
        })

        if (!attempt) {
            throw new ForbiddenException(
                `Start the ${SEGMENT_NAME[segment]} part of this round before submitting to it`
            )
        }

        if (Date.now() > attempt.expiresAt.getTime() + SUBMIT_GRACE_MS) {
            throw new ForbiddenException(
                `Your time for the ${SEGMENT_NAME[segment]} part of this round has run out`
            )
        }

        return { round, attempt }
    }

    /// `endsAt` is a record of when the round ended, not a deadline.
    ///
    /// Nothing schedules a close: the duration belongs to each participant and
    /// is measured from their own Start. This stamps the moment an organizer
    /// actually ended the round, and only if it is not already set — unlocking
    /// a FINALIZED round to correct its scores must not rewrite the timeline.
    private nextEndsAt(
        round: { endsAt: Date | null },
        to: RoundState,
        now: Date
    ): Date | undefined {
        return to === RoundState.COMPLETED && !round.endsAt ? now : undefined
    }

    /// Best effort, including the lookup.
    ///
    /// `notifyCompetition` already swallows its own failures, but the query for
    /// the competition name happens here, outside it — and an organizer
    /// pressing Start should not get a 500 because the notification's *inputs*
    /// could not be read either. The whole hook is the boundary, not just the
    /// insert.
    private async announceTransition(
        round: { id: string; name: string; competitionId: string },
        // `typeof`, because Prisma generates RoundState as a const object: the
        // members are values, not types.
        to: (typeof RoundState)['LIVE'] | (typeof RoundState)['COMPLETED']
    ): Promise<void> {
        try {
            const competition = await this.prisma.competition.findUnique({
                where: { id: round.competitionId },
                select: { name: true },
            })

            // The round's own competition is missing, which a foreign key
            // should make impossible. Say nothing rather than send a
            // notification naming an empty competition.
            if (!competition) return

            const template =
                to === RoundState.LIVE
                    ? roundStarted(round, competition.name)
                    : roundEnded(round, competition.name)

            await this.notifications.notifyCompetition(round.competitionId, template)
        } catch (error) {
            this.logger.error(
                `Round ${round.id} moved to ${to} but participants were not notified: ${
                    (error as Error).message
                }`
            )
        }
    }

    /// Change a round's weight, recomputing every score already recorded for it.
    ///
    /// Weight is scoring policy rather than round content, so it is editable
    /// past the DRAFT/SCHEDULED window that `update()` enforces: an organizer
    /// who has spent the whole 1.0 budget on two rounds otherwise cannot add a
    /// third, and cannot free up room either.
    ///
    /// The recompute is the entire point. `ScoreEvent` stores `roundWeight` and
    /// a precomputed `weightedScore`, and the leaderboard SUMs `weightedScore`
    /// directly, so simply updating the round would leave contributions already
    /// recorded at the old weight while later ones used the new one — standings
    /// quietly wrong, with nothing raising an error. Both happen in one
    /// transaction so a failure cannot leave the two disagreeing.
    ///
    /// Exact arithmetic, not re-judging: `rawScore` and `maxRawScore` are both
    /// already on each row, so no submission is re-run and no result changes.
    async setWeight(roundId: string, weight: number) {
        const round = await this.requireRound(roundId)

        // FINALIZED and ARCHIVED are what "certified" means here. Reweighting
        // them would change a published result after the fact.
        if (scoresAreLocked(round.state)) {
            throw new ConflictException(
                `Scores for a ${round.state} round are locked and its weight cannot change. Unlock it first.`
            )
        }

        await this.assertWeightBudget(round.competitionId, roundId, weight)

        // The denominator is the ROUND's total available points, not the
        // challenge's own.
        //
        // This is the whole reason weighted scores are additive: dividing by the
        // round total means summing every event in a round yields exactly
        // (roundRaw / roundMax) x weight, so a round can never contribute more
        // than its weight. An earlier version of this method reused each row's
        // `maxRawScore` — which is the CHALLENGE's maximum — and inflated every
        // score by (roundMax / challengeMax). With two 20-point challenges in a
        // 0.4-weight round, each event scored 0.4 and the round contributed 0.8.
        const links = await this.prisma.roundChallenge.findMany({
            where: { roundId },
            select: { challenge: { select: { points: true } } },
        })
        const roundMaxPoints = links.reduce((sum, l) => sum + l.challenge.points, 0)

        return this.prisma.$transaction(async (tx) => {
            const events = await tx.scoreEvent.findMany({
                where: { roundId },
                select: { id: true, rawScore: true },
            })

            for (const event of events) {
                await tx.scoreEvent.update({
                    where: { id: event.id },
                    data: {
                        roundWeight: new Prisma.Decimal(weight),
                        weightedScore: new Prisma.Decimal(
                            weightedContribution(
                                event.rawScore.toNumber(),
                                roundMaxPoints,
                                weight
                            )
                        ),
                    },
                })
            }

            return tx.round.update({
                where: { id: roundId },
                data: { weight: new Prisma.Decimal(weight) },
            })
        })
    }

    /// Permanently remove a round, and only before it has ever opened.
    ///
    /// DRAFT and SCHEDULED are the two states that cannot have accepted a
    /// submission, so deleting one destroys nothing a participant produced.
    /// From LIVE onward the round may own submissions, MCQ attempts and score
    /// events — all of which cascade — so archiving is the only way to retire
    /// it. Enforced here rather than in the UI: a hidden button is not a check.
    async remove(roundId: string) {
        const round = await this.prisma.round.findUnique({
            where: { id: roundId },
            select: { id: true, state: true },
        })
        if (!round) throw new NotFoundException('Round not found')

        if (round.state !== RoundState.DRAFT && round.state !== RoundState.SCHEDULED) {
            throw new ConflictException(
                `A round in ${round.state} cannot be deleted. Archive it instead to keep its results.`
            )
        }

        await this.prisma.round.delete({ where: { id: roundId } })
    }

    async setChallenges(roundId: string, dto: SetRoundChallengesDto) {
        const round = await this.requireRound(roundId)

        if (round.state !== RoundState.DRAFT && round.state !== RoundState.SCHEDULED) {
            throw new ForbiddenException('The challenge set is fixed once a round goes live')
        }

        const challenges = await this.prisma.challenge.findMany({
            where: { id: { in: dto.challengeIds } },
            select: { id: true, isPublished: true },
        })

        if (challenges.length !== dto.challengeIds.length) {
            throw new BadRequestException('One or more challenges do not exist')
        }

        const unpublished = challenges.filter((c) => !c.isPublished)
        if (unpublished.length > 0) {
            throw new BadRequestException(
                'Every challenge must be published before it is used in a round'
            )
        }

        await this.prisma.$transaction([
            this.prisma.roundChallenge.deleteMany({ where: { roundId } }),
            this.prisma.roundChallenge.createMany({
                data: dto.challengeIds.map((challengeId, orderIndex) => ({
                    roundId,
                    challengeId,
                    orderIndex,
                })),
            }),
        ])

        return { roundId, challengeCount: dto.challengeIds.length }
    }

    async findOneForOrganizer(roundId: string) {
        const round = await this.prisma.round.findUnique({
            where: { id: roundId },
            include: {
                challenges: {
                    orderBy: { orderIndex: 'asc' },
                    include: {
                        challenge: {
                            select: {
                                id: true,
                                title: true,
                                type: true,
                                category: true,
                                difficulty: true,
                                points: true,
                                version: true,
                            },
                        },
                    },
                },
            },
        })

        if (!round) throw new NotFoundException('Round not found')
        return round
    }


    async findOneForParticipant(roundId: string, userId: string) {
        const round = await this.prisma.round.findFirst({
            where: { id: roundId, state: { not: RoundState.DRAFT } },
            select: {
                id: true,
                competitionId: true,
                name: true,
                description: true,
                state: true,
                startsAt: true,
                endsAt: true,
                durationSeconds: true,
                // The per-part allowances, which is what the hub shows against
                // each part before anybody starts one.
                mcqDurationSeconds: true,
                codingDurationSeconds: true,
                debuggingDurationSeconds: true,
                mcqQuestionSeconds: true,
                mcqLateCapPercent: true,
                partsOrdered: true,
                openSegments: true,
                integrityPenaltyPercent: true,
                integrityFreeWarnings: true,
                mcqTeamAttempts: true,
                codingTeamAttempts: true,
                debuggingTeamAttempts: true,
                difficulty: true,
                allowedLanguages: true,
                attemptLimit: true,
                negativeMarking: true,
                // A rule of the round, not a secret: it says whether a verdict
                // comes back with each answer. It carries no information about
                // what any answer is.
                revealMode: true,
                _count: { select: { challenges: true } },
            },
        })

        if (!round) throw new NotFoundException('Round not found')

        const enrolled = await this.prisma.competitionParticipant.findUnique({
            where: {
                competitionId_userId: { competitionId: round.competitionId, userId },
            },
            select: { id: true },
        })

        // The client counts down against this, not against its own clock. A
        // laptop five minutes fast would otherwise show five minutes less than
        // the participant actually has — and the device clock is the one input
        // here that nobody controls.
        return { ...round, enrolled: enrolled !== null, serverNow: new Date() }
    }

    /// The whole round as a participant would receive it, for an organizer, in
    /// one request.
    ///
    /// Why this exists: checking a round used to mean publishing the competition,
    /// starting the round and playing it through, which writes attempt,
    /// submission and score rows and cannot be undone once a round is FINALIZED.
    /// So the first person to read a question under competition conditions was a
    /// competitor.
    ///
    /// Three things make it a *preview* rather than an organizer read:
    ///
    /// 1. It serves PARTICIPANT_CHALLENGE_SELECT unchanged. Hidden test cases,
    ///    `isCorrect` and explanations are absent from the challenge objects.
    ///    A screen that showed more than a participant gets could not answer
    ///    "will a participant be confused by this", which is the only question
    ///    it is for.
    /// 2. It shuffles with the same helper the participant path uses, so the
    ///    question and option order follow the same rule. Seeded on the viewer,
    ///    so it is one representative ordering and not what any given
    ///    participant will see.
    /// 3. It is a parallel read, NOT a relaxation of findOneForParticipant.
    ///    Adding a role check that skipped the LIVE and enrolment gates would
    ///    weaken the single path that serves live competition content. This
    ///    method never touches that path, and `GET /rounds/:id` already
    ///    establishes the pattern of branching to a separate organizer method.
    ///
    /// `answerKey` is the one deliberate addition, and it is a SIBLING field,
    /// never merged into a challenge. MCQ verdicts need `isCorrect`, which the
    /// participant selector omits on purpose; the preview page uses the key only
    /// to synthesize the response `POST /submissions/mcq` would have returned.
    /// Merging it into the challenge would defeat the selector.
    async previewForOrganizer(roundId: string, viewerId: string) {
        // No state filter and no enrolment check: a DRAFT round in a DRAFT
        // competition is exactly the case this exists for.
        const round = await this.prisma.round.findUnique({
            where: { id: roundId },
            select: {
                id: true,
                competitionId: true,
                name: true,
                description: true,
                state: true,
                startsAt: true,
                endsAt: true,
                durationSeconds: true,
                // The per-part allowances, which is what the hub shows against
                // each part before anybody starts one.
                mcqDurationSeconds: true,
                codingDurationSeconds: true,
                debuggingDurationSeconds: true,
                mcqQuestionSeconds: true,
                mcqLateCapPercent: true,
                partsOrdered: true,
                openSegments: true,
                integrityPenaltyPercent: true,
                integrityFreeWarnings: true,
                mcqTeamAttempts: true,
                codingTeamAttempts: true,
                debuggingTeamAttempts: true,
                difficulty: true,
                allowedLanguages: true,
                attemptLimit: true,
                negativeMarking: true,
                revealMode: true,
                participationMode: true,
                _count: { select: { challenges: true } },
            },
        })

        if (!round) throw new NotFoundException('Round not found')

        const links = await this.prisma.roundChallenge.findMany({
            where: { roundId },
            orderBy: { orderIndex: 'asc' },
            select: { challengeId: true },
        })

        const ordered = seededShuffle(
            links.map((l) => l.challengeId),
            `${viewerId}:${roundId}`
        )

        const rows = await this.prisma.challenge.findMany({
            where: { id: { in: ordered } },
            select: PARTICIPANT_CHALLENGE_SELECT,
        })

        // findMany does not honour the order of an `in` filter, so the shuffled
        // order is reapplied here. Without this the preview would show questions
        // in database order while a participant saw them shuffled.
        const byId = new Map(rows.map((row) => [row.id, row]))
        const challenges = ordered
            .map((id) => byId.get(id))
            .filter((row): row is (typeof rows)[number] => row !== undefined)
            .map((row) => withShuffledOptions(row, viewerId))

        // Fetched separately, so the correct option never travels inside a
        // challenge object. Only MCQ rounds have anything to put here.
        const correct = await this.prisma.mCQOption.findMany({
            where: { isCorrect: true, question: { challengeId: { in: ordered } } },
            select: {
                id: true,
                question: { select: { challengeId: true, explanation: true } },
            },
        })

        const answerKey = Object.fromEntries(
            correct.map((option) => [
                option.question.challengeId,
                { correctOptionId: option.id, explanation: option.question.explanation },
            ])
        )

        return {
            ...round,
            challenges,
            answerKey,
            // Mirrors findOneForParticipant so the preview page can reuse the
            // same countdown code rather than growing a second clock.
            serverNow: new Date(),
        }
    }

    /// What a round holds, in the participant's own order, with no challenge
    /// content. The round hub lists this; each workspace passes `type` to get
    /// only its own. The content itself still goes through the per-challenge
    /// authorization in ChallengesService.
    ///
    /// `type`, `title` and `points` are all in PARTICIPANT_CHALLENGE_SELECT
    /// already, so naming them here reveals nothing a participant could not
    /// fetch one challenge at a time.
    async challengeIdsForParticipant(roundId: string, userId: string, type?: ChallengeType) {
        const round = await this.requireLiveRound(roundId)

        const enrolled = await this.prisma.competitionParticipant.findUnique({
            where: {
                competitionId_userId: { competitionId: round.competitionId, userId },
            },
            select: { id: true },
        })

        if (!enrolled) {
            throw new ForbiddenException('Join the competition to view its challenges')
        }

        // A workspace asks for one kind; a closed kind is not listed. The hub's
        // unfiltered listing carries titles only and stays available.
        if (type) assertPartOpen(round, type)

        const links = await this.prisma.roundChallenge.findMany({
            where: { roundId },
            orderBy: { orderIndex: 'asc' },
            select: {
                challenge: { select: { id: true, type: true, title: true, points: true } },
            },
        })

        // Per-participant question order, seeded so a refresh does not reshuffle
        // mid-round. Combined with the per-participant option order already in
        // ChallengesService, two people sitting together share neither a question
        // number nor an option letter — so "number 4 is B" carries no information.
        //
        // Shuffled BEFORE the type filter, deliberately. Filtering first would
        // shuffle a different-sized array and so a different permutation, and
        // the hub's third coding problem would not be the coding workspace's
        // third. The hub exists to be navigated from, so those two have to agree.
        const ordered = seededShuffle(
            links.map((l) => l.challenge),
            `${userId}:${roundId}`
        )

        const challenges = type ? ordered.filter((c) => c.type === type) : ordered

        return { challengeIds: challenges.map((c) => c.id), challenges }
    }

    async requireLiveRound(roundId: string) {
        const round = await this.prisma.round.findUnique({
            where: { id: roundId },
            select: {
                id: true,
                competitionId: true,
                state: true,
                startsAt: true,
                endsAt: true,
                durationSeconds: true,
                // The three that decide a clock. `durationSeconds` is kept only
                // as the record of what was set; it governs nothing.
                mcqDurationSeconds: true,
                codingDurationSeconds: true,
                debuggingDurationSeconds: true,
                mcqQuestionSeconds: true,
                mcqLateCapPercent: true,
                integrityPenaltyPercent: true,
                integrityFreeWarnings: true,
                weight: true,
                allowedLanguages: true,
                revealMode: true,
                participationMode: true,
                negativeMarking: true,
                attemptLimit: true,
                // The team caps, read on the submission path: how many members
                // may attempt each challenge of a kind.
                mcqTeamAttempts: true,
                codingTeamAttempts: true,
                debuggingTeamAttempts: true,
                partsOrdered: true,
                openSegments: true,
            },
        })

        if (!round) throw new NotFoundException('Round not found')

        if (round.state === RoundState.PAUSED) {
            throw new ForbiddenException(
                'This round is paused. The organizer will resume it shortly.'
            )
        }

        if (round.state !== RoundState.LIVE) {
            throw new ForbiddenException('This round is not currently accepting entries')
        }

        // No time check here on purpose. A round is open or closed by its
        // state, which an organizer controls; the clock belongs to each
        // participant and is enforced in `requireRunningAttempt`.
        return round
    }

    private async requireRound(roundId: string) {
        const round = await this.prisma.round.findUnique({ where: { id: roundId } })
        if (!round) throw new NotFoundException('Round not found')
        return round
    }


    /// Where a new round lands in the running order.
    ///
    /// `orderIndex` is unique per competition (`@@unique([competitionId,
    /// orderIndex])`) and there is no way to change it after creation — it is
    /// absent from UpdateRoundDto and no endpoint reorders rounds. So a
    /// requested index that is already taken used to be a dead end: the insert
    /// failed with P2002, which the exception filter renders as the generic "A
    /// record with those values already exists" without naming the field, and
    /// the organizer had nothing to act on. The admin form sends a literal 0
    /// every time it mounts, so this fired on the third round of every
    /// competition.
    ///
    /// Treated as a preference rather than a command: a free index is honoured,
    /// a taken one appends after the last round. Derived from the MAX, never a
    /// count — with rounds at 0 and 2 (one deleted in between) a count would
    /// return 2 and collide all over again.
    private async placeInOrder(competitionId: string, requested?: number): Promise<number> {
        const siblings = await this.prisma.round.findMany({
            where: { competitionId },
            select: { orderIndex: true },
        })

        if (siblings.length === 0) return requested ?? 0

        const taken = new Set(siblings.map((r) => r.orderIndex))
        if (requested !== undefined && !taken.has(requested)) return requested

        return Math.max(...siblings.map((r) => r.orderIndex)) + 1
    }

    /// Round weights are fractions of the final score, so they cannot sum past 1.
    private async assertWeightBudget(
        competitionId: string,
        excludeRoundId: string | null,
        weight: number
    ): Promise<void> {
        const siblings = await this.prisma.round.findMany({
            where: {
                competitionId,
                ...(excludeRoundId ? { id: { not: excludeRoundId } } : {}),
            },
            select: { weight: true },
        })

        const total = siblings.reduce((sum, r) => sum + r.weight.toNumber(), weight)

        if (total > 1.0001) {
            const used = total - weight
            const remaining = Math.max(0, 1 - used)
            // Leads with what is actionable. The previous wording opened with
            // the rejected total, which reads like a ceiling and was taken for
            // one: "would total 1.5000" was reported back as "the max is 1.5".
            throw new BadRequestException(
                `Weights must total 1.0 across a competition's rounds. ` +
                    `The others already use ${used.toFixed(4)}, leaving ${remaining.toFixed(4)}. ` +
                    `this round's ${weight} would take the total to ${total.toFixed(4)}. ` +
                    `Lower an existing round's weight to make room.`
            )
        }
    }
}
