import { SCORE_LAYERS, SECONDS_PER_STEP, type Intensity, type ScoreKind, type ScoreNote } from './stage-score';
import { LAYER_GAINS, PEAK_BRIGHTNESS, brightness, layerGains, renderNote } from './stage-score-voices';
import { arpTones, bassRoot, chordPcs, developMotif, realizeMotif, voiceChord } from './stage-score-harmony';

const KINDS: ScoreKind[] = [
  'kick', 'snare', 'clap', 'hat', 'ohat', 'tom', 'crash', 'riser', 'bass', 'pad', 'arp', 'bell', 'lead',
];

describe('renderNote', () => {
  it.each(KINDS)('gives %s finite, bounded, click-safe parts', (kind) => {
    const note: ScoreNote = { layer: 'pad', kind, midi: 60, steps: 4, vol: 0.2 };
    const parts = renderNote(note, SECONDS_PER_STEP, PEAK_BRIGHTNESS);
    expect(parts.length).toBeGreaterThan(0);
    for (const p of parts) {
      expect(p.dur).toBeGreaterThan(0);
      expect(p.dur).toBeLessThan(5);
      expect(p.vol).toBeGreaterThan(0);
      expect(p.vol).toBeLessThanOrEqual(0.2);
      if (p.kind === 'osc') {
        expect(Number.isFinite(p.f) && p.f > 20 && p.f < 12_000).toBe(true);
        expect(p.a).toBeGreaterThan(0);
        // The hold must end before the release, or the envelope would jump.
        if (p.hold !== undefined) expect(p.a + p.hold).toBeLessThan(p.dur);
        if (p.lp !== undefined) expect(p.lp).toBeLessThanOrEqual(9000);
      } else {
        expect(p.f0).toBeGreaterThan(20);
        if (p.peak !== undefined) expect(p.peak).toBeLessThan(p.dur);
      }
    }
  });

  it('brightens only the filters at peak', () => {
    const lead: ScoreNote = { layer: 'lead', kind: 'lead', midi: 74, steps: 4, vol: 0.17 };
    const [plain] = renderNote(lead, SECONDS_PER_STEP, brightness(2));
    const [bright] = renderNote(lead, SECONDS_PER_STEP, brightness(3));
    expect(plain.kind === 'osc' && bright.kind === 'osc' && bright.lp! > plain.lp!).toBe(true);
    expect(bright.vol).toBe(plain.vol);
  });

  it('needs a pitch for pitched kinds', () => {
    expect(renderNote({ layer: 'bass', kind: 'bass', steps: 2, vol: 0.3 }, SECONDS_PER_STEP)).toEqual([]);
  });
});

describe('layer gains', () => {
  it('build up from a calm bed to the peak', () => {
    const levels: Intensity[] = [0, 1, 2, 3];
    const sum = (l: Intensity) => SCORE_LAYERS.reduce((s, k) => s + LAYER_GAINS[l][k], 0);
    for (let i = 1; i < levels.length; i++) expect(sum(levels[i])).toBeGreaterThan(sum(levels[i - 1]));
    expect(layerGains(0)).toMatchObject({ kick: 0, snare: 0, hat: 0, lead: 0 });
    expect(layerGains(0).pad).toBeGreaterThan(0);
    expect(layerGains(3).top).toBeGreaterThan(0);
    for (const l of levels) for (const k of SCORE_LAYERS) expect(LAYER_GAINS[l][k]).toBeLessThanOrEqual(1);
  });
});

describe('harmony', () => {
  it('spells chords in the key', () => {
    expect(chordPcs('I', 0)).toEqual([2, 6, 9]); // D F# A
    expect(chordPcs('vi', 0)).toEqual([11, 2, 6]); // B D F#
    expect(chordPcs('V', 5)).toEqual([2, 6, 9]); // D in G
  });

  it('keeps bass, pad and arp in their ranges', () => {
    expect(bassRoot([2, 6, 9])).toBe(38);
    expect(bassRoot([1, 5, 8])).toBe(49);
    const v = voiceChord([2, 6, 9], null);
    expect(v).toHaveLength(3);
    expect(v.map((n) => n % 12).sort()).toEqual([2, 6, 9]);
    expect(arpTones([7, 11, 2])).toEqual([67, 71, 74, 79]);
  });

  it('develops the motif without losing its rhythm cell', () => {
    expect(developMotif('up').map((n) => n.deg)).toEqual(developMotif('theme').map((n) => n.deg + 2));
    expect(developMotif('inverted')[0].deg).toBe(4);
    for (const v of ['theme', 'answer', 'up', 'inverted', 'sparse', 'synco', 'fragment', 'fragmentUp'] as const) {
      const notes = developMotif(v);
      for (let i = 1; i < notes.length; i++) expect(notes[i].at).toBeGreaterThanOrEqual(notes[i - 1].at + notes[i - 1].len);
      expect(Math.max(...notes.map((n) => n.at + n.len))).toBeLessThanOrEqual(32);
    }
  });

  it('lands the motif on chord tones on strong beats', () => {
    const chord = chordPcs('vi', 0);
    for (const n of realizeMotif(developMotif('theme'), 0, () => chord)) {
      if (n.at % 4 === 0) expect(chord).toContain(n.midi % 12);
    }
  });
});
