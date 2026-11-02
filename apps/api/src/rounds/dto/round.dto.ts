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
import { Difficulty, Language, ParticipationMode, RevealMode, RoundType } from '@prisma/client';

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

  @IsEnum(RoundType)
  type!: RoundType;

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
