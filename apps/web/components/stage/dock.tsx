'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Play, UserPlus } from 'lucide-react';
import { toastLabel, type ToastState } from '@/lib/stage-glue';

export interface DockLine {
  key: string;
  who: string;
  text: string;
  points: string | null;
}

export function Dock({
  progress,
  progressKey,
  line,
  presence = null,
}: {
  progress: number;
  /// Changes when the dwell restarts, so the bar remounts at 0 instead of sliding back.
  progressKey: string;
  line: DockLine | null;
  /// An active join / start announcement; replaces the activity line while it lasts.
  presence?: ToastState | null;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <footer className="shrink-0 border-t border-line">
      <div className="h-0.5 w-full bg-line">
        <div
          key={progressKey}
          className="h-full bg-[var(--stage-signal)] transition-[width] duration-1000 ease-linear motion-reduce:transition-none"
          style={{ width: `${progress * 100}%` }}
        />
      </div>

      <div className="flex min-h-16 items-center gap-4 px-4 py-2.5 sm:min-h-12 xl:min-h-16 xl:px-10 xl:py-4">
        <div
          role="status"
          aria-live="polite"
          aria-atomic="true"
          className="min-w-0 flex-1 font-sans text-sm font-medium xl:text-lg"
        >
          <AnimatePresence mode="wait" initial={false}>
            {presence ? (
              <motion.div
                key={`presence-${presence.shownAt}`}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.2 }}
                className="stage-chamfer relative flex w-fit max-w-full items-center gap-3 bg-surface-3 py-2 pl-6 pr-6 font-display text-lg font-bold uppercase leading-6 tracking-wide text-ink sm:text-xl sm:leading-7 lg:text-2xl lg:leading-8 xl:gap-4 xl:py-3 xl:text-3xl xl:leading-9"
              >
                <span aria-hidden className="absolute inset-y-0 left-0 w-2 bg-[var(--stage-signal)]" />
                {presence.kind === 'join' ? (
                  <UserPlus aria-hidden className="size-6 shrink-0 text-[var(--stage-signal-ink)] xl:size-8" strokeWidth={2} />
                ) : (
                  <Play aria-hidden className="size-6 shrink-0 text-[var(--stage-signal-ink)] xl:size-8" strokeWidth={2} />
                )}
                <span className="min-w-0 sm:truncate">{toastLabel(presence)}</span>
              </motion.div>
            ) : (
              <motion.p
                key={line?.key ?? 'empty'}
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: reduceMotion ? 0 : 0.2 }}
                className="flex items-baseline gap-3"
              >
                {line ? (
                  <>
                    <span className="min-w-0 truncate text-ink-dim">
                      {line.who && <span className="text-ink">{line.who} </span>}
                      {line.text}
                    </span>
                    {line.points && (
                      <span className="shrink-0 font-display font-extrabold tabular-nums text-live">{line.points}</span>
                    )}
                  </>
                ) : (
                  <span className="text-ink-faint">Waiting for the first solve</span>
                )}
              </motion.p>
            )}
          </AnimatePresence>
        </div>
      </div>
    </footer>
  );
}
