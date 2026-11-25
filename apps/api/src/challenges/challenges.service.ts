import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ChallengeType, Prisma, RoundState } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { withShuffledOptions } from '../common/shuffle';
import { stampQuestionOpen } from '../submissions/mcq-open';
import { assertPartOpen } from '../rounds/ordered-parts';
import {
  ORGANIZER_CHALLENGE_SELECT,
  PARTICIPANT_CHALLENGE_SELECT,
} from './challenge.selectors';
import type {
  CreateCodingChallengeDto,
  CreateDebuggingChallengeDto,
  CreateMCQChallengeDto,
  BulkPublishChallengesDto,
  PublishChallengeDto,
} from './dto/challenge.dto';

@Injectable()
export class ChallengesService {
  constructor(private readonly prisma: PrismaService) {}

  async createMCQ(dto: CreateMCQChallengeDto) {
    const correct = dto.options.filter((o) => o.isCorrect);
    if (correct.length !== 1) {
      throw new BadRequestException('An MCQ must have exactly one correct option');
    }

    const labels = new Set(dto.options.map((o) => o.label));
    if (labels.size !== 4) {
      throw new BadRequestException('Options must be labelled A, B, C and D exactly once each');
    }

    return this.prisma.challenge.create({
      data: {
        type: ChallengeType.MCQ,
        title: dto.title,
        category: dto.category,
        difficulty: dto.difficulty,
        points: dto.points,
        competitionId: dto.competitionId ?? null,
        mcqQuestion: {
          create: {
            prompt: dto.prompt,
            codeSnippet: dto.codeSnippet,
            explanation: dto.explanation,
            options: {
              create: dto.options.map((option, orderIndex) => ({
                label: option.label,
                text: option.text,
                isCorrect: option.isCorrect,
                orderIndex,
              })),
            },
          },
        },
      },
      select: ORGANIZER_CHALLENGE_SELECT,
    });
  }

  async createCoding(dto: CreateCodingChallengeDto) {
    if (!dto.testCases.some((tc) => tc.isHidden)) {
      throw new BadRequestException(
        'A coding challenge needs at least one hidden test case, or the solution can be hard-coded',
      );
    }

    if (!dto.testCases.some((tc) => !tc.isHidden)) {
      throw new BadRequestException(
        'A coding challenge needs at least one visible test case so participants can run their code',
      );
    }

    return this.prisma.challenge.create({
      data: {
        type: ChallengeType.CODING,
        title: dto.title,
        category: dto.category,
        difficulty: dto.difficulty,
        points: dto.points,
        competitionId: dto.competitionId ?? null,
        codingChallenge: {
          create: {
            statement: dto.statement,
            constraints: dto.constraints,
            inputFormat: dto.inputFormat,
            outputFormat: dto.outputFormat,
            starterCode: dto.starterCode ?? undefined,
            cpuTimeLimit: dto.cpuTimeLimit
              ? new Prisma.Decimal(dto.cpuTimeLimit)
              : undefined,
            memoryLimitKb: dto.memoryLimitKb,
            maxFileSizeKb: dto.maxFileSizeKb,
            testCases: {
              create: dto.testCases.map((tc, orderIndex) => ({
                stdin: tc.stdin,
                expectedOutput: tc.expectedOutput,
                isHidden: tc.isHidden,
                weight: tc.weight ?? 1,
                orderIndex,
              })),
            },
          },
        },
      },
      select: ORGANIZER_CHALLENGE_SELECT,
    });
  }

  async createDebugging(dto: CreateDebuggingChallengeDto) {
    if (!dto.testCases.some((tc) => tc.isHidden)) {
      throw new BadRequestException(
        'A debugging challenge needs at least one hidden test case, or the fix can be hard-coded',
      );
    }

    // Mirrors createCoding. Without a visible case the participant is shown no
    // example of what the fixed program should print, and a debugging question
    // has no statement or output format to fall back on either.
    if (!dto.testCases.some((tc) => !tc.isHidden)) {
      throw new BadRequestException(
        'A debugging challenge needs at least one visible test case so participants can see the expected output',
      );
    }

    if (Object.keys(dto.brokenCode).length === 0) {
      throw new BadRequestException('Provide the broken code in at least one language');
    }

    return this.prisma.challenge.create({
      data: {
        type: ChallengeType.DEBUGGING,
        title: dto.title,
        category: dto.category,
        difficulty: dto.difficulty,
        points: dto.points,
        competitionId: dto.competitionId ?? null,
        debuggingChallenge: {
          create: {
            bugReport: dto.bugReport,
            failingTestOutput: dto.failingTestOutput,
            brokenCode: dto.brokenCode,
            contextFiles: dto.contextFiles ?? undefined,
            cpuTimeLimit: dto.cpuTimeLimit
              ? new Prisma.Decimal(dto.cpuTimeLimit)
              : undefined,
            memoryLimitKb: dto.memoryLimitKb,
            maxFileSizeKb: dto.maxFileSizeKb,
            testCases: {
              create: dto.testCases.map((tc, orderIndex) => ({
                stdin: tc.stdin,
                expectedOutput: tc.expectedOutput,
                isHidden: tc.isHidden,
                weight: tc.weight ?? 1,
                orderIndex,
              })),
            },
          },
        },
      },
      select: ORGANIZER_CHALLENGE_SELECT,
    });
  }

