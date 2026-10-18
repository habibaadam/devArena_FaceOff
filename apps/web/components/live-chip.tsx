'use client';

import { ArrowRight } from 'lucide-react';
import { useLiveCompetitions } from '@/components/live-competition-provider';

/// The way in to the audience display, when there is one.
///
/// It sits in the landing header rather than in the hero, so the eyebrow below
/// stays what it has always been. Renders nothing the rest of the time, which
/// is most of the time — a header that keeps a dead "watch live" control is
/// worse than one that grows a live control for the hours it means something.
///
/// Shows the first live competition only. The header is chrome, not a list.
export function LiveChip() {
  const competitions = useLiveCompetitions();
  const live = competitions?.[0];

  if (!live) return null;

  return (
    /* A plain anchor, not next/link: the audience display is a different kind
       of page — full-bleed, no chrome, often on a second screen — and a hard
       navigation is the honest thing for it. */
    <a
      href={`/competitions/${live.slug}/live`}
      className="group inline-flex h-9 items-center gap-2 rounded-full border border-live/40 bg-live/[0.07] px-3 font-mono text-[11px] uppercase tracking-[0.14em] text-ink backdrop-blur-sm transition-colors hover:border-live/70 hover:bg-live/[0.12]"
    >
      <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-live" />
      {/* Not text-live: #d95f00 is 3.57:1 on the light field, and this is
          11px. The dot, the fill and the border already say live, and none of
          them is text. */}
      <span className="font-semibold">Live</span>
      <span className="hidden max-w-[22ch] truncate text-ink-dim sm:inline">{live.name}</span>
      <ArrowRight
        aria-hidden
        size={13}
        strokeWidth={2}
        className="text-ink-faint transition-transform group-hover:translate-x-0.5 group-hover:text-live"
      />
    </a>
  );
}
