import { HttpException, HttpStatus, NotFoundException, type MessageEvent } from '@nestjs/common';
import { THROTTLER_LIMIT, THROTTLER_TTL } from '@nestjs/throttler/dist/throttler.constants';
import { TestScheduler } from 'rxjs/testing';
import { THROTTLERS } from '../common/throttlers';
import { PublicController, STREAM_HEARTBEAT_MS } from './public.controller';
import { StageBus } from './stage-bus';
import { MAX_STREAMS_PER_IP, StreamLimiter } from './stream-limiter';
import type { PublicService } from './public.service';

const COMPETITION = { id: 'comp-1', slug: 'face-off' };

const joinItem = {
  id: 'participant-1',
  at: '2026-01-01T10:00:00.000Z',
  kind: 'join' as const,
  who: 'Ama',
  team: { name: 'Team A', avatarUrl: null },
  round: '',
};

function setup(found = true) {
  const requirePublic = jest.fn().mockImplementation(async () => {
    if (!found) throw new NotFoundException('No public competition with that name');
    return COMPETITION;
  });
  const bus = new StageBus();
  const limiter = new StreamLimiter();
  const controller = new PublicController(
    { requirePublic } as unknown as PublicService,
    bus,
    limiter,
  );
  return { controller, bus, limiter, requirePublic };
}

describe('PublicController.stream', () => {
  it('404s for a slug that is not public, without taking a slot', async () => {
    const { controller, limiter } = setup(false);

    await expect(controller.stream('secret', '1.1.1.1')).rejects.toBeInstanceOf(NotFoundException);
    expect(limiter.open('1.1.1.1')).toBe(0);
  });

  it('forwards bus events for its competition as message data', async () => {
    const { controller, bus } = setup();
    const seen: MessageEvent[] = [];

    const sub = (await controller.stream('face-off', '1.1.1.1')).subscribe((m) => seen.push(m));
    bus.publish('comp-1', { type: 'activity', item: joinItem });
    bus.publish('other', { type: 'activity', item: joinItem });
    sub.unsubscribe();

    expect(seen).toEqual([{ data: { type: 'activity', item: joinItem } }]);
  });

  it('sends a ping on connect and then on the heartbeat', async () => {
    const { controller } = setup();
    const scheduler = new TestScheduler((actual, expected) => expect(actual).toEqual(expected));

    // The interval is created inside the handler, so the handler has to run
    // inside the virtual clock too.
    let stream$!: Awaited<ReturnType<PublicController['stream']>>;
    const ready = controller.stream('face-off', '1.1.1.1').then((s) => (stream$ = s));
    await ready;

    scheduler.run(({ expectObservable }) => {
      expectObservable(stream$, `^ ${STREAM_HEARTBEAT_MS * 2 + 1}ms !`).toBe(
        `a ${STREAM_HEARTBEAT_MS - 1}ms a ${STREAM_HEARTBEAT_MS - 1}ms a`,
        { a: { data: { type: 'ping' } } },
      );
    });
  });

  it('refuses a stream over the per-address cap with a 429 and frees the slot on unsubscribe', async () => {
    const { controller, limiter, bus } = setup();

    const subs = [];
    for (let i = 0; i < MAX_STREAMS_PER_IP; i++) {
      subs.push((await controller.stream('face-off', '1.1.1.1')).subscribe());
    }

    const refused = controller.stream('face-off', '1.1.1.1');
    await expect(refused).rejects.toBeInstanceOf(HttpException);
    await refused.catch((e: HttpException) =>
      expect(e.getStatus()).toBe(HttpStatus.TOO_MANY_REQUESTS),
    );

    subs[0].unsubscribe();
    expect(limiter.open('1.1.1.1')).toBe(MAX_STREAMS_PER_IP - 1);
    await expect(controller.stream('face-off', '1.1.1.1')).resolves.toBeDefined();

    subs.forEach((s) => s.unsubscribe());
    expect(bus.hasSubscribers('comp-1')).toBe(false);
  });

  it('completes and frees its slot when the competition is unpublished or the API shuts down', async () => {
    const { controller, limiter, bus } = setup();
    const done: string[] = [];

    (await controller.stream('face-off', '1.1.1.1')).subscribe({ complete: () => done.push('closed') });
    (await controller.stream('face-off', '1.1.1.1')).subscribe({ complete: () => done.push('shutdown') });
    bus.close('other');
    expect(limiter.open('1.1.1.1')).toBe(2);

    bus.close('comp-1');
    expect(done).toEqual(['closed', 'shutdown']);
    expect(limiter.open('1.1.1.1')).toBe(0);
    expect(bus.hasSubscribers('comp-1')).toBe(false);

    (await controller.stream('face-off', '1.1.1.1')).subscribe({ complete: () => done.push('destroy') });
    bus.onModuleDestroy();
    expect(done).toContain('destroy');
    expect(limiter.open('1.1.1.1')).toBe(0);
  });

  it('frees the slot when the client leaves before the stream is subscribed', async () => {
    const { controller, limiter } = setup();
    const abort = new AbortController();

    await controller.stream('face-off', '1.1.1.1', abort.signal);
    expect(limiter.open('1.1.1.1')).toBe(1);

    abort.abort();
    expect(limiter.open('1.1.1.1')).toBe(0);
  });
});

describe('PublicController throttles', () => {
  const ROUTES: Array<[keyof PublicController, number]> = [
    ['watchable', 300],
    ['live', 600],
    ['standings', 600],
    ['events', 600],
    ['spotlight', 300],
    ['history', 300],
    ['progress', 300],
    ['solving', 300],
    ['stream', 300],
  ];

  const meta = (key: string, handler: keyof PublicController): unknown =>
    Reflect.getMetadata(key, PublicController.prototype[handler]);

  it.each(ROUTES)('%s overrides every named throttler, not just default', (handler) => {
    for (const { name } of THROTTLERS) {
      expect({ name, limit: meta(THROTTLER_LIMIT + name!, handler) }).toEqual({
        name,
        limit: expect.any(Number),
      });
    }
  });

  it.each(ROUTES)('%s allows %i a minute', (handler, limit) => {
    expect(meta(THROTTLER_LIMIT + 'default', handler)).toBe(limit);
    expect(meta(THROTTLER_TTL + 'default', handler)).toBe(60_000);
    expect(meta(THROTTLER_LIMIT + 'burst', handler)).toBe(limit);
    expect(meta(THROTTLER_TTL + 'burst', handler)).toBe(60_000);
    expect(meta(THROTTLER_LIMIT + 'sustained', handler)).toBe(Math.ceil(limit / 3));
    expect(meta(THROTTLER_TTL + 'sustained', handler)).toBe(10_000);
  });
});
