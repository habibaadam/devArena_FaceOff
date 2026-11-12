'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { Keyboard, Pin, SkipForward } from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { sceneAvailable, type Scene } from '@/lib/director';
import { fieldSegments, nextRound } from '@/lib/hud-model';
import type { LivePayload } from '@/lib/public-api';
import { releaseAfterPointer } from './pointer';
import { SoundControl, type SoundControlProps } from './sound-control';

const SCENES: Scene[] = ['arena', 'standings', 'duels', 'spotlight'];

const SCENE_NAME: Record<Scene, string> = {
  arena: 'Arena',
  standings: 'Standings',
  duels: 'Duels',
  spotlight: 'Spotlight',
};

const UNAVAILABLE_HINT: Partial<Record<Scene, string>> = {
  duels: 'No pairings set for this round',
  spotlight: 'No spotlight yet',
};

const FOCUS =
  'rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bright';

function Clock({ ms }: { ms: number }) {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return <>{h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`}</>;
}

/// Every competitor runs their own clock, so there is no shared countdown; the
/// longest remaining clock is the closest honest "time left".
function LongestLeft({ ms }: { ms: number | null }) {
  const [remaining, setRemaining] = useState(ms);

  // Ticks locally between polls so the number does not sit frozen.
  useEffect(() => setRemaining(ms), [ms]);

  const ticking = remaining !== null;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(
      () => setRemaining((r) => (r === null ? null : Math.max(0, r - 1000))),
      1000,
    );
    return () => clearInterval(t);
  }, [ticking]);

  if (remaining === null) return null;
  return (
    <span className="whitespace-nowrap font-display font-bold tabular-nums text-live">
      <Clock ms={remaining} /> <span className="font-sans font-medium text-ink-dim">left</span>
    </span>
  );
}

function Mark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className="size-6 xl:size-9">
      <path d="M2 4l9 8-9 8z" className="fill-brand" />
      <path d="M22 4l-9 8 9 8z" className="fill-ink" />
    </svg>
  );
}

function Connection({ connection }: { connection: 'live' | 'polling' }) {
  const reduceMotion = useReducedMotion();
  const live = connection === 'live';
  return (
    <span
      role="status"
      className={cn(
        'inline-flex shrink-0 items-center gap-2 font-sans text-xs font-bold uppercase tracking-[0.14em] xl:text-base',
        live ? 'text-live' : 'text-ink-dim',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-2 rounded-full xl:size-3',
          live ? 'bg-[var(--stage-live-mark)]' : 'border-2 border-current',
          live && !reduceMotion && 'animate-pulse',
        )}
      />
      {live ? 'Live' : 'Polling'}
    </span>
  );
}

const SWATCH = {
  working: 'bg-[var(--stage-signal)]',
  finished: 'bg-[var(--stage-bar-finished)]',
  notStarted: 'bg-[var(--stage-bar-idle)]',
} as const;

function FieldBar({ field }: { field: NonNullable<LivePayload['field']> }) {
  const seg = fieldSegments(field);
  const legend = (key: keyof typeof SWATCH, value: number, label: string) => (
    <span className="inline-flex items-baseline gap-1.5 whitespace-nowrap">
      <span aria-hidden className={cn('size-2 self-center rounded-sm xl:size-2.5', SWATCH[key])} />
      <span className="font-display text-sm font-bold tabular-nums text-ink xl:text-base">{value}</span>
      {label}
    </span>
  );

  return (
    <div className="grid gap-2 xl:gap-1.5">
      <div
        role="img"
        aria-label={`${field.enrolled} competing: ${field.working} working, ${field.finished} finished, ${field.notStarted} not started`}
        className="flex h-2 gap-1 overflow-hidden"
      >
        {(['working', 'finished', 'notStarted'] as const).map((k) =>
          seg[k] > 0 ? (
            <span key={k} className={cn('min-w-1', SWATCH[k])} style={{ width: `${seg[k]}%` }} />
          ) : null,
        )}
      </div>
      <div className="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-1 font-sans text-xs leading-5 text-ink-dim xl:text-sm">
        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
          {legend('working', field.working, 'working')}
          {legend('finished', field.finished, 'finished')}
          {legend('notStarted', field.notStarted, 'not started')}
        </div>
        <LongestLeft ms={field.longestRemainingMs} />
      </div>
    </div>
  );
}

function Bug({ live, connection }: { live: LivePayload | undefined; connection: 'live' | 'polling' }) {
  const round = live?.currentRound ?? null;
  const upcoming = round ? null : nextRound(live?.rounds ?? [], null);

  return (
    <div className="stage-chamfer flex w-full max-w-full bg-surface-1 sm:w-[30rem] xl:w-[36rem] 2xl:w-[44rem]">
      <div className="flex w-16 shrink-0 flex-col items-center justify-center gap-1 overflow-hidden border-l-4 border-[var(--stage-signal)] bg-surface-2 px-1 py-3 xl:w-24 xl:py-2 xl:border-l-[6px]">
        <Mark />
        <span className="max-w-full whitespace-nowrap break-normal text-center font-display text-[10px] font-extrabold leading-none tracking-wide text-ink xl:text-base">
          devArena
        </span>
      </div>
      <div className="grid min-w-0 flex-1 content-center gap-2 px-4 py-3 xl:gap-2 xl:px-5 xl:py-3">
        <div className="min-w-0 break-words font-sans text-xs font-semibold text-ink-dim xl:text-base xl:leading-5">
          {live?.competition.name ?? '-'}
        </div>
        <div className="flex items-center justify-between gap-4">
          <h1 className="min-w-0 break-words font-display text-xl font-extrabold uppercase leading-none text-ink xl:text-3xl">
            {round ? round.name : 'No round running'}
          </h1>
          <Connection connection={connection} />
        </div>
        {live?.field && round ? (
          <FieldBar field={live.field} />
        ) : upcoming ? (
          <p className="font-sans text-xs text-ink-dim xl:text-base">
            Next: <span className="font-semibold text-ink">{upcoming.name}</span>
          </p>
        ) : null}
      </div>
    </div>
  );
}

export interface HudControls {
  scene: Scene;
  pinned: boolean;
  available: { hasSpotlight: boolean; hasDuels: boolean };
  onPin: () => void;
  onNext: () => void;
  onGoTo: (scene: Scene) => void;
  sound: SoundControlProps;
}

const SHORTCUTS: [string, string][] = [
  ['Space', 'Pin or resume rotation'],
  ['Right arrow', 'Next scene'],
  ['F', 'Fullscreen'],
];

/// The keyboard shortcuts live behind one button instead of a permanent hint line. Opens on hover,
/// keyboard focus or click; Escape and a press outside close it.
function ShortcutsButton({ className }: { className: string }) {
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [click, setClick] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const open = hover || focus || click;

  useEffect(() => {
    if (!open) return;
    const close = () => {
      setHover(false);
      setFocus(false);
      setClick(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      close();
      button.current?.blur();
    };
    const onDown = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) close();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onDown);
    };
  }, [open]);

  return (
    <div
      ref={root}
      className="relative max-sm:static"
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setClick(false);
      }}
    >
      <button
        ref={button}
        type="button"
        onClick={(e) => {
          releaseAfterPointer(e);
          setClick((c) => !c);
        }}
        onFocus={(e) => setFocus(e.currentTarget.matches(':focus-visible'))}
        onBlur={() => setFocus(false)}
        aria-label="Keyboard shortcuts"
        aria-expanded={open}
        aria-controls={panelId}
        className={className}
      >
        <Keyboard aria-hidden className="size-4 xl:size-5" />
      </button>
      <div
        id={panelId}
        role="group"
        aria-label="Keyboard shortcuts"
        hidden={!open}
        className="stage-chamfer absolute right-0 top-full z-40 mt-2 w-60 bg-surface-2 p-4 font-sans text-sm text-ink max-sm:left-0 max-sm:right-0 max-sm:w-auto xl:w-72 xl:text-base"
      >
        <ul className="grid gap-2">
          {SHORTCUTS.map(([key, what]) => (
            <li key={key} className="flex items-baseline justify-between gap-4">
              <span className="text-ink-dim">{what}</span>
              <kbd className="whitespace-nowrap font-display font-bold text-ink">{key}</kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Strip({ scene, pinned, available, onPin, onNext, onGoTo, sound }: HudControls) {
  const iconBtn = cn(
    'grid size-8 place-items-center text-ink-dim hover:bg-surface-3 hover:text-ink xl:size-10',
    FOCUS,
  );

  return (
    <div className="relative grid justify-items-end gap-3 max-sm:w-full max-sm:justify-items-start xl:min-w-0 xl:flex-1 xl:gap-3">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 max-sm:justify-start xl:justify-end xl:gap-x-5">
        <div role="group" aria-label="Scenes" className="flex flex-wrap items-center gap-1.5 xl:gap-2">
          {SCENES.map((s) => {
            const ok = sceneAvailable(s, available);
            const active = s === scene;
            return (
              <button
                key={s}
                type="button"
                disabled={!ok}
                onClick={(e) => {
                  releaseAfterPointer(e);
                  onGoTo(s);
                }}
                aria-current={active ? 'step' : undefined}
                title={ok ? `Show ${SCENE_NAME[s]} now` : `${SCENE_NAME[s]}: ${UNAVAILABLE_HINT[s]}`}
                className={cn(
                  'stage-chamfer relative inline-flex min-h-8 items-center px-3.5 font-display text-sm font-bold uppercase tracking-wide focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-bright xl:min-h-10 xl:px-4 xl:text-lg',
                  active
                    ? 'bg-surface-3 text-ink after:absolute after:inset-x-0 after:bottom-0 after:h-[3px] after:bg-[var(--stage-signal)]'
                    : 'bg-surface-1 text-ink-dim hover:text-ink',
                  !ok && 'cursor-not-allowed opacity-40 hover:text-ink-dim',
                )}
              >
                {SCENE_NAME[s]}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1 xl:gap-1.5">
          <button
            type="button"
            onClick={(e) => {
              releaseAfterPointer(e);
              onPin();
            }}
            aria-label="Pin scene"
            aria-pressed={pinned}
            title={pinned ? 'Unpin scene (Space)' : 'Pin scene (Space)'}
            className={cn(iconBtn, pinned && 'text-brand-bright')}
          >
            <Pin aria-hidden className={cn('size-4 xl:size-5', pinned && 'fill-current')} />
          </button>
          <button
            type="button"
            onClick={(e) => {
              releaseAfterPointer(e);
              onNext();
            }}
            aria-label="Next scene"
            title="Next scene (Right arrow)"
            className={iconBtn}
          >
            <SkipForward aria-hidden className="size-4 xl:size-5" />
          </button>
        </div>
        <div className="flex items-center gap-1 xl:gap-1.5">
          <SoundControl {...sound} />
          <ShortcutsButton className={iconBtn} />
        </div>
      </div>
      {pinned && (
        <div className="stage-chamfer flex items-stretch gap-3 bg-surface-2 pr-4 font-sans text-xs text-ink xl:gap-4 xl:pr-5 xl:text-base">
          <span aria-hidden className="stage-stripe w-4 shrink-0 xl:w-6" />
          <span className="flex flex-wrap items-baseline gap-x-3 py-2 xl:py-2.5">
            <b className="font-display text-base font-extrabold uppercase tracking-wider text-[var(--stage-signal-ink)] xl:text-2xl">
              Pinned
            </b>
            <span>press Space to resume rotation</span>
          </span>
        </div>
      )}
    </div>
  );
}

export function Hud({
  live,
  connection,
  ...controls
}: HudControls & {
  live: LivePayload | undefined;
  connection: 'live' | 'polling';
}) {
  return (
    <header className="flex shrink-0 flex-wrap items-start justify-between gap-x-6 gap-y-4 px-4 pb-4 pt-3 xl:gap-x-8 xl:px-10 xl:pb-5 xl:pt-4">
      <Bug live={live} connection={connection} />
      <Strip {...controls} />
    </header>
  );
}
