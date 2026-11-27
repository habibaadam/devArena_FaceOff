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
import { finalize, map, merge, takeUntil, timer, type Observable } from 'rxjs';
import { Public } from '../common/decorators/public.decorator';
import { ACCOUNT_THROTTLER } from '../common/guards/user-throttler.guard';
import { PublicService } from './public.service';
import { StageBus, type StageEvent } from './stage-bus';
import { StreamLimiter } from './stream-limiter';

/// Sent on connect and then on this period: keeps idle proxies from closing the
/// connection, and lets the client tell a live stream from a silent one.
export const STREAM_HEARTBEAT_MS = 15_000;

/// Every global named throttler applies to every route, so `room` overrides
/// each of them; overriding only `default` would leave the others at their
/// global limits.
const room = (limit: number) => ({
  default: { limit, ttl: 60_000 },
  burst: { limit, ttl: 60_000 },
  sustained: { limit: Math.ceil(limit / 3), ttl: 10_000 },
  [ACCOUNT_THROTTLER]: { limit, ttl: 60_000 },
});

/// The audience display's data, readable without an account.
///
/// Every route is `@Public()` and every route 404s unless the organizer turned
/// `publicStandings` on for that competition. Nothing here exposes anything a
/// signed-in participant could not already see on the leaderboard.
///
/// Anonymous traffic is keyed by IP, so a hall behind one NAT shares one
/// bucket: the limits are sized for a room, not a person.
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
  @Throttle(room(300))
  @Get()
  watchable() {
    return this.publicData.watchable();
  }

  @Public()
  @Throttle(room(600))
  @Get(':slug/live')
  live(@Param('slug') slug: string) {
    return this.publicData.live(slug);
  }

  @Public()
  @Throttle(room(600))
  @Get(':slug/standings')
  standings(@Param('slug') slug: string) {
    return this.publicData.standings(slug);
  }

  @Public()
  @Throttle(room(600))
  @Get(':slug/events')
  events(@Param('slug') slug: string, @Query('since') since?: string) {
    return this.publicData.events(slug, since);
  }

  @Public()
  @Throttle(room(300))
  @Get(':slug/spotlight')
  spotlight(@Param('slug') slug: string) {
    return this.publicData.spotlights(slug);
  }

  @Public()
  @Throttle(room(300))
  @Get(':slug/progress')
  progress(@Param('slug') slug: string) {
    return this.publicData.progress(slug);
  }

  @Public()
  @Throttle(room(300))
  @Get(':slug/solving')
  solving(@Param('slug') slug: string) {
    return this.publicData.solving(slug);
  }

  @Public()
  @Throttle(room(300))
  @Get(':slug/history')
  history(@Param('slug') slug: string) {
    return this.publicData.history(slug);
  }

  /// Live activity for the audience stage. Each event's `data` is a StageEvent;
  /// no SSE event name is set, so clients read it from `onmessage`.
  @Public()
  @Throttle(room(300))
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

    const heartbeat = timer(0, STREAM_HEARTBEAT_MS).pipe(map((): StageEvent => ({ type: 'ping' })));

    return merge(this.bus.stream(competition.id), heartbeat).pipe(
      map((data) => ({ data })),
      takeUntil(this.bus.closing(competition.id)),
      finalize(release),
    );
  }
}
