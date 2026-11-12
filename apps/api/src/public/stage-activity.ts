import { Injectable, Logger } from '@nestjs/common';
import { ActivityBuilder } from './activity-builder';
import { StageBus } from './stage-bus';
import type { StageItem } from './stage-item';

/// What the write paths call to tell the audience stream something happened.
///
/// Fire-and-forget: every method returns immediately and never throws, so a
/// broken announcement can never fail or slow the write that triggered it.
@Injectable()
export class StageActivity {
  private readonly logger = new Logger(StageActivity.name);

  constructor(
    private readonly bus: StageBus,
    private readonly builder: ActivityBuilder,
  ) {}

  scored(competitionId: string, eventId: string): void {
    this.announce(competitionId, () => this.builder.fromScore(eventId));
  }

  joined(competitionId: string, userId: string, participantId: string): void {
    this.announce(competitionId, () =>
      this.builder.presence({ kind: 'join', id: participantId, competitionId, userId }),
    );
  }

  started(
    competitionId: string,
    userId: string,
    attemptId: string,
    roundId: string,
    segment: 'MCQ' | 'CODING' | 'DEBUGGING',
  ): void {
    this.announce(competitionId, () =>
      this.builder.presence({
        kind: 'start',
        id: attemptId,
        competitionId,
        userId,
        roundId,
        segment,
      }),
    );
  }

  /// Ends the competition's open streams; the clients then get a 404 on reconnect.
  unpublished(competitionId: string): void {
    this.bus.close(competitionId);
  }

  private announce(competitionId: string, build: () => Promise<StageItem | null>): void {
    if (!this.bus.hasSubscribers(competitionId)) return;

    Promise.resolve()
      .then(build)
      .then((item) => {
        if (item) this.bus.publish(competitionId, { type: 'activity', item });
      })
      .catch((err: unknown) => {
        this.logger.warn(
          `Stage announcement failed for competition ${competitionId}: ${
            err instanceof Error ? err.message : String(err)
          }`,
        );
      });
  }
}
