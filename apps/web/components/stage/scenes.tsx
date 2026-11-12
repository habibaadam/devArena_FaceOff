'use client';

import { useReducedMotion } from 'framer-motion';
import { MatchupCard } from '@/components/matchup-card';
import { Avatar } from '@/components/ui/avatar';
import type { ArenaPulse } from '@/lib/arena-pulses';
import { cn } from '@/lib/cn';
import type { HistoryPoint, Spotlight, StageItem, TeamRow } from '@/lib/public-api';
import { feedLine, toArenaTeams, unpairedTeams } from '@/lib/stage-glue';
import type { Matchup } from '@/lib/types';
import { MomentumBoard } from './momentum-board';
import { RaceTrack } from './race-track';
import { SpotlightCard } from './spotlight-card';

/// Newest first; the third line only appears from `lg` up.
const TICKER_LINES = 3;
const TICKER_FADE = ['opacity-100', 'opacity-60', 'opacity-50 max-lg:hidden'];

export function ArenaScene({
  teams,
  pulses,
  feed,
}: {
  teams: TeamRow[];
  pulses: ArenaPulse[];
  feed: StageItem[];
}) {
  const reduceMotion = useReducedMotion() ?? false;
  // Oldest first so the newest sits at the bottom of the ticker.
  const lines = feed.slice(0, TICKER_LINES).map((item, age) => ({ item, age })).reverse();

  return (
    <div className="relative h-full w-full">
      <RaceTrack
        teams={toArenaTeams(teams)}
        reduceMotion={reduceMotion}
        pulses={pulses}
      />

      {/* Hidden below sm: the presence toast owns the bottom-left and a narrow scene has no room for both. */}
      <ul
        aria-hidden
        className="pointer-events-none absolute bottom-0 right-0 hidden w-[40%] max-w-sm flex-col items-end gap-0.5 sm:flex xl:max-w-xl xl:gap-1"
      >
        {lines.map(({ item, age }) => {
          const line = feedLine(item);
          return (
            <li
              key={item.id}
              className={cn(
                'flex max-w-full items-baseline gap-2 rounded bg-surface-1/60 px-2 py-0.5 text-[13px] font-medium text-ink-dim xl:text-base',
                TICKER_FADE[age],
              )}
            >
              <span className="min-w-0 truncate">
                {line.who} {line.text}
              </span>
              {line.points && <span className="shrink-0 tabular-nums">{line.points}</span>}
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function StandingsScene({
  teams,
  history,
  now,
  flashTeamId,
  flashKey,
}: {
  teams: TeamRow[];
  history: HistoryPoint[];
  now: number;
  flashTeamId?: string | null;
  flashKey?: number;
}) {
  return (
    <MomentumBoard
      teams={teams}
      history={history}
      now={now}
      flashTeamId={flashTeamId}
      flashKey={flashKey}
    />
  );
}

function EmptyScene({ title, detail }: { title: string; detail?: string }) {
  return (
    <div className="grid h-full w-full place-items-center text-center">
      <div>
        <p className="text-2xl text-ink xl:text-5xl">{title}</p>
        {detail && <p className="mt-3 text-base text-ink-dim xl:mt-5 xl:text-3xl">{detail}</p>}
      </div>
    </div>
  );
}

export function DuelsScene({ matchups, teams }: { matchups: Matchup[]; teams: TeamRow[] }) {
  if (matchups.length === 0) {
    return (
      <EmptyScene
        title="No pairings set for this round yet"
        detail="Team scores still count on the standings."
      />
    );
  }

  return (
    <div className="grid w-full gap-4 lg:grid-cols-2 xl:gap-6">
      {matchups.map((matchup) => (
        <MatchupCard key={matchup.id} matchup={matchup} live badge="versus" />
      ))}
      {unpairedTeams(matchups, teams).map((team) => (
        <div
          key={team.teamId}
          className="flex items-center gap-4 rounded-lg border border-dashed border-line-bright bg-surface-1/50 px-5 py-6"
        >
          <Avatar name={team.name} src={team.avatarUrl} size={48} tone="muted" />
          <div className="min-w-0">
            <p className="truncate text-xl text-ink">{team.name}</p>
            <p className="font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-faint">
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
  if (!spotlight) return <EmptyScene title="No spotlight yet" />;
  return (
    <div className="grid h-full w-full place-items-center">
      <SpotlightCard spotlight={spotlight} />
    </div>
  );
}