  async setPublished(challengeId: string, dto: PublishChallengeDto) {
    const challenge = await this.prisma.challenge.findUnique({
      where: { id: challengeId },
      select: { id: true, isPublished: true },
    });
    if (!challenge) throw new NotFoundException('Challenge not found');

    if (!dto.isPublished) {
      const inUse = await this.prisma.roundChallenge.count({
        where: {
          challengeId,
          round: { state: { in: [RoundState.LIVE, RoundState.COMPLETED] } },
        },
      });
      if (inUse > 0) {
        throw new ForbiddenException(
          'This challenge is part of a live or completed round and cannot be unpublished',
        );
      }
    }

    return this.prisma.challenge.update({
      where: { id: challengeId },
      data: { isPublished: dto.isPublished },
      select: ORGANIZER_CHALLENGE_SELECT,
    });
  }

  /// Removes a challenge, and only one that has never been used.
  ///
  /// It exists for the case it was asked for: a duplicate noticed just after an
  /// import. Anything beyond that must be refused, because of what the schema
  /// does on a cascade — `Submission` and `MCQAttempt` both declare
  /// `onDelete: Cascade` from `Challenge`, so deleting a used challenge would
  /// silently delete participants' submitted work along with it.
  ///
  /// `ScoreEvent.challengeId` is worse: it carries no relation at all, so no
  /// foreign key would stop the delete and the row would simply point at
  /// nothing. Standings would not move, since `weightedScore` is already
  /// materialised, but the score could never be explained again. So score
  /// events are checked by hand; the database will not do it for us.
  async remove(challengeId: string) {
    const challenge = await this.prisma.challenge.findUnique({
      where: { id: challengeId },
      select: { id: true, title: true },
    });
    if (!challenge) throw new NotFoundException('Challenge not found');

    const [usedInRound, submissions, attempts, scores] = await Promise.all([
      // A DRAFT round is still being assembled, so being attached to one is not
      // use. Any further state means somebody may have seen it.
      this.prisma.roundChallenge.count({
        where: { challengeId, round: { state: { not: RoundState.DRAFT } } },
      }),
      this.prisma.submission.count({ where: { challengeId } }),
      this.prisma.mCQAttempt.count({ where: { challengeId } }),
      this.prisma.scoreEvent.count({ where: { challengeId } }),
    ]);

    if (usedInRound > 0) {
      throw new ForbiddenException(
        'This challenge belongs to a round that has left draft. Remove it from the round first.'
      );
    }

    if (submissions > 0 || attempts > 0 || scores > 0) {
      const worked = submissions + attempts;
      throw new ForbiddenException(
        `Somebody has already worked on this challenge (${worked} ` +
          `${worked === 1 ? 'attempt' : 'attempts'}, ${scores} ` +
          `${scores === 1 ? 'score' : 'scores'}). Deleting it would delete their work too, ` +
          `so it can only be unpublished.`
      );
    }

    await this.prisma.challenge.delete({ where: { id: challengeId } });

    return { deleted: true, id: challengeId, title: challenge.title };
  }

  /// The same change across a batch.
  ///
  /// An import lands thirty drafts at once, and publishing them one at a time
  /// is thirty requests the rate limiter is entitled to refuse halfway. One
  /// statement instead.
  ///
  /// `updateMany` with the inverse of the target state in the WHERE means the
  /// returned count is what actually CHANGED, not what matched: re-publishing
  /// an already-published batch honestly reports zero rather than claiming
  /// thirty. Ids that do not exist are ignored, which is also why the count is
  /// worth reporting back.
  async setPublishedMany(dto: BulkPublishChallengesDto) {
    if (!dto.isPublished) {
      // The same protection the single path gives, asked once for the batch.
      // Refusing the whole batch rather than skipping the protected rows: a
      // partial unpublish leaves the organizer guessing which of thirty took
      // effect, and the fix is to deselect and retry.
      const inUse = await this.prisma.roundChallenge.findMany({
        where: {
          challengeId: { in: dto.ids },
          round: { state: { in: [RoundState.LIVE, RoundState.COMPLETED] } },
        },
        select: { challengeId: true },
        distinct: ['challengeId'],
      });

      if (inUse.length > 0) {
        throw new ForbiddenException(
          `${inUse.length} of these are part of a live or completed round and cannot be ` +
            `unpublished. Nothing was changed.`
        );
      }
    }

    const { count } = await this.prisma.challenge.updateMany({
      where: { id: { in: dto.ids }, isPublished: !dto.isPublished },
      data: { isPublished: dto.isPublished },
    });

    return { updated: count };
  }

