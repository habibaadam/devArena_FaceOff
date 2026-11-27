import { FINALE_BPM, STEPS, planFinaleBar, type FinaleHit } from './stage-music-finale';
import type { Intensity } from './stage-score';

const LEVELS: Intensity[] = [0, 1, 2, 3];
const kinds = (hits: FinaleHit[]) => new Set(hits.map((h) => h.kind));
const fourBars = (level: Intensity) => [0, 1, 2, 3].flatMap((bar) => planFinaleBar(bar, level));

describe('planFinaleBar', () => {
  it('gets busier at every step up in intensity', () => {
    const counts = LEVELS.map((level) => fourBars(level).length);
    expect(counts).toEqual([...counts].sort((a, b) => a - b));
    expect(new Set(counts).size).toBe(4);
  });

  it('keeps every hit inside its bar, at a volume that is never silent or over', () => {
    for (const level of LEVELS) {
      for (const hit of fourBars(level)) {
        expect(hit.step).toBeGreaterThanOrEqual(0);
        expect(hit.step).toBeLessThan(STEPS);
        expect(hit.vel).toBeGreaterThan(0);
        expect(hit.vel).toBeLessThanOrEqual(1);
      }
    }
  });

  it('stays calm at rest: no driving strings, brass or risers', () => {
    const calm = kinds(fourBars(0));
    expect(calm).toEqual(new Set(['pad', 'drone', 'taiko']));
  });

  it('saves the riser for the end of each four bar phrase at the peak', () => {
    expect([0, 1, 2, 3, 4, 7].map((bar) => kinds(planFinaleBar(bar, 3)).has('riser'))).toEqual([
      false, false, false, true, false, true,
    ]);
    expect(kinds(fourBars(2)).has('riser')).toBe(false);
  });

  it('walks a four chord loop and comes round again', () => {
    const drone = (bar: number) => planFinaleBar(bar, 1).find((h) => h.kind === 'drone')!.midi;
    expect([0, 1, 2, 3].map(drone)).toEqual([38, 34, 41, 36]);
    expect(drone(4)).toEqual(drone(0));
  });

  it('is the same every time it is asked', () => {
    expect(planFinaleBar(5, 2)).toEqual(planFinaleBar(5, 2));
  });

  it('marches at a steady tempo', () => {
    expect(FINALE_BPM).toBe(92);
  });
});
