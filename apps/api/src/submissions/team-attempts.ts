import { ForbiddenException } from '@nestjs/common';
import { ChallengeType, ParticipationMode, SubmissionKind, SubmissionStatus } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

/// Which column caps each kind of challenge.
const CAP_FIELD = {
    [ChallengeType.MCQ]: 'mcqTeamAttempts',
    [ChallengeType.CODING]: 'codingTeamAttempts',
    [ChallengeType.DEBUGGING]: 'debuggingTeamAttempts',
} as const

export interface TeamAttemptCaps {
    mcqTeamAttempts: number | null
    codingTeamAttempts: number | null
    debuggingTeamAttempts: number | null
}

export function teamAttemptCap(
    round: TeamAttemptCaps,
    type: ChallengeType
): number | null {
    return round[CAP_FIELD[type]] ?? null
}

/// Refuses a submission once enough of the submitter's teammates have already
/// attempted this challenge.
///
/// Counted in PEOPLE, not submissions: `attemptLimit` already bounds one
/// person's submissions, and charging a member against both would mean their
/// second try consumed a teammate's slot. A member already in the set may keep
/// going — they are spending their own `attemptLimit`, not the team's.
///
/// **Only on a TEAM round.** A HYBRID round scores individuals as well, so
/// refusing a fourth member there would take away points that are theirs rather
/// than the team's, and an INDIVIDUAL round has no team to be fair between.
///
/// The honest limit, the same one `assertAttemptsRemain` documents for the
/// per-person cap: counting and then inserting is not atomic, so two members
/// submitting at the same instant can both pass a cap with one slot left. It is
/// a fairness guard, not a security boundary, and serialising every submission
/// in a competition would cost far more than the worst case here.
export async function assertTeamAttemptsRemain(
    prisma: PrismaService,
    input: {
        round: TeamAttemptCaps & { id: string; participationMode: ParticipationMode }
        challengeId: string
        challengeType: ChallengeType
        userId: string
    }
): Promise<void> {
    if (input.round.participationMode !== ParticipationMode.TEAM) return

    const cap = teamAttemptCap(input.round, input.challengeType)
    if (!cap) return

    const membership = await prisma.teamMember.findUnique({
        where: { userId: input.userId },
        select: { teamId: true },
    })

    // No team, nothing to be fair between. A TEAM round refuses an unteamed
    // participant elsewhere, with a message about joining a team.
    if (!membership) return

    const teammates = await prisma.teamMember.findMany({
        where: { teamId: membership.teamId },
        select: {
            userId: true,
            user: { select: { profile: { select: { displayName: true } } } },
        },
    })

    const ids = teammates.map((m) => m.userId)

    // Both kinds of attempt, because a round holds both and the cap is per
    // challenge regardless of how that challenge is answered.
    const [answered, submitted] =
        input.challengeType === ChallengeType.MCQ
            ? [
                  await prisma.mCQAttempt.findMany({
                      where: {
                          roundId: input.round.id,
                          challengeId: input.challengeId,
                          userId: { in: ids },
                      },
                      select: { userId: true },
                  }),
                  [] as { userId: string }[],
              ]
            : [
                  [] as { userId: string }[],
                  await prisma.submission.findMany({
                      where: {
                          roundId: input.round.id,
                          challengeId: input.challengeId,
                          userId: { in: ids },
                          kind: SubmissionKind.SUBMIT,
                          // A platform failure must not burn the team's attempt,
                          // which is the same exclusion the per-person cap makes.
                          status: { not: SubmissionStatus.SYSTEM_ERROR },
                      },
                      select: { userId: true },
                  }),
              ]

    const used = new Set([...answered, ...submitted].map((row) => row.userId))

    // Already one of them: they are continuing their own attempt rather than
    // taking a second slot.
    if (used.has(input.userId)) return

    if (used.size < cap) return

    const names = teammates
        .filter((m) => used.has(m.userId))
        .map((m) => m.user.profile?.displayName)
        .filter((name): name is string => Boolean(name))

    // Named, because the whole reason a teammate is blocked is that somebody
    // else covered it — and without the names the team has to work that out in
    // a group chat while the clock runs. Their own teammates only, never
    // another team's.
    const who =
        names.length > 0
            ? `${names.join(', ')} ${names.length === 1 ? 'has' : 'have'} already taken it`
            : `${used.size} of your teammates have already taken it`

    throw new ForbiddenException(
        `Your team's ${cap === 1 ? 'attempt' : `${cap} attempts`} on this challenge ` +
            `${cap === 1 ? 'is' : 'are'} used up. ${who}.`
    )
}
