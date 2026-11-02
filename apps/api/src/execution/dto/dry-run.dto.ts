import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsEnum,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
  ValidateNested,
} from 'class-validator';
import { Language } from '@prisma/client';

/// Limits mirror TestCaseDto in challenges/dto/challenge.dto.ts. A dry run that
/// accepted cases the real challenge DTO would reject could verify a question
/// green that then fails to import.
export class DryRunCaseDto {
  @IsString()
  @MaxLength(20000)
  stdin!: string;

  @IsString()
  @MaxLength(20000)
  expectedOutput!: string;
}

export class DryRunDto {
  @IsEnum(Language)
  language!: Language;

  @IsString()
  @MinLength(1)
  @MaxLength(20000)
  sourceCode!: string;

  /// Capped at 50 to match @ArrayMaxSize(50) on CreateCodingChallengeDto, and
  /// because each case is a separate Judge0 submission — this is the one input
  /// that multiplies load on a single shared instance.
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => DryRunCaseDto)
  testCases!: DryRunCaseDto[];

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0.5)
  @Max(15)
  cpuTimeLimit?: number;

  @IsOptional()
  @IsInt()
  @Min(16000)
  @Max(512000)
  memoryLimitKb?: number;
}
