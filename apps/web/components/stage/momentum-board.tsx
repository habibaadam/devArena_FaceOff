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

const BORDER: Record<Tone, string> = {
  hot: 'border-l-live',
  up: 'border-l-brand-bright',
  flat: 'border-l-ink-faint',
};
const CHIP: Record<Tone, string> = {
  hot: 'text-live',
  up: 'text-brand-bright',
  flat: 'text-ink-dim',
};

const GRID_H = [10, 20, 30];
const GRID_V = [3, 26, 49, 72, 95];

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

  return (
    <div className="mx-auto flex h-full min-h-0 w-full max-w-7xl flex-col">
      {shown.length === 0 && <p className="text-ink-dim xl:text-2xl">Waiting for the first team</p>}
      {shown.length > 0 && (
        <p className="mb-2 text-right text-xs text-ink-faint xl:text-base">
          Last 10 min<span className="hidden sm:inline"> · chip shows points gained</span>
        </p>
      )}
      <ol className="flex min-h-0 flex-1 flex-col gap-2 xl:gap-3">
        {shown.map((team, i) => {
          const row = rows[i];
          const last = row.spark[row.spark.length - 1];
          const flashing = flashTeamId === team.teamId;
          return (
            <motion.li
              key={team.teamId}
              layout={reduceMotion ? false : 'position'}
              transition={{ type: 'spring', stiffness: SORT_STIFFNESS, damping: SORT_DAMPING }}
              className={cn(
                'relative grid min-h-16 max-h-40 flex-1 basis-0 grid-cols-[2rem_minmax(0,1fr)_4.5rem_5.5rem] items-center gap-x-2 overflow-hidden rounded-xl border border-l-4 border-line bg-surface-1 px-2 py-1.5 sm:grid-cols-[3rem_minmax(0,14rem)_minmax(0,1fr)_9rem] sm:gap-x-4 sm:px-4 xl:max-h-56 xl:grid-cols-[4.5rem_minmax(0,22rem)_minmax(0,1fr)_14rem] xl:gap-x-6 xl:px-6',
                BORDER[row.tone],
              )}
            >
              {flashing &&
                (reduceMotion ? (
                  <span
                    key={flashKey}
                    aria-hidden
                    className="pointer-events-none absolute inset-0 bg-live opacity-15"
                  />
                ) : (
                  <motion.span
                    key={flashKey}
                    aria-hidden
                    initial={{ opacity: 0.4 }}
                    animate={{ opacity: 0 }}
                    transition={{ duration: FLASH_MS / 1000, ease: 'easeOut' }}
                    className="pointer-events-none absolute inset-0 bg-live"
                  />
                ))}

              <span
                className={cn(
                  'text-center font-mono text-2xl font-bold tabular-nums sm:text-4xl xl:text-6xl',
                  row.rank === 1 ? 'text-medal-gold' : 'text-ink-faint',
                )}
              >
                {row.rank}
              </span>

              <span className="flex min-w-0 items-center gap-2 sm:gap-3">
                <Avatar
                  name={team.name}
                  src={team.avatarUrl}
                  size={56}
                  className="size-8 sm:size-12 xl:size-16"
                />
                <span className="min-w-0 truncate text-base text-ink sm:text-2xl xl:text-4xl">
                  {team.name}
                </span>
              </span>

              <span
                className="relative my-1 self-stretch"
                style={{ color: teamColor(team.name) }}
              >
                <svg
                  viewBox={`0 0 100 ${VIEW_H}`}
                  preserveAspectRatio="none"
                  aria-hidden
                  className="absolute inset-0 size-full"
                >
                  <g className="text-line-bright" stroke="currentColor" strokeWidth={1} opacity={0.75}>
                    {GRID_H.map((y) => (
                      <line key={`h${y}`} x1={3} x2={97} y1={y} y2={y} vectorEffect="non-scaling-stroke" />
                    ))}
                    {GRID_V.map((x) => (
                      <line key={`v${x}`} x1={x} x2={x} y1={2} y2={38} vectorEffect="non-scaling-stroke" />
                    ))}
                  </g>
                  <path d={row.area} fill="currentColor" fillOpacity={0.2} />
                  <path
                    d={row.line}
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2.4}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                    vectorEffect="non-scaling-stroke"
                  />
                </svg>
                <i
                  aria-hidden
                  className="absolute size-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-surface-1 bg-current ring-1 ring-current sm:size-3.5 xl:size-5"
                  style={{ left: `${last.x}%`, top: `${(last.y / VIEW_H) * 100}%` }}
                />
              </span>

              <span className="grid justify-items-end gap-1">
                <span className="font-mono text-xl tabular-nums text-ink sm:text-3xl xl:text-5xl">
                  {formatScore(row.finalScore)}
                </span>
                <span
                  className={cn(
                    'whitespace-nowrap rounded-full border border-current px-1.5 font-mono text-[11px] tabular-nums sm:px-2.5 sm:text-sm xl:text-xl',
                    CHIP[row.tone],
                  )}
                >
                  {row.tone === 'flat' ? '–' : '▲'} {formatGain(row.gain)}
                </span>
              </span>
            </motion.li>
          );
        })}
      </ol>
    </div>
  );
}
