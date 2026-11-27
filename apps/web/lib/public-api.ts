/// A fetch for the audience display, deliberately separate from `api()`.
///
/// `api()` sends credentials on every request and, on a 401, retries through
/// `/auth/refresh` before giving up. On a page nobody is signed into that is a
/// wasted round trip every few seconds, forever. These endpoints are public, so
/// this sends no cookies and retries nothing.
import type { Matchup } from './types';

const BASE = process.env.NEXT_PUBLIC_API_URL ?? '';

export function publicApiBase(): string {
  return BASE;
}

export async function publicApi<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${BASE}/api/public${path}`, {
    credentials: 'omit',
    cache: 'no-store',
    signal,
  });

  if (!res.ok) throw new Error(`${res.status}`);
  return res.json() as Promise<T>;
}

export interface PublicRound {
  id: string;
  name: string;
  type: 'MCQ' | 'CODING' | 'DEBUGGING';
  state: string;
  orderIndex: number;
  durationSeconds: number | null;
  /// Share of the final score, 0 to 1. Optional: an older API leaves it out.
  weight?: number;
  _count: { challenges: number };
}

export interface FieldStatus {
  enrolled: number;
  started: number;
  working: number;
  finished: number;
  notStarted: number;
  /// Null when nobody is still working. The closest thing to "time left" that a
  /// per-participant clock can honestly report.
  longestRemainingMs: number | null;
}

export interface LivePayload {
  competition: { id: string; slug: string; name: string; description: string | null; state: string };
  rounds: PublicRound[];
  currentRound: PublicRound | null;
  field: FieldStatus | null;
  /// Fixtures for the round being played, or — between rounds, when there is no
  /// current round to narrow by — every fixture the competition has.
  matchups: Matchup[];
  serverNow: string;
}

export interface StandingRow {
  rank: number;
  userId: string;
  displayName: string;
  country: string | null;
  finalScore: number;
  completedChallenges: number;
}

export interface TeamRow {
  rank: number;
  teamId: string;
  name: string;
  avatarUrl: string | null;
  memberCount: number;
  finalScore: number;
  completedChallenges: number;
}

export interface StandingsPayload {
  /// Which board the hall sees first, decided by the server from the rounds'
  /// participation modes — the same flag the signed-in board uses, so the
  /// projector and the participants' phones never lead with different boards.
  teamBased: boolean;
  individual: StandingRow[];
  teams: TeamRow[];
  generatedAt: string;
}

export interface StageItem {
  id: string;
  at: string;
  kind: 'solve' | 'answer' | 'join' | 'start';
  who: string;
  team: { name: string; avatarUrl: string | null } | null;
  round: string;
  challenge?: string;
  points?: number;
  segment?: 'MCQ' | 'CODING' | 'DEBUGGING';
}

export type StageEvent = { type: 'activity'; item: StageItem } | { type: 'ping' };

export interface Spotlight {
  kind: 'fastest' | 'streak' | 'hot' | 'pace';
  who: string;
  team: string;
  headline: string;
  detail: string;
}

export interface ProgressPayload {
  round: { id: string } | null;
  teams: {
    teamId: string;
    team: string;
    avatarUrl: string | null;
    answered: number;
    of: number | null;
    coding: number | null;
    debugging: number | null;
  }[];
  participation: { mcq: number; coding: number; debugging: number };
}

export interface SolvingProblem {
  id: string;
  title: string;
  statement: string;
  inputFormat: string | null;
  outputFormat: string | null;
  constraints: string | null;
  sample: { input: string; output: string } | null;
  totalTests: number;
}

export interface SolvingCell {
  problemId: string;
  passed: number;
  attempts: number;
  lastRunSecondsAgo: number | null;
  solved: boolean;
}

/// The open coding or debugging part. Counts only: the server never sends code,
/// output, hidden tests or a person.
export interface SolvingPayload {
  round: { id: string } | null;
  part: 'CODING' | 'DEBUGGING' | null;
  durationSeconds: number | null;
  startedAt: string | null;
  serverNow: string;
  problems: SolvingProblem[];
  teams: {
    teamId: string;
    name: string;
    avatarUrl: string | null;
    minutesUsed: number | null;
    problems: SolvingCell[];
  }[];
}

export interface SpotlightPayload {
  spotlights: Spotlight[];
}

export interface StageEventsPayload {
  events: StageItem[];
  cursor: string | null;
}

export interface HistoryPoint {
  at: string;
  scores: Record<string, number>;
}

export interface HistoryPayload {
  points: HistoryPoint[];
}
