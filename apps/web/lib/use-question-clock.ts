'use client';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import {
  clockPlan,
  openedOnThisDevice,
  questionClock,
  type QuestionClock,
} from '@/lib/question-clock';

interface OpenResponse {
  openedAt: string;
  serverNow: string;
}

/// The clock the server sent along with the question, and when this device got it.
export interface ServedClock {
  openedAt: string;
  serverNow: string;
  receivedAt: number;
}

export type QuestionClockStatus = 'off' | 'opening' | 'running' | 'failed';

export interface QuestionClockView extends QuestionClock {
  status: QuestionClockStatus;
  seconds: number | null;
}

const OPEN_ATTEMPTS = 3;
const OPEN_RETRY_MS = 1000;
const TICK_MS = 250;

/// The clock for one question on a timed round.
///
/// With `remote` it records the open on the server first, and the server's
/// timestamp (not this device's) is what the answer is later judged against;
/// the server time it returns lets the open be placed on this device's clock
/// whatever the two clocks say. Without `remote`, which is the organizer
/// preview, nothing is posted and the clock starts when the question mounts.
///
/// If every attempt to sync the open fails, the bar is hidden: the server's own
/// stamp, taken when it served the question, decides lateness either way.
export function useQuestionClock({
  roundId,
  challengeId,
  seconds,
  active,
  remote = true,
  served,
}: {
  roundId: string;
  challengeId: string;
  seconds: number | null;
  active: boolean;
  remote?: boolean;
  /// What came with the question: `undefined` while it is still loading, `null`
  /// when it arrived without a clock (the older server), else the clock itself.
  served?: ServedClock | null;
}): QuestionClockView {
  const [openedAtMs, setOpenedAtMs] = useState<number | null>(null);
  const [status, setStatus] = useState<QuestionClockStatus>('off');
  const [now, setNow] = useState(() => Date.now());

  const timed = seconds !== null && active;

  useEffect(() => {
    const plan = clockPlan({ timed, remote, served });
    if (plan === 'off') {
      setStatus('off');
      return;
    }
    if (plan === 'local') {
      setOpenedAtMs(Date.now());
      setStatus('running');
      return;
    }
    // The server stamps a question when it serves it and says so in the same
    // reply, so there is nothing to wait for or to race: use it.
    if (plan === 'wait') {
      setStatus('opening');
      return;
    }
    if (plan === 'served' && served) {
      setOpenedAtMs(openedOnThisDevice(served.openedAt, served.serverNow, served.receivedAt));
      setNow(Date.now());
      setStatus('running');
      return;
    }

    let cancelled = false;
    setStatus('opening');

    (async () => {
      for (let attempt = 1; attempt <= OPEN_ATTEMPTS; attempt++) {
        try {
          const res = await api<OpenResponse>('/submissions/mcq/open', {
            method: 'POST',
            body: { roundId, challengeId },
          });
          if (cancelled) return;
          const skew = Date.parse(res.serverNow) - Date.now();
          setOpenedAtMs(Date.parse(res.openedAt) - skew);
          setNow(Date.now());
          setStatus('running');
          return;
        } catch {
          if (cancelled) return;
          if (attempt < OPEN_ATTEMPTS) {
            await new Promise((r) => setTimeout(r, OPEN_RETRY_MS));
          }
        }
      }
      if (!cancelled) setStatus('failed');
    })();

    return () => {
      cancelled = true;
    };
  }, [timed, remote, roundId, challengeId, served]);

  useEffect(() => {
    if (status !== 'running') return;
    const id = setInterval(() => setNow(Date.now()), TICK_MS);
    return () => clearInterval(id);
  }, [status]);

  if (seconds === null || status === 'off') {
    return { remainingMs: null, late: false, status: 'off', seconds };
  }
  if (status === 'failed') {
    // The server stamps a question when it serves it, so a failed open only
    // means this bar has no start time. It must not claim the answer is late.
    return { remainingMs: null, late: false, status, seconds };
  }
  return { ...questionClock(openedAtMs, now, seconds), status, seconds };
}
