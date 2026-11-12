import { detectMoments, type Moment } from './stage-model';
import type { StageEvent, StageItem, TeamRow } from './public-api';

const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 30000;
const KINDS = ['solve', 'answer', 'join', 'start'];

export function nextReconnectMs(attempt: number): number {
  const n = Number.isFinite(attempt) ? Math.max(0, Math.floor(attempt)) : 0;
  // Past 2^5 the cap applies anyway; avoids Infinity for absurd inputs.
  return Math.min(RECONNECT_MAX_MS, RECONNECT_BASE_MS * 2 ** Math.min(n, 10));
}

export function streamUrl(slug: string, base: string): string {
  return `${base}/api/public/competitions/${encodeURIComponent(slug)}/stream`;
}

export function parseStreamMessage(data: string): StageEvent | null {
  let raw: unknown;
  try {
    raw = JSON.parse(data);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const msg = raw as { type?: unknown; item?: unknown };

  if (msg.type === 'ping') return { type: 'ping' };
  if (msg.type !== 'activity') return null;

  const item = msg.item as Partial<StageItem> | null | undefined;
  if (
    typeof item !== 'object' ||
    item === null ||
    typeof item.id !== 'string' ||
    typeof item.at !== 'string' ||
    typeof item.who !== 'string' ||
    typeof item.kind !== 'string' ||
    !KINDS.includes(item.kind)
  ) {
    return null;
  }
  return { type: 'activity', item: item as StageItem };
}

/// Empty `prev` is the first load: there is nothing to compare against, so no
/// moments, rather than announcing every team as having just arrived.
export function nextMoments(
  prev: TeamRow[],
  next: TeamRow[],
  ev: StageItem | null,
  seq: number,
): { seq: number; list: Moment[] } {
  const list = prev.length === 0 ? [] : detectMoments(prev, next, ev);
  return { seq: list.length > 0 ? seq + 1 : seq, list };
}
