import { buildSpotlights, type AnswerRow } from './spotlights';

const NOW = new Date('2026-01-01T12:00:00Z');
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000);

const answers = (n: number, over: Partial<AnswerRow> = {}): AnswerRow[] =>
  Array.from({ length: n }, (_, i) => ({
    userName: 'Ama',
    teamName: 'Team A',
    updatedAt: ago(10 - i),
    ...over,
  }));

const pace = (rows: AnswerRow[]) => buildSpotlights([], NOW, rows).filter((s) => s.kind === 'pace');

describe('buildSpotlights: answering pace', () => {
  it('shows nothing for a few answers', () => {
    expect(pace(answers(4))).toEqual([]);
  });

  it('shows a count and a span, and nothing about the answers themselves', () => {
    expect(pace(answers(6))).toEqual([
      {
        kind: 'pace',
        who: 'Ama',
        team: 'Team A',
        headline: '6 answered',
        detail: 'in 5 minutes',
      },
    ]);
  });

  it('ignores answers older than the window', () => {
    expect(pace(answers(6, { updatedAt: ago(45) }))).toEqual([]);
  });

  it('picks the person with the most answers', () => {
    const rows = [...answers(5), ...answers(8, { userName: 'Ben', teamName: 'Team B' })];
    expect(pace(rows)[0].who).toBe('Ben');
  });

  it('does not merge two people who share a display name on different teams', () => {
    const rows = [...answers(3), ...answers(3, { teamName: 'Team B' })];
    expect(pace(rows)).toEqual([]);
  });

  it('leaves the existing spotlights unchanged when no answers are given', () => {
    expect(buildSpotlights([], NOW)).toEqual([]);
  });
});
