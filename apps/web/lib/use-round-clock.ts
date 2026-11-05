'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCountdown, useRoundAttempt } from '@/lib/hooks';
import type { ChallengeType } from '@/lib/types';

/// How far before the deadline the page submits on the participant's behalf.
///
/// Before, not at: a submission fired exactly on the buzzer has to survive its
/// own network latency, and the server's grace window exists to catch the
/// request in flight rather than to extend anyone's time.
export const AUTO_SUBMIT_AT_MS = 3_000;

/// This participant's clock for one PART of a round — theirs, not the round's.
///
/// The round says how long each part GETS; the attempt says when this person's
/// time for that part started and when it runs out. Two people entering ten
/// minutes apart each get the full allowance, which is the whole point.
///
/// Per part, because a round holds challenges of several kinds and each kind is
/// timed on its own. One clock for the whole round meant 15 questions and a bug
/// hunt shared 30 minutes between them.
///
/// Corrected for the device's own clock: a laptop running five minutes fast
/// would otherwise show five minutes less than its owner actually has.
export function useRoundClock(roundId: string, segment: ChallengeType) {
  const { data } = useRoundAttempt(roundId);

  // Measured once and held. Re-measuring on every poll would let a slow
  // response masquerade as clock drift.
  const [offsetMs, setOffsetMs] = useState<number | null>(null);
  useEffect(() => {
    if (!data?.serverNow || offsetMs !== null) return;
    setOffsetMs(new Date(data.serverNow).getTime() - Date.now());
  }, [data?.serverNow, offsetMs]);

  const part = data?.segments.find((s) => s.segment === segment) ?? null;
  const expiresAt = part?.attempt?.expiresAt ?? null;

  const localExpiresAt = useMemo(() => {
    if (!expiresAt) return null;
    return new Date(new Date(expiresAt).getTime() - (offsetMs ?? 0)).toISOString();
  }, [expiresAt, offsetMs]);

  const { remainingMs, label } = useCountdown(localExpiresAt);

  const isTimed = Boolean(part?.durationSeconds);

  return {
    /// Null unless this participant has a clock running for this part.
    remainingMs,
    label,
    isTimed,
    /// Their clock for this part is running.
    started: Boolean(part?.attempt),
    /// A timed part they have not entered yet — the Start panel shows.
    needsStart: isTimed && !part?.attempt,
    /// What they would get for this part, in seconds, if they started now.
    durationSeconds: part?.durationSeconds ?? null,
    wouldExpireAt: part?.wouldExpireAt ?? null,
    expired: Boolean(expiresAt) && remainingMs === 0,
    /// Finished for them: the clock ran out, or they were marked done.
    closed: part?.closed ?? false,
    /// Whether this round holds a part of this kind at all.
    exists: part !== null,
    /// Another part's clock is running, so this one cannot be started yet.
    /// Only one part of a round is timed at a time, because nobody can work on
    /// two at once and a second clock would spend time they are not using.
    blockedBy:
      data?.runningSegment && data.runningSegment !== segment ? data.runningSegment : null,
  };
}

/// Sends whatever the participant has when their time runs out.
///
/// Fires once. A deadline is crossed exactly once, but the countdown ticks
/// every second and React renders more often than that, so without the latch
/// this would submit repeatedly through the last few seconds.
///
/// Also re-checks when the tab is brought back to the foreground. Browsers
/// throttle timers in background tabs — Chrome drops them to roughly once a
/// minute — so a participant who switches away can come back to find the
/// countdown stale and the deadline already passed. Without this that work is
/// silently lost, which matters more here because tab-switching is a normal
/// thing to do mid-round.
export function useAutoSubmit({
  remainingMs,
  enabled,
  onFire,
}: {
  remainingMs: number | null;
  enabled: boolean;
  onFire: () => void;
}) {
  const fired = useRef(false);

  // Held in a ref so the visibility listener below is attached once rather
  // than torn down and rebuilt on every tick of the clock.
  const latest = useRef({ remainingMs, enabled, onFire });
  latest.current = { remainingMs, enabled, onFire };

  const maybeFire = useCallback(() => {
    const { remainingMs: left, enabled: on, onFire: fire } = latest.current;
    if (!on || left === null || fired.current || left > AUTO_SUBMIT_AT_MS) return;
    fired.current = true;
    fire();
  }, []);

  useEffect(maybeFire, [remainingMs, enabled, maybeFire]);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === 'visible') maybeFire();
    };
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [maybeFire]);

  return fired.current;
}
