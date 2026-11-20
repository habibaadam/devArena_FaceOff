import {
  GUARD_START,
  integrityBody,
  integrityText,
  leavingIsWatched,
  newEventId,
  startTerms,
  nextAwayEvent,
  resumeEvent,
  simulatedStatus,
  warningText,
  type GuardState,
} from './integrity-rules';

const step = (state: GuardState, kind: 'hidden' | 'visible' | 'blur' | 'focus', at: number, id = 'evt-00000001') =>
  nextAwayEvent(state, { kind, at, id });

describe('nextAwayEvent', () => {
  it('ignores a tab hidden for less than the minimum', () => {
    const a = step(GUARD_START, 'hidden', 1000);
    const b = step(a.state, 'visible', 1000 + 1499);

    expect(b.event).toBeUndefined();
  });

  it('records a tab hidden for long enough, once, with how long it was', () => {
    const a = step(GUARD_START, 'hidden', 1000);
    const b = step(a.state, 'visible', 1000 + 6000);

    expect(b.event).toEqual({
      clientEventId: 'evt-00000001',
      type: 'TAB_HIDDEN',
      occurredAt: new Date(1000).toISOString(),
      awayMs: 6000,
    });
    expect(step(b.state, 'visible', 9000).event).toBeUndefined();
  });

  it('records a window blur only when it lasts two seconds or more', () => {
    const short = step(step(GUARD_START, 'blur', 0).state, 'focus', 1999);
    expect(short.event).toBeUndefined();

    const long = step(step(GUARD_START, 'blur', 0).state, 'focus', 2000);
    expect(long.event).toMatchObject({ type: 'WINDOW_BLUR', awayMs: 2000 });
  });

  it('does not count a tab switch twice when the browser fires blur as well', () => {
    // Switching tabs fires blur, then the page is hidden, then on return it is
    // visible again and focus fires.
    let s = step(GUARD_START, 'blur', 0).state;
    s = step(s, 'hidden', 5).state;
    const back = step(s, 'visible', 8000);
    const focus = step(back.state, 'focus', 8001);

    expect(back.event?.type).toBe('TAB_HIDDEN');
    expect(focus.event).toBeUndefined();
  });

  it('ignores a signal with no matching start', () => {
    expect(step(GUARD_START, 'visible', 5000).event).toBeUndefined();
    expect(step(GUARD_START, 'focus', 5000).event).toBeUndefined();
  });
});

describe('warningText', () => {
  it('says the first warning is free', () => {
    const text = warningText({ counted: 1, strikes: 0, penaltyPercent: 0 }, 1, 2);

    expect(text).toMatch(/warning/i);
    expect(text).toContain('costs nothing');
    // A free warning must never claim a penalty has already been charged.
    expect(text).not.toContain('has cost you');
  });

  it('states the penalty once strikes begin', () => {
    const text = warningText({ counted: 3, strikes: 2, penaltyPercent: 4 }, 1, 2);

    expect(text).toContain('4%');
  });
});

describe('integrity form helpers', () => {
  it('sends null for a blank penalty, which turns the check off', () => {
    expect(integrityBody('', '').integrityPenaltyPercent).toBeNull();
    expect(integrityBody('2', '1')).toEqual({ integrityPenaltyPercent: 2, integrityFreeWarnings: 1 });
  });

  it('leaves the free warnings out when the check is off', () => {
    expect(integrityBody('', '3')).toEqual({ integrityPenaltyPercent: null });
  });

  it('turns stored values back into form text', () => {
    expect(integrityText(null)).toBe('');
    expect(integrityText(2)).toBe('2');
  });
});

