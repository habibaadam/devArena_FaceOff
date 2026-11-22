import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsBoolean,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { Difficulty, Language, ParticipationMode, RevealMode } from '@prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateRoundDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  @Transform(trim)
  name!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Transform(trim)
  description?: string;

  /// Optional, and a preference rather than a command: RoundsService.create
  /// appends after the last round when this is omitted or already taken. The
  /// index is unique per competition and nothing can change it later, so
  /// rejecting a clash would leave the organizer guessing at a free number.
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(50)
  orderIndex?: number;

  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(1)
  weight!: number;


  /// Minimum one minute, maximum eight hours. A round of thirty seconds is a
  /// misconfiguration rather than a format, and one over a day is not a round.
  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(28_800)
  durationSeconds?: number;

  /// Advisory. It prefills a suggested duration in the organizer UI and is not
  /// enforced anywhere — a round can hold challenges of mixed difficulty, so
  /// making this policy would be a lie about what the round contains.
  @IsOptional()
  @IsEnum(Difficulty)
  difficulty?: Difficulty;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsEnum(Language, { each: true })
  allowedLanguages?: Language[];

  @IsOptional()
  @IsEnum(RevealMode)
  revealMode?: RevealMode;

  @IsOptional()
  @IsEnum(ParticipationMode)
  participationMode?: ParticipationMode;

  /// Null means unlimited, which is how every round behaved before this existed.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  attemptLimit?: number;

  /// Points deducted per wrong MCQ answer. gradeMcq() clamps the deduction to the
  /// question's own value, so this can never cost more than the question was worth.
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  negativeMarking?: number;

  /// What the organizer says the round will hold, per kind of challenge. Null
  /// or absent means the kind is not part of the round; a number is the target.
  ///
  /// A plan for the organizer UI, not a rule. Nothing here is checked against
  /// the challenges actually attached by `setChallenges`: a round may still
  /// hold anything, which is the point of a round no longer having a type.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  plannedMcqCount?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  plannedCodingCount?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  plannedDebuggingCount?: number | null;

  /// How long each PART of the round gets, in seconds. Null or absent means
  /// that part is untimed.
  ///
  /// Per kind because a round holds challenges of several kinds and each is
  /// timed on its own: one clock for the whole round gave 15 questions and a
  /// bug hunt 30 minutes between them. Untimed is a real setting rather than an
  /// absence — a round may hold untimed questions and a 45-minute coding
  /// problem, since difficulty need not match across kinds — so nothing falls
  /// back to `durationSeconds`.
  ///
  /// Same floor and ceiling as `durationSeconds`: a part of thirty seconds is a
  /// misconfiguration rather than a format, and one over eight hours is not a
  /// round.
  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(28_800)
  mcqDurationSeconds?: number | null;

  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(28_800)
  codingDurationSeconds?: number | null;

  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(28_800)
  debuggingDurationSeconds?: number | null;

  /// Seconds allowed per question; null or absent means no per-question clock.
  /// An answer given after it is still accepted but earns at most
  /// `mcqLateCapPercent` of the question's points.
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(300)
  mcqQuestionSeconds?: number | null;

  /// Opt in to the organizer opening each part of the round in turn. Off or
  /// absent: any part can be started while the round is live.
  @IsOptional()
  @IsBoolean()
  partsOrdered?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  mcqLateCapPercent?: number;

  /// Percent of the round's share lost per strike when a participant leaves the
  /// round; null or absent turns the check off. The first `integrityFreeWarnings`
  /// events are free.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  integrityPenaltyPercent?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5)
  integrityFreeWarnings?: number;

  /// How many MEMBERS OF A TEAM may attempt each challenge of this kind. Null
  /// or absent means uncapped.
  ///
  /// Counts people, not submissions: `attemptLimit` already bounds one person's
  /// submissions, and counting both would charge a member twice. Per challenge
  /// rather than per part, so a coding cap of 1 gives each problem one solver
  /// and lets three problems be split between three people.
  ///
  /// Applies on TEAM rounds only. A HYBRID round scores individuals too, so
  /// refusing a member there would take away points that are theirs.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  mcqTeamAttempts?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  codingTeamAttempts?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  debuggingTeamAttempts?: number | null;

  /// Draw the round's challenges from the published library at random, to the
  /// planned counts above, instead of picking them by hand.
  ///
  /// Create-only, and best effort: a library with four published questions
  /// cannot satisfy a plan for six, and the round is still created. Challenges
  /// already used by another round in the same competition are excluded, so a
  /// draw cannot ask the same question twice in one competition.
  @IsOptional()
  @IsBoolean()
  autoFillFromLibrary?: boolean;
}

