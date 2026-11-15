import {
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import {
  ChallengeType,
  ParticipationMode,
  Prisma,
  RevealMode,
  ScoreSource,
} from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { relabel, seededShuffle } from '../common/shuffle';
import { RoundsService } from '../rounds/rounds.service';
import { hasClosed } from '../rounds/round-state';
import { ScoringService } from '../scoring/scoring.service';
import { gradeMcq } from '../scoring/scoring';
import { capLateScore, isLate } from './mcq-timing';
import { assertTeamAttemptsRemain } from './team-attempts';
import type { SubmitMcqAnswerDto } from './dto/mcq-answer.dto';
import type { OpenMcqQuestionDto } from './dto/mcq-open.dto';

@Injectable()
export class McqService {
  private readonly logger = new Logger(McqService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly rounds: RoundsService,
    private readonly scoring: ScoringService,
  ) {}

  /// Records when a participant first saw a question. The first open wins, so
  /// reopening never restarts the clock. Nothing is written on an untimed round.
  async openQuestion(userId: string, dto: OpenMcqQuestionDto) {
    const { round } = await this.rounds.requireRunningAttempt(
      dto.roundId,
      userId,
      ChallengeType.MCQ,
    );

    await this.assertEnrolled(round.competitionId, userId);

    const link = await this.prisma.roundChallenge.findUnique({
      where: { roundId_challengeId: { roundId: dto.roundId, challengeId: dto.challengeId } },
      select: { challenge: { select: { mcqQuestion: { select: { id: true } } } } },
    });
    if (!link?.challenge.mcqQuestion) {
      throw new NotFoundException('Question not found in this round');
    }

    if ((round.mcqQuestionSeconds ?? null) === null) {
      const now = new Date().toISOString();
      return { openedAt: now, serverNow: now };
    }

    const row = await this.prisma.mCQQuestionOpen.upsert({
      where: {
        userId_roundId_challengeId: {
          userId,
          roundId: dto.roundId,
          challengeId: dto.challengeId,
        },
      },
      create: { userId, roundId: dto.roundId, challengeId: dto.challengeId },
      update: {},
      select: { openedAt: true },
    });
    // The server's own time rides along so a client can place the open on its
    // own clock without trusting that the two clocks agree.
    return { openedAt: row.openedAt.toISOString(), serverNow: new Date().toISOString() };
  }

  async submitAnswer(userId: string, dto: SubmitMcqAnswerDto) {
    // The questions part specifically. A round's parts are timed separately
    // now, so a round with timed questions and an untimed coding problem
    // enforces a clock here and not there.
    const { round } = await this.rounds.requireRunningAttempt(
      dto.roundId,
      userId,
      ChallengeType.MCQ,
    );

    await this.assertEnrolled(round.competitionId, userId);
    await this.assertTeamIfRequired(round.competitionId, userId, round.participationMode);

    const link = await this.prisma.roundChallenge.findUnique({
      where: { roundId_challengeId: { roundId: dto.roundId, challengeId: dto.challengeId } },
      select: {
        challenge: {
          select: {
            id: true,
            points: true,
            version: true,
            mcqQuestion: {
              select: {
                id: true,
                explanation: true,
                options: { select: { id: true, isCorrect: true } },
              },
            },
          },
        },
      },
    });

    if (!link?.challenge.mcqQuestion) {
      throw new NotFoundException('Question not found in this round');
    }

    const { challenge } = link;
    const question = challenge.mcqQuestion!;

    // How many of their teammates have already taken this question. Checked
    // after the question is resolved, because the cap is per challenge.
    await assertTeamAttemptsRemain(this.prisma, {
      round,
      challengeId: challenge.id,
      challengeType: ChallengeType.MCQ,
      userId,
    });

    const selected = question.options.find((o) => o.id === dto.optionId);
    if (!selected) {
      throw new NotFoundException('That option does not belong to this question');
    }

    // One attempt per question PER ROUND. Enforced here for a clear error, and by
    // a unique index on (userId, roundId, questionId) so concurrent requests
    // cannot both land. Scoping to the round matters because the challenge
    // library is shared: the same question may appear in a later competition.
    const existing = await this.prisma.mCQAttempt.findUnique({
      where: {
        userId_roundId_questionId: {
          userId,
          roundId: dto.roundId,
          questionId: question.id,
        },
      },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('You have already answered this question');
    }

    const correctOption = question.options.find((o) => o.isCorrect)!;
    const isCorrect = selected.isCorrect;
    const gradedScore = gradeMcq(isCorrect, challenge.points, round.negativeMarking.toNumber());

    const answeredAt = new Date();

    // A round with no per-question clock never reads the open table, so its
    // scoring is exactly what it was before the clock existed.
    const seconds = round.mcqQuestionSeconds ?? null;
    let rawScore = gradedScore;
    let late = false;
    let elapsedMs: number | undefined;
    if (seconds !== null) {
      const opened = await this.prisma.mCQQuestionOpen.findUnique({
        where: {
          userId_roundId_challengeId: {
            userId,
            roundId: dto.roundId,
            challengeId: challenge.id,
          },
        },
        select: { openedAt: true },
      });
      late = isLate(opened?.openedAt ?? null, answeredAt, seconds);
      elapsedMs = opened ? answeredAt.getTime() - opened.openedAt.getTime() : undefined;
      if (late) rawScore = capLateScore(gradedScore, challenge.points, round.mcqLateCapPercent);
    }

    const timeToSolveMs = round.startsAt
      ? answeredAt.getTime() - round.startsAt.getTime()
      : null;

    try {
      const attempt = await this.prisma.mCQAttempt.create({
        data: {
          userId,
          challengeId: challenge.id,
          questionId: question.id,
          roundId: dto.roundId,
          selectedOptionId: selected.id,
          isCorrect,
          rawScore: new Prisma.Decimal(rawScore),
          questionVersion: challenge.version,
          correctOptionId: correctOption.id,
          answeredAt,
          late,
          elapsedMs,
        },
        select: { id: true, answeredAt: true },
      });

      await this.scoring.record({
        competitionId: round.competitionId,
        roundId: dto.roundId,
        userId,
        challengeId: challenge.id,
        source: ScoreSource.MCQ,
        rawScore,
        maxRawScore: challenge.points,
        roundWeight: round.weight.toNumber(),
        roundMaxPoints: await this.scoring.roundMaxPoints(dto.roundId),
        timeToSolveMs,
        mcqAttemptId: attempt.id,
        participationMode: round.participationMode,
      });

      // Answering the last question is the end of this participant's round, and
      // therefore the end of their clock.
      await this.closeAttemptIfFinished(userId, dto.roundId);

      // The response SHAPE is discriminated rather than widened: under any mode
      // other than IMMEDIATE the correctness keys are absent entirely, so a client
      // cannot infer the answer from the presence of a null field.
      if (round.revealMode !== RevealMode.IMMEDIATE) {
        return { recorded: true, answeredAt: attempt.answeredAt, revealed: false as const };
      }

      return {
        recorded: true,
        answeredAt: attempt.answeredAt,
        revealed: true as const,
        isCorrect,
        correctOptionId: correctOption.id,
        explanation: question.explanation,
        pointsAwarded: rawScore,
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('You have already answered this question');
      }
      throw error;
    }
  }

  /// Stops this participant's clock once every question in the round is answered.
  ///
  /// Without it the timer kept running after the last answer, and the audience
  /// display counted somebody who had finished as still working until their
  /// time expired — `field()` reads exactly this column to tell the two apart.
  ///
  /// Best effort. The answer is already recorded and scored by the time this
  /// runs, so a failure here must not turn a successful submission into an
  /// error the participant reads as "your answer was not saved".
  ///
  /// `updateMany` with `endedAt: null` rather than a read then a write: two
  /// answers landing together cannot both stamp the clock.
  private async closeAttemptIfFinished(userId: string, roundId: string): Promise<void> {
    try {
      const [answered, total] = await Promise.all([
        this.prisma.mCQAttempt.count({ where: { userId, roundId } }),
        this.prisma.roundChallenge.count({
          where: { roundId, challenge: { type: ChallengeType.MCQ } },
        }),
      ]);

      if (total === 0 || answered < total) return;

      // The QUESTIONS part only. A round's parts are timed separately, so
      // answering the last question must not stop a coding clock that is
      // running beside it — and closing this part is what frees the
      // participant to start the next one.
      await this.prisma.roundAttempt.updateMany({
        where: { roundId, userId, segment: ChallengeType.MCQ, endedAt: null },
        data: { endedAt: new Date() },
      });
    } catch (error) {
      this.logger.error(
        `${userId} finished round ${roundId} but their clock was not stopped: ${
          (error as Error).message
        }`,
      );
    }
  }

  /// Which questions in a live round the participant has already answered, so
  /// the UI can resume correctly. Carries no correctness information.
  async progress(userId: string, roundId: string) {
    const attempts = await this.prisma.mCQAttempt.findMany({
      where: { userId, roundId },
      select: { challengeId: true, questionId: true, answeredAt: true },
    });

    // Only the questions. A mixed round's coding and debugging challenges are
    // not part of "how many questions have I answered".
    const total = await this.prisma.roundChallenge.count({
      where: { roundId, challenge: { type: ChallengeType.MCQ } },
    });

    return { answered: attempts, answeredCount: attempts.length, totalQuestions: total };
  }

  /// Full results including the correct answer and explanation. Available only
  /// once the round is COMPLETED or ARCHIVED.
  async results(userId: string, roundId: string) {
    const round = await this.prisma.round.findUnique({
      where: { id: roundId },
      select: { id: true, state: true, name: true, revealMode: true },
    });

    if (!round) throw new NotFoundException('Round not found');

    // NEVER means the answers stay closed permanently, not merely until the round
    // ends — an organizer choosing it wants the question bank kept reusable.
    if (round.revealMode === RevealMode.NEVER) {
      throw new ForbiddenException('Answers are not published for this round');
    }

    if (!hasClosed(round.state)) {
      throw new ForbiddenException('Results are published once the round closes');
    }

    const attempts = await this.prisma.mCQAttempt.findMany({
      where: { userId, roundId },
      orderBy: { answeredAt: 'asc' },
      select: {
        isCorrect: true,
        rawScore: true,
        selectedOptionId: true,
        correctOptionId: true,
        answeredAt: true,
        questionId: true,
        challenge: { select: { id: true, title: true, points: true } },
        question: {
          select: {
            prompt: true,
            explanation: true,
            options: {
              orderBy: { orderIndex: 'asc' },
              select: { id: true, label: true, text: true },
            },
          },
        },
      },
    });

    const earned = attempts.reduce((sum, a) => sum + a.rawScore.toNumber(), 0);
    const available = attempts.reduce((sum, a) => sum + a.challenge.points, 0);

    // Re-apply the participant's own ordering so the review screen shows the same
    // letters they answered under. Without this, someone who picked "C" during the
    // round would see their answer sitting against a different letter afterwards.
    const ordered = attempts.map((attempt) => ({
      ...attempt,
      question: {
        ...attempt.question,
        options: relabel(
          seededShuffle(attempt.question.options, `${userId}:${attempt.questionId}`),
        ),
      },
    }));

    return { round, attempts: ordered, earned, available };
  }

  /// A team round scores through the team, so an unteamed participant would
  /// submit work that lands nowhere. Better to refuse clearly than to silently
  /// drop their score.
  private async assertTeamIfRequired(
    _competitionId: string,
    userId: string,
    mode: ParticipationMode,
  ): Promise<void> {
    if (mode === ParticipationMode.INDIVIDUAL) return;

    // Any team, not a team in this competition: a team carries across
    // competitions now, so the competition does not narrow the answer.
    const membership = await this.prisma.teamMember.findUnique({
      where: { userId },
      select: { id: true },
    });

    if (!membership) {
      throw new ForbiddenException('Join a team before taking part in this round');
    }
  }

  private async assertEnrolled(competitionId: string, userId: string): Promise<void> {
    const enrolled = await this.prisma.competitionParticipant.findUnique({
      where: { competitionId_userId: { competitionId, userId } },
      select: { id: true },
    });

    if (!enrolled) {
      throw new ForbiddenException('Join the competition before submitting answers');
    }
  }
}
