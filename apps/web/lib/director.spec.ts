import {
  CUTAWAY_MS,
  DWELL_MS,
  ROUND_CUTAWAY_MS,
  advance,
  goTo,
  initialDirector,
  nextState,
  sceneAvailable,
  togglePin,
  type DirectorContext,
  type DirectorState,
  type Scene,
} from './director';
import type { RoundCue } from './round-cue';
import type { Moment } from './stage-model';

const lead: Moment = { kind: 'lead-change', teamId: 'a', text: 'lead', weight: 3 };
const overtake: Moment = { kind: 'overtake', teamId: 'b', text: 'over', weight: 2 };
const jump: Moment = { kind: 'big-jump', teamId: 'c', text: 'jump', weight: 2 };
const solve: Moment = { kind: 'first-solve', teamId: 'd', text: 'solve', weight: 1 };

const ctx = (now: number, over: Partial<DirectorContext> = {}): DirectorContext => ({
  now,
  hasSpotlight: true,
  hasDuels: true,
  // Off by default so the existing rotation tests describe a round with nothing open.
  hasSolving: false,
  moments: [],
  ...over,
});

const on = (scene: Scene, since = 0, extra: Partial<DirectorState> = {}): DirectorState => ({
  ...initialDirector(since),
  scene,
  ...extra,
});

describe('rotation', () => {
  it('starts on the arena', () => {
    expect(initialDirector(5)).toMatchObject({ scene: 'arena', since: 5, cutaway: null, pinned: null });
  });

  it('advances exactly at the dwell limit', () => {
    const s = on('arena', 1000);
    expect(nextState(s, ctx(1000 + DWELL_MS.arena - 1))).toEqual(s);
    const n = nextState(s, ctx(1000 + DWELL_MS.arena));
    expect(n.scene).toBe('standings');
    expect(n.since).toBe(1000 + DWELL_MS.arena);
  });

  it('wraps spotlight to arena', () => {
    expect(nextState(on('spotlight'), ctx(DWELL_MS.spotlight)).scene).toBe('arena');
  });

  it('skips spotlight without one', () => {
    expect(nextState(on('duels'), ctx(DWELL_MS.duels, { hasSpotlight: false })).scene).toBe('arena');
  });

  it('skips duels without any', () => {
    expect(nextState(on('standings'), ctx(DWELL_MS.standings, { hasDuels: false })).scene).toBe('spotlight');
  });

  it('skips both', () => {
    const c = { hasDuels: false, hasSpotlight: false };
    expect(nextState(on('standings'), ctx(DWELL_MS.standings, c)).scene).toBe('arena');
  });

  it('leaves a scene whose content vanished at the next tick', () => {
    expect(nextState(on('spotlight', 0), ctx(1, { hasSpotlight: false })).scene).toBe('arena');
  });
});

