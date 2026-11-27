import { Difficulty } from '@prisma/client'
import { libraryPool } from './library-pool'
import type { PrismaService } from '../prisma/prisma.service'

interface Row {
    id: string
    type: string
    title: string
}

function prismaWith(candidates: Row[], used: Row[]) {
    const challenge = { findMany: jest.fn().mockResolvedValue(candidates) }
    const roundChallenge = {
        findMany: jest.fn().mockResolvedValue(
            used.map((u) => ({ challengeId: u.id, challenge: { type: u.type, title: u.title } }))
        ),
    }
    return { prisma: { challenge, roundChallenge } as unknown as PrismaService, challenge, roundChallenge }
}

const mcq = (id: string, title: string): Row => ({ id, type: 'MCQ', title })

describe('libraryPool', () => {
    it('asks only for published challenges filed under this competition', async () => {
        const { prisma, challenge } = prismaWith([], [])

        await libraryPool(prisma, 'comp-1')

        expect(challenge.findMany.mock.calls[0][0].where).toMatchObject({
            competitionId: 'comp-1',
            isPublished: true,
        })
    })

    it('leaves out anything a round in the competition already uses', async () => {
        const { prisma, challenge, roundChallenge } = prismaWith(
            [mcq('b', 'New one')],
            [mcq('a', 'Old one')]
        )

        await libraryPool(prisma, 'comp-1')

        expect(roundChallenge.findMany.mock.calls[0][0].where).toEqual({
            round: { competitionId: 'comp-1' },
        })
        expect(challenge.findMany.mock.calls[0][0].where.id).toEqual({ notIn: ['a'] })
    })

    it('does not count the round being filled as having used anything', async () => {
        const { prisma, roundChallenge } = prismaWith([], [])

        await libraryPool(prisma, 'comp-1', { exceptRoundId: 'round-3' })

        expect(roundChallenge.findMany.mock.calls[0][0].where).toEqual({
            round: { competitionId: 'comp-1' },
            roundId: { not: 'round-3' },
        })
    })

    it('leaves out a second copy of a used question that was imported again', async () => {
        const { prisma } = prismaWith(
            [mcq('copy', '  which header stops caching? '), mcq('fresh', 'What is a TTL?')],
            [mcq('original', 'Which header stops caching?')]
        )

        const pool = await libraryPool(prisma, 'comp-1')

        expect(pool.map((c) => c.id)).toEqual(['fresh'])
    })

    it('offers only one of two unused copies', async () => {
        const { prisma } = prismaWith([mcq('one', 'Same'), mcq('two', 'Same')], [])

        const pool = await libraryPool(prisma, 'comp-1')

        expect(pool.map((c) => c.id)).toEqual(['one'])
    })

    it('treats the same title on a different kind of challenge as different', async () => {
        const { prisma } = prismaWith(
            [{ id: 'hunt', type: 'DEBUGGING', title: 'Caching' }],
            [mcq('question', 'Caching')]
        )

        const pool = await libraryPool(prisma, 'comp-1')

        expect(pool.map((c) => c.id)).toEqual(['hunt'])
    })

    it('keeps to the round tier when one is set', async () => {
        const { prisma, challenge } = prismaWith([], [])

        await libraryPool(prisma, 'comp-1', { difficulty: Difficulty.HARD })

        expect(challenge.findMany.mock.calls[0][0].where.difficulty).toBe(Difficulty.HARD)
    })
})
