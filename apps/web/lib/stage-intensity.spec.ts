import type { TeamRow } from './public-api';
import { INTENSITY_RULES, settleIntensity, targetIntensity, topGap, type RaceSignals } from './stage-intensity';

const quiet: RaceSignals = {
  live: true, remainingMs: 1_800_000, gap: 0.2, sinceLeadChangeMs: null, sinceActivityMs: null, sinceStartMs: null,
};

const row = (teamId: string, finalScore: number): TeamRow => ({
  rank: 0, teamId, name: teamId, avatarUrl: null, memberCount: 3, finalScore, completedChallenges: 0,
});

describe('targetIntensity', () => {
  it('is a calm bed whenever no round is live', () => {
    expect(targetIntensity({ ...quiet, live: false, remainingMs: 60_000, gap: 0, sinceLeadChangeMs: 0 })).toBe(0);
  });

  it('grooves in a live round with nothing happening', () => {
    expect(targetIntensity(quiet)).toBe(1);
  });

  it('drives after recent activity, at the opening and in the late stretch', () => {
    expect(targetIntensity({ ...quiet, sinceActivityMs: 10_000 })).toBe(2);
    expect(targetIntensity({ ...quiet, sinceActivityMs: INTENSITY_RULES.activityMs })).toBe(1);
    expect(targetIntensity({ ...quiet, sinceStartMs: 5_000 })).toBe(2);
    expect(targetIntensity({ ...quiet, remainingMs: 500_000 })).toBe(2);
  });

  it('peaks for the final five minutes, a fresh lead change, or a close top two', () => {
    expect(targetIntensity({ ...quiet, remainingMs: 300_000 })).toBe(3);
    expect(targetIntensity({ ...quiet, remainingMs: 1_000 })).toBe(3);
    expect(targetIntensity({ ...quiet, sinceLeadChangeMs: 20_000 })).toBe(3);
    expect(targetIntensity({ ...quiet, sinceLeadChangeMs: INTENSITY_RULES.leadChangeMs })).toBe(1);
    expect(targetIntensity({ ...quiet, gap: 0.01 })).toBe(3);
  });

  it('does not peak on an expired clock', () => {
    expect(targetIntensity({ ...quiet, remainingMs: 0 })).toBe(1);
  });
});

describe('topGap', () => {
  it('is the score gap between first and second', () => {
    expect(topGap([row('a', 0.3), row('b', 0.42), row('c', 0.1)])).toBeCloseTo(0.12);
  });

  it('is null with fewer than two teams or before anyone scores', () => {
    expect(topGap([row('a', 0.3)])).toBeNull();
    expect(topGap([row('a', 0), row('b', 0)])).toBeNull();
  });
});

describe('settleIntensity', () => {
  it('rises at once and starts from the first target', () => {
    expect(settleIntensity(null, 2, 100)).toEqual({ level: 2, since: 100 });
    expect(settleIntensity({ level: 1, since: 0 }, 3, 50)).toEqual({ level: 3, since: 50 });
  });

  it('falls one level at a time, each after the hold', () => {
    const hold = INTENSITY_RULES.holdMs;
    let s = settleIntensity(null, 3, 0);
    s = settleIntensity(s, 0, hold - 1);
    expect(s.level).toBe(3);
    s = settleIntensity(s, 0, hold);
    expect(s).toEqual({ level: 2, since: hold });
    s = settleIntensity(s, 0, hold * 2);
    expect(s.level).toBe(1);
    s = settleIntensity(s, 0, hold * 3);
    expect(s.level).toBe(0);
  });

  it('keeps its level while the target holds', () => {
    const s = { level: 2 as const, since: 0 };
    expect(settleIntensity(s, 2, 1_000_000)).toBe(s);
  });
});
