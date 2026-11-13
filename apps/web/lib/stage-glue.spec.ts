import {
  TOAST_FOLD_MS,
  TOAST_MS,
  consumeMoments,
  dwellProgress,
  feedLine,
  foldPresence,
  keyAction,
  presenceText,
  dockLine,
  pulseFor,
  segmentLabel,
  toArenaTeams,
  toastActive,
  toastLabel,
  unpairedTeams,
} from './stage-glue';
import type { StageItem, TeamRow } from './public-api';
import type { Matchup } from './types';
import { DWELL_MS, initialDirector } from './director';

const team = (id: string, name: string, score = 0.5): TeamRow => ({
  rank: 1,
  teamId: id,
  name,
  avatarUrl: null,
  memberCount: 3,
  finalScore: score,
  completedChallenges: 2,
});

const teams = [team('t1', 'Team Nexus', 0.4), team('t2', 'Team Orbit', 0.2)];

const item = (over: Partial<StageItem>): StageItem => ({
  id: 'i1',
  at: '2026-01-01T00:00:00Z',
  kind: 'solve',
  who: 'Memory Okoro',
  team: { name: 'Team Nexus', avatarUrl: null },
  round: 'R1',
  ...over,
});

describe('pulseFor', () => {
  it('solve: score tone with whole points', () => {
    expect(pulseFor(item({ challenge: 'c', points: 20 }), teams)).toEqual({
      id: 'i1',
      teamId: 't1',
      label: '+20',
      tone: 'score',
    });
  });
  it('solve: one decimal for fractional points, empty when missing', () => {
    expect(pulseFor(item({ points: 12.5 }), teams)?.label).toBe('+12.5');
    expect(pulseFor(item({}), teams)?.label).toBe('');
  });
  it('answer has an empty label', () => {
    expect(pulseFor(item({ kind: 'answer', points: 5 }), teams)).toMatchObject({
      tone: 'score',
      label: '',
    });
  });
  it('start and join use the first name', () => {
    expect(pulseFor(item({ kind: 'start' }), teams)).toMatchObject({ tone: 'here', label: 'Memory ▶' });
    expect(pulseFor(item({ kind: 'join' }), teams)).toMatchObject({
      tone: 'here',
      label: 'Memory joined',
    });
  });
  it('null for no team or unknown team', () => {
    expect(pulseFor(item({ team: null }), teams)).toBeNull();
    expect(pulseFor(item({ team: { name: 'Nope', avatarUrl: null } }), teams)).toBeNull();
  });
});

describe('labels and text', () => {
  it('segmentLabel', () => {
    expect(segmentLabel('MCQ')).toBe('MCQ');
    expect(segmentLabel('CODING')).toBe('Coding');
    expect(segmentLabel('DEBUGGING')).toBe('Debugging');
    expect(segmentLabel()).toBe('');
  });
  it('presenceText wording', () => {
    expect(presenceText(item({ kind: 'start', segment: 'MCQ' }))).toBe(
      'Memory Okoro from Team Nexus started MCQ',
    );
    expect(presenceText(item({ kind: 'join', who: 'Memory' }))).toBe('Memory from Team Nexus joined');
    expect(presenceText(item({ kind: 'join', team: null }))).toBe('Memory Okoro joined');
    expect(presenceText(item({ kind: 'start', team: null, segment: 'CODING' }))).toBe(
      'Memory Okoro started Coding',
    );
  });
  it('feedLine', () => {
    expect(feedLine(item({ challenge: 'FizzBuzz', points: 10 }))).toEqual({
      who: 'Memory Okoro',
      text: 'solved FizzBuzz',
      points: '+10',
    });
    expect(feedLine(item({ kind: 'answer' }))).toEqual({
      who: 'Memory Okoro',
      text: 'answered a question',
      points: null,
    });
    expect(feedLine(item({ kind: 'join' })).text).toBe('Memory Okoro from Team Nexus joined');
    expect(feedLine(item({ kind: 'start', segment: 'MCQ' })).points).toBeNull();
  });
});

