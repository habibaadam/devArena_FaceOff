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

export const STREAM_REFETCH_MS = 750;
export const STREAM_REFETCH_GAP_MS = 4000;

/// Runs `fn` once, `ms` after the first `run()` of a window, and never sooner
/// than `minGapMs` after its previous call. Later calls in the window are
/// absorbed, so a burst of N stream items costs one request.
export function makeTrailingRunner(
  fn: () => void,
  ms: number,
  minGapMs = 0,
): { run(): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let lastFired = -Infinity;
  return {
    run() {
      if (timer !== undefined) return;
      const wait = Math.max(ms, lastFired + minGapMs - Date.now());
      timer = setTimeout(() => {
        timer = undefined;
        lastFired = Date.now();
        fn();
      }, wait);
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}

/// The server pings on connect and every 15s, so this much silence means the
/// stream is dead even if the browser never raised an error (a half-open
/// connection or a buffering proxy).
export const STREAM_STALE_MS = 45_000;

/// A restartable timeout: `kick()` re-arms it, `cancel()` disarms it.
export function makeWatchdog(fn: () => void, ms: number): { kick(): void; cancel(): void } {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return {
    kick() {
      clearTimeout(timer);
      timer = setTimeout(() => {
        timer = undefined;
        fn();
      }, ms);
    },
    cancel() {
      clearTimeout(timer);
      timer = undefined;
    },
  };
}

/// Whether the stage should give up and show the not-public screen. A transient
/// failure (a 429, a network blip) keeps the last good data on screen; only a
/// 404, or having nothing at all to show, does not. `publicApi` throws
/// `Error(String(status))`.
export function stageError(isError: boolean, hasData: boolean, message?: string): boolean {
  if (!isError) return false;
  return !hasData || message === '404';
}

/// Adds every incoming id to `seen` (in place). Returns the items not seen before, in input
/// order, except on the initial load, which only seeds `seen` so history never counts as new.
export function partitionFresh(seen: Set<string>, incoming: StageItem[], initial: boolean): StageItem[] {
  const fresh: StageItem[] = [];
  for (const item of incoming) {
    if (seen.has(item.id)) continue;
    seen.add(item.id);
    if (!initial) fresh.push(item);
  }
  return fresh;
}
