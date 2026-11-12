'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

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
}: {
  progress: number;
  /// Changes when the dwell restarts, so the bar remounts at 0 instead of sliding back.
  progressKey: string;
  line: DockLine | null;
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

      <div className="flex items-center gap-4 px-4 py-2.5 xl:px-10 xl:py-4">
        <div className="min-w-0 flex-1 font-sans text-sm font-medium xl:text-lg">
          <AnimatePresence mode="wait" initial={false}>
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
          </AnimatePresence>
        </div>
      </div>
    </footer>
  );
}
