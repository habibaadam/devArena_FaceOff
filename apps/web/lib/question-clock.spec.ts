import { questionClock } from './question-clock';

const OPENED = 1_000_000;

describe('questionClock', () => {
  it('has no remaining time and is not late when there is no per-question clock', () => {
    expect(questionClock(OPENED, OPENED + 999_999, null)).toEqual({
      remainingMs: null,
      late: false,
    });
    expect(questionClock(null, OPENED, null)).toEqual({ remainingMs: null, late: false });
  });

  it('counts down from the moment the question was opened', () => {
    expect(questionClock(OPENED, OPENED + 10_000, 40)).toEqual({
      remainingMs: 30_000,
      late: false,
    });
  });

  it('shows the full allowance before the open is recorded', () => {
    expect(questionClock(null, OPENED, 40)).toEqual({ remainingMs: 40_000, late: false });
  });

  it('is still on time at exactly the allowance, matching the server', () => {
    expect(questionClock(OPENED, OPENED + 40_000, 40)).toEqual({ remainingMs: 0, late: false });
  });

  it('is late once the allowance has passed, and the remaining time stops at zero', () => {
    expect(questionClock(OPENED, OPENED + 41_000, 40)).toEqual({ remainingMs: 0, late: true });
  });
});
