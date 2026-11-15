'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '@/lib/api';
import {
  GUARD_START,
  nextAwayEvent,
  type AwaySignal,
  type IntegrityEventInput,
  type IntegrityStatus,
} from '@/lib/integrity-rules';

export interface IntegrityWarningState {
  status: IntegrityStatus;
  awayMs: number;
}

const newId = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;

/// Reports the participant leaving the round and holds the warning to show when
/// they are back. Turned on only for a live round that checks for it, and never
/// in the organizer preview, so previewing records nothing.
///
/// The server decides what an event costs; this only reports it. If a report
/// fails it stays queued and goes with the next one.
export function useIntegrityGuard({
  roundId,
  enabled,
}: {
  roundId: string;
  enabled: boolean;
}) {
  const [warning, setWarning] = useState<IntegrityWarningState | null>(null);
  const state = useRef(GUARD_START);
  const queue = useRef<IntegrityEventInput[]>([]);
  const sending = useRef(false);

  const flush = useCallback(async () => {
    if (sending.current || queue.current.length === 0) return;
    sending.current = true;
    const batch = queue.current.slice(0, 20);
    try {
      const status = await api<IntegrityStatus>(`/rounds/${roundId}/integrity-events`, {
        method: 'POST',
        body: { events: batch },
      });
      queue.current = queue.current.slice(batch.length);
      setWarning({ status, awayMs: batch[batch.length - 1].awayMs });
    } catch {
      // Kept for the next event.
    } finally {
      sending.current = false;
    }
  }, [roundId]);

  useEffect(() => {
    if (!enabled) return;

    const signal = (kind: AwaySignal['kind']) => {
      const next = nextAwayEvent(state.current, { kind, at: Date.now(), id: newId() });
      state.current = next.state;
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
  }, [enabled, flush]);

  return { warning, acknowledge: () => setWarning(null) };
}
