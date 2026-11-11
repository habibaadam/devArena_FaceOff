import { MAX_STREAMS_PER_IP, StreamLimiter } from './stream-limiter';

describe('StreamLimiter', () => {
  it('caps open streams per address at five', () => {
    expect(MAX_STREAMS_PER_IP).toBe(5);
    const limiter = new StreamLimiter();

    const slots = Array.from({ length: 5 }, () => limiter.acquire('1.1.1.1'));
    expect(slots.every((s) => typeof s === 'function')).toBe(true);

    expect(limiter.acquire('1.1.1.1')).toBeNull();
    expect(limiter.acquire('2.2.2.2')).not.toBeNull();
  });

  it('frees a slot on release, once only', () => {
    const limiter = new StreamLimiter();
    const slots = Array.from({ length: 5 }, () => limiter.acquire('1.1.1.1')!);

    slots[0]();
    slots[0]();
    expect(limiter.open('1.1.1.1')).toBe(4);
    expect(limiter.acquire('1.1.1.1')).not.toBeNull();
    expect(limiter.acquire('1.1.1.1')).toBeNull();
  });

  it('forgets an address once its last stream closes', () => {
    const limiter = new StreamLimiter();
    const release = limiter.acquire('1.1.1.1')!;

    release();

    expect(limiter.open('1.1.1.1')).toBe(0);
    expect(limiter.size).toBe(0);
  });
});
