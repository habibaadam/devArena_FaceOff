import type { TeamRow } from './public-api';
import { NO_ROUND, clockWarning, momentSound, nextRoundEvent, roundTransition, sceneChanged, scoreRises } from './stage-sound-triggers';

const r = (id: string, state: string) => ({ id, state });
const team = (teamId: string, finalScore: number): TeamRow => ({
  rank: 1, teamId, name: teamId, avatarUrl: null, memberCount: 1, finalScore, completedChallenges: 0,
});

describe('roundTransition', () => {
  it('is null on the first payload', () => {
    expect(roundTransition(undefined, r('a', 'LIVE'))).toBeNull();
    expect(roundTransition(null, r('a', 'LIVE'))).toBeNull();
    expect(roundTransition(undefined, null)).toBeNull();
  });
  it('starts when SCHEDULED goes LIVE', () => {
    expect(roundTransition(r('a', 'SCHEDULED'), r('a', 'LIVE'))).toBe('start');
  });
  it('treats PAUSED to LIVE as a resume', () => {
    expect(roundTransition(r('a', 'PAUSED'), r('a', 'LIVE'))).toBeNull();
  });
  it('finishes when LIVE or PAUSED completes or archives', () => {
    expect(roundTransition(r('a', 'LIVE'), r('a', 'COMPLETED'))).toBe('finish');
    expect(roundTransition(r('a', 'PAUSED'), r('a', 'ARCHIVED'))).toBe('finish');
    expect(roundTransition(r('a', 'SCHEDULED'), r('a', 'COMPLETED'))).toBeNull();
  });
  it('finishes when a LIVE round disappears', () => {
    expect(roundTransition(r('a', 'LIVE'), null)).toBe('finish');
    expect(roundTransition(r('a', 'COMPLETED'), null)).toBeNull();
  });
  it('starts when a new LIVE round id follows a previous round', () => {
    expect(roundTransition(r('a', 'COMPLETED'), r('b', 'LIVE'))).toBe('start');
    expect(roundTransition(r('a', 'LIVE'), r('b', 'SCHEDULED'))).toBeNull();
  });
  it('signals start but not the old round finish when LIVE moves to another LIVE id', () => {
    // The previous round's finish is intentionally not reported by this function.
    expect(roundTransition(r('a', 'LIVE'), r('b', 'LIVE'))).toBe('start');
  });
  it('is null when a LIVE round id changes to a non-LIVE id', () => {
    expect(roundTransition(r('a', 'LIVE'), r('b', 'SCHEDULED'))).toBeNull();
    expect(roundTransition(r('a', 'LIVE'), r('b', 'COMPLETED'))).toBeNull();
  });
  it('is null when nothing changes', () => {
    expect(roundTransition(null, null)).toBeNull();
    expect(roundTransition(r('a', 'LIVE'), r('a', 'LIVE'))).toBeNull();
  });
});

describe('clockWarning', () => {
  it('never fires on the first sample', () => {
    expect(clockWarning(null, 200_000)).toBe(false);
    expect(clockWarning(undefined, 200_000)).toBe(false);
  });
  it('fires on crossing the default threshold', () => {
    expect(clockWarning(300_001, 300_000)).toBe(true);
    expect(clockWarning(310_000, 290_000)).toBe(true);
  });
  it('does not fire when already below or still above', () => {
    expect(clockWarning(300_000, 290_000)).toBe(false);
    expect(clockWarning(400_000, 350_000)).toBe(false);
  });
  it('does not fire at zero or with null next', () => {
    expect(clockWarning(310_000, 0)).toBe(false);
    expect(clockWarning(310_000, null)).toBe(false);
    expect(clockWarning(310_000, undefined)).toBe(false);
  });
  it('honours a custom threshold', () => {
    expect(clockWarning(70_000, 59_000, 60_000)).toBe(true);
    expect(clockWarning(310_000, 290_000, 60_000)).toBe(false);
  });
});

