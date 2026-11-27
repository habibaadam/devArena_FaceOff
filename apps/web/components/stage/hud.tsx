'use client';

import { useEffect, useId, useRef, useState } from 'react';
import Image from 'next/image';
import { Keyboard, Pin, SkipForward } from 'lucide-react';
import { useReducedMotion } from 'framer-motion';
import { cn } from '@/lib/cn';
import { sceneAvailable, type Scene } from '@/lib/director';
import { fieldSegments, nextRound } from '@/lib/hud-model';
import type { LivePayload } from '@/lib/public-api';
import { releaseAfterPointer } from './pointer';
import { SoundControl, type SoundControlProps } from './sound-control';

const SCENES: Scene[] = ['arena', 'solving', 'standings', 'duels', 'spotlight'];

const SCENE_NAME: Record<Scene, string> = {
  arena: 'Arena',
  solving: 'Now open',
  standings: 'Standings',
  duels: 'Duels',
  spotlight: 'Spotlight',
};

const UNAVAILABLE_HINT: Partial<Record<Scene, string>> = {
  solving: 'No coding part is open',
  duels: 'No pairings set for this round',
  spotlight: 'No spotlight yet',
};

/// The strip's chamfered control. clip-path also clips outer rings, so focus uses an inset ring.
const CUT_CONTROL =
  'stage-hud-cut inline-flex h-8 items-center justify-center gap-1.5 whitespace-nowrap font-sans text-xs font-bold uppercase tracking-[0.04em] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-bright sm:text-sm xl:h-10 2xl:h-11 2xl:text-base';

const ACTIVE_UNDERLINE =
  'bg-surface-2 shadow-[inset_0_-3px_0_var(--stage-signal)] xl:shadow-[inset_0_-4px_0_var(--stage-signal)]';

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
    <span className="whitespace-nowrap">
      <b className="font-display text-[1.2em] font-extrabold leading-none tabular-nums text-[var(--stage-signal-ink)]">
        <Clock ms={remaining} />
      </b>{' '}
      left
    </span>
  );
}

function Connection({ connection }: { connection: 'live' | 'polling' }) {
  const reduceMotion = useReducedMotion();
  const live = connection === 'live';
  return (
    <span
      role="status"
      className={cn(
        'inline-flex shrink-0 items-center gap-[0.4em] font-bold uppercase tracking-[0.06em]',
        live ? 'text-ink' : 'text-ink-dim',
      )}
    >
      <span
        aria-hidden
        className={cn(
          'size-[0.62em] rounded-full',
          live ? 'bg-[var(--stage-live-mark)]' : 'border-[1.5px] border-current',
          live && !reduceMotion && 'stage-hud-breathe',
        )}
      />
      {live ? 'Live' : 'Polling'}
    </span>
  );
}

/// The wordmark on the stage's header, for this event.
const STAGE_TITLE = 'Finale';

const SWATCH = {
  working: 'bg-[var(--stage-signal)]',
  finished: 'bg-[var(--stage-bar-finished)]',
  notStarted: 'bg-[var(--stage-bar-idle)]',
} as const;

function Legend({ kind, value, label }: { kind: keyof typeof SWATCH; value: number; label: string }) {
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <span aria-hidden className={cn('size-2 xl:size-2.5', SWATCH[kind])} />
      <b className="font-display text-[1.2em] font-extrabold leading-none tabular-nums">{value}</b>
      {label}
    </span>
  );
}

function FieldBar({ field }: { field: NonNullable<LivePayload['field']> }) {
  const seg = fieldSegments(field);
  return (
    <div
      role="img"
      aria-label={`${field.enrolled} competing: ${field.working} working, ${field.finished} finished, ${field.notStarted} not started`}
      className="mt-1 flex h-1 gap-1 overflow-hidden xl:mt-1.5 xl:h-1.5"
    >
      {(['working', 'finished', 'notStarted'] as const).map((k) =>
        seg[k] > 0 ? (
          <span key={k} className={cn('min-w-1', SWATCH[k])} style={{ width: `${seg[k]}%` }} />
        ) : null,
      )}
    </div>
  );
}

