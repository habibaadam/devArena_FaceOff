import { Module } from '@nestjs/common';
import { ScoringService } from './scoring.service';
import { StageModule } from '../public/stage.module';

@Module({
  imports: [StageModule],
  providers: [ScoringService],
  exports: [ScoringService],
})
export class ScoringModule {}
