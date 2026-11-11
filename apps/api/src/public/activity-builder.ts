import { Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { challengeTitles } from './challenge-titles';
import { toStageItem, type StageItem } from './stage-item';

export interface PresenceArgs {
  kind: 'join' | 'start';
  /// The created row's id (participant or attempt). Never a user id: the item
  /// is public.
  id: string;
  competitionId: string;
  userId: string;
  roundId?: string;
  segment?: 'MCQ' | 'CODING' | 'DEBUGGING';
}

@Injectable()
export class ActivityBuilder {
  constructor(private readonly prisma: PrismaService) {}

  async fromScore(eventId: string): Promise<StageItem | null> {
    const row = await this.prisma.scoreEvent.findUnique({
      where: { id: eventId },
      select: {
        id: true,
        updatedAt: true,
        rawScore: true,
        source: true,
        challengeId: true,
        user: { select: { profile: { select: { displayName: true } } } },
        team: { select: { name: true, avatarUrl: true } },
        round: { select: { name: true } },
      },
    });

    if (!row || !row.team) return null;
    if (row.source === 'CODING' && Number(row.rawScore) <= 0) return null;

    const titles = await challengeTitles(
      this.prisma,
      row.source === 'CODING' ? [row.challengeId] : [],
    );
    return toStageItem(row, titles);
  }

  async presence(args: PresenceArgs): Promise<StageItem | null> {
    const membership = await this.prisma.teamMember.findUnique({
      where: { userId: args.userId },
      select: {
        team: { select: { name: true, avatarUrl: true } },
        user: { select: { profile: { select: { displayName: true } } } },
      },
    });
    if (!membership) return null;

    const round =
      args.kind === 'start' && args.roundId
        ? await this.prisma.round.findUnique({
            where: { id: args.roundId },
            select: { name: true },
          })
        : null;

    return {
      id: args.id,
      at: new Date().toISOString(),
      kind: args.kind,
      who: membership.user.profile?.displayName ?? 'A competitor',
      team: { name: membership.team.name, avatarUrl: membership.team.avatarUrl },
      round: round?.name ?? '',
      ...(args.kind === 'start' && args.segment ? { segment: args.segment } : {}),
    };
  }
}
