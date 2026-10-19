'use client';

import { McqStreak } from '@/components/mcq-streak';
import type { StreakEvent } from '@/lib/use-mcq-session';
import { cn } from '@/lib/cn';

/// Under five minutes the clock stops being information and becomes pressure,
/// which is the point — matching the treatment on the competition dashboard.
const URGENT_MS = 5 * 60_000;

/// Where you are, how long you have, and how it is going — pinned.
///
/// The clock used to sit in the page header and scroll out of sight as soon as
/// a participant started reading. On a round that auto-submits when the timer
/// runs out, the one number nobody should have to go looking for is the one
/// that was hardest to see.
///
/// `top-12` clears the Shell's sticky phone header; on desktop there is no top
/// bar, so it rides just under the page edge instead.
export function McqHud({
  position,
  total,
  answered,
  challengeIds,
  answeredIds,
  verdicts,
  onJump,
  remainingMs,
  label,
  immediate,
  earned,
  streak,
  event,
  finished,
}: {
  position: number;
  total: number;
  answered: number;
  challengeIds: string[];
  answeredIds: string[];
  /// Per-question outcome, where the round reveals it. Empty under the other
  /// reveal modes, which is why "answered" and "correct" stay separate states
  /// rather than one scale.
  verdicts: Record<string, boolean>;
  onJump: (index: number) => void;
  remainingMs: number | null;
  label: string;
  /// Points and streaks exist only where the round reveals each answer.
  immediate: boolean;
  earned: number;
  streak: number;
  event: StreakEvent | null;
  /// Every question answered. The clock stops here rather than running on to
  /// zero against somebody who has already finished.
  finished: boolean;
}) {
  const ticking = !finished && remainingMs !== null && remainingMs > 0;
  const urgent = ticking && remainingMs < URGENT_MS;
  const done = new Set(answeredIds);

  return (
    <div className="sticky top-12 z-30 mb-6 lg:top-3">
      <div className="panel hairline px-4 py-3 backdrop-blur-xl">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="font-mono text-[11.5px] uppercase tracking-[0.16em] text-ink-dim">
            Question <span className="tabular font-semibold text-ink">{position}</span> of {total}
          </span>

          <span className="text-[13px] text-ink-dim">
            <span className="tabular">{answered}</span> answered
          </span>

          {immediate && (
            <span className="text-[13px] text-ink-dim">
              <span className="tabular font-medium text-ink">{earned}</span> pts
            </span>
          )}

          {finished ? (
            <span className="ml-auto inline-flex items-center gap-1.5 rounded-full border border-success/35 bg-success/10 px-3 py-1 font-mono text-[11px] uppercase tracking-[0.12em] text-success">
              Time stopped
            </span>
          ) : (
            ticking && (
              <span
                className={cn(
                  'ml-auto inline-flex items-baseline gap-1.5 rounded-full border px-2.5 py-1 font-mono tabular-nums',
                  urgent
                    ? 'border-danger/40 bg-danger/10 text-danger'
                    : 'border-live/30 bg-live/10 text-live',
                )}
              >
                {/* aria-hidden: a clock that re-announces every second makes the
                    page unusable with a screen reader. The round rules state the
                    limit, and expiry announces itself. */}
                <span aria-hidden className="text-[13.5px] font-semibold">
                  {label}
                </span>
                <span className="text-[9.5px] uppercase tracking-[0.1em] opacity-70">left</span>
              </span>
            )
          )}
        </div>

        {/* One mark per question, so the shape of the round is a glance rather
            than a count — and each is the way to that question. A percentage bar
            said how far along you were and nothing about where. */}
        <nav aria-label="Questions" className="mt-3 flex gap-1.5">
          {challengeIds.map((id, index) => {
            const isCurrent = index === position - 1;
            const verdict = verdicts[id];
            const isAnswered = done.has(id);

            return (
              <button
                key={id}
                type="button"
                onClick={() => onJump(index)}
                aria-current={isCurrent ? 'true' : undefined}
                aria-label={`Question ${index + 1}${
                  verdict === undefined
                    ? isAnswered
                      ? ', answered'
                      : ''
                    : verdict
                      ? ', correct'
                      : ', incorrect'
                }`}
                className={cn(
                  'h-1.5 min-w-0 flex-1 rounded-full transition-colors',
                  isCurrent
                    ? 'bg-live shadow-[0_0_0_3px_color-mix(in_srgb,var(--color-live)_22%,transparent)]'
                    : verdict === true
                      ? 'bg-success/80 hover:bg-success'
                      : verdict === false
                        ? 'bg-danger/80 hover:bg-danger'
                        : isAnswered
                          ? 'bg-brand/70 hover:bg-brand'
                          : 'bg-surface-3 hover:bg-surface-4',
                )}
              />
            );
          })}
        </nav>

        {immediate && <McqStreak streak={streak} event={event} className="mt-2.5" />}
      </div>
    </div>
  );
}
