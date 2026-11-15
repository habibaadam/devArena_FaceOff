import {
  isCountableAway,
  MAX_PENALTY_PERCENT,
  penaltyFraction,
  strikesAfterFree,
  teamPenalty,
  weightedPenalty,
} from './integrity';

describe('strikesAfterFree', () => {
  it('makes the first warning free', () => {
    expect(strikesAfterFree(1, 1)).toBe(0);
  });

  it('counts only the events beyond the free warnings', () => {
    expect(strikesAfterFree(4, 1)).toBe(3);
  });

  it('is never negative', () => {
    expect(strikesAfterFree(0, 1)).toBe(0);
  });

  it('charges every event when there are no free warnings', () => {
    expect(strikesAfterFree(2, 0)).toBe(2);
  });
});

describe('penaltyFraction', () => {
  it('is the percent per strike, as a fraction of the round', () => {
    expect(penaltyFraction(1, 2)).toBeCloseTo(0.02);
    expect(penaltyFraction(3, 2)).toBeCloseTo(0.06);
  });

  it('is capped at the maximum percent', () => {
    expect(penaltyFraction(50, 2)).toBeCloseTo(MAX_PENALTY_PERCENT / 100);
    expect(MAX_PENALTY_PERCENT).toBe(10);
  });

  it('is zero with no strikes', () => {
    expect(penaltyFraction(0, 2)).toBe(0);
  });

  it('is zero when detection is off', () => {
    expect(penaltyFraction(5, null)).toBe(0);
    expect(penaltyFraction(5, 0)).toBe(0);
  });
});

describe('isCountableAway', () => {
  it('ignores a tab that was hidden for under one and a half seconds', () => {
    expect(isCountableAway('TAB_HIDDEN', 1499)).toBe(false);
    expect(isCountableAway('TAB_HIDDEN', 1500)).toBe(true);
  });

  it('needs a window blur to last two seconds', () => {
    expect(isCountableAway('WINDOW_BLUR', 1999)).toBe(false);
    expect(isCountableAway('WINDOW_BLUR', 2000)).toBe(true);
  });

  it('counts an event whose duration is unknown', () => {
    expect(isCountableAway('TAB_HIDDEN', null)).toBe(true);
    expect(isCountableAway('WINDOW_BLUR', undefined)).toBe(true);
  });
});

describe('weightedPenalty', () => {
  it('is zero with no events', () => {
    expect(weightedPenalty(0, 1, 2, 0.25)).toBe(0);
  });

  it('is zero while the free warnings last', () => {
    expect(weightedPenalty(1, 1, 2, 0.25)).toBe(0);
  });

  it('takes the percent per strike off the round share', () => {
    // 3 events, 1 free = 2 strikes at 2% = 4% of a round worth 0.25
    expect(weightedPenalty(3, 1, 2, 0.25)).toBeCloseTo(0.01);
  });

  it('never takes more than the cap of the round share', () => {
    expect(weightedPenalty(500, 1, 2, 0.25)).toBeCloseTo(0.025);
  });

  it('is zero when detection is off for the round', () => {
    expect(weightedPenalty(9, 1, null, 0.25)).toBe(0);
  });

  it('is zero for a round that carries no weight', () => {
    expect(weightedPenalty(9, 1, 2, 0)).toBe(0);
  });
});

describe('teamPenalty', () => {
  it('adds up the members', () => {
    expect(teamPenalty([0.01, 0.02], 0.5)).toBeCloseTo(0.03);
  });

  it('caps the whole team at ten percent of the round weight, however many members lose points', () => {
    expect(teamPenalty([0.05, 0.05, 0.05, 0.05], 0.5)).toBeCloseTo(0.05);
  });

  it('is zero for nobody', () => {
    expect(teamPenalty([], 0.5)).toBe(0);
  });
});
