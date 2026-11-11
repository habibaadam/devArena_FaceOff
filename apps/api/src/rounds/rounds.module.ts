import { Module } from '@nestjs/common';
import { RoundsController } from './rounds.controller';
import { RoundsService } from './rounds.service';
import { RoundPreviewService } from './round-preview.service';
import { ExecutionModule } from '../execution/execution.module';
import { StageModule } from '../public/stage.module';

@Module({
  imports: [ExecutionModule, StageModule],
  controllers: [RoundsController],
  providers: [RoundsService, RoundPreviewService],
  exports: [RoundsService],
})
export class RoundsModule {}
