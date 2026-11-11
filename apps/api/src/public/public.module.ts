import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';
import { StageModule } from './stage.module';
import { StreamLimiter } from './stream-limiter';

/// LeaderboardModule is @Global, so its service is injectable here without
/// importing it — the standings an audience sees are ranked by exactly the
/// same query the signed-in board uses.
@Module({
  imports: [StageModule],
  controllers: [PublicController],
  providers: [PublicService, StreamLimiter],
})
export class PublicModule {}
