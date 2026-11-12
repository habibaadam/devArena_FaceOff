import { newPulses, seedPulses, type ArenaPulse } from './arena-pulses';

const pulse = (id: string): ArenaPulse => ({ id, teamId: 't', label: '+10', tone: 'score' });

describe('newPulses', () => {
  it('returns every pulse the first time, then none for the same list', () => {
    const seen = new Set<string>();
    const list = [pulse('a'), pulse('b')];
    expect(newPulses(seen, list).map((p) => p.id)).toEqual(['a', 'b']);
    expect(newPulses(seen, list)).toEqual([]);
  });

  it('returns only the pulse that is new', () => {
    const seen = new Set<string>();
    newPulses(seen, [pulse('a')]);
    expect(newPulses(seen, [pulse('a'), pulse('b')]).map((p) => p.id)).toEqual(['b']);
  });

  it('forgets ids that are no longer present so the set stays bounded', () => {
    const seen = new Set<string>();
    newPulses(seen, [pulse('a'), pulse('b')]);
    newPulses(seen, [pulse('b'), pulse('c')]);
    expect([...seen].sort()).toEqual(['b', 'c']);
  });
});

describe('seedPulses', () => {
  it('treats the pulses present at mount as history, and flares a later one exactly once', () => {
    const history = [pulse('a'), pulse('b')];
    const seen = seedPulses(history);
    expect(newPulses(seen, history)).toEqual([]);

    const later = [...history, pulse('c')];
    expect(newPulses(seen, later).map((p) => p.id)).toEqual(['c']);
    expect(newPulses(seen, later)).toEqual([]);
  });
});
