'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Flame } from 'lucide-react';
import { STREAK_TIERS, tierFor, type StreakEvent } from '@/lib/use-mcq-session';
import { cn } from '@/lib/cn';

/// The current run of correct answers, and a moment when it crosses a threshold.
///
/// Only rendered for rounds that reveal correctness immediately — under the
/// other reveal modes the client is not told whether an answer was right, and
/// inferring it from a streak badge would hand over the answer key.
export function McqStreak({
  streak,
  event,
  className,
}: {
  streak: number;
  event: StreakEvent | null;
  className?: string;
}) {
  const reduceMotion = useReducedMotion();
  const tier = tierFor(streak);
  const unlocking = event?.kind === 'unlock';

  // Nothing to say before the first correct answer, and nothing to say about a
  // broken run that never got going.
  if (streak === 0 && !event) return null;

  return (
    <div className={cn('flex min-h-9 flex-wrap items-center gap-2.5', className)}>
      {streak > 0 && (
        <motion.span
          // The pill itself pulses once on a threshold rather than animating on
          // every answer; a badge that jumps each time stops meaning anything.
          animate={reduceMotion || !unlocking ? { scale: 1 } : { scale: [1, 1.14, 1] }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className={cn(
            'relative inline-flex items-center gap-2 rounded-full border px-3 py-1.5 font-mono text-[12px] uppercase tracking-[0.12em]',
            tier
              ? 'border-live/45 bg-live/[0.09] text-ink'
              : 'border-line bg-surface-1 text-ink-dim',
          )}
        >
          {/* Crossing a threshold is the one moment in the round that is worth
              marking, so it gets a single orchestrated beat rather than a
              louder version of the per-answer feedback: a ring leaving the
              badge, and a light passing across it. */}
          {unlocking && !reduceMotion && (
            <>
              <motion.span
                aria-hidden
                className="pointer-events-none absolute inset-0 rounded-full border border-live"
                initial={{ scale: 1, opacity: 0.7 }}
                animate={{ scale: 1.95, opacity: 0 }}
                transition={{ duration: 0.85, ease: 'easeOut' }}
              />
              <span
                aria-hidden
                className="pointer-events-none absolute inset-0 overflow-hidden rounded-full"
              >
                <motion.span
                  className="absolute inset-y-0 w-1/3 bg-gradient-to-r from-transparent via-live/40 to-transparent"
                  initial={{ x: '-160%' }}
                  animate={{ x: '360%' }}
                  transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
                />
              </span>
            </>
          )}

          <motion.span
            aria-hidden
            animate={
              reduceMotion || !unlocking ? { rotate: 0, scale: 1 } : { rotate: [0, -12, 9, 0], scale: [1, 1.3, 1] }
            }
            transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
            className={tier ? 'text-live' : 'text-ink-faint'}
          >
            <Flame size={13} strokeWidth={2} />
          </motion.span>

          <span className="tabular">{streak} in a row</span>
          {tier && <span className="text-live">· {tier.name}</span>}
        </motion.span>
      )}

      {/* The announcement, in its own live region so the verdict is spoken
          rather than only coloured. */}
      <AnimatePresence mode="wait">
        {event && (
          <motion.span
            key={event.kind === 'unlock' ? `unlock-${event.tier.at}` : `broke-${event.at}`}
            initial={reduceMotion ? { opacity: 1 } : { opacity: 0, y: 6, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -4 }}
            transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
            role="status"
            className={cn(
              'text-[13px] font-medium',
              event.kind === 'unlock' ? 'text-live' : 'text-ink-faint',
            )}
          >
            {event.kind === 'unlock'
              ? `${event.tier.name} — ${event.tier.at} correct in a row`
              : `Streak broken at ${event.at}`}
          </motion.span>
        )}
      </AnimatePresence>
    </div>
  );
}

/// What the run came to, once the round is over.
export function McqStreakSummary({ best }: { best: number }) {
  if (best < STREAK_TIERS[0].at) return null;

  return (
    <p className="mt-2 inline-flex items-center gap-2 text-[13px] text-ink-dim">
      <Flame aria-hidden size={13} strokeWidth={2} className="text-live" />
      Best run: <strong className="font-medium text-ink">{best} in a row</strong>
      {tierFor(best) && <span className="text-ink-faint">· {tierFor(best)!.name}</span>}
    </p>
  );
}
