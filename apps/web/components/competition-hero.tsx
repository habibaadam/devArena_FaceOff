'use client';

import Link from 'next/link';
import { useEffect, useId, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { CompetitionRulesDialog } from '@/components/competition-rules-dialog';
import { cn } from '@/lib/cn';
import type { CompetitionListItem } from '@/lib/types';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

/// Counts down to a moment, or returns null when there is nothing to count to.
///
/// Ticks once a second and stops at zero rather than going negative, so a page
/// left open across the moment itself reports "now" instead of a growing
/// positive number counting the wrong way.
function useCountdownTo(iso: string | null | undefined) {
  const [remaining, setRemaining] = useState<number | null>(null);

  useEffect(() => {
    if (!iso) {
      setRemaining(null);
      return;
    }

    const target = new Date(iso).getTime();
    const update = () => setRemaining(Math.max(0, target - Date.now()));

    update();
    const timer = setInterval(update, 1000);
    return () => clearInterval(timer);
  }, [iso]);

  if (remaining === null) return null;

  return {
    days: Math.floor(remaining / 86_400_000),
    hours: Math.floor(remaining / 3_600_000) % 24,
    minutes: Math.floor(remaining / 60_000) % 60,
    seconds: Math.floor(remaining / 1000) % 60,
    done: remaining === 0,
  };
}

/// What this competition is asking of the reader right now.
///
/// Driven entirely by state and the registration window, because a competition
/// is created weeks before it runs and spends most of that time with half its
/// fields unset. Nothing here assumes a value exists.
function stance(competition: CompetitionListItem, joined: boolean) {
  const now = Date.now();
  const opens = competition.registrationOpensAt
    ? new Date(competition.registrationOpensAt).getTime()
    : null;
  const closes = competition.registrationClosesAt
    ? new Date(competition.registrationClosesAt).getTime()
    : null;

  if (competition.state === 'LIVE') {
    return {
      label: 'Live now',
      hot: true,
      cta: joined ? 'Continue competing' : null,
      countdownTo: null,
      countdownLabel: null,
    };
  }

  if (competition.state === 'COMPLETED' || competition.state === 'ARCHIVED') {
    return { label: 'Finished', hot: false, cta: null, countdownTo: null, countdownLabel: null };
  }

  // Not open yet: the honest thing to show is when it will be, not a button
  // that cannot do anything.
  if (!opens || opens > now) {
    return {
      label: 'Opening soon',
      hot: false,
      cta: null,
      countdownTo: competition.registrationOpensAt ?? null,
      countdownLabel: 'Registration opens in',
    };
  }

  if (closes && closes < now) {
    return {
      label: 'Registration closed',
      hot: false,
      cta: null,
      countdownTo: null,
      countdownLabel: null,
    };
  }

  return {
    label: 'Registration open',
    hot: true,
    cta: joined ? 'View competition' : 'Register your team',
    countdownTo: competition.registrationClosesAt ?? null,
    countdownLabel: 'Registration closes in',
  };
}

/// The competition, at the top of the dashboard.
///
/// A cover with the words under it rather than on it, in one rounded panel. The
/// cover is whatever the organizer uploaded, so nothing is laid over it:
/// contrast is a property of the surface the words sit on, and the artwork is
/// never darkened to make them legible.
///
/// Works without a cover, without a description and without dates, because
/// that is what a competition looks like for most of its life.
export function CompetitionHero({
  competition,
  joined = false,
}: Readonly<{
  competition: CompetitionListItem;
  joined?: boolean;
}>) {
  const [rulesOpen, setRulesOpen] = useState(false);
  const titleId = useId();
  const here = stance(competition, joined);
  const countdown = useCountdownTo(here.countdownTo);

  // The last word takes the accent. Works for any name an organizer types,
  // where highlighting a chosen word would not.
  const words = competition.name.trim().split(/\s+/);
  const lead = words.slice(0, -1).join(' ');
  const tail = words[words.length - 1];

  const facts = [
    here.label,
    competition.registrationOpensAt
      ? `Opens ${DATE.format(new Date(competition.registrationOpensAt))}`
      : null,
  ].filter(Boolean) as string[];

  return (
    <section aria-labelledby={titleId} className="mb-10">
      <div className="feature-card">
        {competition.coverUrl ? (
          /* The cover is an organizer-supplied URL, not a bundled asset, so
             next/image would need every possible host allow-listed at build
             time. */
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={competition.coverUrl}
            alt=""
            // Above the fold, so it is told to compete with the stylesheet
            // rather than wait behind it. Browsers fetch images at Low
            // priority by default and only promote them once layout proves
            // they are visible, which is why the page arrives before its
            // cover. lazy would make this strictly worse.
            fetchPriority="high"
            decoding="async"
            /* Two viewports, two opposite problems, so two behaviours.
               On a phone the box is near-square and a wide cover lost about
               46% of its WIDTH to object-cover, which is the subject itself.
               Intrinsic height there costs nothing: a 2.39:1 cover is only
               ~163px tall at 390px wide. From sm up the box is far wider than
               it is tall, so a capped height crops the top and bottom instead,
               which a landscape cover survives, and it keeps the band from
               running to ~460px on a desktop. Centred, with no per-image magic
               number. */
            className="block h-auto w-full object-cover object-center sm:h-[260px] lg:h-[300px]"
          />
        ) : (
          // No artwork yet. Soft light and a dot grid in the brand's colour
          // rather than a grey box, so a competition looks deliberate from the
          // day it is created.
          <div
            aria-hidden
            className="cover-placeholder aspect-[1122/470] w-full sm:aspect-auto sm:h-[260px] lg:h-[300px]"
          />
        )}

        {/* Under the picture, not on it. */}
        <div className="grid items-end gap-x-8 gap-y-6 border-t border-line p-5 sm:p-8 lg:grid-cols-[minmax(0,1fr)_auto]">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.18em] text-ink-dim uppercase">
              {here.hot && (
                <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-brand-bright" />
              )}
              {here.label}
            </p>

            <h2
              id={titleId}
              className="mt-3 max-w-[20ch] font-display text-[clamp(1.7rem,3.6vw,2.7rem)] leading-[1.02] font-extrabold tracking-[-0.04em] text-balance"
            >
              {lead && <>{lead} </>}
              <span className="text-live">{tail}</span>
            </h2>

            {competition.description && (
              <p className="mt-3 max-w-[56ch] text-[15px] leading-relaxed text-ink-dim">
                {competition.description}
              </p>
            )}

            <div className="mt-5 flex flex-wrap gap-2">
              {facts.map((fact, i) => (
                <span
                  key={fact}
                  className={cn(
                    'inline-flex items-center rounded-full border px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] uppercase',
                    i === 0 && here.hot
                      ? 'border-brand-bright bg-brand/10 text-brand-bright'
                      : 'border-line-bright text-ink-dim',
                  )}
                >
                  {fact}
                </span>
              ))}
            </div>
          </div>

          <div className="flex flex-wrap gap-3 lg:justify-end">
            {here.cta && (
              <Link
                href={`/competitions/${competition.id}`}
                className="inline-flex h-12 items-center gap-2.5 rounded-full border border-brand bg-brand px-6 text-[15px] font-semibold text-white transition-[transform,background-color,border-color] duration-300 hover:border-brand-bright hover:bg-brand-bright active:translate-y-px active:scale-[0.98]"
              >
                {here.cta}
                <ArrowRight aria-hidden size={16} strokeWidth={2} />
              </Link>
            )}

            <button
              type="button"
              onClick={() => setRulesOpen(true)}
              className="inline-flex h-12 items-center rounded-full border border-line-bright px-6 text-[15px] font-semibold text-ink transition-[transform,border-color] duration-300 hover:border-brand-bright active:translate-y-px active:scale-[0.98]"
            >
              Read the rules
            </button>
          </div>
        </div>

        {countdown && !countdown.done && here.countdownLabel && (
          <div className="flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line px-5 py-4 sm:px-8">
            <span className="font-mono text-[11px] tracking-[0.18em] text-ink-faint uppercase">
              {here.countdownLabel}
            </span>

            <div className="flex" role="timer" aria-label={here.countdownLabel}>
              {(
                [
                  [countdown.days, 'D'],
                  [countdown.hours, 'H'],
                  [countdown.minutes, 'M'],
                  [countdown.seconds, 'S'],
                ] as const
              ).map(([value, unit], i) => (
                <span
                  key={unit}
                  className={cn('min-w-16 px-4', i === 0 ? 'pl-0' : 'border-l border-line')}
                >
                  <b className="block font-mono text-[28px] leading-none font-medium tracking-[-0.05em] tabular-nums">
                    {String(value).padStart(2, '0')}
                  </b>
                  <span className="font-mono text-[10px] tracking-[0.16em] text-ink-faint">
                    {unit}
                  </span>
                </span>
              ))}
            </div>
          </div>
        )}
      </div>

      <CompetitionRulesDialog
        competition={competition}
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
      />
    </section>
  );
}
