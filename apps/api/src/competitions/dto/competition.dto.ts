import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsInt,
  Max,
  Min,
  IsDateString,
  IsEnum,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  MinLength,
} from 'class-validator';
import { CompetitionState } from '@prisma/client';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

export class CreateCompetitionDto {
  @IsString()
  @MinLength(3)
  @MaxLength(120)
  @Transform(trim)
  name!: string;

  @IsString()
  @Matches(/^[a-z0-9]+(?:-[a-z0-9]+)*$/, {
    message: 'Slug must be lowercase words separated by single hyphens',
  })
  @MaxLength(80)
  @Transform(trim)
  slug!: string;

  @IsOptional()
  @IsString()
  @MaxLength(2000)
  @Transform(trim)
  description?: string;

  @IsOptional()
  @IsDateString()
  registrationOpensAt?: string;

  @IsOptional()
  @IsDateString()
  registrationClosesAt?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  maxTeamSize?: number;

  /// A reference the browser will actually load.
  ///
  /// `img-src` in the web app's middleware is `'self' data: blob:
  /// https://*.googleusercontent.com`, so a cover hosted anywhere else is
  /// accepted by the API and then silently blanked by the browser. The pattern
  /// below admits the two forms that work: a path served by the web app itself
  /// (`/covers/name.jpg`), which is what self-hosting means in practice, and a
  /// Google user-content URL. Anything else is refused here rather than
  /// discovered as an empty box on the dashboard.
  @IsOptional()
  @Matches(/^(\/(?!\/)[\w\-./]*|https:\/\/[\w-]+\.googleusercontent\.com\/[\w\-./?=&%]*)$/, {
    message:
      'coverUrl must be a path served by the web app (for example /covers/event.jpg) or a googleusercontent.com URL',
  })
  @MaxLength(500)
  coverUrl?: string;
}

export class UpdateCompetitionDto {
  /// Opens the audience display at /competitions/<slug>/live to anyone with the
  /// link. Off by default, and the organizer's call: it publishes participants'
  /// names and scores to people with no account.
  @IsOptional()
  @IsBoolean()
  publicStandings?: boolean;

  /// Makes this the competition the platform leads with. Setting it clears the
  /// flag on every other competition, so this is the one place "the current
  /// competition" is decided rather than falling out of query order.
  ///
  /// Ordering, not access: a featured competition that is still DRAFT remains
  /// invisible to participants.
  @IsOptional()
  @IsBoolean()
  featured?: boolean;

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
  @IsEnum(CompetitionState)
  state?: CompetitionState;

  @IsOptional()
  @IsDateString()
  registrationOpensAt?: string;

  @IsOptional()
  @IsDateString()
  registrationClosesAt?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(20)
  maxTeamSize?: number;

  /// A reference the browser will actually load.
  ///
  /// `img-src` in the web app's middleware is `'self' data: blob:
  /// https://*.googleusercontent.com`, so a cover hosted anywhere else is
  /// accepted by the API and then silently blanked by the browser. The pattern
  /// below admits the two forms that work: a path served by the web app itself
  /// (`/covers/name.jpg`), which is what self-hosting means in practice, and a
  /// Google user-content URL. Anything else is refused here rather than
  /// discovered as an empty box on the dashboard.
  @IsOptional()
  @Matches(/^(\/(?!\/)[\w\-./]*|https:\/\/[\w-]+\.googleusercontent\.com\/[\w\-./?=&%]*)$/, {
    message:
      'coverUrl must be a path served by the web app (for example /covers/event.jpg) or a googleusercontent.com URL',
  })
  @MaxLength(500)
  coverUrl?: string;
}
