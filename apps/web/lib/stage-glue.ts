import type { ArenaPulse } from './arena-pulses';
import { DWELL_MS, type DirectorState } from './director';
import type { StageItem, TeamRow } from './public-api';
import type { Moment } from './stage-model';
import type { Matchup } from './types';
import type { MockTeam } from './use-mock-standings';

function firstName(who: string): string {
  return who.trim().split(/\s+/)[0] ?? '';
}

function pointsText(points: number | undefined): string {
  if (points === undefined) return '';
  return `+${Number.isInteger(points) ? points : points.toFixed(1)}`;
}

export function pulseFor(item: StageItem, teams: TeamRow[]): ArenaPulse | null {
  if (!item.team) return null;
  const team = teams.find((t) => t.name === item.team?.name);
  if (!team) return null;

  const base = { id: item.id, teamId: team.teamId };
  switch (item.kind) {
    case 'solve':
      return { ...base, label: pointsText(item.points), tone: 'score' };
    case 'answer':
      return { ...base, label: '', tone: 'score' };
    case 'start':
      return { ...base, label: `${firstName(item.who)} ▶`, tone: 'here' };
    case 'join':
      return { ...base, label: `${firstName(item.who)} joined`, tone: 'here' };
  }
}

export function segmentLabel(segment?: 'MCQ' | 'CODING' | 'DEBUGGING'): string {
  if (segment === 'MCQ') return 'MCQ';
  if (segment === 'CODING') return 'Coding';
  if (segment === 'DEBUGGING') return 'Debugging';
  return '';
}

export function presenceText(item: StageItem): string {
  const from = item.team ? `${item.who} from ${item.team.name}` : item.who;
  return item.kind === 'start'
    ? `${from} started ${segmentLabel(item.segment)}`
    : `${from} joined`;
}

export function feedLine(item: StageItem): { who: string; text: string; points: string | null } {
  if (item.kind === 'solve') {
    return {
      who: item.who,
      text: `solved ${item.challenge ?? ''}`,
      points: item.points === undefined ? null : pointsText(item.points),
    };
  }
  if (item.kind === 'answer') return { who: item.who, text: 'answered a question', points: null };
  return { who: item.who, text: presenceText(item), points: null };
}

/// The activity line for the dock. Presence items already carry the name in their text.
export function dockLine(item: StageItem): { who: string; text: string; points: string | null } {
  if (item.kind === 'join' || item.kind === 'start') return { who: '', text: presenceText(item), points: null };
  return feedLine(item);
}

export interface ToastState {
  kind: 'join' | 'start';
  text: string;
  extra: number;
  shownAt: number;
  until: number;
}

export const TOAST_MS = 9000;
export const TOAST_FOLD_MS = 2500;

export function foldPresence(current: ToastState | null, item: StageItem, now: number): ToastState {
  if (current && now < current.until && now - current.shownAt < TOAST_FOLD_MS) {
    return { ...current, extra: current.extra + 1, until: now + TOAST_MS };
  }
  const kind = item.kind === 'start' ? 'start' : 'join';
  return { kind, text: presenceText(item), extra: 0, shownAt: now, until: now + TOAST_MS };
}

export function toastLabel(t: ToastState): string {
  return t.extra > 0 ? `${t.text}  · +${t.extra} more` : t.text;
}

export function toastActive(t: ToastState | null, now: number): boolean {
  return t !== null && now < t.until;
}

export function consumeMoments(
  lastSeq: number,
  moments: { seq: number; list: Moment[] },
): { fresh: Moment[]; seq: number } {
  return { fresh: moments.seq !== lastSeq ? moments.list : [], seq: moments.seq };
}

export function unpairedTeams(matchups: Matchup[], teams: TeamRow[]): TeamRow[] {
  const paired = new Set<string>();
  for (const m of matchups) {
    paired.add(m.a.teamId);
    paired.add(m.b.teamId);
  }
  return teams.filter((t) => !paired.has(t.teamId));
}

export function toArenaTeams(teams: TeamRow[]): MockTeam[] {
  return teams.map((t) => ({ id: t.teamId, name: t.name, score: t.finalScore }));
}

export function dwellProgress(state: DirectorState, now: number): number {
  if (state.pinned !== null) return 1;
  return Math.min(1, Math.max(0, (now - state.since) / DWELL_MS[state.scene]));
}

export type KeyAction = 'pin' | 'next' | 'fullscreen';

export function keyAction(
  key: string,
  mods: { meta: boolean; ctrl: boolean; alt: boolean },
): KeyAction | null {
  if (mods.meta || mods.ctrl || mods.alt) return null;
  if (key === ' ') return 'pin';
  if (key === 'ArrowRight') return 'next';
  if (key === 'f' || key === 'F') return 'fullscreen';
  return null;
}
