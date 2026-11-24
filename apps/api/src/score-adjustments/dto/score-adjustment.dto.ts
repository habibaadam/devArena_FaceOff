import { Transform } from 'class-transformer';
import { IsNumber, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';

export class CreateScoreAdjustmentDto {
  @IsUUID()
  teamId!: string;

  /// Percentage points of the final score, as the board shows it. Negative
  /// deducts. The service enforces non-zero and the ±25 limit so the messages
  /// say what is wrong rather than a generic validation failure.
  @IsNumber({ maxDecimalPlaces: 3 })
  points!: number;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @MinLength(3, { message: 'Give a reason of at least 3 characters' })
  @MaxLength(500)
  reason!: string;
}
