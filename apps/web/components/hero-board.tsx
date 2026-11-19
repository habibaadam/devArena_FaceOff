'use client';

import { useArenaStandings } from '@/lib/use-arena-standings';
import { cn } from '@/lib/cn';

/// Height of one standings row. Rows are placed by index times this, so the
/// list can re-sort by moving rows instead of re-ordering the markup.
const ROW_PX = 58;

/// The contest side of the hero: a board with teams on it, in a glass panel.
///
/// Rows are absolutely placed and move by transform only, so when the order
/// changes a team slides to its new place and its bar rescales, rather than the
/// list snapping. Animating transform keeps this on the compositor. With reduced
/// motion the transition is off and the board simply updates.
///
/// `useArenaStandings` returns the real standings when a competition is running
/// and the same fictional five the arena illustration has always used when one
/// is not, so the half is never empty. The heading is the part that stays
/// honest: the band below and the chip in the header both appear only when
/// something is genuinely live, so this says which it is rather than
/// contradicting them on the same screen.
export function HeroBoard() {
  const { teams, live, label } = useArenaStandings();
  const top = teams.reduce((max, team) => Math.max(max, team.score), 0);

  return (
    <div className="glass-panel">
      {/* Stacked on a phone, side by side from `sm`: the label and the
          competition name do not both fit on one line at that width, and
          letting them wrap split each into two ragged lines. */}
      <div className="flex flex-col items-start gap-1 border-b border-line pb-4 sm:flex-row sm:items-baseline sm:justify-between sm:gap-4">
        <span className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.16em] whitespace-nowrap text-brand-bright uppercase sm:tracking-[0.2em]">
          {live && (
            <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-brand-bright" />
          )}
          {live ? 'Happening now' : 'Team standings'}
        </span>
        <span className="max-w-full truncate font-mono text-[12.5px] tabular-nums text-ink-dim">
          {live ? label.replace(/^LIVE · /, '') : 'Example'}
        </span>
      </div>

      <ol
        className="relative m-0 list-none p-0"
        style={{ height: teams.length * ROW_PX }}
      >
        {teams.map((team, index) => (
          <li
            key={team.id}
            style={{ height: ROW_PX, transform: `translateY(${index * ROW_PX}px)` }}
            className="absolute inset-x-0 top-0 grid grid-cols-[28px_minmax(0,1fr)_4.5rem] items-center gap-4 border-b border-line transition-transform duration-900 ease-out-expo motion-reduce:transition-none"
          >
            <span
              className={cn(
                'font-mono text-[12px] tabular-nums',
                index === 0 ? 'text-brand-bright' : 'text-ink-faint',
              )}
            >
              {String(index + 1).padStart(2, '0')}
            </span>

            <span className="min-w-0">
              <span
                className={cn(
                  'block truncate text-[15px] tracking-[-0.01em]',
                  index === 0 ? 'font-semibold' : 'font-medium',
                )}
              >
                {team.name}
              </span>
              <span className="mt-2 block h-0.75 overflow-hidden rounded-full bg-line">
                <span
                  className={cn(
                    'block h-full origin-left rounded-full transition-transform duration-900 ease-out-expo motion-reduce:transition-none',
                    index === 0 ? 'bg-brand-bright' : 'bg-ink-faint',
                  )}
                  style={{ transform: `scaleX(${top > 0 ? Math.max(0.04, (team.score / top) * 0.94) : 0})` }}
                />
              </span>
            </span>

            <span
              className={cn(
                // A fixed-width column, right-aligned, so every row's bar ends
                // at the same place however many digits a score has.
                'text-right font-mono text-[18px] tabular-nums tracking-[-0.03em]',
                index === 0 ? 'text-ink' : 'text-ink-dim',
              )}
            >
              {team.score.toLocaleString()}
            </span>
          </li>
        ))}
      </ol>

      {live && (
        <p className="mt-5 max-w-[32ch] text-[14px] leading-relaxed text-ink-dim">
          Watch the standings move in real time. No account needed.
        </p>
      )}
    </div>
  );
}
