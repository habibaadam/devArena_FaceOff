import { pickTheme } from './stage-theme';

describe('pickTheme', () => {
  it('plays the Under Load score when the round is called Under Load', () => {
    expect(pickTheme(null, 'Under Load')).toBe('load');
    expect(pickTheme(null, 'Round 2 · Under Load')).toBe('load');
    expect(pickTheme(undefined, 'UNDER LOAD')).toBe('load');
  });

  it('keeps the current score for any other round, or no round', () => {
    expect(pickTheme(null, 'Round 1 · Fundamentals')).toBe('arena');
    expect(pickTheme(null, null)).toBe('arena');
    expect(pickTheme(undefined, undefined)).toBe('arena');
  });

  it('lets the address force either score, whatever the round is called', () => {
    expect(pickTheme('load', 'Round 1')).toBe('load');
    expect(pickTheme('arena', 'Under Load')).toBe('arena');
  });

  it('ignores a setting it does not recognise and falls back to the round name', () => {
    expect(pickTheme('loud', 'Under Load')).toBe('load');
    expect(pickTheme('loud', 'Round 1')).toBe('arena');
  });
});
