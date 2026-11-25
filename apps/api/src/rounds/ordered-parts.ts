import { ForbiddenException } from '@nestjs/common'
import type { ChallengeType } from '@prisma/client'
import { SEGMENT_NAME } from './challenge-counts'

/// Throws unless this part may be worked on right now.
///
/// A round that does not open parts one at a time (every round before the
/// finale) lets any part through, so adding the gate changes nothing for them.
export function assertPartOpen(
    round: { partsOrdered: boolean; openSegments: readonly ChallengeType[] },
    segment: ChallengeType
): void {
    if (!round.partsOrdered) return
    if (round.openSegments.includes(segment)) return

    throw new ForbiddenException(
        `The ${SEGMENT_NAME[segment]} part is not open yet. Wait for the organizer to open it.`
    )
}
