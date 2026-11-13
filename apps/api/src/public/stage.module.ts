import { Module } from '@nestjs/common';
import { ActivityBuilder } from './activity-builder';
import { StageActivity } from './stage-activity';
import { StageBus } from './stage-bus';
import { StagePresence } from './stage-presence';

/// Depends only on the global PrismaModule, so the write-side modules can
/// import it without a cycle back through PublicModule.
@Module({
  providers: [StageBus, ActivityBuilder, StageActivity, StagePresence],
  exports: [StageBus, ActivityBuilder, StageActivity, StagePresence],
})
export class StageModule {}
