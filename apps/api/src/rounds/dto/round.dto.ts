import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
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
