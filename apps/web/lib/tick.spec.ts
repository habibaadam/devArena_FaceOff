import { tickSecond } from './tick';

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