function Bug({ live, connection }: { live: LivePayload | undefined; connection: 'live' | 'polling' }) {
  const round = live?.currentRound ?? null;
  const upcoming = round ? null : nextRound(live?.rounds ?? [], null);
  const field = round ? live?.field : undefined;

  return (
    <div className="stage-hud-cut flex w-full max-w-full items-stretch bg-surface-1 sm:w-[30rem] xl:w-[36rem] 2xl:w-[44rem]">
      <div className="flex shrink-0 flex-col items-center justify-center bg-surface-2 py-2 pl-3 pr-2 shadow-[inset_3px_0_0_var(--stage-signal)] xl:pl-4 xl:pr-3 xl:shadow-[inset_6px_0_0_var(--stage-signal)] 2xl:pl-5 2xl:shadow-[inset_8px_0_0_var(--stage-signal)]">
        {/* Decorative: the wordmark beside it carries the meaning. */}
        <Image src="/icon.png" alt="" width={56} height={56} priority className="size-8 xl:size-12 2xl:size-14" />
        <span className="whitespace-nowrap font-display text-lg font-black uppercase leading-[0.9] tracking-[0.02em] text-ink xl:text-3xl 2xl:text-4xl">
          {STAGE_TITLE}
        </span>
      </div>
      <div className="flex min-w-0 flex-1 flex-col justify-center gap-1 py-2 pl-2.5 pr-3 xl:py-2.5 xl:pl-3.5 xl:pr-5 2xl:py-3 2xl:pl-4 2xl:pr-7">
        <p className="break-words font-sans text-xs font-semibold leading-tight text-ink-dim xl:text-base xl:leading-5 2xl:text-lg 2xl:leading-6">
          {live?.competition.name ?? '-'}
        </p>
        <h1 className="break-words font-display text-xl font-extrabold uppercase leading-none tracking-[0.01em] text-ink xl:text-3xl 2xl:text-4xl">
          {round ? round.name : 'No round running'}
        </h1>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 font-sans text-xs font-semibold leading-5 text-ink xl:mt-1.5 xl:text-sm 2xl:text-base 2xl:leading-6">
          <Connection connection={connection} />
          {field ? (
            <>
              <Legend kind="working" value={field.working} label="working" />
              <Legend kind="finished" value={field.finished} label="finished" />
              <Legend kind="notStarted" value={field.notStarted} label="not started" />
              <LongestLeft ms={field.longestRemainingMs} />
            </>
          ) : upcoming ? (
            <span className="text-ink-dim">
              Next: <span className="text-ink">{upcoming.name}</span>
            </span>
          ) : null}
        </div>
        {field ? <FieldBar field={field} /> : null}
      </div>
    </div>
  );
}

export interface HudControls {
  scene: Scene;
  pinned: boolean;
  available: { hasSpotlight: boolean; hasDuels: boolean; hasSolving: boolean };
  onPin: () => void;
  onNext: () => void;
  onGoTo: (scene: Scene) => void;
  sound: SoundControlProps;
}

