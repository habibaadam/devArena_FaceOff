import { questionSecondsBody, questionSecondsText } from './question-seconds';

describe('questionSecondsBody', () => {
  it('sends null for a blank field, which means no per-question clock', () => {
    expect(questionSecondsBody('')).toBeNull();
    expect(questionSecondsBody('   ')).toBeNull();
    expect(questionSecondsBody(undefined)).toBeNull();
  });

  it('sends the number of seconds as typed', () => {
    expect(questionSecondsBody('40')).toBe(40);
  });

  it('sends null for something that is not a positive number', () => {
    expect(questionSecondsBody('abc')).toBeNull();
    expect(questionSecondsBody('0')).toBeNull();
    expect(questionSecondsBody('-5')).toBeNull();
  });
});

describe('questionSecondsText', () => {
  it('shows nothing when the round has no per-question clock', () => {
    expect(questionSecondsText(null)).toBe('');
    expect(questionSecondsText(undefined)).toBe('');
  });

  it('shows the seconds when it has one', () => {
    expect(questionSecondsText(40)).toBe('40');
  });
});
