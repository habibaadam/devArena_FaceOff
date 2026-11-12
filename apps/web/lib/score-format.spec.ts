import { formatGain, formatScore, ordinal, placing, teamStandingDetail } from './score-format';

describe('formatScore', () => {
  // The number a participant used to see was `0.4000` — the raw internal
  // fraction, four decimal places of it, meaning nothing to a reader.
  it('shows a fraction of the competition as a percentage', () => {
    expect(formatScore(0.4)).toBe('40%');
    expect(formatScore(1)).toBe('100%');
    expect(formatScore(0)).toBe('0%');
  });

  it('keeps one decimal only when it distinguishes something', () => {
    expect(formatScore(0.405)).toBe('40.5%');
    expect(formatScore(0.4)).toBe('40%');
  });

  // Two decimals would be false precision on a figure that moves in steps of a
  // whole challenge.
  it('does not invent precision', () => {
    expect(formatScore(0.123456)).toBe('12.3%');
  });

  it('does not render NaN at a participant', () => {
    expect(formatScore(Number.NaN)).toBe('-');
    expect(formatScore(Number.POSITIVE_INFINITY)).toBe('-');
  });
});

describe('ordinal', () => {
  it('handles the ordinary cases', () => {
    expect(ordinal(1)).toBe('1st');
    expect(ordinal(2)).toBe('2nd');
    expect(ordinal(3)).toBe('3rd');
    expect(ordinal(4)).toBe('4th');
  });

  // The exceptions a naive last-digit rule gets wrong.
  it('handles the teens', () => {
    expect(ordinal(11)).toBe('11th');
    expect(ordinal(12)).toBe('12th');
    expect(ordinal(13)).toBe('13th');
  });

  it('handles the twenties and beyond', () => {
    expect(ordinal(21)).toBe('21st');
    expect(ordinal(22)).toBe('22nd');
    expect(ordinal(111)).toBe('111th');
    expect(ordinal(101)).toBe('101st');
  });
});

describe('placing', () => {
  // A position is meaningless without the size of the field: 3rd of 4 and 3rd
  // of 400 are different achievements.
  it('names the field size', () => {
    expect(placing(2, 7)).toBe('2nd of 7');
  });

  it('falls back to the bare position when the field is unknown', () => {
    expect(placing(2, 0)).toBe('2nd');
  });
});

describe('teamStandingDetail', () => {
  it('states the gap to the leaders', () => {
    expect(teamStandingDetail({ score: 0.3, leaderScore: 0.5, solved: 3 })).toBe('20% behind');
  });

  it('does not let float noise add a decimal place', () => {
    // 0.4 - 0.3 is 0.10000000000000003 in binary floating point, which would
    // otherwise format as "10.0%".
    expect(teamStandingDetail({ score: 0.3, leaderScore: 0.4, solved: 3 })).toBe('10% behind');
  });

  it('keeps a real fraction of a percent', () => {
    expect(teamStandingDetail({ score: 0.2, leaderScore: 0.3335, solved: 2 })).toBe(
      '13.4% behind',
    );
  });

  it('falls back to progress for a team tied with the leaders', () => {
    // Tied on score and separated by the tie-break: "0% behind" would read as a
    // bug rather than as a standing.
    expect(teamStandingDetail({ score: 0.5, leaderScore: 0.5, solved: 5 })).toBe('5 solved');
  });

  it('survives a tie that floating point left as a hair of a gap', () => {
    expect(teamStandingDetail({ score: 0.1 + 0.2, leaderScore: 0.3, solved: 4 })).toBe('4 solved');
  });
});

describe('formatGain', () => {
  it('shows a fraction gain as signed percentage points to one decimal', () => {
    expect(formatGain(0.07)).toBe('+7.0');
    expect(formatGain(0.035)).toBe('+3.5');
    expect(formatGain(0.123)).toBe('+12.3');
    expect(formatGain(1)).toBe('+100.0');
  });

  it('is +0.0 for zero and non-finite input', () => {
    expect(formatGain(0)).toBe('+0.0');
    expect(formatGain(NaN)).toBe('+0.0');
    expect(formatGain(Infinity)).toBe('+0.0');
  });

  it('keeps a minus sign for a negative gain', () => {
    expect(formatGain(-0.02)).toBe('-2.0');
  });
});