const SHORTCUTS: [string, string][] = [
  ['Space', 'Hold this screen, or resume'],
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
      className="relative flex max-sm:static"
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
        className="stage-hud-cut absolute right-0 top-full z-40 mt-2 w-60 bg-surface-2 p-4 font-sans text-sm font-semibold text-ink max-sm:left-0 max-sm:right-0 max-sm:w-auto xl:w-72 xl:text-base"
      >
        <ul className="grid gap-2">
          {SHORTCUTS.map(([key, what]) => (
            <li key={key} className="flex items-center justify-between gap-4">
              <span className="text-ink-dim">{what}</span>
              <kbd className="whitespace-nowrap bg-surface-3 px-1.5 py-0.5 font-sans font-bold text-ink">{key}</kbd>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

function Strip({ scene, pinned, available, onPin, onNext, onGoTo, sound }: HudControls) {
  const iconBtn = cn(CUT_CONTROL, 'w-8 bg-surface-1 text-ink-dim hover:bg-surface-2 hover:text-ink xl:w-10 2xl:w-11');

  return (
    <div className="relative grid justify-items-end gap-3 max-sm:w-full max-sm:justify-items-start xl:min-w-0 xl:flex-1">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 max-sm:justify-start xl:justify-end">
        <div role="group" aria-label="Scenes" className="flex flex-wrap items-center gap-1">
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
                  CUT_CONTROL,
                  'px-2.5 xl:px-3 2xl:px-4',
                  active ? cn(ACTIVE_UNDERLINE, 'text-ink') : 'bg-surface-1 text-ink-dim hover:text-ink',
                  !ok && 'cursor-not-allowed opacity-40 hover:text-ink-dim',
                )}
              >
                {SCENE_NAME[s]}
              </button>
            );
          })}
        </div>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={(e) => {
              releaseAfterPointer(e);
              onPin();
            }}
            aria-label="Hold screen"
            aria-pressed={pinned}
            title={pinned ? 'Resume rotation (Space)' : 'Hold this screen (Space)'}
            className={cn(
              CUT_CONTROL,
              'min-w-8 px-2 xl:min-w-10 xl:px-3 2xl:px-4',
              pinned
                ? cn(ACTIVE_UNDERLINE, 'text-[var(--stage-signal-ink)]')
                : 'bg-surface-2 text-ink ring-2 ring-inset ring-[#fc6c0c] hover:bg-surface-3',
            )}
          >
            <Pin aria-hidden className={cn('size-4 shrink-0 xl:size-5', pinned && 'fill-current')} />
            <span>{pinned ? 'Held' : 'Hold screen'}</span>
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
        <div className="flex items-center gap-1">
          <SoundControl {...sound} buttonClassName={iconBtn} />
          <ShortcutsButton className={iconBtn} />
        </div>
      </div>
      {pinned && (
        <div
          role="status"
          className="stage-hud-cut flex min-h-8 items-stretch gap-2 bg-surface-2 pr-3 font-sans text-xs font-semibold text-ink xl:h-9 xl:gap-2.5 xl:pr-3.5 xl:text-sm 2xl:h-11 2xl:text-base"
        >
          <span aria-hidden className="stage-hud-stripe w-3.5 shrink-0 xl:w-8 2xl:w-9" />
          <span className="flex flex-wrap items-center gap-x-2 gap-y-0.5 py-1 xl:flex-nowrap xl:gap-x-2.5 xl:py-0">
            <b className="font-display text-sm font-extrabold uppercase leading-none tracking-[0.04em] text-[var(--stage-signal-ink)] xl:text-2xl 2xl:text-[1.75rem]">
              Pinned:
            </b>
            <span className="whitespace-nowrap">
              press <kbd className="px-1 font-sans font-bold ring-1 ring-inset ring-ink-dim">Space</kbd> to resume
              rotation
            </span>
            <span className="whitespace-nowrap border-l border-line pl-2 text-ink-dim max-sm:hidden xl:pl-2.5">
              {SCENE_NAME[scene]}
            </span>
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
    <>
      <header className="flex shrink-0 flex-wrap items-start justify-between gap-x-6 gap-y-4 px-4 pb-4 pt-3 xl:px-10 xl:pb-5 xl:pt-4 2xl:pt-5">
        <Bug live={live} connection={connection} />
        <Strip {...controls} />
      </header>
      {/* The two sides of the mark, facing off. They must not touch. */}
      <div aria-hidden className="mx-4 flex h-1 shrink-0 gap-2 xl:mx-10 xl:h-1.5">
        <span className="flex-1 bg-[var(--color-brand-deep)]" />
        <span className="flex-1 bg-[var(--stage-signal)]" />
      </div>
    </>
  );
}
