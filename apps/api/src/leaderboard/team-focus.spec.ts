import { prefersTeamBoard } from './team-focus';

describe('prefersTeamBoard', () => {
  it('leads with teams when every round is a team round', () => {
    expect(prefersTeamBoard({ teamRounds: 3, totalRounds: 3 })).toBe(true);
  });

  it('leads with individuals when no round is scored by team', () => {
    // There is no team board to lead with: nothing wrote ScoreEvent.teamId.
    expect(prefersTeamBoard({ teamRounds: 0, totalRounds: 5 })).toBe(false);
  });

  it('leads with teams when the competition mixes both', () => {
    // The shape of a real contest: individual warm-ups, team rounds that count.
    expect(prefersTeamBoard({ teamRounds: 1, totalRounds: 4 })).toBe(true);
  });

  it('leads with individuals before any round exists', () => {
    // An organizer mid-build has declared nothing, and an empty team board says
    // less than an empty individual one.
    expect(prefersTeamBoard({ teamRounds: 0, totalRounds: 0 })).toBe(false);
  });
});
