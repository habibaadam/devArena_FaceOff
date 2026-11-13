import type { TeamRow } from './public-api';
import type { Intensity } from './stage-score';

export interface RaceSignals {
  /** A round is LIVE (not paused, not between rounds). */
  live: boolean;
  /** The field's longest remaining time, as the clock sound reads it. */
  remainingMs: number | null;
  /** Score gap between first and second, from `topGap`. */
  gap: number | null;
  sinceLeadChangeMs: number | null;
  /** Since the last score rise or standings moment. */
  sinceActivityMs: number | null;
  sinceStartMs: number | null;
}

export const INTENSITY_RULES = {
  /** The final stretch, the same five minutes the clock sound marks. */
  finalMs: 300_000,
  lateMs: 600_000,
  /** First and second within this fraction of the competition counts as close. */
  closeGap: 0.015,
  leadChangeMs: 45_000,
  activityMs: 90_000,
  openingMs: 60_000,
  /** A level is held at least this long before it steps down. */
  holdMs: 20_000,
} as const;

/** First minus second by score; null without two teams or before anyone has scored. */
export function topGap(teams: readonly TeamRow[]): number | null {
  if (teams.length < 2) return null;
  const [a, b] = teams.map((t) => t.finalScore).sort((x, y) => y - x);
  if (!Number.isFinite(a) || !Number.isFinite(b) || a <= 0) return null;
  return a - b;
}

const within = (ms: number | null, limit: number) => ms !== null && ms >= 0 && ms < limit;

export function targetIntensity(s: RaceSignals): Intensity {
  const r = INTENSITY_RULES;
  if (!s.live) return 0;
  const remaining = s.remainingMs;
  if (remaining !== null && remaining > 0 && remaining <= r.finalMs) return 3;
  if (within(s.sinceLeadChangeMs, r.leadChangeMs)) return 3;
  if (s.gap !== null && s.gap <= r.closeGap) return 3;
  if (within(s.sinceActivityMs, r.activityMs) || within(s.sinceStartMs, r.openingMs)) return 2;
  if (remaining !== null && remaining > 0 && remaining <= r.lateMs) return 2;
  return 1;
}

export interface Settled {
  level: Intensity;
  since: number;
}

/** Rises at once; falls one level at a time, each after the current level has held for `holdMs`. */
export function settleIntensity(prev: Settled | null, target: Intensity, now: number): Settled {
  if (!prev) return { level: target, since: now };
  if (target > prev.level) return { level: target, since: now };
  if (target < prev.level && now - prev.since >= INTENSITY_RULES.holdMs) {
    return { level: (prev.level - 1) as Intensity, since: now };
  }
  return prev;
}
