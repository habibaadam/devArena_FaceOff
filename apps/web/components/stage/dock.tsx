'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/cn';
import type { Scene } from '@/lib/director';

const SCENES: Scene[] = ['arena', 'standings', 'duels', 'spotlight'];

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
  scene,
}: {
  progress: number;
  /// Changes when the dwell restarts, so the bar remounts at 0 instead of sliding back.
  progressKey: string;
  line: DockLine | null;
  scene: Scene;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <footer className="shrink-0 border-t border-line">
      <div className="h-0.5 w-full bg-line">
        <div
          key={progressKey}
          className="h-full bg-live"
          style={{
            width: `${progress * 100}%`,
            transition: reduceMotion ? 'none' : 'width 1s linear',
          }}
        />
      </div>

      <div className="flex items-center gap-4 px-4 py-2.5 xl:px-10 xl:py-4">
        <div className="min-w-0 flex-1 text-sm xl:text-lg">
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
                    <span className="shrink-0 font-mono tabular-nums text-live">{line.points}</span>
                  )}
                </>
              ) : (
                <span className="text-ink-faint">Waiting for the first solve</span>
              )}
            </motion.p>
          </AnimatePresence>
        </div>

        <ol aria-label="Scenes" className="flex shrink-0 items-center gap-1.5">
          {SCENES.map((s) => (
            <li
              key={s}
              aria-current={s === scene ? 'step' : undefined}
              className={cn(
                'h-1.5 rounded-full transition-all motion-reduce:transition-none',
                s === scene ? 'w-5 bg-live' : 'w-1.5 bg-line-bright',
              )}
            >
              <span className="sr-only">{s}</span>
            </li>
          ))}
        </ol>
      </div>
    </footer>
  );
}
