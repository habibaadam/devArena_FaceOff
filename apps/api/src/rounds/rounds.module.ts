import { Module } from '@nestjs/common';
import { RoundsController } from './rounds.controller';
import { RoundsService } from './rounds.service';
import { RoundPreviewService } from './round-preview.service';
import { ExecutionModule } from '../execution/execution.module';

@Module({
  imports: [ExecutionModule],
  controllers: [RoundsController],
  providers: [RoundsService, RoundPreviewService],
  exports: [RoundsService],
})
export class RoundsModule {}