describe('scoreRises', () => {
  it('is silent on first load', () => {
    expect(scoreRises([], [team('a', 0.5)])).toEqual([]);
  });
  it('reports rises, ignores drops', () => {
    const out = scoreRises([team('a', 0.1), team('b', 0.5)], [team('a', 0.2), team('b', 0.4)]);
    expect(out).toHaveLength(1);
    expect(out[0].teamId).toBe('a');
    expect(out[0].delta).toBeCloseTo(0.1, 10);
  });
  it('applies the epsilon edge inclusively', () => {
    expect(scoreRises([team('a', 0.5)], [team('a', 0.5004)])).toEqual([]);
    expect(scoreRises([team('a', 0.5)], [team('a', 0.51)])).toHaveLength(1);
    expect(scoreRises([team('a', 0.5)], [team('a', 0.75)], 0.25)).toEqual([{ teamId: 'a', delta: 0.25 }]);
    expect(scoreRises([team('a', 0.5)], [team('a', 0.6)], 0.2)).toEqual([]);
  });
  it('is not fooled by float noise at the default epsilon', () => {
    expect(scoreRises([team('a', 0.5)], [team('a', 0.5 + (0.5005 - 0.5))])).toHaveLength(1);
    const noisy = 0.5005 - 0.5;
    expect(scoreRises([team('a', 0)], [team('a', noisy)])).toHaveLength(1);
    const small = 0.5004 - 0.5;
    expect(scoreRises([team('a', 0)], [team('a', small)])).toEqual([]);
  });
  it('ignores teams not present in both', () => {
    expect(scoreRises([team('a', 0.1)], [team('a', 0.1), team('new', 0.9)])).toEqual([]);
  });
  it('sorts by delta descending', () => {
    const out = scoreRises(
      [team('a', 0.1), team('b', 0.1), team('c', 0.1)],
      [team('a', 0.15), team('b', 0.3), team('c', 0.2)],
    );
    expect(out.map((x) => x.teamId)).toEqual(['b', 'c', 'a']);
  });
});

describe('sceneChanged', () => {
  it('is false on the first value', () => {
    expect(sceneChanged(null, 'arena')).toBe(false);
    expect(sceneChanged(undefined, 'arena')).toBe(false);
  });
  it('detects changes', () => {
    expect(sceneChanged('arena', 'standings')).toBe(true);
    expect(sceneChanged('arena', 'arena')).toBe(false);
  });
});

describe('momentSound empty', () => {
  it('is null for no moments', () => {
    expect(momentSound([])).toBeNull();
  });
});

describe('momentSound winner', () => {
  const m = (kind: 'lead-change' | 'overtake' | 'big-jump' | 'first-solve', weight: number) => ({
    kind, teamId: 't', text: '', weight,
  });
  it('follows the winning moment', () => {
    expect(momentSound([m('lead-change', 3)])).toBe('lead');
    expect(momentSound([m('big-jump', 2), m('overtake', 2)])).toBeNull();
    expect(momentSound([m('overtake', 2), m('big-jump', 2)])).toBe('overtake');
    expect(momentSound([m('first-solve', 1)])).toBeNull();
  });
});

describe('nextRoundEvent', () => {
  it('seeds silently, then starts and finishes when the round disappears', () => {
    let prev: { id: string; state: string } | undefined;
    const step = (id: string, state: string) => {
      const r = nextRoundEvent(prev, id, state);
      prev = r.stored;
      return r.event;
    };
    expect(step('', '')).toBeNull();
    expect(prev).toEqual(NO_ROUND);
    expect(step('a', 'LIVE')).toBe('start');
    expect(step('a', 'PAUSED')).toBeNull();
    expect(step('a', 'LIVE')).toBeNull();
    expect(step('', '')).toBe('finish');
    expect(step('', '')).toBeNull();
  });
  it('first payload with a live round is silent', () => {
    expect(nextRoundEvent(undefined, 'a', 'LIVE').event).toBeNull();
  });
  it('names the round each event is about, even after the API drops it', () => {
    expect(nextRoundEvent(NO_ROUND, 'a', 'LIVE').subject).toBe('a');
    expect(nextRoundEvent(r('a', 'LIVE'), '', '').subject).toBe('a');
    expect(nextRoundEvent(r('a', 'LIVE'), 'a', 'COMPLETED').subject).toBe('a');
    expect(nextRoundEvent(r('a', 'COMPLETED'), 'b', 'LIVE').subject).toBe('b');
    expect(nextRoundEvent(r('a', 'LIVE'), 'a', 'PAUSED').subject).toBe('');
  });
});
