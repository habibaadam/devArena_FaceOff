import { Module } from '@nestjs/common';
import { ActivityBuilder } from './activity-builder';
import { StageActivity } from './stage-activity';
import { StageBus } from './stage-bus';

/// Depends only on the global PrismaModule, so the write-side modules can
/// import it without a cycle back through PublicModule.
@Module({
  providers: [StageBus, ActivityBuilder, StageActivity],
  exports: [StageBus, ActivityBuilder, StageActivity],
})
export class StageModule {}
