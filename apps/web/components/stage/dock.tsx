'use client';

import type { MouseEvent } from 'react';
import { Pin, PinOff, SkipForward } from 'lucide-react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { sceneAvailable, type Scene } from '@/lib/director';

const SCENES: Scene[] = ['arena', 'standings', 'duels', 'spotlight'];

const SCENE_NAME: Record<Scene, string> = {
  arena: 'Race track',
  standings: 'Standings',
  duels: 'Duels',
  spotlight: 'Spotlight',
};

const UNAVAILABLE_HINT: Partial<Record<Scene, string>> = {
  duels: 'No pairings set for this round',
  spotlight: 'No spotlight yet',
};

/// A mouse click leaves focus on the button, which would turn the next Space into a second click
/// of it instead of a pin toggle. Keyboard activation (detail 0) keeps its focus.
const releaseAfterPointer = (e: MouseEvent<HTMLButtonElement>) => {
  if (e.detail > 0) e.currentTarget.blur();
};

const FOCUS =
  'rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bright';
const ICON_BTN = cn(
  'grid size-7 place-items-center text-ink-dim hover:bg-surface-2 hover:text-ink xl:size-9',
  FOCUS,
);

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
  pinned,
  available,
  onPin,
  onNext,
  onGoTo,
}: {
  progress: number;
  /// Changes when the dwell restarts, so the bar remounts at 0 instead of sliding back.
  progressKey: string;
  line: DockLine | null;
  scene: Scene;
  pinned: boolean;
  available: { hasSpotlight: boolean; hasDuels: boolean };
  onPin: () => void;
  onNext: () => void;
  onGoTo: (scene: Scene) => void;
}) {
  const reduceMotion = useReducedMotion();

  return (
    <footer className="shrink-0 border-t border-line">
      <div className="h-0.5 w-full bg-line">
        <div
          key={progressKey}
          className="h-full bg-live transition-[width] duration-1000 ease-linear motion-reduce:transition-none"
          style={{ width: `${progress * 100}%` }}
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

        <div className="flex shrink-0 items-center gap-1 opacity-60 transition-opacity focus-within:opacity-100 hover:opacity-100 motion-reduce:transition-none">
          <ol aria-label="Scenes" className="flex items-center">
            {SCENES.map((s) => {
              const ok = sceneAvailable(s, available);
              return (
                <li key={s}>
                  <button
                    type="button"
                    disabled={!ok}
                    onClick={(e) => {
                      releaseAfterPointer(e);
                      onGoTo(s);
                    }}
                    aria-current={s === scene ? 'step' : undefined}
                    aria-label={SCENE_NAME[s]}
                    title={ok ? SCENE_NAME[s] : `${SCENE_NAME[s]}: ${UNAVAILABLE_HINT[s]}`}
                    className={cn(
                      'group grid min-h-6 min-w-6 place-items-center xl:min-h-8 xl:min-w-8',
                      FOCUS,
                      !ok && 'cursor-not-allowed opacity-40',
                    )}
                  >
                    <span
                      aria-hidden
                      className={cn(
                        'h-1.5 rounded-full transition-all motion-reduce:transition-none xl:h-2',
                        s === scene
                          ? 'w-5 bg-live xl:w-7'
                          : cn('w-1.5 bg-line-bright xl:w-2', ok && 'group-hover:bg-ink-dim'),
                      )}
                    />
                  </button>
                </li>
              );
            })}
          </ol>
          <button
            type="button"
            onClick={(e) => {
              releaseAfterPointer(e);
              onPin();
            }}
            aria-label="Pin scene"
            aria-pressed={pinned}
            title={pinned ? 'Unpin scene (Space)' : 'Pin scene (Space)'}
            className={cn(ICON_BTN, pinned && 'text-live')}
          >
            {pinned ? <PinOff className="size-4 xl:size-5" aria-hidden /> : <Pin className="size-4 xl:size-5" aria-hidden />}
          </button>
          <button
            type="button"
            onClick={(e) => {
              releaseAfterPointer(e);
              onNext();
            }}
            aria-label="Next scene"
            title="Next scene (Right arrow)"
            className={ICON_BTN}
          >
            <SkipForward className="size-4 xl:size-5" aria-hidden />
          </button>
        </div>
      </div>
    </footer>
  );
}
