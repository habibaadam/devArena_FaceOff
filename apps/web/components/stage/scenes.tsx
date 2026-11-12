'use client';

import { useReducedMotion } from 'framer-motion';
import { MatchupCard, NoMatchup } from '@/components/matchup-card';
import { Avatar } from '@/components/ui/avatar';
import type { ArenaPulse } from '@/lib/arena-pulses';
import type { HistoryPoint, Spotlight, StageItem, TeamRow } from '@/lib/public-api';
import { feedLine, toArenaTeams, unpairedTeams } from '@/lib/stage-glue';
import type { Matchup } from '@/lib/types';
import { MomentumBoard } from './momentum-board';
import { RaceTrack } from './race-track';
import { SpotlightCard } from './spotlight-card';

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
    <div className="grid h-full w-full gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,18rem)] xl:grid-cols-[minmax(0,1fr)_minmax(0,20rem)] xl:gap-8 2xl:grid-cols-[minmax(0,1fr)_minmax(0,26rem)]">
      <div className="min-h-0 min-w-0">
        <RaceTrack
          teams={toArenaTeams(teams)}
          label={label}
          reduceMotion={reduceMotion}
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