describe('cutaways', () => {
  it('a lead change cuts away for 4s without advancing', () => {
    const s = on('standings', 0);
    const n = nextState(s, ctx(DWELL_MS.standings + 100, { moments: [lead] }));
    expect(n.scene).toBe('standings');
    expect(n.cutaway).toEqual(lead);
    expect(n.cutawayUntil).toBe(DWELL_MS.standings + 100 + CUTAWAY_MS);
  });

  it('an overtake interrupts, a first solve does not', () => {
    expect(nextState(on('arena'), ctx(10, { moments: [overtake] })).cutaway).toEqual(overtake);
    expect(nextState(on('arena'), ctx(10, { moments: [solve] })).cutaway).toBeNull();
  });

  it('returns the interrupted scene its remaining dwell', () => {
    const s = on('standings', 0);
    const c = nextState(s, ctx(3000, { moments: [lead] }));
    expect(nextState(c, ctx(3000 + CUTAWAY_MS - 1)).cutaway).toEqual(lead);
    const end = nextState(c, ctx(3000 + CUTAWAY_MS));
    expect(end.cutaway).toBeNull();
    expect(end.scene).toBe('standings');
    const resumeAt = 3000 + CUTAWAY_MS;
    expect(nextState(end, ctx(resumeAt + DWELL_MS.standings - 3000 - 1)).scene).toBe('standings');
    expect(nextState(end, ctx(resumeAt + DWELL_MS.standings - 3000)).scene).toBe('duels');
  });

  it('ignores an equal-weight moment inside a cutaway', () => {
    const c = nextState(on('arena'), ctx(1000, { moments: [overtake] }));
    const n = nextState(c, ctx(2000, { moments: [jump] }));
    expect(n.cutaway).toEqual(overtake);
    expect(n.cutawayUntil).toBe(1000 + CUTAWAY_MS);
  });

  it('a heavier moment replaces it and restarts 4s with correct pause accounting', () => {
    const c = nextState(on('standings', 0), ctx(3000, { moments: [overtake] }));
    const r = nextState(c, ctx(5000, { moments: [lead] }));
    expect(r.cutaway).toEqual(lead);
    expect(r.cutawayUntil).toBe(5000 + CUTAWAY_MS);
    const end = nextState(r, ctx(9000));
    expect(end.cutaway).toBeNull();
    // Paused from 3000 to 9000 (6s); standings has run 3s of its dwell.
    expect(nextState(end, ctx(9000 + DWELL_MS.standings - 3000 - 1)).scene).toBe('standings');
    expect(nextState(end, ctx(9000 + DWELL_MS.standings - 3000)).scene).toBe('duels');
  });

  it('picks the heaviest of several fresh moments', () => {
    expect(nextState(on('arena'), ctx(10, { moments: [solve, overtake, lead, jump] })).cutaway).toEqual(lead);
  });

  it('does not advance while a cutaway shows even past the dwell', () => {
    const c = nextState(on('arena', 0), ctx(100, { moments: [lead] }));
    expect(nextState(c, ctx(100 + CUTAWAY_MS - 1)).scene).toBe('arena');
  });
});

describe('pinning', () => {
  it('toggles', () => {
    const p = togglePin(on('duels', 7));
    expect(p.pinned).toBe('duels');
    const u = togglePin(p);
    expect(u.pinned).toBeNull();
    expect(u.since).toBe(7);
  });

  it('nothing advances by time while pinned', () => {
    const p = togglePin(on('arena', 0));
    expect(nextState(p, ctx(1_000_000)).scene).toBe('arena');
  });

  it('a cutaway still fires and the pin survives it', () => {
    const p = togglePin(on('arena', 0));
    const c = nextState(p, ctx(50, { moments: [lead] }));
    expect(c.cutaway).toEqual(lead);
    const end = nextState(c, ctx(50 + CUTAWAY_MS));
    expect(end).toMatchObject({ scene: 'arena', pinned: 'arena', cutaway: null });
  });

  it('an overdue scene advances right after unpinning', () => {
    const u = togglePin(togglePin(on('arena', 0)));
    expect(nextState(u, ctx(DWELL_MS.arena + 500)).scene).toBe('standings');
  });
});

describe('advance', () => {
  it('skips empty scenes and resets the clock', () => {
    const n = advance(on('standings', 0), ctx(0, { hasDuels: false }), 123);
    expect(n.scene).toBe('spotlight');
    expect(n.since).toBe(123);
  });

  it('clears a cutaway and keeps the pin on the new scene', () => {
    const s = nextState(togglePin(on('arena', 0)), ctx(10, { moments: [lead] }));
    const n = advance(s, ctx(20), 20);
    expect(n).toMatchObject({ scene: 'standings', pinned: 'standings', cutaway: null });
  });
});

