'use client';

import { useEffect, useState } from 'react';
import { Circle, Pin, Users } from 'lucide-react';
import { cn } from '@/lib/cn';
import type { Scene } from '@/lib/director';
import type { LivePayload } from '@/lib/public-api';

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
function Field({ field }: { field: NonNullable<LivePayload['field']> }) {
  const [remaining, setRemaining] = useState(field.longestRemainingMs);

  // Ticks locally between polls so the number does not sit frozen.
  useEffect(() => setRemaining(field.longestRemainingMs), [field.longestRemainingMs]);

  const ticking = remaining !== null;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(
      () => setRemaining((r) => (r === null ? null : Math.max(0, r - 1000))),
      1000,
    );
    return () => clearInterval(t);
  }, [ticking]);

  const stat = (value: number, label: string, tone: string) => (
    <span className="inline-flex items-baseline gap-1.5">
      <span className={cn('text-base tabular-nums xl:text-xl', tone)}>{value}</span>
      <span className="text-ink-faint">{label}</span>
    </span>
  );

  return (
    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1 font-mono text-[11px] uppercase tracking-[0.14em] xl:text-[13px]">
      {stat(field.working, 'working', 'text-live')}
      {stat(field.finished, 'finished', 'text-brand')}
      {stat(field.notStarted, 'not started', 'text-ink-dim')}
      {remaining !== null && (
        <span className="inline-flex items-baseline gap-1.5">
          <span className="text-base tabular-nums text-ink xl:text-xl">
            <Clock ms={remaining} />
          </span>
          <span className="text-ink-faint">longest left</span>
        </span>
      )}
    </div>
  );
}

export function Hud({
  live,
  scene,
  pinned,
  connection,
}: {
  live: LivePayload | undefined;
  scene: Scene;
  pinned: boolean;
  connection: 'live' | 'polling';
}) {
  const round = live?.currentRound;
  const chip = 'rounded-full border px-2.5 py-1 font-mono text-[11px] uppercase tracking-[0.16em] xl:text-[13px]';

  return (
    <header className="flex shrink-0 flex-wrap items-center gap-x-6 gap-y-3 border-b border-line px-4 py-3 xl:px-10 xl:py-5">
      <div className="flex min-w-0 flex-1 items-center gap-3 xl:gap-4">
        {round && (
          <span className={cn(chip, 'inline-flex shrink-0 items-center gap-1.5 border-live/40 bg-live/10 text-live')}>
            <Circle aria-hidden size={8} strokeWidth={0} className="fill-live" />
            Live
          </span>
        )}
        <div className="min-w-0">
          <h1 className="truncate text-xl leading-tight text-ink xl:text-3xl">
            {live?.competition.name ?? '-'}
          </h1>
          <p className="truncate font-mono text-[11px] uppercase tracking-[0.16em] text-ink-dim xl:text-[13px]">
            {round ? round.name : 'No round running'}
            <span className="text-ink-faint">
              {' · '}
              <Users aria-hidden size={12} strokeWidth={1.5} className="inline -translate-y-px" />{' '}
              {live?.field?.enrolled ?? 0} competing
            </span>
          </p>
        </div>
      </div>

      {live?.field && <Field field={live.field} />}

      <div className="flex shrink-0 items-center gap-3">
        <span className="hidden font-mono text-[11px] text-ink-faint/60 lg:inline">
          Space pause · → next · F fullscreen
        </span>
        {pinned && (
          <span className={cn(chip, 'inline-flex items-center gap-1.5 border-brand/40 bg-brand/10 text-brand')}>
            <Pin aria-hidden size={11} strokeWidth={2} />
            Pinned
          </span>
        )}
        <span className="font-mono text-[11px] uppercase tracking-[0.16em] text-ink-dim xl:text-[13px]">
          {scene}
        </span>
        <span
          className={cn(
            'inline-flex items-center gap-1.5 font-mono text-[11px] uppercase tracking-[0.16em] xl:text-[13px]',
            connection === 'live' ? 'text-live' : 'text-ink-faint',
          )}
        >
          <Circle
            aria-hidden
            size={7}
            strokeWidth={0}
            className={connection === 'live' ? 'fill-live' : 'fill-ink-faint'}
          />
          {connection === 'live' ? 'Live' : 'Polling'}
        </span>
      </div>
    </header>
  );
}