  /// The library, optionally narrowed.
  ///
  /// `competitionId` is the challenge's OWNER, not a permission: a round may
  /// still attach a challenge filed under another competition. Narrowing exists
  /// because an imported batch of thirty otherwise disappears into one flat
  /// list.
  async listForOrganizer(type?: ChallengeType, competitionId?: string) {
    return this.prisma.challenge.findMany({
      where: {
        ...(type ? { type } : {}),
        ...(competitionId ? { competitionId } : {}),
      },
      orderBy: { createdAt: 'desc' },
      select: {
        id: true,
        type: true,
        title: true,
        category: true,
        difficulty: true,
        points: true,
        version: true,
        isPublished: true,
        competitionId: true,
        createdAt: true,
      },
    });
  }

  async findOneForOrganizer(challengeId: string) {
    const challenge = await this.prisma.challenge.findUnique({
      where: { id: challengeId },
      select: ORGANIZER_CHALLENGE_SELECT,
    });
    if (!challenge) throw new NotFoundException('Challenge not found');
    return challenge;
  }

  /// A participant may only read a challenge that belongs to a round they are
  /// enrolled in and that is currently live. Before the round starts there is
  /// nothing to see; after it ends the content is no longer needed.
  async findOneForParticipant(challengeId: string, roundId: string, userId: string) {
    const link = await this.prisma.roundChallenge.findUnique({
      where: { roundId_challengeId: { roundId, challengeId } },
      select: {
        // The kind decides which part of the round this challenge belongs to.
        challenge: { select: { type: true } },
        round: {
          select: {
            id: true,
            competitionId: true,
            state: true,
            startsAt: true,
            endsAt: true,
            mcqQuestionSeconds: true,
            partsOrdered: true,
            openSegments: true,
          },
        },
      },
    });

    if (!link) throw new NotFoundException('Challenge not found in this round');

    const { round } = link;

    if (round.state !== RoundState.LIVE) {
      throw new ForbiddenException('This round is not currently open');
    }

    const now = new Date();
    if ((round.startsAt && now < round.startsAt) || (round.endsAt && now > round.endsAt)) {
      throw new ForbiddenException('This round is not currently open');
    }

    const enrolled = await this.prisma.competitionParticipant.findUnique({
      where: {
        competitionId_userId: { competitionId: round.competitionId, userId },
      },
      select: { id: true },
    });

    if (!enrolled) {
      throw new ForbiddenException('Join the competition to view its challenges');
    }

    // Before the content is read and before a question clock is stamped: a part
    // the organizer has not opened must not be readable early, or its questions
    // could be opened ahead of time and their clocks started.
    assertPartOpen(round, link.challenge.type);

    const challenge = await this.prisma.challenge.findUnique({
      where: { id: challengeId },
      select: PARTICIPANT_CHALLENGE_SELECT,
    });

    if (!challenge) throw new NotFoundException('Challenge not found');

    // On a timed round the clock starts when the question is SERVED, not when a
    // client says it opened it: otherwise every body can be fetched up front and
    // the late cap dodged by answering each one straight away. First serve wins,
    // so fetching again never restarts it.
    if (challenge.type === ChallengeType.MCQ && round.mcqQuestionSeconds != null) {
      const openedAt = await stampQuestionOpen(this.prisma, { userId, roundId, challengeId });
      // Handed back with the question, so the page has the start time the moment
      // it has the question and never waits on a second request for it.
      return {
        ...withShuffledOptions(challenge, userId),
        clock: { openedAt: openedAt.toISOString(), serverNow: new Date().toISOString() },
      };
    }

    return withShuffledOptions(challenge, userId);
  }

  /// Every organizer edit bumps the version so submissions graded against the
  /// previous content remain attributable to it.
  async bumpVersion(challengeId: string) {
    return this.prisma.challenge.update({
      where: { id: challengeId },
      data: { version: { increment: 1 } },
      select: { id: true, version: true },
    });
  }
}
