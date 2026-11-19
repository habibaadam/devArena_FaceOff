import { clockPlan, lateCappedScore, openedOnThisDevice, questionClock } from './question-clock';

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

describe('lateCappedScore', () => {
  // Mirrors capLateScore in apps/api/src/submissions/mcq-timing.ts.
  it('caps a late correct answer at the stated percent of the points', () => {
    expect(lateCappedScore(10, 10, 50)).toBe(5);
    expect(lateCappedScore(20, 20, 25)).toBe(5);
  });

  it('never lowers an answer that earned less than the cap', () => {
    expect(lateCappedScore(3, 10, 50)).toBe(3);
  });

  it('never softens a wrong answer or turns a zero into something else', () => {
    expect(lateCappedScore(-3, 10, 50)).toBe(-3);
    expect(lateCappedScore(0, 10, 50)).toBe(0);
  });

  it('keeps the percent between 0 and 100', () => {
    expect(lateCappedScore(10, 10, 150)).toBe(10);
    expect(lateCappedScore(10, 10, -20)).toBe(0);
  });
});

describe('clockPlan', () => {
  const served = { openedAt: 'a', serverNow: 'b', receivedAt: 1 };

  it('is off when the question has no clock or is already answered', () => {
    expect(clockPlan({ timed: false, remote: true, served })).toBe('off');
  });

  it('runs locally in the organizer preview, never asking a server', () => {
    expect(clockPlan({ timed: true, remote: false, served: undefined })).toBe('local');
  });

  it('waits while the question is still loading, and sends no request', () => {
    expect(clockPlan({ timed: true, remote: true, served: undefined })).toBe('wait');
  });

  it('uses the clock that arrived with the question', () => {
    expect(clockPlan({ timed: true, remote: true, served })).toBe('served');
  });

  it('falls back to asking the server only when the reply carried no clock', () => {
    expect(clockPlan({ timed: true, remote: true, served: null })).toBe('fetch');
  });
});
