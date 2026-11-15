import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { RoundState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import {
  isCountableAway,
  MAX_PENALTY_PERCENT,
  strikesAfterFree,
  type IntegrityEventKind,
} from './integrity';

export interface IntegrityEventInput {
  clientEventId: string;
  type: IntegrityEventKind;
  occurredAt: string;
  awayMs?: number;
}

/// An absence is never dropped for its timestamp: a device clock can be wrong,
/// and the longest absences are exactly the ones that began longest ago. The
/// client's time is kept only as information and clamped into the last day, up
/// to now.
const MAX_AGE_MS = 24 * 60 * 60_000;

const percentFor = (strikes: number, percent: number | null) =>
  !percent || strikes <= 0 ? 0 : Math.min(strikes * percent, MAX_PENALTY_PERCENT);

@Injectable()
export class IntegrityService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly leaderboard: LeaderboardService,
  ) {}

  /// Records a batch of events for the signed-in participant. The strike count
  /// and the penalty come from here, never from the client.
  async record(userId: string, roundId: string, events: IntegrityEventInput[]) {
    const round = await this.prisma.round.findUnique({
      where: { id: roundId },
      select: {
        id: true,
        competitionId: true,
        state: true,
        integrityPenaltyPercent: true,
        integrityFreeWarnings: true,
        mcqDurationSeconds: true,
        codingDurationSeconds: true,
        debuggingDurationSeconds: true,
      },
    });
    if (!round) throw new NotFoundException('Round not found');
    if (round.integrityPenaltyPercent === null) {
      throw new BadRequestException('Leaving the round is not checked in this round');
    }
    if (round.state !== RoundState.LIVE) {
      throw new ForbiddenException('This round is not live');
    }

    const enrolled = await this.prisma.competitionParticipant.findUnique({
      where: { competitionId_userId: { competitionId: round.competitionId, userId } },
      select: { id: true },
    });
    if (!enrolled) throw new ForbiddenException('You are not in this competition');

    const now = Date.now();

    // Leaving only counts while a part of the round is running for them. After
    // they have finished, or their time has run out, the page is just waiting.
    // A round with no timed part has no attempts, so it always counts.
    const timed = [
      round.mcqDurationSeconds,
      round.codingDurationSeconds,
      round.debuggingDurationSeconds,
    ].some((seconds) => seconds !== null);
    if (timed) {
      const running = await this.prisma.roundAttempt.findFirst({
        where: { roundId, userId, endedAt: null, expiresAt: { gt: new Date(now) } },
        select: { id: true },
      });
      if (!running) return { ...(await this.status(userId, roundId, round)), recorded: false };
    }

    const team = await this.prisma.teamMember.findUnique({
      where: { userId },
      select: { teamId: true },
    });
    const seen = new Set<string>();
    const rows = [];
    for (const e of events) {
      if (seen.has(e.clientEventId)) continue;
      seen.add(e.clientEventId);

      const claimed = Date.parse(e.occurredAt);
      if (Number.isNaN(claimed)) continue;
      const at = Math.min(now, Math.max(claimed, now - MAX_AGE_MS));
      if (!isCountableAway(e.type, e.awayMs)) continue;

      rows.push({
        userId,
        roundId,
        competitionId: round.competitionId,
        type: e.type,
        occurredAt: new Date(at),
        awayMs: e.awayMs ?? null,
        clientEventId: e.clientEventId,
        teamId: team?.teamId ?? null,
      });
    }

    if (rows.length > 0) {
      await this.prisma.integrityEvent.createMany({ data: rows, skipDuplicates: true });
    }

    return { ...(await this.status(userId, roundId, round)), recorded: true };
  }

  private async status(
    userId: string,
    roundId: string,
    round: { integrityPenaltyPercent: number | null; integrityFreeWarnings: number },
  ) {
    const counted = await this.prisma.integrityEvent.count({
      where: { userId, roundId, waivedAt: null },
    });
    const strikes = strikesAfterFree(counted, round.integrityFreeWarnings);
    return {
      counted,
      strikes,
      penaltyPercent: percentFor(strikes, round.integrityPenaltyPercent),
    };
  }

  /// Per participant: what was recorded, what was waived and what it costs.
  async summaryForRound(roundId: string) {
    const round = await this.prisma.round.findUnique({
      where: { id: roundId },
      select: { integrityPenaltyPercent: true, integrityFreeWarnings: true },
    });
    if (!round) throw new NotFoundException('Round not found');

    const events = await this.prisma.integrityEvent.findMany({
      where: { roundId },
      orderBy: { occurredAt: 'asc' },
      select: {
        id: true,
        userId: true,
        type: true,
        occurredAt: true,
        awayMs: true,
        waivedAt: true,
        user: { select: { profile: { select: { displayName: true } } } },
      },
    });

    const byUser = new Map<
      string,
      {
        userId: string;
        name: string;
        counted: number;
        waived: number;
        events: { id: string; type: string; occurredAt: Date; awayMs: number | null; waived: boolean }[];
      }
    >();
    for (const e of events) {
      const entry = byUser.get(e.userId) ?? {
        userId: e.userId,
        name: e.user.profile?.displayName ?? 'A competitor',
        counted: 0,
        waived: 0,
        events: [],
      };
      if (e.waivedAt) entry.waived += 1;
      else entry.counted += 1;
      entry.events.push({
        id: e.id,
        type: e.type,
        occurredAt: e.occurredAt,
        awayMs: e.awayMs,
        waived: e.waivedAt !== null,
      });
      byUser.set(e.userId, entry);
    }

    const participants = [...byUser.values()].map((p) => {
      const strikes = strikesAfterFree(p.counted, round.integrityFreeWarnings);
      return { ...p, strikes, penaltyPercent: percentFor(strikes, round.integrityPenaltyPercent) };
    });

    return {
      enabled: round.integrityPenaltyPercent !== null,
      penaltyPercent: round.integrityPenaltyPercent,
      freeWarnings: round.integrityFreeWarnings,
      participants,
    };
  }

  /// An organizer excuses one event, for example a notification the participant
  /// did not cause. Idempotent, audited, and refused once standings are final.
  async waive(eventId: string, organizerId: string) {
    const event = await this.prisma.integrityEvent.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        userId: true,
        roundId: true,
        competitionId: true,
        waivedAt: true,
        round: { select: { state: true } },
      },
    });
    if (!event) throw new NotFoundException('Event not found');
    if (event.waivedAt) return { id: event.id, waived: true as const };

    if (event.round.state === RoundState.FINALIZED || event.round.state === RoundState.ARCHIVED) {
      throw new ForbiddenException('The standings for this round are final');
    }

    await this.prisma.integrityEvent.update({
      where: { id: eventId },
      data: { waivedAt: new Date(), waivedById: organizerId },
    });
    await this.audit.record({
      actorId: organizerId,
      action: 'integrity.waive',
      entityType: 'IntegrityEvent',
      entityId: eventId,
      metadata: { roundId: event.roundId, userId: event.userId },
    });
    this.leaderboard.invalidate(event.competitionId);

    return { id: event.id, waived: true as const };
  }
}
