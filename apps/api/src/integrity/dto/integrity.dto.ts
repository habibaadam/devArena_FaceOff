import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Matches,
  Max,
  Min,
  ValidateNested,
} from 'class-validator';
import { IntegrityEventType } from '@prisma/client';

export class IntegrityEventDto {
  /// Chosen by the client, so a batch that is sent twice is counted once.
  @IsString()
  @Matches(/^[A-Za-z0-9_-]{8,64}$/)
  clientEventId!: string;

  @IsEnum(IntegrityEventType)
  type!: IntegrityEventType;

  @IsDateString()
  occurredAt!: string;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(86_400_000)
  awayMs?: number;
}

export class RecordIntegrityEventsDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(20)
  @ValidateNested({ each: true })
  @Type(() => IntegrityEventDto)
  events!: IntegrityEventDto[];
}
