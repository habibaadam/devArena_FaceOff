import type { LivePayload, PublicRound, TeamRow } from './public-api';
import { leaderLine, roundCue, roundStartLine } from './round-cue';

const round = (over: Partial<PublicRound> = {}): PublicRound => ({
  id: 'r1',
  name: 'Round 1: Foundations',
  type: 'CODING',
  state: 'LIVE',
  orderIndex: 0,
  durationSeconds: 2700,
  _count: { challenges: 6 },
  ...over,
});

const live = (rounds: PublicRound[], current: PublicRound | null = rounds[0] ?? null): LivePayload => ({
  competition: { id: 'c', slug: 'c', name: 'Cup', description: null, state: 'LIVE' },
  rounds,
  currentRound: current,
  field: null,
  matchups: [],
  serverNow: '2026-11-13T10:00:00Z',
});

const team = (name: string, rank: number, finalScore: number): TeamRow => ({
  rank, teamId: name, name, avatarUrl: null, memberCount: 3, finalScore, completedChallenges: 1,
});

describe('roundStartLine', () => {
  it('says the kind, size and per-competitor clock', () => {
    expect(roundStartLine(round())).toBe("Coding round · 6 challenges · 45 min on each competitor's clock");
  });
  it('falls back to the clock rule when the row has no type, size or length', () => {
    const bare = { type: undefined, durationSeconds: null, _count: { challenges: 0 } } as unknown as Partial<PublicRound>;
    expect(roundStartLine(round(bare))).toBe("Each competitor's clock starts when they begin a part");
  });
  it('drops what the round row does not say', () => {
    expect(roundStartLine(round({ durationSeconds: null, _count: { challenges: 0 } }))).toBe('Coding round');
    expect(roundStartLine(round({ type: 'MCQ', durationSeconds: 3600 }))).toBe("MCQ round · 1 h on each competitor's clock");
    expect(roundStartLine(round({ type: 'DEBUGGING', _count: { challenges: 1 }, durationSeconds: null }))).toBe(
      'Debugging round · 1 challenge',
    );
  });
});

describe('leaderLine', () => {
  it('names a sole leader with the formatted score', () => {
    expect(leaderLine([team('Team Kestrel', 1, 0.42), team('Team Otter', 2, 0.3)])).toBe('Team Kestrel lead with 42%');
  });
  it('says nothing without standings or points', () => {
    expect(leaderLine([])).toBe('');
    expect(leaderLine([team('Team Kestrel', 1, 0)])).toBe('');
  });
  it('does not crown one side of a tie', () => {
    expect(leaderLine([team('A', 1, 0.5), team('B', 1, 0.5)])).toBe('2 teams share the lead on 50%');
  });
});

describe('roundCue', () => {
  it('builds the start card from the numbered round name', () => {
    expect(roundCue('start', 'r1', live([round()]), [])).toMatchObject({
      kind: 'round-start',
      key: 'start-r1',
      kicker: 'Round 1 is live',
      title: 'Foundations',
      mark: 'R1',
      weight: 3,
    });
  });

  it('numbers an unnumbered name by its place among the rounds', () => {
    const rounds = [round({ id: 'b', name: 'Finals', orderIndex: 5 }), round({ id: 'a', name: 'Warm-up', orderIndex: 2 })];
    const cue = roundCue('start', 'b', live(rounds), []);
    expect(cue).toMatchObject({ kicker: 'Round 2 is live', title: 'Finals', mark: 'R2' });
  });

  it('builds the finish card after the API has dropped the current round', () => {
    const cue = roundCue('finish', 'r1', live([round({ state: 'COMPLETED' })], null), [team('Team Kestrel', 1, 0.42)]);
    expect(cue).toMatchObject({
      kind: 'round-finish',
      kicker: 'Round 1 complete',
      title: 'Foundations',
      line: 'Team Kestrel lead with 42%',
      mark: null,
    });
  });

  it('has nothing to show for an unknown round or no payload', () => {
    expect(roundCue('start', 'zz', live([round()]), [])).toBeNull();
    expect(roundCue('start', '', live([round()]), [])).toBeNull();
    expect(roundCue('finish', 'r1', undefined, [])).toBeNull();
  });
});
