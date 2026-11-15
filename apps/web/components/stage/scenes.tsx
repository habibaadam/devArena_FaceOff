'use client';

import { useReducedMotion } from 'framer-motion';
import { Avatar } from '@/components/ui/avatar';
import type { ArenaPulse } from '@/lib/arena-pulses';
import { cn } from '@/lib/cn';
import type { HistoryPoint, ProgressPayload, PublicRound, Spotlight, StageItem, TeamRow } from '@/lib/public-api';
import { lapScoreFor } from '@/lib/race-track';
import { feedLine, toArenaTeams, unpairedTeams } from '@/lib/stage-glue';
import type { Matchup } from '@/lib/types';
import { MomentumBoard } from './momentum-board';
import { RaceTrack } from './race-track';
import { SpotlightCard } from './spotlight-card';
import { ProgressPanel } from './progress-panel';

/// Newest first; the third line only appears from `lg` up.
const TICKER_LINES = 3;
const TICKER_FADE = ['opacity-100', 'opacity-60', 'opacity-50 max-lg:hidden'];

export function ArenaScene({
  teams,
  pulses,
  feed,
  rounds,
}: {
  teams: TeamRow[];
  pulses: ArenaPulse[];
  feed: StageItem[];
  /// The live payload's rounds; their weights set the track's fixed scale.
  rounds?: readonly PublicRound[];
}) {
  const reduceMotion = useReducedMotion() ?? false;
  // Oldest first so the newest sits at the bottom of the ticker.
  const lines = feed.slice(0, TICKER_LINES).map((item, age) => ({ item, age })).reverse();

  // Hidden below sm: a phone-width scene has no room for the ticker beside the arena.
  const ticker = (
    <ul aria-hidden className="pointer-events-none hidden w-[60%] max-w-xl flex-col items-end gap-0.5 sm:flex xl:gap-1">
      {lines.map(({ item, age }) => {
        const line = feedLine(item);
        return (
          <li
            key={item.id}
            className={cn(
              'flex max-w-full items-baseline gap-2 bg-surface-1/60 px-2 py-0.5 text-[13px] font-medium text-ink-dim xl:text-base',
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
  );

  return (
    <RaceTrack
      teams={toArenaTeams(teams)}
      lapScore={lapScoreFor(rounds)}
      reduceMotion={reduceMotion}
      pulses={pulses}
      ticker={ticker}
    />
  );
}

export function StandingsScene({
  teams,
  history,
  now,
  flashTeamId,
  flashKey,
  progress,
}: {
  teams: TeamRow[];
  history: HistoryPoint[];
  now: number;
  flashTeamId?: string | null;
  flashKey?: number;
  /// How far each team has got in the running round, shown under the board.
  progress?: ProgressPayload;
}) {
  return (
    <>
      <MomentumBoard
        teams={teams}
        history={history}
        now={now}
        flashTeamId={flashTeamId}
        flashKey={flashKey}
      />
      <ProgressPanel progress={progress} />
    </>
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

function DuelSide({ team, align }: { team: Matchup['a']; align: 'left' | 'right' }) {
  return (
    <div className={cn('min-w-0 px-5 py-4 xl:px-8 xl:py-6', align === 'right' && 'text-right')}>
      <p className="break-words font-display text-3xl font-black uppercase leading-[0.9] text-ink xl:text-6xl">
        {team.name}
      </p>
      <p className="mt-1 font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-faint xl:mt-2 xl:text-xl">
        {team.members} competing
      </p>
    </div>
  );
}

function DuelScore({ value, leads, align }: { value: number | null; leads: boolean; align: 'left' | 'right' }) {
  return (
    <span
      className={cn(
        'font-display text-5xl font-black tabular-nums leading-none xl:text-8xl',
        align === 'right' && 'text-right',
        leads ? 'text-ink' : 'text-ink-dim',
      )}
    >
      {value === null ? '-' : value}
    </span>
  );
}

function DuelCard({ matchup }: { matchup: Matchup }) {
  const { a, b } = matchup;
  const started = a.score > 0 || b.score > 0 || a.solved > 0 || b.solved > 0;
  const total = a.score + b.score;
  const share = started && total > 0 ? Math.max(8, Math.min(92, (a.score / total) * 100)) : 50;
  const aLeads = started && a.score > b.score;
  const bLeads = started && b.score > a.score;

  return (
    <div className="stage-chamfer-lg relative bg-surface-1">
      <span aria-hidden className="absolute inset-y-0 left-0 w-1.5 bg-[var(--stage-signal)] xl:w-2" />
      <div className="grid grid-cols-[1fr_auto_1fr] items-center border-b border-line pl-1.5 xl:pl-2">
        <DuelSide team={a} align="left" />
        <span className="stage-chamfer border border-line bg-surface-2 px-2.5 py-1 font-display text-sm font-black uppercase tracking-[0.16em] text-ink-dim xl:px-4 xl:py-2 xl:text-2xl">
          VS
        </span>
        <DuelSide team={b} align="right" />
      </div>
      <div className="grid grid-cols-[1fr_auto_1fr] items-end gap-4 px-5 pb-3 pt-4 pl-6 xl:px-8 xl:pb-5 xl:pt-6 xl:pl-10">
        <DuelScore value={started ? a.score : null} leads={aLeads} align="left" />
        <span className="pb-1 font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-faint xl:text-xl">
          Score
        </span>
        <div className="flex justify-end">
          <DuelScore value={started ? b.score : null} leads={bLeads} align="right" />
        </div>
      </div>
      <div className="flex h-1.5 gap-0.5 px-5 pb-5 pl-6 xl:h-2 xl:px-8 xl:pb-8 xl:pl-10">
        <div
          className={cn('h-full', bLeads ? 'bg-[var(--stage-bar-idle)]' : 'bg-[var(--stage-signal)]')}
          style={{ flexGrow: share }}
        />
        <div
          className={cn('h-full', bLeads ? 'bg-[var(--stage-signal)]' : 'bg-[var(--stage-bar-idle)]')}
          style={{ flexGrow: 100 - share }}
        />
      </div>
      <div className="flex items-center justify-between border-t border-line px-5 py-2.5 pl-6 font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-faint xl:px-8 xl:py-4 xl:pl-10 xl:text-xl">
        <span className="tabular-nums">{started ? `${a.solved} solved` : 'Not started'}</span>
        <span className="tabular-nums">{started ? `${b.solved} solved` : ''}</span>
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
        <DuelCard key={matchup.id} matchup={matchup} />
      ))}
      {unpairedTeams(matchups, teams).map((team) => (
        <div
          key={team.teamId}
          className="flex items-center gap-4 border border-dashed border-line-bright px-5 py-6 xl:gap-6 xl:px-8 xl:py-8"
        >
          <Avatar name={team.name} src={team.avatarUrl} size={48} tone="muted" />
          <div className="min-w-0">
            <p className="truncate font-display text-2xl font-black uppercase text-ink xl:text-5xl">
              {team.name}
            </p>
            <p className="font-sans text-[12px] font-semibold uppercase tracking-[0.16em] text-ink-faint xl:text-xl">
              Sitting out this round
            </p>
            <p className="mt-1 text-sm text-ink-dim xl:text-2xl">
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
