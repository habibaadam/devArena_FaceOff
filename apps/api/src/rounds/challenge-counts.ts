import { ChallengeType } from '@prisma/client';

/// How many challenges of each kind a round holds.
///
/// `Round.type` used to answer two questions at once: what the round contains,
/// and which page serves it. Dropping it left the first one unanswered — and a
/// client cannot tell "3 challenges" apart from "2 questions and a bug hunt",
/// which is what decides whether it polls the MCQ progress endpoint, the code
/// one, or both.
export type ChallengeCounts = Record<ChallengeType, number>;

/// Prisma has no grouped count inside a nested select, so the types come back
/// as rows and are tallied here. A round holds tens of challenges at most, so
/// this is cheaper than the second round-trip a `groupBy` would cost.
export const CHALLENGE_TYPE_SELECT = {
    select: { challenge: { select: { type: true } } },
} as const

export function countByType(
    links: readonly { challenge: { type: ChallengeType } }[]
): ChallengeCounts {
    const counts: ChallengeCounts = {
        [ChallengeType.MCQ]: 0,
        [ChallengeType.CODING]: 0,
        [ChallengeType.DEBUGGING]: 0,
    }

    for (const link of links) counts[link.challenge.type] += 1

    return counts
}

/// The order parts of a round are listed in, everywhere.
///
/// Fixed so the hub, the preview and the organizer form agree. A participant
/// chooses which part to start, so this is presentation rather than policy.
export const SEGMENT_ORDER: readonly ChallengeType[] = [
    ChallengeType.MCQ,
    ChallengeType.CODING,
    ChallengeType.DEBUGGING,
]

/// What a part is called when a message has to name one.
export const SEGMENT_NAME: Record<ChallengeType, string> = {
    [ChallengeType.MCQ]: 'questions',
    [ChallengeType.CODING]: 'coding',
    [ChallengeType.DEBUGGING]: 'bug hunt',
}

/// Which column holds each part's allowance.
///
/// Three columns rather than one table, matching `planned*Count`: a round has
/// exactly three possible parts, so a row per part would be a join for data
/// that is always present and never grows.
const SEGMENT_DURATION_FIELD = {
    [ChallengeType.MCQ]: 'mcqDurationSeconds',
    [ChallengeType.CODING]: 'codingDurationSeconds',
    [ChallengeType.DEBUGGING]: 'debuggingDurationSeconds',
} as const

export interface SegmentDurations {
    mcqDurationSeconds: number | null
    codingDurationSeconds: number | null
    debuggingDurationSeconds: number | null
}

/// How long one part of a round gets, or null when that part is untimed.
///
/// Deliberately does NOT fall back to `Round.durationSeconds`. That column no
/// longer decides a clock: a fallback would need null to mean both "inherit the
/// round's length" and "this part has no clock", and the second is a setting an
/// organizer needs — untimed questions beside a timed coding problem.
export function durationForSegment(
    round: SegmentDurations,
    segment: ChallengeType
): number | null {
    return round[SEGMENT_DURATION_FIELD[segment]] ?? null
}
