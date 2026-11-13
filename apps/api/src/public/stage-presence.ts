import { Injectable, Logger } from '@nestjs/common';
import { CompetitionState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { StageActivity } from './stage-activity';
import { StageBus } from './stage-bus';

/// Announces an already-enrolled participant as "joined" when they sign in or
/// open a round of a LIVE competition. Fire-and-forget like StageActivity:
/// returns at once, never throws, and costs no query while nobody is watching.
@Injectable()
export class StagePresence {
  private readonly logger = new Logger(StagePresence.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly bus: StageBus,
    private readonly activity: StageActivity,
  ) {}

  loggedIn(userId: string): void {
    this.run(async () => {
      if (!this.bus.hasAnySubscribers()) return;
      const enrolments = await this.prisma.competitionParticipant.findMany({
        where: { userId, competition: { state: CompetitionState.LIVE } },
        select: { id: true, competitionId: true },
      });
      for (const e of enrolments) this.activity.joined(e.competitionId, userId, e.id);
    });
  }

  openedRound(competitionId: string, userId: string): void {
    this.run(async () => {
      if (!this.bus.hasSubscribers(competitionId)) return;
      if (this.activity.joinedRecently(competitionId, userId)) return;
      const enrolment = await this.prisma.competitionParticipant.findUnique({
        where: { competitionId_userId: { competitionId, userId } },
        select: { id: true, competition: { select: { state: true } } },
      });
      if (enrolment?.competition.state !== CompetitionState.LIVE) return;
      this.activity.joined(competitionId, userId, enrolment.id);
    });
  }

  private run(work: () => Promise<void>): void {
    Promise.resolve()
      .then(work)
      .catch((err: unknown) => {
        this.logger.warn(
          `Stage presence failed: ${err instanceof Error ? err.message : String(err)}`,
        );
      });
  }
}