describe('startTerms', () => {
  it('states the rule before anyone starts', () => {
    const terms = startTerms(1, 2);

    expect(terms.join(' ')).toContain('first time');
    expect(terms.join(' ')).toContain('2%');
    expect(terms.join(' ')).toMatch(/cannot be selected or copied/);
  });

  it('says reloading and other apps count, and that screenshots are not allowed', () => {
    const text = startTerms(1, 2).join(' ');

    expect(text).toMatch(/reload/i);
    expect(text).toMatch(/another app/i);
    expect(text).toMatch(/screenshots/i);
  });

  it('says every time costs when there is no free warning', () => {
    expect(startTerms(0, 2).join(' ')).toContain('each time');
    expect(startTerms(0, 2).join(' ')).not.toContain('first');
  });
});

describe('resumeEvent', () => {
  it('reports an absence that was cut short by leaving the page, on the next load', () => {
    expect(resumeEvent(1000, 1000 + 8000, 'evt-00000009')).toEqual({
      clientEventId: 'evt-00000009',
      type: 'TAB_HIDDEN',
      occurredAt: new Date(1000).toISOString(),
      awayMs: 8000,
    });
  });

  it('reports nothing when nothing was stored', () => {
    expect(resumeEvent(null, 5000, 'evt-00000009')).toBeUndefined();
  });

  it('ignores a flicker', () => {
    expect(resumeEvent(1000, 1000 + 500, 'evt-00000009')).toBeUndefined();
  });

  it('ignores a stored time in the future', () => {
    expect(resumeEvent(9000, 1000, 'evt-00000009')).toBeUndefined();
  });
});

describe('simulatedStatus', () => {
  it('is a free warning, with no cost, while the free warnings last', () => {
    expect(simulatedStatus(1, 1, 2)).toEqual({ counted: 1, strikes: 0, penaltyPercent: 0 });
  });

  it('charges the percent for each time beyond the free warnings', () => {
    expect(simulatedStatus(2, 1, 2)).toEqual({ counted: 2, strikes: 1, penaltyPercent: 2 });
    expect(simulatedStatus(4, 1, 2)).toEqual({ counted: 4, strikes: 3, penaltyPercent: 6 });
  });

  it('stops at the most the server will ever take from one round', () => {
    expect(simulatedStatus(20, 1, 2).penaltyPercent).toBe(10);
  });

  it('charges every time when there is no free warning', () => {
    expect(simulatedStatus(1, 0, 3)).toEqual({ counted: 1, strikes: 1, penaltyPercent: 3 });
  });
});

describe('newEventId', () => {
  it('uses a random UUID when the browser provides one', () => {
    const id = newEventId({ randomUUID: () => 'abc-uuid' } as unknown as Crypto);
    expect(id).toBe('abc-uuid');
  });

  it('falls back to secure random bytes where randomUUID is missing (a plain http page)', () => {
    const fake = {
      getRandomValues: (a: Uint8Array) => {
        a.fill(171);
        return a;
      },
    } as unknown as Crypto;

    const id = newEventId(fake);

    expect(id).toBe('ab'.repeat(16));
    expect(id.length).toBeGreaterThanOrEqual(8);
  });

  it('still returns distinct ids with no crypto at all', () => {
    const ids = new Set(Array.from({ length: 50 }, () => newEventId(undefined)));
    expect(ids.size).toBe(50);
  });
});

describe('leavingIsWatched', () => {
  it('never watches the round hub or a start screen, where nothing has begun', () => {
    expect(leavingIsWatched({ inWorkspace: false, timed: true, partRunning: true })).toBe(false);
    expect(leavingIsWatched({ inWorkspace: false, timed: false, partRunning: false })).toBe(false);
  });

  it('watches an untimed round once a workspace is open, as there is no clock to wait for', () => {
    expect(leavingIsWatched({ inWorkspace: true, timed: false, partRunning: false })).toBe(true);
  });

  it('watches a timed round only while one of its parts is running', () => {
    expect(leavingIsWatched({ inWorkspace: true, timed: true, partRunning: false })).toBe(false);
    expect(leavingIsWatched({ inWorkspace: true, timed: true, partRunning: true })).toBe(true);
  });
});
