import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsOptional,
  IsUUID,
  ValidateNested,
} from 'class-validator';

export class MatchupPairDto {
  @IsUUID()
  teamAId!: string;

  @IsUUID()
  teamBId!: string;
}

/// The organizer sets the whole card for a round at once rather than editing
/// pairings one at a time: fixtures are decided together, and a replace-all
/// write cannot leave a team paired twice by a half-finished edit.
export class SetMatchupsDto {
  /// Null pairs teams for the competition as a whole rather than one round.
  @IsOptional()
  @IsUUID()
  roundId?: string | null;

  @IsArray()
  @ArrayMaxSize(64)
  @ValidateNested({ each: true })
  @Type(() => MatchupPairDto)
  pairs!: MatchupPairDto[];
}
