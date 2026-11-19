import { openedOnThisDevice, questionClock } from './question-clock';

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

describe('openedOnThisDevice', () => {
  it('places the server open time on this device clock, whatever the two clocks say', () => {
    // Server says it is 10:00:05 and the question opened at 10:00:00. This device
    // received that reply at 12:34:56 on its own clock, five seconds after the open.
    const server = Date.parse('2026-11-21T10:00:05Z');
    const received = Date.parse('2026-11-21T12:34:56Z');

    expect(openedOnThisDevice('2026-11-21T10:00:00Z', '2026-11-21T10:00:05Z', received)).toBe(
      received - 5000,
    );
    expect(server).toBeLessThan(received);
  });

  it('is not thrown off by an old reply that is shown later', () => {
    // The offset is measured when the reply arrived, so showing the same reply a
    // minute later still leaves the open five seconds before the arrival.
    const received = 5_000_000;
    expect(openedOnThisDevice('2026-11-21T10:00:00Z', '2026-11-21T10:00:05Z', received)).toBe(
      received - 5000,
    );
  });
});
