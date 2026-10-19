'use client';

import { useArenaStandings } from '@/lib/use-arena-standings';
import { cn } from '@/lib/cn';

/// The contest side of the hero: a board with teams on it.
///
/// Not boxed. The pane it sits in is already a territory with its own ground,
/// so a bordered panel inside it draws a second edge around something that was
/// already separated — rules between rows and one under the heading are enough.
///
/// `useArenaStandings` returns the real standings when a competition is running
/// and the same fictional five the arena illustration has always used when one
/// is not, so the half is never empty. The heading is the part that stays
/// honest: the band above and the chip in the header both appear only when
/// something is genuinely live, so this says which it is rather than
/// contradicting them on the same screen.
export function HeroBoard() {
  const { teams, live, label } = useArenaStandings();

  return (
    <div>
      <div className="flex items-baseline justify-between gap-4 border-b border-line pb-3">
        <span className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.2em] text-live uppercase">
          {live && (
            <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-live" />
          )}
          {live ? 'Happening now' : 'Team standings'}
        </span>
        <span className="font-mono text-[12.5px] tabular-nums text-ink-dim">
          {live ? label.replace(/^LIVE · /, '') : 'Example'}
        </span>
      </div>

      <ol className="m-0 list-none p-0">
        {teams.map((team, index) => (
          <li
            key={team.id}
            className="grid grid-cols-[28px_1fr_auto] items-center gap-4 border-b border-line py-3"
          >
            <span
              className={cn(
                'font-mono text-[12px] tabular-nums',
                index === 0 ? 'text-live-soft' : 'text-ink-faint',
              )}
            >
              {String(index + 1).padStart(2, '0')}
            </span>

            <span
              className={cn(
                'min-w-0 truncate text-[14.5px]',
                index === 0 ? 'font-semibold' : '',
              )}
            >
              {team.name}
            </span>

            <span
              className={cn(
                'font-mono text-[14px] tabular-nums',
                index === 0 ? 'text-live-soft' : '',
              )}
            >
              {team.score.toLocaleString()}
            </span>
          </li>
        ))}
      </ol>

      {live && (
        <p className="mt-6 max-w-[32ch] text-[14px] leading-relaxed text-ink-dim">
          Watch the standings move in real time. No account needed.
        </p>
      )}
    </div>
  );
}
