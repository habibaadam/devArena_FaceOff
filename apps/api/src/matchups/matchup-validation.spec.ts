import { validatePairings } from './matchup-validation';

const A = '11111111-1111-1111-1111-111111111111';
const B = '22222222-2222-2222-2222-222222222222';
const C = '33333333-3333-3333-3333-333333333333';
const D = '44444444-4444-4444-4444-444444444444';
const OUTSIDER = '99999999-9999-9999-9999-999999999999';

const teams = [A, B, C, D];
const check = (pairs: { teamAId: string; teamBId: string }[]) =>
  validatePairings({ competitionTeamIds: teams, pairs });

describe('matchup pairing rules', () => {
  it('accepts two teams drawn against each other', () => {
    expect(check([{ teamAId: A, teamBId: B }]).ok).toBe(true);
  });

  it('accepts a full card where every team plays once', () => {
    expect(
      check([
        { teamAId: A, teamBId: B },
        { teamAId: C, teamBId: D },
      ]).ok,
    ).toBe(true);
  });

  it('treats an empty card as clearing the round', () => {
    expect(check([]).ok).toBe(true);
  });

  it('refuses a team drawn against itself', () => {
    const r = check([{ teamAId: A, teamBId: A }]);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('itself');
  });

  it('refuses a team that is not in this competition', () => {
    const r = check([{ teamAId: A, teamBId: OUTSIDER }]);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('not in this competition');
  });

  it('refuses the same team in two fixtures', () => {
    const r = check([
      { teamAId: A, teamBId: B },
      { teamAId: A, teamBId: C },
    ]);
    expect(r.ok).toBe(false);
    expect(r.error).toContain('fixture 1');
    expect(r.error).toContain('fixture 2');
  });

  it('refuses a mirrored duplicate of an earlier fixture', () => {
    const r = check([
      { teamAId: A, teamBId: B },
      { teamAId: B, teamBId: A },
    ]);
    expect(r.ok).toBe(false);
  });

  it('names the fixture that failed, counting from one', () => {
    const r = check([
      { teamAId: A, teamBId: B },
      { teamAId: C, teamBId: C },
    ]);
    expect(r.error).toContain('Fixture 2');
  });
});
