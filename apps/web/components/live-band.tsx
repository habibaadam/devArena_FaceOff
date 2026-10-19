'use client';

import { useLiveCompetitions } from '@/components/live-competition-provider';

/// The scoreboard strip across the top of the page.
///
/// Carries what is running when something is, and what the season is when
/// nothing is — so the band is never a dead ornament, and never claims a
/// competition that does not exist.
///
/// Duplicated once in the markup because the track slides by exactly half its
/// width: the second copy is what makes the loop seamless, and it is aria-hidden
/// so a screen reader hears the line once.
export function LiveBand() {
  const competitions = useLiveCompetitions();
  const live = competitions?.[0];

  const items = live
    ? [
        `${live.name} is live`,
        live.currentRound ? `${live.currentRound} in progress` : 'Round in progress',
        `${live.competitors} competing`,
        'Watch the standings move — no account needed',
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
            className="flex shrink-0 gap-10"
          >
            {items.map((item) => (
              <span
                key={item}
                className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] whitespace-nowrap"
              >
                <span aria-hidden className="mr-2.5 opacity-50">
                  {'///'}
                </span>
                {item}
              </span>
            ))}
          </div>
        ))}
      </div>
    </div>
  );
}