describe('toast folding', () => {
  const join = (n: number) => item({ id: `j${n}`, kind: 'join', who: 'Memory' });

  it('folds a burst of 5 into +4 more', () => {
    let t = foldPresence(null, join(0), 1000);
    for (let i = 1; i < 5; i++) t = foldPresence(t, join(i), 1000 + i * 300);
    expect(t.extra).toBe(4);
    expect(t.shownAt).toBe(1000);
    expect(toastLabel(t)).toBe('Memory from Team Nexus joined  · +4 more');
    expect(t.until).toBe(1000 + 4 * 300 + TOAST_MS);
  });
  it('folds an arrival 2 s later and extends the toast', () => {
    const first = foldPresence(null, join(0), 1000);
    const next = foldPresence(first, join(1), 3000);
    expect(next.extra).toBe(1);
    expect(next.shownAt).toBe(1000);
    expect(next.until).toBe(3000 + TOAST_MS);
  });
  it('starts fresh at exactly the fold window', () => {
    const first = foldPresence(null, join(0), 1000);
    const next = foldPresence(first, join(1), 1000 + TOAST_FOLD_MS);
    expect(next.extra).toBe(0);
    expect(next.shownAt).toBe(1000 + TOAST_FOLD_MS);
  });
  it('starts fresh when expired', () => {
    const first = foldPresence(null, join(0), 0);
    expect(foldPresence(first, join(1), first.until).extra).toBe(0);
  });
  it('records whether the toast is a join or a start, keeping the first through a fold', () => {
    expect(foldPresence(null, join(0), 0).kind).toBe('join');
    const start = foldPresence(null, item({ kind: 'start', segment: 'MCQ' }), 0);
    expect(start.kind).toBe('start');
    expect(foldPresence(start, join(1), 100).kind).toBe('start');
  });
  it('toastActive', () => {
    const t = foldPresence(null, join(0), 0);
    expect(toastActive(null, 0)).toBe(false);
    expect(toastActive(t, TOAST_MS - 1)).toBe(true);
    expect(toastActive(t, TOAST_MS)).toBe(false);
    expect(toastLabel(t)).toBe('Memory from Team Nexus joined');
  });
});

describe('consumeMoments', () => {
  const list = [{ kind: 'lead-change' as const, teamId: 't1', text: 'x', weight: 3 }];
  it('returns fresh once per seq', () => {
    const a = consumeMoments(0, { seq: 1, list });
    expect(a).toEqual({ fresh: list, seq: 1 });
    expect(consumeMoments(a.seq, { seq: 1, list })).toEqual({ fresh: [], seq: 1 });
  });
});

describe('unpairedTeams / toArenaTeams', () => {
  const side = (t: TeamRow) => ({
    teamId: t.teamId,
    name: t.name,
    avatarUrl: null,
    members: 1,
    score: 0,
    solved: 0,
  });
  it('returns the one team in no matchup', () => {
    const seven = Array.from({ length: 7 }, (_, i) => team(`t${i}`, `T${i}`));
    const m = (id: string, a: number, b: number): Matchup => ({
      id,
      roundId: null,
      orderIndex: 0,
      a: side(seven[a]),
      b: side(seven[b]),
    });
    expect(unpairedTeams([m('a', 0, 1), m('b', 2, 3), m('c', 4, 5)], seven).map((t) => t.teamId)).toEqual([
      't6',
    ]);
  });
  it('maps all teams without a cap', () => {
    const many = Array.from({ length: 8 }, (_, i) => team(`t${i}`, `T${i}`, i / 10));
    const out = toArenaTeams(many);
    expect(out).toHaveLength(8);
    expect(out[3]).toEqual({ id: 't3', name: 'T3', score: 0.3 });
  });
});

describe('dwellProgress', () => {
  it('is the share of the scene dwell elapsed', () => {
    const s = initialDirector(1000);
    expect(dwellProgress(s, 1000)).toBe(0);
    expect(dwellProgress(s, 1000 + DWELL_MS.arena / 2)).toBeCloseTo(0.5);
  });

  it('clamps to 0..1', () => {
    const s = initialDirector(1000);
    expect(dwellProgress(s, 0)).toBe(0);
    expect(dwellProgress(s, 1000 + DWELL_MS.arena * 3)).toBe(1);
  });

  it('uses the current scene dwell', () => {
    const s = { ...initialDirector(0), scene: 'standings' as const };
    expect(dwellProgress(s, DWELL_MS.standings / 4)).toBeCloseTo(0.25);
  });

  it('is full while pinned', () => {
    const s = { ...initialDirector(1000), pinned: 'arena' as const };
    expect(dwellProgress(s, 1000)).toBe(1);
  });
});

describe('keyAction', () => {
  const none = { meta: false, ctrl: false, alt: false };

  it('maps space, right arrow and f', () => {
    expect(keyAction(' ', none)).toBe('pin');
    expect(keyAction('ArrowRight', none)).toBe('next');
    expect(keyAction('f', none)).toBe('fullscreen');
    expect(keyAction('F', none)).toBe('fullscreen');
  });

  it('ignores other keys', () => {
    expect(keyAction('ArrowLeft', none)).toBeNull();
    expect(keyAction('Enter', none)).toBeNull();
    expect(keyAction('g', none)).toBeNull();
  });

  it('ignores any key with a modifier held', () => {
    expect(keyAction('f', { ...none, meta: true })).toBeNull();
    expect(keyAction(' ', { ...none, ctrl: true })).toBeNull();
    expect(keyAction('ArrowRight', { ...none, alt: true })).toBeNull();
  });
});

describe('dockLine', () => {
  it('does not repeat the name for presence items', () => {
    expect(dockLine(item({ kind: 'join', who: 'Memory' }))).toEqual({
      who: '',
      text: 'Memory from Team Nexus joined',
      points: null,
    });
  });

  it('keeps solve and answer lines', () => {
    expect(dockLine(item({ kind: 'answer', who: 'Memory' })).text).toBe('answered a question');
  });
});
