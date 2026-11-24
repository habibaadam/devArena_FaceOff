import { Module } from '@nestjs/common';
import { ScoreAdjustmentsController } from './score-adjustments.controller';
import { ScoreAdjustmentsService } from './score-adjustments.service';

@Module({
  controllers: [ScoreAdjustmentsController],
  providers: [ScoreAdjustmentsService],
})
export class ScoreAdjustmentsModule {}
