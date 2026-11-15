import { IsUUID } from 'class-validator';

export class OpenMcqQuestionDto {
  @IsUUID()
  roundId!: string;

  @IsUUID()
  challengeId!: string;
}
