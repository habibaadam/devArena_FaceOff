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
