'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import {
  GUARD_START,
  newEventId,
  nextAwayEvent,
  resumeEvent,
  simulatedStatus,
  type AwaySignal,
  type IntegrityEventInput,
  type IntegrityStatus,
} from '@/lib/integrity-rules';

export interface IntegrityWarningState {
  status: IntegrityStatus;
  awayMs: number;
}

/// Reports the participant leaving the round and holds the warning to show when
/// they are back. Turned on only for a live round that checks for it.
///
/// With `simulate` it detects and warns exactly the same way but sends nothing
/// and counts in the page, so an organizer can feel the rule without being
/// recorded. A reload starts the count again.
///
/// The server decides what an event costs; this only reports it. If a report
/// fails it stays queued and goes with the next one.
export function useIntegrityGuard({
  roundId,
  enabled,
  simulate,
}: {
  roundId: string;
  enabled: boolean;
  simulate?: { free: number; percent: number };
}) {
  const [warning, setWarning] = useState<IntegrityWarningState | null>(null);
  const state = useRef(GUARD_START);
  const queue = useRef<IntegrityEventInput[]>([]);
  const sending = useRef(false);
  const simulatedCount = useRef(0);
  const simulation = useRef(simulate);
  simulation.current = simulate;

  // The count belongs to the round, not to whether the guard is switched on. The
  // preview turns it off between parts, and the first absence should stay free.
  useEffect(() => {
    simulatedCount.current = 0;
  }, [roundId]);

  const flush = useCallback(async () => {
    if (sending.current || queue.current.length === 0) return;
    if (simulation.current) {
      const { free, percent } = simulation.current;
      const batch = queue.current;
      queue.current = [];
      simulatedCount.current += batch.length;
      setWarning({
        status: simulatedStatus(simulatedCount.current, free, percent),
        awayMs: batch[batch.length - 1].awayMs,
      });
      return;
    }
    sending.current = true;
    const batch = queue.current.slice(0, 20);
    try {
      const status = await api<IntegrityStatus>(`/rounds/${roundId}/integrity-events`, {
        method: 'POST',
        body: { events: batch },
      });
      queue.current = queue.current.slice(batch.length);
      // Not counted (their part had ended): nothing to warn about.
      if (status.recorded !== false) {
        setWarning({ status, awayMs: batch[batch.length - 1].awayMs });
      }
    } catch {
      // Kept for the next event.
    } finally {
      sending.current = false;
    }
  }, [roundId]);

  useEffect(() => {
    if (!enabled) return;
    state.current = GUARD_START;
    const key = `integrity-hidden:${roundId}`;

    // The hidden time is kept across page loads, so leaving by going to another
    // address, reloading or closing the tab is still reported when they return.
    const remember = (value: number | null) => {
      try {
        if (value === null) sessionStorage.removeItem(key);
        else sessionStorage.setItem(key, String(value));
      } catch {
        // Storage can be unavailable; the in-page path still works.
      }
    };

    try {
      const stored = sessionStorage.getItem(key);
      const resumed = resumeEvent(stored === null ? null : Number(stored), Date.now(), newEventId());
      if (stored !== null) remember(null);
      if (resumed) {
        queue.current.push(resumed);
        void flush();
      }
    } catch {
      // See above.
    }

    const signal = (kind: AwaySignal['kind']) => {
      const at = Date.now();
      const next = nextAwayEvent(state.current, { kind, at, id: newEventId() });
      state.current = next.state;
      if (kind === 'hidden') remember(at);
      if (kind === 'visible') remember(null);
      if (next.event) {
        queue.current.push(next.event);
        void flush();
      }
    };

    const onVisibility = () => signal(document.visibilityState === 'hidden' ? 'hidden' : 'visible');
    const onBlur = () => signal('blur');
    const onFocus = () => signal('focus');

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('blur', onBlur);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('blur', onBlur);
      window.removeEventListener('focus', onFocus);
    };
  }, [enabled, flush, roundId]);

  return { warning, acknowledge: () => setWarning(null) };
}
