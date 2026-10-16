'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useCountdown, useRoundAttempt } from '@/lib/hooks';

/// How far before the deadline the page submits on the participant's behalf.
///
/// Before, not at: a submission fired exactly on the buzzer has to survive its
/// own network latency, and the server's grace window exists to catch the
/// request in flight rather than to extend anyone's time.
export const AUTO_SUBMIT_AT_MS = 3_000;

/// This participant's clock — theirs, not the round's.
///
/// The round says how long everyone GETS; the attempt says when this person's
/// time started and when it runs out. Two people entering ten minutes apart
/// each get the full allowance, which is the whole point.
///
/// Corrected for the device's own clock: a laptop running five minutes fast
/// would otherwise show five minutes less than its owner actually has.
export function useRoundClock(roundId: string) {
  const { data } = useRoundAttempt(roundId);

  // Measured once and held. Re-measuring on every poll would let a slow
  // response masquerade as clock drift.
  const [offsetMs, setOffsetMs] = useState<number | null>(null);
  useEffect(() => {
    if (!data?.serverNow || offsetMs !== null) return;
    setOffsetMs(new Date(data.serverNow).getTime() - Date.now());
  }, [data?.serverNow, offsetMs]);

  const expiresAt = data?.attempt?.expiresAt ?? null;

  const localExpiresAt = useMemo(() => {
    if (!expiresAt) return null;
    return new Date(new Date(expiresAt).getTime() - (offsetMs ?? 0)).toISOString();
  }, [expiresAt, offsetMs]);

  const { remainingMs, label } = useCountdown(localExpiresAt);

  const isTimed = Boolean(data?.durationSeconds);

  return {
    /// Null unless this participant has a clock running.
    remainingMs,
    label,
    isTimed,
    /// Their clock is running.
    started: Boolean(data?.attempt),
    /// A timed round they have not entered yet — the Start gate shows.
    needsStart: isTimed && !data?.attempt,
    /// What they would get, in seconds, if they started now.
    durationSeconds: data?.durationSeconds ?? null,
    /// Already capped by the round's own close time, so a late starter is told
    /// the truth rather than a full allowance they will not get.
    wouldExpireAt: data?.wouldExpireAt ?? null,
    expired: Boolean(expiresAt) && remainingMs === 0,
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
