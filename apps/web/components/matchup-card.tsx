'use client';

import { cn } from '@/lib/cn';
import type { Matchup, MatchupSide } from '@/lib/types';

/// One statistic drawn as a tug-of-war: the divider sits where the two values
/// balance, so the shape of the bar is the margin. `lowerWins` inverts the fill
/// for time, where a smaller number is the better one — without it the same
/// visual language would mean opposite things on different rows.
function Stat({
  label,
  a,
  b,
  lowerWins = false,
  main = false,
}: {
  label: string;
  a: number | null;
  b: number | null;
  lowerWins?: boolean;
  main?: boolean;
}) {
  const known = a !== null && b !== null;
  const total = known ? a + b : 0;
  let share = known && total > 0 ? (a / total) * 100 : 50;
  if (known && lowerWins) share = 100 - share;
  share = Math.max(10, Math.min(90, share));

  const level = !known || a === b;
  const aLeads = known && (lowerWins ? a < b : a > b);
  const margin = known ? Math.abs(a - b) : 0;

  const value = (v: number | null, leads: boolean) => (
    <span
      className={cn(
        'font-mono tabular-nums font-semibold',
        main ? 'text-[19px]' : 'text-[13px]',
        level ? 'text-ink-dim' : leads ? 'text-ink' : 'text-ink-faint',
      )}
    >
      {v === null ? '-' : v}
    </span>
  );

  return (
    <div className={cn('border-b border-line py-2.5 last:border-b-0', main && 'bg-surface-2/60')}>
      <div className="grid grid-cols-[56px_1fr_56px] items-center gap-3 px-4">
        {value(a, aLeads)}
        <div
          className={cn(
            'relative flex overflow-hidden border border-line bg-surface-2',
            main ? 'h-[30px]' : 'h-[11px]',
          )}
        >
          <div
            className="border-r-2 border-brand bg-brand/30 transition-[flex-grow] duration-700 ease-out motion-reduce:transition-none"
            style={{ flexGrow: share }}
          />
          <div
            className="bg-live/25 transition-[flex-grow] duration-700 ease-out motion-reduce:transition-none"
            style={{ flexGrow: 100 - share }}
          />
          {main && known && (
            <span
              className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap border border-line bg-surface-1 px-1.5 py-0.5 font-mono text-[10px] font-bold tracking-wider"
              style={{ left: `${share}%` }}
            >
              {margin === 0 ? 'Level' : `+${margin}`}
            </span>
          )}
        </div>
        <span className="text-right">{value(b, !level && !aLeads)}</span>
      </div>
      <div className="mt-1.5 text-center font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint">
        {label}
      </div>
    </div>
  );
}

function Side({ team, align }: { team: MatchupSide; align: 'left' | 'right' }) {
  return (
    <div className={cn('min-w-0 px-4 py-3.5', align === 'right' && 'text-right')}>
      <div
        className={cn(
          // break-words, because team names are typed by participants. min-w-0
          // on the wrapper lets the column shrink, but a flex/grid item's
          // min-content width is still its LONGEST WORD — so "TRACEBACKS" in a
          // 112px column pushes the card past the viewport and the whole page
          // scrolls sideways. Only breaking makes the min-content width small.
          'font-display text-[clamp(0.95rem,2.4vw,1.25rem)] font-black uppercase leading-tight tracking-[-0.02em] break-words',
          align === 'left' ? 'text-brand-bright' : 'text-live',
        )}
      >
        {team.name}
      </div>
      <div className="mt-1 font-mono text-[11px] text-ink-faint">
        {team.members} competing
      </div>
    </div>
  );
}

export function MatchupCard({
  matchup,
  roundName,
  live = false,
  badge,
}: {
  matchup: Matchup;
  roundName?: string;
  live?: boolean;
  /// Centre badge override. Defaults to 'live' when `live` is set, else the fixture state.
  badge?: 'live' | 'versus';
}) {
  const { a, b } = matchup;
  // Nothing scored on either side yet: show the fixture, not a fabricated draw.
  const started = a.score > 0 || b.score > 0 || a.solved > 0 || b.solved > 0;

  return (
    <div className="border border-line bg-surface-1">
      <div className="grid grid-cols-[1fr_auto_1fr] items-center border-b border-line">
        <Side team={a} align="left" />
        <div className="grid h-full place-items-center border-x border-line px-3">
          {(badge ?? (live ? 'live' : null)) === 'live' ? (
            <span className="inline-flex items-center gap-1.5 border border-live/45 bg-live/10 px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-live">
              <span className="size-1.5 rounded-full bg-live motion-safe:animate-pulse" />
              Live
            </span>
          ) : (
            <span className="border border-line px-2 py-1 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-ink-faint">
              {badge === 'versus' ? 'VS' : started ? 'Decided' : 'Up next'}
            </span>
          )}
        </div>
        <Side team={b} align="right" />
      </div>

      <Stat label="Score" a={started ? a.score : null} b={started ? b.score : null} main />
      <Stat label="Solved" a={started ? a.solved : null} b={started ? b.solved : null} />

      {roundName && (
        <div className="flex items-center justify-between gap-3 border-t border-line px-4 py-2.5">
          <span className="font-mono text-[11px] text-ink-faint">{roundName}</span>
          <span className="font-mono text-[11px] text-ink-faint">
            {started ? (badge === 'versus' ? 'Updated' : 'Updated live') : 'Not started'}
          </span>
        </div>
      )}
    </div>
  );
}

/// Shown when the viewer's team has no opponent this round. With an odd number
/// of teams this is the common case, so it is a designed state rather than a gap.
export function NoMatchup({ roundName }: { roundName?: string }) {
  return (
    <div className="border border-line bg-surface-1 px-4 py-6 text-center">
      <p className="font-display text-[15px] font-semibold tracking-[-0.01em]">
        No fixture this round
      </p>
      <p className="mx-auto mt-1.5 max-w-[42ch] text-[13px] leading-relaxed text-ink-dim">
        Your team has not been drawn against anyone
        {roundName ? ` in ${roundName}` : ''}. You are still scored, and your points
        still count towards the standings.
      </p>
    </div>
  );
}
