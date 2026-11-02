import { IsEnum, IsString, IsUUID, MaxLength, MinLength } from 'class-validator';
import { Language } from '@prisma/client';

/// Run or Submit from the organizer round preview.
///
/// No test cases in the body, unlike the generic dry-run DTO: the server reads
/// them from the challenge, which is the whole reason this path exists. Hidden
/// cases must be gradeable without ever being sent to the browser.
export class PreviewRunDto {
  @IsUUID()
  challengeId!: string;

  @IsEnum(Language)
  language!: Language;

  @IsString()
  @MinLength(1)
  @MaxLength(20000)
  sourceCode!: string;
}
