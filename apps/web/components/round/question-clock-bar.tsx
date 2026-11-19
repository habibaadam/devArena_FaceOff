'use client';

import { useEffect, useRef, useState } from 'react';
import { Volume2, VolumeX } from 'lucide-react';
import { cn } from '@/lib/cn';
import { playTick, shouldTick, tickSecond } from '@/lib/tick';
import type { QuestionClockView } from '@/lib/use-question-clock';

const MUTE_KEY = 'faceoff:tick-muted';

function readMuted(): boolean {
  try {
    return window.localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

/// The per-question clock. Draws nothing on a round with no per-question clock.
/// The seconds are not announced as they tick; only the move to late is, once.
/// The last 10 seconds tick and pulse, so the clock is felt as well as seen.
export function QuestionClockBar({
  clock,
  lateCapPercent,
}: {
  clock: QuestionClockView;
  lateCapPercent: number;
}) {
  const [muted, setMuted] = useState(false);
  useEffect(() => setMuted(readMuted()), []);

  const ticking = tickSecond(clock.remainingMs, clock.late);
  const lastTicked = useRef<number | null>(null);
  useEffect(() => {
    if (ticking === null) {
      lastTicked.current = null;
      return;
    }
    const play = shouldTick(lastTicked.current, ticking, muted);
    lastTicked.current = ticking;
    if (play) playTick(ticking <= 3);
  }, [ticking, muted]);

  if (clock.status === 'off' || clock.status === 'failed' || clock.seconds === null) return null;

  const total = clock.seconds * 1000;
  const remaining = clock.remainingMs ?? total;
  const fraction = total > 0 ? Math.min(1, Math.max(0, remaining / total)) : 0;
  const final = ticking !== null;
  const urgent = clock.late || final || fraction <= 0.25;
  const left = Math.ceil(remaining / 1000);

  const toggle = () => {
    const next = !muted;
    setMuted(next);
    try {
      window.localStorage.setItem(MUTE_KEY, next ? '1' : '0');
    } catch {
      // The choice just does not persist.
    }
  };

  return (
    <div className="mt-4" role="timer" aria-label="Time for this question">
      <div className="flex items-baseline justify-between gap-3 font-mono text-[12px]">
        <span aria-live="polite" className={cn(clock.late ? 'font-semibold text-warn' : 'text-ink-dim')}>
          {clock.late
            ? `Late: this answer earns at most ${lateCapPercent}% of the points`
            : clock.status === 'opening'
              ? 'Starting the clock'
              : 'Answer in time for full points'}
        </span>
        <span className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggle}
            aria-label={muted ? 'Turn the countdown ticks on' : 'Turn the countdown ticks off'}
            aria-pressed={muted}
            className="text-ink-faint hover:text-ink"
          >
            {muted ? <VolumeX className="size-3.5" /> : <Volume2 className="size-3.5" />}
          </button>
          <span
            aria-hidden
            className={cn(
              'tabular-nums',
              urgent ? 'text-warn' : 'text-ink-faint',
              final && 'text-base font-bold motion-safe:animate-pulse',
            )}
          >
            {clock.late ? '0s' : `${left}s`}
          </span>
        </span>
      </div>
      <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-surface-3">
        <div
          className={cn('h-full rounded-full', urgent ? 'bg-warn' : 'bg-brand')}
          style={{ width: `${fraction * 100}%` }}
        />
      </div>
    </div>
  );
}
