import { summarizeRun } from './workspace-state';

describe('summarizeRun', () => {
  it('says how many of the visible cases pass', () => {
    expect(summarizeRun([{ passed: true }, { passed: false }])).toBe('1 of 2 cases passing');
  });

  it('counts every case when all pass', () => {
    expect(summarizeRun([{ passed: true }, { passed: true }, { passed: true }])).toBe(
      '3 of 3 cases passing',
    );
  });

  it('uses the noun the round gives it, for reproductions on a bug hunt', () => {
    expect(summarizeRun([{ passed: false }], 'reproductions')).toBe('0 of 1 reproductions passing');
  });

  it('says nothing when there is nothing to summarize', () => {
    expect(summarizeRun([])).toBeNull();
    expect(summarizeRun(null)).toBeNull();
  });
});
