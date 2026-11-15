import { buildProgress } from './progress';

const team = (id: string, name = id) => ({ id, name, avatarUrl: null });

describe('buildProgress', () => {
  it('counts the distinct questions a team has answered, however many members answered them', () => {
    const out = buildProgress({
      teams: [team('t1')],
      mcqTotal: 40,
      answers: [
        { teamId: 't1', challengeId: 'q1' },
        { teamId: 't1', challengeId: 'q1' },
        { teamId: 't1', challengeId: 'q2' },
      ],
      code: [],
      attempts: [],
    });

    expect(out.teams[0]).toMatchObject({ answered: 2, of: 40 });
  });

  it('carries counts only: no question, no correctness, no points', () => {
    const out = buildProgress({
      teams: [team('t1')],
      mcqTotal: 40,
      answers: [{ teamId: 't1', challengeId: 'q1' }],
      code: [],
      attempts: [],
    });

    expect(Object.keys(out.teams[0]).sort()).toEqual(
      ['answered', 'avatarUrl', 'coding', 'debugging', 'of', 'team', 'teamId'].sort(),
    );
    expect(JSON.stringify(out)).not.toContain('q1');
  });

  it('shows a team that has done nothing yet at zero, with no code score', () => {
    const out = buildProgress({ teams: [team('t1')], mcqTotal: 40, answers: [], code: [], attempts: [] });

    expect(out.teams[0]).toMatchObject({ answered: 0, coding: null, debugging: null });
  });

  it('takes a team\'s best share on each kind of code challenge, as a fraction', () => {
    const out = buildProgress({
      teams: [team('t1')],
      mcqTotal: null,
      answers: [],
      code: [
        { teamId: 't1', type: 'CODING', share: 0.25 },
        { teamId: 't1', type: 'CODING', share: 0.625 },
        { teamId: 't1', type: 'DEBUGGING', share: 0.3 },
      ],
      attempts: [],
    });

    expect(out.teams[0]).toMatchObject({ coding: 0.63, debugging: 0.3 });
  });

  it('clamps a share into 0 to 1', () => {
    const out = buildProgress({
      teams: [team('t1')],
      mcqTotal: null,
      answers: [],
      code: [{ teamId: 't1', type: 'CODING', share: 3 }],
      attempts: [],
    });

    expect(out.teams[0].coding).toBe(1);
  });

  it('counts people in each part once, however many attempts they have open', () => {
    const out = buildProgress({
      teams: [],
      mcqTotal: null,
      answers: [],
      code: [],
      attempts: [
        { userId: 'u1', segment: 'MCQ' },
        { userId: 'u1', segment: 'MCQ' },
        { userId: 'u2', segment: 'MCQ' },
        { userId: 'u2', segment: 'CODING' },
      ],
    });

    expect(out.participation).toEqual({ mcq: 2, coding: 1, debugging: 0 });
  });

  it('ignores a team that is not in the field', () => {
    const out = buildProgress({
      teams: [team('t1')],
      mcqTotal: 5,
      answers: [{ teamId: 'ghost', challengeId: 'q1' }],
      code: [],
      attempts: [],
    });

    expect(out.teams).toHaveLength(1);
    expect(out.teams[0].answered).toBe(0);
  });
});
