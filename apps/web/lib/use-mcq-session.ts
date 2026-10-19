'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCurrentUser } from '@/lib/hooks';
import type { McqSubmitResponse } from '@/lib/types';

export type McqFeedback = Extract<McqSubmitResponse, { revealed: true }>;

/// What a run of correct answers is called as it grows.
///
/// Only exact thresholds announce themselves, so answer eleven in a row and the
/// celebration does not fire on every one past ten.
export const STREAK_TIERS = [
  { at: 3, name: 'On a roll' },
  { at: 5, name: 'Sharp' },
  { at: 7, name: 'Locked in' },
  { at: 10, name: 'Untouchable' },
] as const;

export type StreakTier = (typeof STREAK_TIERS)[number];

/// The lowest streak worth remarking on, in either direction — breaking a run
/// of two is not a moment.
const FIRST_TIER = STREAK_TIERS[0].at;

const EVENT_MS = 2600;

export function tierFor(streak: number): StreakTier | null {
  let reached: StreakTier | null = null;
  for (const tier of STREAK_TIERS) if (streak >= tier.at) reached = tier;
  return reached;
}

export type StreakEvent =
  | { kind: 'unlock'; tier: StreakTier }
  | { kind: 'broke'; at: number };

interface Session {
  streak: number;
  best: number;
  feedback: Record<string, McqFeedback>;
}

const EMPTY: Session = { streak: 0, best: 0, feedback: {} };

/// One sitting at an MCQ round: the current run of correct answers, and the
/// verdicts already shown for individual questions.
///
/// Both have to live here rather than in the question component, because the
/// pager unmounts a question as soon as you leave it — and paging back to
/// something you answered should still show what you got.
///
/// **Why the client keeps score.** `GET /submissions/mcq/.../progress` carries
/// no correctness, deliberately: it is readable during a round under every
/// reveal mode. So the only place a verdict ever appears is the response to the
/// answer itself, which means a streak can only be assembled from answers given
/// in this sitting. Held in `sessionStorage` so a reload does not wipe it, and
/// gone when the tab closes. It is a display, never a score: nothing here is
/// sent back, and the server would not trust it if it were.
export function useMcqSession(roundId: string, enabled: boolean) {
  const { data: me } = useCurrentUser();
  const [session, setSession] = useState<Session>(EMPTY);
  const [event, setEvent] = useState<StreakEvent | null>(null);

  // Keyed by user as well as round. Keyed by round alone, signing out and
  // back in as somebody else in the same tab handed the new account the
  // previous one's verdicts: their rail came up green and red for questions
  // they had never answered, which on a reveal round is the answer key.
  const userId = me?.id ?? null;
  const key = userId ? `faceoff:mcq-session:${userId}:${roundId}` : null;

  // Re-read whenever the key changes, which includes the account changing, and
  // reset first so nothing from the previous key survives the gap.
  const hydratedKey = useRef<string | null>(null);
  useEffect(() => {
    if (!enabled || !key || hydratedKey.current === key) return;
    hydratedKey.current = key;

    setSession(EMPTY);
    setEvent(null);

    try {
      const raw = sessionStorage.getItem(key);
      if (raw) setSession({ ...EMPTY, ...(JSON.parse(raw) as Session) });
    } catch {
      // Private windows and blocked site data both land here. The streak simply
      // starts from zero, which is the correct behaviour for a fresh sitting.
    }
  }, [key, enabled]);

  useEffect(() => {
    if (!event) return;
    const timer = setTimeout(() => setEvent(null), EVENT_MS);
    return () => clearTimeout(timer);
  }, [event]);

  const record = useCallback(
    (challengeId: string, result: McqSubmitResponse) => {
      // No key means the current user is not known yet. Recording against a
      // guessed key is what caused the leak in the first place.
      if (!enabled || !key || !result.revealed) return;

      const streak = result.isCorrect ? session.streak + 1 : 0;
      const next: Session = {
        streak,
        best: Math.max(session.best, streak),
        feedback: { ...session.feedback, [challengeId]: result },
      };

      setSession(next);

      try {
        sessionStorage.setItem(key, JSON.stringify(next));
      } catch {
        // Not worth telling anyone about: the streak still works for this page,
        // it just will not survive a reload.
      }

      if (result.isCorrect) {
        const tier = STREAK_TIERS.find((t) => t.at === streak);
        if (tier) setEvent({ kind: 'unlock', tier });
      } else if (session.streak >= FIRST_TIER) {
        setEvent({ kind: 'broke', at: session.streak });
      }
    },
    [enabled, key, session],
  );

  const verdicts = useMemo(() => {
    const map: Record<string, boolean> = {};
    for (const [challengeId, result] of Object.entries(session.feedback)) {
      map[challengeId] = result.isCorrect;
    }
    return map;
  }, [session.feedback]);

  // Only the points this sitting actually saw awarded. Under any reveal mode but
  // IMMEDIATE this stays zero, because the server never said.
  const earned = useMemo(
    () => Object.values(session.feedback).reduce((sum, r) => sum + r.pointsAwarded, 0),
    [session.feedback],
  );

  return {
    streak: session.streak,
    best: session.best,
    event,
    verdicts,
    earned,
    feedbackFor: (challengeId: string) => session.feedback[challengeId] ?? null,
    record,
  };
}
