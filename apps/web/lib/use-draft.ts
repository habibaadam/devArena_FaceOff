'use client';

import { useCallback, useEffect, useRef } from 'react';

const PREFIX = 'faceoff:draft';
const SAVE_DEBOUNCE_MS = 700;

/// Keyed by user as well as challenge: shared machines at a venue are normal,
/// and without the user id the next person inherits the previous one's code.
export function draftKey(userId: string, challengeId: string, language: string): string {
  return `${PREFIX}:${userId}:${challengeId}:${language}`;
}

function read(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    // Private mode, blocked storage, or quota. Never break the editor for it.
    return null;
  }
}

function write(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    /* see read() */
  }
}

/// Which key a draft should be stored under, or `null` for "store nothing".
///
/// Pulled out of the hook so the decision is testable: the hook itself cannot
/// be unit tested here (jest runs in `node` with no DOM by design), and this is
/// the only part with a rule worth pinning. A null key makes every operation in
/// the hook inert — no read, no write, no clear.
export function resolveDraftKey(opts: {
  userId: string | undefined;
  challengeId: string | undefined;
  language: string;
  persist: boolean;
}): string | null {
  const { userId, challengeId, language, persist } = opts;
  if (!persist) return null;
  if (!userId || !challengeId) return null;
  return draftKey(userId, challengeId, language);
}

export function clearDraft(userId: string, challengeId: string, language: string): void {
  try {
    window.localStorage.removeItem(draftKey(userId, challengeId, language));
  } catch {
    /* see read() */
  }
}

/// Keeps editor contents in browser storage so a lost session, crashed tab or
/// flat battery cannot cost a participant their typed code.
///
/// `restore()` seeds the editor; `clear()` runs after an accepted submission so
/// a stale draft cannot reappear over a later one.
export function useDraft(opts: {
  userId: string | undefined;
  challengeId: string | undefined;
  language: string;
  value: string;
  /// Without this the first render writes an empty string over a stored draft.
  ready: boolean;
  /// False makes every operation inert: no read, no write, no clear.
  ///
  /// For the organizer round preview. Keys include the user id but not the
  /// round, so an organizer previewing a challenge they have also drafted code
  /// for as a participant would otherwise overwrite their own work — and would
  /// never find out, because the preview looks the same either way.
  ///
  /// Passing `userId: undefined` has the same effect, since the key is then
  /// null. This exists so the intent is written down: a later change that
  /// innocently supplied the organizer's id would silently restore the bug.
  persist?: boolean;
}): { restore: () => string | null; clear: () => void } {
  const { userId, challengeId, language, value, ready, persist = true } = opts;
  const key = resolveDraftKey({ userId, challengeId, language, persist });

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (!key || !ready) return;

    // CodeMirror fires per keystroke and localStorage writes block the thread.
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => write(key, value), SAVE_DEBOUNCE_MS);

    return () => {
      if (timer.current) clearTimeout(timer.current);
    };
  }, [key, value, ready]);

  // Flush the pending debounce on the way out. `pagehide`, not `beforeunload`:
  // it also fires on mobile tab switches and bfcache navigations.
  useEffect(() => {
    if (!key || !ready) return;

    const flush = () => write(key, value);
    window.addEventListener('pagehide', flush);
    return () => window.removeEventListener('pagehide', flush);
  }, [key, value, ready]);

  const restore = useCallback(() => (key ? read(key) : null), [key]);
  const clear = useCallback(() => {
    if (!key) return;
    try {
      window.localStorage.removeItem(key);
    } catch {
      /* see read() */
    }
  }, [key]);

  return { restore, clear };
}
