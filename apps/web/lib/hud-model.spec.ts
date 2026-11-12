import { fieldSegments, nextRound } from './hud-model';

const round = (name: string, orderIndex: number, state: string) => ({ name, orderIndex, state });

describe('fieldSegments', () => {
  it('gives an all-zero field no width and no NaN', () => {
    const s = fieldSegments({ working: 0, finished: 0, notStarted: 0 });
    expect(s).toEqual({ working: 0, finished: 0, notStarted: 0 });
  });

  it('splits 14/3/4 proportionally and sums to 100', () => {
    const s = fieldSegments({ working: 14, finished: 3, notStarted: 4 });
    expect(s.working).toBeCloseTo((14 / 21) * 100, 6);
    expect(s.finished).toBeCloseTo((3 / 21) * 100, 6);
    expect(s.notStarted).toBeCloseTo((4 / 21) * 100, 6);
    expect(s.working + s.finished + s.notStarted).toBeCloseTo(100, 6);
  });

  it('gives a single non-zero segment the full width', () => {
    expect(fieldSegments({ working: 0, finished: 5, notStarted: 0 })).toEqual({
      working: 0,
      finished: 100,
      notStarted: 0,
    });
  });

  it('treats negative or non-finite counts as zero', () => {
    const s = fieldSegments({ working: -2, finished: Number.NaN, notStarted: 4 });
    expect(s).toEqual({ working: 0, finished: 0, notStarted: 100 });
  });
});

describe('nextRound', () => {
  it('is null when there are no rounds', () => {
    expect(nextRound([], null)).toBeNull();
  });

  it('with no current round picks the first scheduled one', () => {
    const rounds = [round('R1', 0, 'COMPLETED'), round('R3', 2, 'SCHEDULED'), round('R2', 1, 'SCHEDULED')];
    expect(nextRound(rounds, null)?.name).toBe('R2');
  });

  it('picks the next scheduled round after the current one', () => {
    const rounds = [round('R1', 0, 'COMPLETED'), round('R2', 1, 'LIVE'), round('R3', 2, 'SCHEDULED')];
    expect(nextRound(rounds, rounds[1]!)?.name).toBe('R3');
  });

  it('is null when the current round is the last', () => {
    const rounds = [round('R1', 0, 'COMPLETED'), round('R2', 1, 'LIVE')];
    expect(nextRound(rounds, rounds[1]!)).toBeNull();
  });

  it('ignores rounds that are not scheduled', () => {
    const rounds = [round('R1', 0, 'FINALIZED'), round('R2', 1, 'ARCHIVED')];
    expect(nextRound(rounds, null)).toBeNull();
  });
});
