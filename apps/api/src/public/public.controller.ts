import {
  Controller,
  Get,
  Header,
  HttpException,
  HttpStatus,
  Ip,
  Param,
  Query,
  Sse,
  SseSignal,
  type MessageEvent,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { finalize, interval, map, merge, type Observable } from 'rxjs';
import { Public } from '../common/decorators/public.decorator';
import { PublicService } from './public.service';
import { StageBus, type StageEvent } from './stage-bus';
import { StreamLimiter } from './stream-limiter';

/// Keeps idle proxies from closing the connection between real events.
export const STREAM_HEARTBEAT_MS = 15_000;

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
  constructor(
    private readonly publicData: PublicService,
    private readonly bus: StageBus,
    private readonly limiter: StreamLimiter,
  ) {}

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

  /// Live activity for the audience stage. Each event's `data` is a StageEvent;
  /// no SSE event name is set, so clients read it from `onmessage`.
  @Public()
  @Sse(':slug/stream')
  @Header('X-Accel-Buffering', 'no')
  async stream(
    @Param('slug') slug: string,
    @Ip() ip: string,
    @SseSignal() signal?: AbortSignal,
  ): Promise<Observable<MessageEvent>> {
    const competition = await this.publicData.requirePublic(slug);

    const release = this.limiter.acquire(ip || 'unknown');
    if (!release) {
      throw new HttpException('Too many open streams from this address', HttpStatus.TOO_MANY_REQUESTS);
    }
    // Nest never subscribes if the client left while this handler was
    // resolving, so `finalize` alone would leak the slot.
    signal?.addEventListener('abort', release, { once: true });

    const heartbeat = interval(STREAM_HEARTBEAT_MS).pipe(map((): StageEvent => ({ type: 'ping' })));

    return merge(this.bus.stream(competition.id), heartbeat).pipe(
      map((data) => ({ data })),
      finalize(release),
    );
  }
}
