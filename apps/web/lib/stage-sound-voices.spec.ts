import { joinVolume, midiToFreq, noteVoice } from './stage-sound-voices';

describe('stage sound voices', () => {
  it('maps midi to frequency', () => {
    expect(midiToFreq(69)).toBeCloseTo(440);
    expect(midiToFreq(81)).toBeCloseTo(880);
  });

  it('scales the join tick and clamps it', () => {
    expect(joinVolume(0.35)).toBeCloseTo(0.21);
    expect(joinVolume(2)).toBeCloseTo(0.6);
    expect(joinVolume(-1)).toBe(0);
  });

  it('builds bass, chord and lead voices with lengths in seconds', () => {
    const sp = 0.1;
    const bass = noteVoice({ layer: 'bass', kind: 'bass', midi: 45, steps: 2.2, vol: 0.4 }, sp);
    expect(bass).toMatchObject({ type: 'triangle', lp: 700 });
    expect(bass?.dur).toBeCloseTo(0.22);
    expect(noteVoice({ layer: 'chords', kind: 'chord', midi: 60, steps: 2.5, vol: 0.2 }, sp)).toMatchObject({
      type: 'sawtooth', det: [-9, 0, 9], lp: 600, lp2: 1700, q: 0.6, a: 0.02,
    });
    expect(noteVoice({ layer: 'lead', kind: 'lead', midi: 72, steps: 3, vol: 0.26 }, sp)).toMatchObject({
      det: [-8, 8], lp: 900, lp2: 2200, a: 0.03, hold: sp,
    });
  });

  it('returns null for drums and for notes without a pitch', () => {
    expect(noteVoice({ layer: 'drums', kind: 'kick', steps: 1, vol: 0.5 }, 0.1)).toBeNull();
    expect(noteVoice({ layer: 'bass', kind: 'bass', steps: 1, vol: 0.5 }, 0.1)).toBeNull();
  });
});