describe('sceneAvailable', () => {
  it.each([
    ['arena', false, false, true],
    ['standings', false, false, true],
    ['duels', true, false, false],
    ['duels', false, true, true],
    ['spotlight', false, true, false],
    ['spotlight', true, false, true],
  ] as const)('%s with spotlight=%s duels=%s is %s', (scene, hasSpotlight, hasDuels, want) => {
    expect(sceneAvailable(scene, { hasSpotlight, hasDuels, hasSolving: false })).toBe(want);
  });
});

describe('goTo', () => {
  it('jumps and resets the clock without pinning', () => {
    const n = goTo(on('arena', 0), 'duels', 500);
    expect(n).toMatchObject({ scene: 'duels', since: 500, pinned: null, cutaway: null });
  });

  it('clears a running cutaway', () => {
    const s = nextState(on('arena', 0), ctx(10, { moments: [lead] }));
    expect(s.cutaway).not.toBeNull();
    expect(goTo(s, 'standings', 20)).toMatchObject({ scene: 'standings', cutaway: null });
  });

  it('keeps a pin, following it to the new scene', () => {
    const n = goTo(togglePin(on('arena', 0)), 'spotlight', 9);
    expect(n).toMatchObject({ scene: 'spotlight', pinned: 'spotlight' });
  });

  it('restarts the dwell: no advance until the new scene dwell has elapsed', () => {
    const n = goTo(on('arena', 0), 'standings', 100);
    const dwell = DWELL_MS.standings;
    expect(nextState(n, ctx(100 + dwell - 1)).scene).toBe('standings');
    expect(nextState(n, ctx(100 + dwell)).scene).not.toBe('standings');
  });

  it('keeps rotating after a jump when not pinned', () => {
    const n = goTo(on('arena', 0), 'standings', 100);
    expect(nextState(n, ctx(100 + DWELL_MS.standings * 10)).scene).not.toBe('standings');
  });
});

describe('immutability', () => {
  it('never mutates its input', () => {
    const moments = [solve, lead];
    const state = on('arena', 0);
    const c = ctx(DWELL_MS.arena, { moments });
    const copy = structuredClone({ state, c });

    nextState(state, c);
    const cut = nextState(state, ctx(10, { moments: [lead] }));
    const cutCopy = structuredClone(cut);
    nextState(cut, ctx(10 + CUTAWAY_MS, { moments: [lead] }));
    togglePin(state);
    advance(cut, c, 5);

    expect({ state, c }).toEqual(copy);
    expect(cut).toEqual(cutCopy);
  });
});

