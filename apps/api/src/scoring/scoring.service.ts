import { Injectable, Logger } from '@nestjs/common';
import { ParticipationMode, Prisma, RoundState, ScoreSource } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { LeaderboardService } from '../leaderboard/leaderboard.service';
import { StageActivity } from '../public/stage-activity';
import { weightedContribution } from './scoring';

export interface RecordScoreInput {
  competitionId: string;
  roundId: string;
  userId: string;
  challengeId: string;
  source: ScoreSource;
  rawScore: number;
  maxRawScore: number;
  roundWeight: number;
  roundMaxPoints: number;
  timeToSolveMs: number | null;
  submissionId?: string;
  mcqAttemptId?: string;
  participationMode?: ParticipationMode;
}

@Injectable()
export class ScoringService {
  private readonly logger = new Logger(ScoringService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly leaderboard: LeaderboardService,
    private readonly stageActivity: StageActivity,
  ) {}

  /// The total points available in a round, used as the denominator that makes
  /// per-challenge weighted scores additive.
  async roundMaxPoints(roundId: string): Promise<number> {
    const links = await this.prisma.roundChallenge.findMany({
      where: { roundId },
      select: { challenge: { select: { points: true } } },
    });

    return links.reduce((sum, link) => sum + link.challenge.points, 0);
  }

  /// Upserted on (userId, roundId, challengeId): a participant's best result for
  /// a challenge is the one that counts, so a later, better coding submission
  /// replaces an earlier one rather than stacking with it.
  async record(input: RecordScoreInput) {
    // A finalized round's results have been published. Refusing here rather than
    // in each caller means a late-arriving judge result cannot quietly rewrite a
    // standing that people have already been told is final.
    const round = await this.prisma.round.findUnique({
      where: { id: input.roundId },
      select: { state: true },
    });

    if (
      round &&
      (round.state === RoundState.FINALIZED || round.state === RoundState.ARCHIVED)
    ) {
      this.logger.warn(
        `Refused a score write to ${round.state} round ${input.roundId} for user ${input.userId}`,
      );
      return null;
    }

    const weightedScore = weightedContribution(
      input.rawScore,
      input.roundMaxPoints,
      input.roundWeight,
    );

    // Resolved here rather than passed in, so every caller attributes team score
    // the same way and none can forget.
    const teamId =
      input.participationMode && input.participationMode !== ParticipationMode.INDIVIDUAL
        ? await this.teamIdFor(input.competitionId, input.userId)
        : null;

    const data = {
      competitionId: input.competitionId,
      teamId,
      roundId: input.roundId,
      userId: input.userId,
      challengeId: input.challengeId,
      source: input.source,
      rawScore: new Prisma.Decimal(input.rawScore),
      maxRawScore: new Prisma.Decimal(input.maxRawScore),
      roundWeight: new Prisma.Decimal(input.roundWeight),
      weightedScore: new Prisma.Decimal(weightedScore),
      timeToSolveMs: input.timeToSolveMs,
      submissionId: input.submissionId ?? null,
      mcqAttemptId: input.mcqAttemptId ?? null,
    };

    const event = await this.prisma.scoreEvent.upsert({
      where: {
        userId_roundId_challengeId: {
          userId: input.userId,
          roundId: input.roundId,
          challengeId: input.challengeId,
        },
      },
      create: data,
      update: data,
    });

    // The cached board is now stale; the next poll rebuilds it.
    this.leaderboard.invalidate(input.competitionId);
    this.stageActivity.scored(input.competitionId, event.id);

    return event;
  }

  /// The team a score is attributed to.
  ///
  /// `competitionId` is no longer part of the lookup: a team carries across
  /// competitions, so a person has one team and it is the same team whichever
  /// competition the score was earned in. Kept as a parameter because the
  /// caller has it and dropping it from the signature would churn every call
  /// site for nothing.
  private async teamIdFor(_competitionId: string, userId: string): Promise<string | null> {
    const membership = await this.prisma.teamMember.findUnique({
      where: { userId },
      select: { teamId: true },
    });

    return membership?.teamId ?? null;
  }

  async bestExisting(userId: string, roundId: string, challengeId: string) {
    return this.prisma.scoreEvent.findUnique({
      where: { userId_roundId_challengeId: { userId, roundId, challengeId } },
      select: { rawScore: true },
    });
  }
}
