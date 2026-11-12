'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { ArenaView } from '@/components/arena';
import { MatchupCard, NoMatchup } from '@/components/matchup-card';
import { Avatar } from '@/components/ui/avatar';
import { cn } from '@/lib/cn';
import type { ArenaPulse } from '@/lib/arena-pulses';
import type { Spotlight, StageItem, TeamRow } from '@/lib/public-api';
import { formatScore } from '@/lib/score-format';
import { feedLine, toArenaTeams, unpairedTeams } from '@/lib/stage-glue';
import type { Matchup } from '@/lib/types';
import { SpotlightCard } from './spotlight-card';

const SHOWN = 10;
const FEED_SHOWN = 5;

export function ArenaScene({
  teams,
  pulses,
  feed,
  label,
}: {
  teams: TeamRow[];
  pulses: ArenaPulse[];
  feed: StageItem[];
  label: string;
}) {
  const reduceMotion = useReducedMotion() ?? false;
  const lines = feed.slice(0, FEED_SHOWN);

  return (
    <div className="grid h-full w-full gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,28rem)] xl:gap-8">
      <div className="min-h-[50vh] min-w-0">
        <ArenaView
          teams={toArenaTeams(teams)}
          label={label}
          reduceMotion={reduceMotion}
          clock={null}
          pulses={pulses}
        />
      </div>

      <ul className="flex min-w-0 flex-col justify-end gap-2">
        {lines.map((item) => {
          const line = feedLine(item);
          return (
            <li
              key={item.id}
              className="flex items-baseline gap-3 rounded-lg border border-line bg-surface-1 px-4 py-3 text-[15px] xl:text-xl"
            >
              <span className="min-w-0 flex-1 truncate text-ink-dim">
                <span className="text-ink">{line.who}</span> {line.text}
              </span>
              {line.points && (
                <span className="shrink-0 font-mono tabular-nums text-live">{line.points}</span>
              )}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function StandingsScene({
  teams,
  deltas,
}: {
  teams: TeamRow[];
  deltas: Record<string, number>;
}) {
  const reduceMotion = useReducedMotion();
  const medal = ['text-medal-gold', 'text-medal-silver', 'text-medal-bronze'];

  return (
    <ol className="mx-auto w-full max-w-5xl space-y-2">
      <AnimatePresence initial={false}>
        {teams.slice(0, SHOWN).map((team, i) => {
          const moved = deltas[team.teamId] ?? 0;

          return (
            <motion.li
              key={team.teamId}
              layout={reduceMotion ? false : 'position'}
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
              className={cn(
                'flex items-center gap-3 rounded-xl border px-3 py-3 sm:gap-5 sm:px-5 sm:py-4 xl:px-6 xl:py-5',
                i === 0 ? 'border-medal-gold/40 bg-medal-gold/[0.06]' : 'border-line bg-surface-1',
              )}
            >
              <span
                className={cn(
                  'w-8 shrink-0 text-center font-mono text-2xl tabular-nums sm:w-10 sm:text-3xl xl:text-4xl',
                  medal[i] ?? 'text-ink-faint',
                )}
              >
                {team.rank}
              </span>

              <Avatar name={team.name} src={team.avatarUrl} size={56} className="size-10 sm:size-12 xl:size-14" />

              <span className="min-w-0 flex-1">
                <span className="block truncate text-xl text-ink sm:text-2xl xl:text-3xl">
                  {team.name}
                </span>
                <span className="block text-[13px] text-ink-faint xl:text-[15px]">
                  {team.memberCount} {team.memberCount === 1 ? 'member' : 'members'} ·{' '}
                  {team.completedChallenges} solved
                </span>
              </span>

              {moved !== 0 && (
                <motion.span
                  initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className={cn(
                    'inline-flex shrink-0 items-center gap-1 rounded-full border px-2.5 py-1 font-mono text-[13px] tabular-nums',
                    moved > 0
                      ? 'border-success/40 bg-success/10 text-success'
                      : 'border-danger/40 bg-danger/10 text-danger',
                  )}
                >
                  {moved > 0 ? (
                    <ChevronUp aria-hidden size={14} strokeWidth={2.5} />
                  ) : (
                    <ChevronDown aria-hidden size={14} strokeWidth={2.5} />
                  )}
                  {Math.abs(moved)}
                </motion.span>
              )}

              <span className="w-20 shrink-0 text-right font-mono text-2xl tabular-nums text-ink sm:w-24 sm:text-3xl xl:w-28 xl:text-4xl">
                {formatScore(team.finalScore)}
              </span>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ol>
  );
}

export function DuelsScene({ matchups, teams }: { matchups: Matchup[]; teams: TeamRow[] }) {
  if (matchups.length === 0) {
    return (
      <div className="mx-auto w-full max-w-2xl">
        <NoMatchup />
      </div>
    );
  }

  return (
    <div className="grid w-full gap-4 lg:grid-cols-2 xl:gap-6">
      {matchups.map((matchup) => (
        <MatchupCard key={matchup.id} matchup={matchup} live />
      ))}
      {unpairedTeams(matchups, teams).map((team) => (
        <div
          key={team.teamId}
          className="flex items-center gap-4 rounded-lg border border-dashed border-line-bright bg-surface-1/50 px-5 py-6"
        >
          <Avatar name={team.name} src={team.avatarUrl} size={48} tone="muted" />
          <div className="min-w-0">
            <p className="truncate text-xl text-ink">{team.name}</p>
            <p className="font-mono text-[12px] uppercase tracking-[0.16em] text-ink-faint">
              Sitting out this round
            </p>
            <p className="mt-1 text-sm text-ink-dim">
              Their points still count toward the standings.
            </p>
          </div>
        </div>
      ))}
    </div>
  );
}

export function SpotlightScene({ spotlight }: { spotlight: Spotlight | null }) {
  if (!spotlight) return null;
  return (
    <div className="grid h-full w-full place-items-center">
      <SpotlightCard spotlight={spotlight} />
    </div>
  );
}