describe('round cutaways', () => {
  const start: RoundCue = {
    kind: 'round-start', key: 'start-r1', kicker: 'Round 1 is live', title: 'Foundations', line: '', mark: 'R1', weight: 3,
  };
  const finish: RoundCue = {
    kind: 'round-finish', key: 'finish-r1', kicker: 'Round 1 complete', title: 'Foundations', line: '', mark: null, weight: 3,
  };
  const light: RoundCue = { ...start, key: 'light', weight: 1 };

  it('shows a round card for its own longer hold', () => {
    const n = nextState(on('arena'), ctx(100, { round: start }));
    expect(n.cutaway).toEqual(start);
    expect(n.cutawayUntil).toBe(100 + ROUND_CUTAWAY_MS);
    expect(nextState(n, ctx(100 + ROUND_CUTAWAY_MS - 1)).cutaway).toEqual(start);
    expect(nextState(n, ctx(100 + ROUND_CUTAWAY_MS)).cutaway).toBeNull();
  });

  it('replaces a lighter cutaway on air', () => {
    const c = nextState(on('arena'), ctx(100, { moments: [overtake] }));
    const n = nextState(c, ctx(1000, { round: start }));
    expect(n.cutaway).toEqual(start);
    expect(n.cutawayUntil).toBe(1000 + ROUND_CUTAWAY_MS);
    expect(n.cutawayFrom).toBe(100);
  });

  it('waits behind an equal or heavier cutaway, then gets its full hold', () => {
    const c = nextState(on('arena'), ctx(100, { moments: [lead] }));
    const q = nextState(c, ctx(1000, { round: start }));
    expect(q.cutaway).toEqual(lead);
    expect(q.queued).toEqual(start);
    const t = 100 + CUTAWAY_MS;
    const shown = nextState(q, ctx(t));
    expect(shown.cutaway).toEqual(start);
    expect(shown.queued).toBeNull();
    expect(shown.cutawayUntil).toBe(t + ROUND_CUTAWAY_MS);
    expect(nextState(shown, ctx(t + ROUND_CUTAWAY_MS)).cutaway).toBeNull();
  });

  it('never interrupts a round card with a lighter one', () => {
    const c = nextState(on('arena'), ctx(100, { round: start }));
    const n = nextState(c, ctx(200, { round: light }));
    expect(n.cutaway).toEqual(start);
  });

  it('holds at most one waiting card, the newest', () => {
    const c = nextState(on('arena'), ctx(100, { round: finish }));
    const a = nextState(c, ctx(200, { round: start }));
    const b = nextState(a, ctx(300, { round: { ...start, key: 'start-r2' } }));
    expect(b.queued?.key).toBe('start-r2');
    expect(b.cutaway).toEqual(finish);
  });

  it('a moment does not cut a round card short', () => {
    const c = nextState(on('arena'), ctx(100, { round: start }));
    expect(nextState(c, ctx(200, { moments: [lead] })).cutaway).toEqual(start);
    expect(nextState(c, ctx(200, { moments: [overtake] })).cutaway).toEqual(start);
  });

  it('rotation resumes with the dwell owed once both cards have shown', () => {
    const c = nextState(on('standings', 0), ctx(3000, { moments: [lead] }));
    const q = nextState(c, ctx(3500, { round: start }));
    const shown = nextState(q, ctx(3000 + CUTAWAY_MS));
    const end = nextState(shown, ctx(3000 + CUTAWAY_MS + ROUND_CUTAWAY_MS));
    expect(end.cutaway).toBeNull();
    const resumeAt = 3000 + CUTAWAY_MS + ROUND_CUTAWAY_MS;
    expect(nextState(end, ctx(resumeAt + DWELL_MS.standings - 3000 - 1)).scene).toBe('standings');
    expect(nextState(end, ctx(resumeAt + DWELL_MS.standings - 3000)).scene).toBe('duels');
  });

  it('jumping or advancing drops a waiting card too', () => {
    const c = nextState(on('arena'), ctx(100, { moments: [lead] }));
    const q = nextState(c, ctx(200, { round: start }));
    expect(goTo(q, 'duels', 300).queued).toBeNull();
    expect(advance(q, ctx(300), 300).queued).toBeNull();
  });
});

describe('the solving scene', () => {
  it('is skipped while no coding or debugging part is open', () => {
    expect(sceneAvailable('solving', { hasSpotlight: true, hasDuels: true, hasSolving: false })).toBe(false);
    expect(nextState(on('arena'), ctx(DWELL_MS.arena)).scene).toBe('standings');
  });

  it('follows the arena when a part is open', () => {
    expect(sceneAvailable('solving', { hasSpotlight: false, hasDuels: false, hasSolving: true })).toBe(true);
    expect(nextState(on('arena'), ctx(DWELL_MS.arena, { hasSolving: true })).scene).toBe('solving');
  });

  it('hands on to the standings after its own dwell', () => {
    const c = ctx(DWELL_MS.solving, { hasSolving: true });
    expect(nextState(on('solving'), c).scene).toBe('standings');
  });

  it('leaves at once when the part closes under it', () => {
    expect(nextState(on('solving', 0), ctx(1000, { hasSolving: false })).scene).toBe('standings');
  });

  it('can be jumped to', () => {
    expect(goTo(on('arena'), 'solving', 5).scene).toBe('solving');
  });

  it('gets longer than the other scenes, since there is a whole problem to read', () => {
    expect(DWELL_MS.solving).toBeGreaterThan(DWELL_MS.arena);
  });
});