export class UpdateRoundDto {
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  @Transform(trim)
  name?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Transform(trim)
  description?: string;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(1)
  weight?: number;


  /// Minimum one minute, maximum eight hours. A round of thirty seconds is a
  /// misconfiguration rather than a format, and one over a day is not a round.
  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(28_800)
  durationSeconds?: number;

  /// Advisory. It prefills a suggested duration in the organizer UI and is not
  /// enforced anywhere — a round can hold challenges of mixed difficulty, so
  /// making this policy would be a lie about what the round contains.
  @IsOptional()
  @IsEnum(Difficulty)
  difficulty?: Difficulty;

  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsEnum(Language, { each: true })
  allowedLanguages?: Language[];

  @IsOptional()
  @IsEnum(RevealMode)
  revealMode?: RevealMode;

  @IsOptional()
  @IsEnum(ParticipationMode)
  participationMode?: ParticipationMode;

  /// Null means unlimited, which is how every round behaved before this existed.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  attemptLimit?: number;

  /// Points deducted per wrong MCQ answer. gradeMcq() clamps the deduction to the
  /// question's own value, so this can never cost more than the question was worth.
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  @Max(100)
  negativeMarking?: number;

  /// What the organizer says the round will hold, per kind of challenge. Null
  /// or absent means the kind is not part of the round; a number is the target.
  ///
  /// A plan for the organizer UI, not a rule. Nothing here is checked against
  /// the challenges actually attached by `setChallenges`: a round may still
  /// hold anything, which is the point of a round no longer having a type.
  ///
  /// `@IsOptional()` admits null as well as absent, and the two mean different
  /// things on an update: absent leaves the column alone, null clears it. That
  /// is exactly how Prisma reads `undefined` and `null`, so both pass straight
  /// through.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  plannedMcqCount?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  plannedCodingCount?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  plannedDebuggingCount?: number | null;

  /// How long each PART of the round gets, in seconds. Null or absent means
  /// that part is untimed.
  ///
  /// Per kind because a round holds challenges of several kinds and each is
  /// timed on its own: one clock for the whole round gave 15 questions and a
  /// bug hunt 30 minutes between them. Untimed is a real setting rather than an
  /// absence — a round may hold untimed questions and a 45-minute coding
  /// problem, since difficulty need not match across kinds — so nothing falls
  /// back to `durationSeconds`.
  ///
  /// Same floor and ceiling as `durationSeconds`: a part of thirty seconds is a
  /// misconfiguration rather than a format, and one over eight hours is not a
  /// round.
  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(28_800)
  mcqDurationSeconds?: number | null;

  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(28_800)
  codingDurationSeconds?: number | null;

  @IsOptional()
  @IsInt()
  @Min(60)
  @Max(28_800)
  debuggingDurationSeconds?: number | null;

  /// Seconds allowed per question; null or absent means no per-question clock.
  /// An answer given after it is still accepted but earns at most
  /// `mcqLateCapPercent` of the question's points.
  @IsOptional()
  @IsInt()
  @Min(10)
  @Max(300)
  mcqQuestionSeconds?: number | null;

  /// Opt in to the organizer opening each part of the round in turn. Off or
  /// absent: any part can be started while the round is live.
  @IsOptional()
  @IsBoolean()
  partsOrdered?: boolean;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(100)
  mcqLateCapPercent?: number;

  /// Percent of the round's share lost per strike when a participant leaves the
  /// round; null or absent turns the check off. The first `integrityFreeWarnings`
  /// events are free.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(10)
  integrityPenaltyPercent?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(5)
  integrityFreeWarnings?: number;

  /// How many MEMBERS OF A TEAM may attempt each challenge of this kind. Null
  /// or absent means uncapped.
  ///
  /// Counts people, not submissions: `attemptLimit` already bounds one person's
  /// submissions, and counting both would charge a member twice. Per challenge
  /// rather than per part, so a coding cap of 1 gives each problem one solver
  /// and lets three problems be split between three people.
  ///
  /// Applies on TEAM rounds only. A HYBRID round scores individuals too, so
  /// refusing a member there would take away points that are theirs.
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  mcqTeamAttempts?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  codingTeamAttempts?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  debuggingTeamAttempts?: number | null;
}

export class SetRoundChallengesDto {
  @IsArray()
  @ArrayUnique()
  @ArrayMaxSize(100)
  @IsUUID(undefined, { each: true })
  @Type(() => String)
  challengeIds!: string[];
}

/// Weight on its own, because changing it is a different operation from editing
/// a round: it is permitted later in a round's life than content edits are, and
/// it rewrites every score already recorded for that round.
export class SetRoundWeightDto {
  @IsNumber({ maxDecimalPlaces: 4 })
  @Min(0)
  @Max(1)
  weight!: number;
}
