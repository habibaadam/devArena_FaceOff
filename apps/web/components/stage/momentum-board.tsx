'use client';

import { useMemo } from 'react';
import { motion, useReducedMotion } from 'framer-motion';
import { Avatar } from '@/components/ui/avatar';
import { cn } from '@/lib/cn';
import { momentumRows, type Tone } from '@/lib/momentum';
import type { HistoryPoint, TeamRow } from '@/lib/public-api';
import { formatGain, formatScore } from '@/lib/score-format';
import { teamColor } from '@/lib/team-color';

const SHOWN = 10;
/// Row re-sort spring: lower stiffness and higher damping make rows glide instead of snap.
const SORT_STIFFNESS = 150;
const SORT_DAMPING = 27;
/// How long a scoring row's highlight takes to fade, (ms), also how long the page keeps the flash mounted.
export const FLASH_MS = 2000;
const VIEW_H = 40;

const GAIN_TEXT: Record<Tone, string> = {
  hot: 'text-live',
  up: 'text-ink',
  flat: 'text-ink-dim',
};

/// One grid for the column heads and every row, so the columns line up.
const COLS =
  'grid grid-cols-[2rem_minmax(0,1fr)_minmax(0,2.5rem)_4rem_3.5rem] items-center gap-x-2 sm:grid-cols-[3rem_minmax(0,13rem)_minmax(0,1fr)_6rem_5.5rem] sm:gap-x-4 xl:grid-cols-[4.5rem_minmax(0,22rem)_minmax(0,1fr)_10rem_9rem] xl:gap-x-6';

