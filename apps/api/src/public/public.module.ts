import { Module } from '@nestjs/common';
import { PublicController } from './public.controller';
import { PublicService } from './public.service';

/// LeaderboardModule is @Global, so its service is injectable here without
/// importing it — the standings an audience sees are ranked by exactly the
/// same query the signed-in board uses.
@Module({
  controllers: [PublicController],
  providers: [PublicService],
})
export class PublicModule {}
