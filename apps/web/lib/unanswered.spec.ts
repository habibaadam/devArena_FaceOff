import { unansweredNote } from './unanswered';

describe('unansweredNote', () => {
  it('says nothing when every question is answered', () => {
    expect(unansweredNote(0)).toBe('');
    expect(unansweredNote(undefined)).toBe('');
  });

  it('names the count and what it costs', () => {
    expect(unansweredNote(1)).toBe('You still have 1 unanswered question. It will score nothing. ');
    expect(unansweredNote(12)).toBe('You still have 12 unanswered questions. They will score nothing. ');
  });
});
