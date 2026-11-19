import { shouldTick, tickSecond } from './tick';

describe('tickSecond', () => {
  it('stays silent until 10 seconds are left', () => {
    expect(tickSecond(40_000, false)).toBeNull();
    expect(tickSecond(10_500, false)).toBeNull();
  });

  it('names the second to tick from 10 down to 1', () => {
    expect(tickSecond(10_000, false)).toBe(10);
    expect(tickSecond(9_400, false)).toBe(10);
    expect(tickSecond(9_000, false)).toBe(9);
    expect(tickSecond(1_100, false)).toBe(2);
    expect(tickSecond(1, false)).toBe(1);
  });

  it('stops when the time is up, the answer is late, or there is no clock', () => {
    expect(tickSecond(0, false)).toBeNull();
    expect(tickSecond(-300, false)).toBeNull();
    expect(tickSecond(5_000, true)).toBeNull();
    expect(tickSecond(null, false)).toBeNull();
  });
});

describe('shouldTick', () => {
  it('ticks once for each new second', () => {
    expect(shouldTick(null, 10, false)).toBe(true);
    expect(shouldTick(10, 9, false)).toBe(true);
    expect(shouldTick(9, 9, false)).toBe(false);
  });

  it('stays silent when muted, outside the final seconds, or late', () => {
    expect(shouldTick(null, 10, true)).toBe(false);
    expect(shouldTick(null, null, false)).toBe(false);
  });
});
