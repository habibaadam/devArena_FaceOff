import { ChallengeType, Difficulty } from '@prisma/client'
import type { PrismaService } from '../prisma/prisma.service'

/// Two imports of one question are two rows with two ids, so "already used" has
/// to look at the wording as well.
const sameQuestion = (c: { type: ChallengeType; title: string }) =>
    `${c.type}\n${c.title.trim().toLowerCase()}`

/// What "fill at random" may draw from for a competition: published challenges
/// filed under it that none of its rounds uses.
///
/// It never widens to the shared library or to another competition. A short
/// round is reported to the organizer; an off-topic question is not noticed
/// until a participant reads it.
export async function libraryPool(
    prisma: PrismaService,
    competitionId: string,
    options: { exceptRoundId?: string; difficulty?: Difficulty | null } = {}
): Promise<{ id: string; type: ChallengeType }[]> {
    const used = await prisma.roundChallenge.findMany({
        where: {
            round: { competitionId },
            ...(options.exceptRoundId ? { roundId: { not: options.exceptRoundId } } : {}),
        },
        select: { challengeId: true, challenge: { select: { type: true, title: true } } },
    })

    const candidates = await prisma.challenge.findMany({
        where: {
            competitionId,
            isPublished: true,
            id: { notIn: used.map((u) => u.challengeId) },
            ...(options.difficulty ? { difficulty: options.difficulty } : {}),
        },
        select: { id: true, type: true, title: true },
        orderBy: { createdAt: 'asc' },
    })

    const taken = new Set(used.map((u) => sameQuestion(u.challenge)))
    return candidates.flatMap((candidate) => {
        const key = sameQuestion(candidate)
        if (taken.has(key)) return []
        taken.add(key)
        return [{ id: candidate.id, type: candidate.type }]
    })
}
