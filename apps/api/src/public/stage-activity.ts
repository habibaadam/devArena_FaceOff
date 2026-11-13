import { Injectable, Logger } from '@nestjs/common';
import { ActivityBuilder } from './activity-builder';
import { StageBus } from './stage-bus';
import type { StageItem } from './stage-item';

export const JOIN_TTL_MS = 6 * 60 * 60 * 1000;
export const JOIN_MEMORY_CAP = 10_000;

/// What the write paths call to tell the audience stream something happened.
///
/// Fire-and-forget: every method returns immediately and never throws, so a
/// broken announcement can never fail or slow the write that triggered it.
@Injectable()
export class StageActivity {
  private readonly logger = new Logger(StageActivity.name);
  /// `competitionId:userId` -> when its join was announced. In memory, so a
  /// restart forgets it; single API instance, like the bus.
  private readonly announcedJoins = new Map<string, number>();

  constructor(
    private readonly bus: StageBus,
    private readonly builder: ActivityBuilder,
  ) {}

  scored(competitionId: string, eventId: string): void {
    this.announce(competitionId, () => this.builder.fromScore(eventId));
  }

  /// At most once per (competition, user) per JOIN_TTL_MS, whichever path
  /// (enrolment, login, opening a round) gets there first. Only counted when
  /// someone is watching, so a login before the stage opens does not use it up.
  joined(competitionId: string, userId: string, participantId: string): void {
    if (!this.bus.hasSubscribers(competitionId)) return;
    if (this.joinedRecently(competitionId, userId)) return;
    this.rememberJoin(competitionId, userId);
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

  joinedRecently(competitionId: string, userId: string): boolean {
    const at = this.announcedJoins.get(`${competitionId}:${userId}`);
    return at !== undefined && Date.now() - at < JOIN_TTL_MS;
  }

  private rememberJoin(competitionId: string, userId: string): void {
    const key = `${competitionId}:${userId}`;
    // Re-inserting keeps the Map's insertion order oldest-first for eviction.
    this.announcedJoins.delete(key);
    this.announcedJoins.set(key, Date.now());
    while (this.announcedJoins.size > JOIN_MEMORY_CAP) {
      const oldest = this.announcedJoins.keys().next().value as string;
      this.announcedJoins.delete(oldest);
    }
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
