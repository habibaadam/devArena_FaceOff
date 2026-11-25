import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CompetitionState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { FINISHED_STATES, LeaderboardService } from '../leaderboard/leaderboard.service';
import { teamsInCompetition } from '../teams/team-scope';
import type { CreateScoreAdjustmentDto } from './dto/score-adjustment.dto';

/// Mirrors the CHECK on score_adjustments, so an organizer is told in words
/// rather than by a database error.
const LIMIT = 25;
/// The column holds three decimals, so anything smaller is stored as zero.
const SMALLEST = 0.001;

@Injectable()
export class ScoreAdjustmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: AuditService,
    private readonly leaderboard: LeaderboardService,
  ) {}

  async create(organizerId: string, competitionId: string, dto: CreateScoreAdjustmentDto) {
    if (dto.points === 0) {
      throw new BadRequestException('An adjustment of zero changes nothing');
    }
    if (Math.abs(dto.points) < SMALLEST) {
      throw new BadRequestException(`An adjustment must be at least ${SMALLEST} points`);
    }
    if (Math.abs(dto.points) > LIMIT) {
      throw new BadRequestException(`An adjustment can be at most ${LIMIT} points either way`);
    }
    const reason = dto.reason.trim();
    if (reason.length < 3) {
      throw new BadRequestException('Give a reason of at least 3 characters');
    }

    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      select: { id: true, state: true },
    });
    if (!competition) throw new NotFoundException('Competition not found');
    if (competition.state === CompetitionState.ARCHIVED) {
      throw new BadRequestException('An archived competition cannot be adjusted');
    }

    // Teams belong to the platform, so existing is not enough: an adjustment for a
    // team outside this competition would be saved and never shown. Same notion
    // of taking part as the board uses: already scored, or (while the competition
    // is still running) has an enrolled member. A finished competition lists only
    // teams with results, so an enrolled team without any is refused here too.
    const scored = { scoreEvents: { some: { competitionId } } };
    const takesPart = FINISHED_STATES.includes(competition.state)
      ? scored
      : { OR: [teamsInCompetition(competitionId), scored] };
    const team = await this.prisma.team.findFirst({
      where: { id: dto.teamId, ...takesPart },
      select: { id: true, name: true },
    });
    if (!team) throw new NotFoundException('That team is not taking part in this competition');

    const created = await this.prisma.scoreAdjustment.create({
      data: {
        competitionId,
        teamId: dto.teamId,
        points: dto.points,
        reason,
        createdById: organizerId,
      },
    });

    await this.audit.record({
      actorId: organizerId,
      action: 'score_adjustment.create',
      entityType: 'ScoreAdjustment',
      entityId: created.id,
      metadata: { competitionId, teamId: dto.teamId, team: team.name, points: dto.points, reason },
    });
    this.leaderboard.invalidate(competitionId);

    return created;
  }

  /// Newest first, with the team's name so the organizer can read the history
  /// without cross-referencing ids.
  list(competitionId: string) {
    return this.prisma.scoreAdjustment.findMany({
      where: { competitionId },
      orderBy: { createdAt: 'desc' },
      include: { team: { select: { id: true, name: true } } },
    });
  }

  /// Undo. The row is removed rather than counter-balanced, so the standing is
  /// recalculated without it. That equals the earlier standing except where the
  /// team's score had been held at the floor of zero by the adjustment; the audit
  /// log keeps the record either way.
  async remove(organizerId: string, id: string) {
    const existing = await this.prisma.scoreAdjustment.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Adjustment not found');

    // deleteMany, so a second undo that races the first is a clean not found
    // instead of an unhandled error from deleting a row that is already gone.
    const { count } = await this.prisma.scoreAdjustment.deleteMany({ where: { id } });
    if (count === 0) throw new NotFoundException('Adjustment not found');

    await this.audit.record({
      actorId: organizerId,
      action: 'score_adjustment.delete',
      entityType: 'ScoreAdjustment',
      entityId: id,
      metadata: {
        competitionId: existing.competitionId,
        teamId: existing.teamId,
        points: Number(existing.points),
        reason: existing.reason,
      },
    });
    this.leaderboard.invalidate(existing.competitionId);

    return { removed: true };
  }
}
