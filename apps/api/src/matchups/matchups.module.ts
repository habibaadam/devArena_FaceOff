import { Global, Module } from '@nestjs/common';
import { MatchupsController } from './matchups.controller';
import { MatchupsService } from './matchups.service';

@Global()
@Module({
  controllers: [MatchupsController],
  providers: [MatchupsService],
  exports: [MatchupsService],
})
export class MatchupsModule {}
