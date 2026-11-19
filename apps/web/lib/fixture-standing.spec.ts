import { fixtureStanding } from './fixture-standing';

const side = (score: number, solved = 0) => ({ score, solved });

describe('fixtureStanding', () => {
  it('says up next when nothing has been scored on either side', () => {
    expect(fixtureStanding(side(0), side(0), true)).toEqual({ label: 'Up next', winning: false });
  });

  it('is leading or behind while the round is live', () => {
    expect(fixtureStanding(side(0.31), side(0.29), true)).toEqual({ label: 'Leading', winning: true });
    expect(fixtureStanding(side(0.29), side(0.31), true)).toEqual({ label: 'Behind', winning: false });
  });

  it('is won or lost once the round is over', () => {
    expect(fixtureStanding(side(0.34), side(0.2), false)).toEqual({ label: 'Won', winning: true });
    expect(fixtureStanding(side(0.2), side(0.34), false)).toEqual({ label: 'Lost', winning: false });
  });

  it('is level while live and drawn when over, and neither is a win', () => {
    expect(fixtureStanding(side(0.25), side(0.25), true)).toEqual({ label: 'Level', winning: false });
    expect(fixtureStanding(side(0.25), side(0.25), false)).toEqual({ label: 'Drawn', winning: false });
  });

  it('counts solved challenges as having started even with no score', () => {
    expect(fixtureStanding(side(0, 1), side(0, 0), true).label).toBe('Level');
  });
});