export function MomentumBoard({
  teams,
  history,
  now,
  flashTeamId,
  flashKey = 0,
}: {
  teams: TeamRow[];
  history: HistoryPoint[];
  now: number;
  flashTeamId?: string | null;
  /// Bumped on every flash, so a second score for the same team replays.
  flashKey?: number;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const shown = useMemo(() => teams.slice(0, SHOWN), [teams]);
  const rows = useMemo(() => momentumRows(shown, history, now), [shown, history, now]);

  const hottest = rows.reduce<number>((best, r, i) => {
    if (r.tone !== 'hot') return best;
    return best < 0 || r.gain > rows[best].gain ? i : best;
  }, -1);
  const hotTeam = hottest >= 0 ? shown[hottest] : null;

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col">
      {shown.length === 0 && <p className="text-ink-dim xl:text-2xl">Waiting for the first team</p>}
      {shown.length > 0 && (
        <header className="flex flex-wrap items-end justify-between gap-x-6 gap-y-2 pb-3 pt-4 xl:gap-y-3 xl:pb-6 xl:pt-8">
          <h2 className="stage-chamfer relative bg-surface-2 py-1 pl-5 pr-6 font-display text-2xl font-black uppercase leading-none tracking-wide text-ink sm:text-3xl xl:py-2 xl:pl-8 xl:pr-10 xl:text-5xl">
            <span
              aria-hidden
              className="absolute inset-y-0 left-0 w-1.5 bg-[var(--stage-signal)] xl:w-2.5"
            />
            Momentum board
          </h2>
          <div className="min-w-0 flex-1 basis-64 sm:text-right">
            {hotTeam && (
              <p className="font-sans text-sm italic text-ink sm:text-lg xl:text-3xl">
                {hotTeam.name}{' '}
                <b className="font-display text-[1.18em] font-extrabold not-italic tabular-nums text-live">
                  {formatGain(rows[hottest].gain)}
                </b>{' '}
                in ten minutes, the fastest climb on the board
              </p>
            )}
            <p className="font-sans text-xs font-medium text-ink-dim xl:text-xl">
              Score: % of the whole competition. Gain: percentage points in the last 10 minutes.
            </p>
          </div>
        </header>
      )}
      {shown.length > 0 && (
        <div
          className={cn(
            COLS,
            'border-b-[3px] border-ink pb-1 font-sans text-[11px] font-semibold uppercase tracking-wider text-ink-dim sm:text-xs xl:border-b-4 xl:pb-2 xl:text-lg',
          )}
        >
          <span className="text-center">Pos</span>
          <span>Team</span>
          <span className="truncate">Last 40 min</span>
          <span className="text-right">Score %</span>
          <span className="text-right">Last 10 min</span>
        </div>
      )}
      <ol
        className={cn(
          'flex min-h-0 flex-1 flex-col',
          shown.length > 0 && 'border-b-[3px] border-ink xl:border-b-4',
        )}
      >
        {shown.map((team, i) => {
          const row = rows[i];
          const last = row.spark[row.spark.length - 1];
          const flashing = flashTeamId === team.teamId;
          const lead = row.rank === 1;
          const accent = lead ? 'text-[var(--stage-signal-ink)]' : 'text-ink';
          return (
            <motion.li
              key={team.teamId}
              layout={reduceMotion ? false : 'position'}
              transition={{ type: 'spring', stiffness: SORT_STIFFNESS, damping: SORT_DAMPING }}
              className={cn(
                COLS,
                'relative isolate min-h-11 max-h-24 flex-1 basis-0 border-b border-line last:border-b-0 xl:max-h-32',
              )}
            >
              {flashing &&
                (reduceMotion ? (
                  <span
                    key={flashKey}
                    aria-hidden
                    className="pointer-events-none absolute inset-0 -z-10 bg-[var(--stage-field)] opacity-25"
                  />
                ) : (
                  <motion.span
                    key={flashKey}
                    aria-hidden
                    initial={{ opacity: 0.45 }}
                    animate={{ opacity: 0 }}
                    transition={{ duration: FLASH_MS / 1000, ease: 'easeOut' }}
                    className="pointer-events-none absolute inset-0 -z-10 bg-[var(--stage-field)]"
                  />
                ))}

              <span
                className={cn(
                  'justify-self-center px-1.5 text-center font-display text-xl font-black leading-none tabular-nums sm:text-3xl xl:px-3 xl:py-1 xl:text-5xl',
                  lead ? 'bg-[var(--stage-field)] text-[var(--stage-on-field)]' : 'text-ink-dim',
                )}
              >
                {row.rank}
              </span>

              <span className="flex min-w-0 items-center gap-2 sm:gap-3">
                <Avatar
                  name={team.name}
                  src={team.avatarUrl}
                  size={56}
                  className="size-7 shrink-0 sm:size-10 xl:size-14"
                />
                <span className="min-w-0 truncate font-display text-lg font-extrabold uppercase leading-none tracking-wide text-ink sm:text-2xl xl:text-4xl">
                  {team.name}
                </span>
              </span>

              <span className={cn('relative my-1 self-stretch', accent)}>
                <svg
                  viewBox={`0 0 100 ${VIEW_H}`}
                  preserveAspectRatio="none"
                  aria-hidden
                  className="absolute inset-0 size-full overflow-visible"
                >
                  <path
                    d={`M 0,${VIEW_H - 0.5} H 100`}
                    fill="none"
                    stroke="var(--color-line-bright)"
                    strokeWidth={1}
                    vectorEffect="non-scaling-stroke"
                  />
                  <path
                    d={row.line}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={lead ? 2.25 : 1.5}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                <i
                  aria-hidden
                  className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-current xl:size-3.5"
                  style={{ left: `${last.x}%`, top: `${(last.y / VIEW_H) * 100}%` }}
                />
              </span>

              <span className="text-right font-display text-xl font-black leading-none tabular-nums text-ink sm:text-3xl xl:text-5xl">
                {formatScore(row.finalScore)}
              </span>

              <span
                className={cn(
                  'justify-self-end whitespace-nowrap px-1 font-display text-base font-extrabold leading-none tabular-nums sm:text-2xl xl:px-2 xl:py-1 xl:text-4xl',
                  flashing ? 'bg-[var(--stage-field)] text-[var(--stage-on-field)]' : GAIN_TEXT[row.tone],
                )}
              >
                {row.tone !== 'flat' && (
                  <span aria-hidden className="mr-1 hidden text-[0.7em] sm:inline">
                    ▲
                  </span>
                )}
                {formatGain(row.gain)}
              </span>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}
