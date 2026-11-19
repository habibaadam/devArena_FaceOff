'use client';

import { Fragment } from 'react';
import { useLiveCompetitions } from '@/components/live-competition-provider';

/// The moving strip under the hero.
///
/// Carries what is running when something is, and what the season is when
/// nothing is — so the band is never a dead ornament, and never claims a
/// competition that does not exist.
///
/// Duplicated once in the markup because the track slides by exactly half its
/// width: the second copy is what makes the loop seamless, and it is aria-hidden
/// so a screen reader hears the line once. Spacing is padding on each copy, not
/// a gap on the track, so half the track is exactly one copy and the loop has
/// no seam.
export function LiveBand() {
  const competitions = useLiveCompetitions();
  const live = competitions?.[0];

  const items = live
    ? [
        `${live.name} is live`,
        live.currentRound ? `${live.currentRound} in progress` : 'Round in progress',
        `${live.competitors} competing`,
        'Watch the standings move. No account needed',
      ]
    : [
        'Season 1 · Akwannya Hub',
        'Six rounds across three weeks',
        'Teams head to head',
        'Scored on the server, every time',
      ];

  return (
    <div className="band">
      <div className="band-track">
        {[0, 1].map((copy) => (
          <div
            key={copy}
            aria-hidden={copy === 1 || undefined}
            className="flex shrink-0 items-center gap-10 pr-10"
          >
            {items.map((item) => (
              <Fragment key={item}>
                <span className="font-mono text-[12px] font-medium uppercase tracking-[0.16em] whitespace-nowrap text-ink-faint">
                  {item}
                </span>
                <span aria-hidden className="size-1 shrink-0 rounded-full bg-brand-bright" />
              </Fragment>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
