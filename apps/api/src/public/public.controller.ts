import { Controller, Get, Param, Query } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Public } from '../common/decorators/public.decorator';
import { PublicService } from './public.service';

/// The audience display's data, readable without an account.
///
/// Every route is `@Public()` and every route 404s unless the organizer turned
/// `publicStandings` on for that competition. Nothing here exposes anything a
/// signed-in participant could not already see on the leaderboard.
///
/// **On the rate limit.** `UserThrottlerGuard` keys anonymous traffic by IP, so
/// a hall of spectators behind one NAT shares a single bucket. At the
/// leaderboard's 60/min that is three viewers before everyone is blocked —
/// which would take the screen down at precisely the moment it matters. These
/// limits are sized for a room, not a person, and the reads are cheap: the
/// standings are served from a 2s cache, so most polls never reach the
/// database.
@Controller('public/competitions')
export class PublicController {
  constructor(private readonly publicData: PublicService) {}

  /// Declared before `:slug/...` so a competition could never be named "live"
  /// and swallow this route.
  @Public()
  @Throttle({ default: { limit: 300, ttl: 60_000 } })
  @Get()
  watchable() {
    return this.publicData.watchable();
  }

  @Public()
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Get(':slug/live')
  live(@Param('slug') slug: string) {
    return this.publicData.live(slug);
  }

  @Public()
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Get(':slug/standings')
  standings(@Param('slug') slug: string) {
    return this.publicData.standings(slug);
  }

  @Public()
  @Throttle({ default: { limit: 600, ttl: 60_000 } })
  @Get(':slug/events')
  events(@Param('slug') slug: string, @Query('since') since?: string) {
    return this.publicData.events(slug, since);
  }

  @Public()
  @Throttle({ default: { limit: 120, ttl: 60_000 } })
  @Get(':slug/spotlight')
  spotlight(@Param('slug') slug: string) {
    return this.publicData.spotlights(slug);
  }
}
