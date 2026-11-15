'use client';

import { cn } from '@/lib/cn';
import type { QuestionClockView } from '@/lib/use-question-clock';

/// The per-question clock. Draws nothing on a round with no per-question clock.
/// The seconds are not announced as they tick; only the move to late is, once.
export function QuestionClockBar({
  clock,
  lateCapPercent,
}: {
  clock: QuestionClockView;
  lateCapPercent: number;
}) {
  if (clock.status === 'off' || clock.status === 'failed' || clock.seconds === null) return null;

  const total = clock.seconds * 1000;
  const remaining = clock.remainingMs ?? total;
  const fraction = total > 0 ? Math.min(1, Math.max(0, remaining / total)) : 0;
  const urgent = clock.late || fraction <= 0.25;
  const left = Math.ceil(remaining / 1000);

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
        <span aria-hidden className={cn('tabular-nums', urgent ? 'text-warn' : 'text-ink-faint')}>
          {clock.late ? '0s' : `${left}s`}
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
