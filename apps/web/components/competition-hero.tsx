'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { ArrowRight } from 'lucide-react';
import { CompetitionRulesDialog } from '@/components/competition-rules-dialog';
import { cn } from '@/lib/cn';
import type { CompetitionListItem } from '@/lib/types';

const DATE = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short' });

/// For words printed straight onto the cover, where the photograph underneath
/// is whatever the organizer uploaded and may be light exactly where the text
/// falls. Applied per element rather than to the overlay: inherited, it also
/// landed behind the buttons, and a dark shadow under near-black text on an
/// orange fill reads as a smudge.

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
/// A full-bleed cover with the words on the photograph and the detail beneath
/// it. The scrim is bottom-weighted rather than drawn in from one side: cover
/// art is usually a composition, and a side scrim deletes half of whatever it
/// was. Darkening only the strip the text sits on leaves the picture intact.
///
/// Works without a cover, without a description and without dates, because
/// that is what a competition looks like for most of its life.
export function CompetitionHero({
  competition,
  joined = false,
}: {
  competition: CompetitionListItem;
  joined?: boolean;
}) {
  const [rulesOpen, setRulesOpen] = useState(false);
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
    competition.maxTeamSize ? `Teams of up to ${competition.maxTeamSize}` : null,
  ].filter(Boolean) as string[];

  return (
    <section className="mb-6">
      <div className="relative overflow-hidden border border-line bg-surface-2">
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
               46% of its WIDTH to object-cover — the subject itself. Intrinsic
               height there costs nothing: a 2.39:1 cover is only ~163px tall
               at 390px wide. From sm up the box is far wider than it is tall,
               so a capped height crops the top and bottom instead, which a
               landscape cover survives — and it keeps the band from running to
               ~460px on a desktop. Centred, with no per-image magic number. */
            className="block h-auto w-full object-cover object-center sm:h-[300px] lg:h-[340px]"
          />
        ) : (
          // No artwork yet. The brand's own geometry rather than a grey box, so
          // a competition looks deliberate from the day it is created.
          <div
            aria-hidden
            className="aspect-[1122/470] w-full bg-surface-2 sm:aspect-auto sm:h-[300px] lg:h-[340px]"
            style={{
              backgroundImage:
                'linear-gradient(115deg, var(--color-brand-deep) 0%, var(--color-surface-2) 46%, var(--color-surface-2) 54%, color-mix(in srgb, var(--color-live) 30%, var(--color-surface-2)) 100%)',
            }}
          />
        )}

        {/* Under the picture, not on it. Contrast is then a property of the
            surface rather than something a gradient has to rescue — and the
            artwork is never darkened to make the words legible. */}
        <div className="border-t border-line bg-surface-1 p-5 sm:p-7">
          <p
            className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em]"
          >
            {here.hot && (
              <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-live-soft" />
            )}
            <span className={here.hot ? 'text-live' : 'text-ink-faint'}>{here.label}</span>
          </p>

          <h2
            className="mt-2 max-w-[20ch] font-display text-[clamp(1.35rem,3vw,2.1rem)] leading-[1.02] font-black tracking-[-0.025em] text-balance uppercase"
          >
            {lead && <>{lead} </>}
            <span className="text-live">{tail}</span>
          </h2>

          {competition.description && (
            <p
              className="mt-2 max-w-[56ch] text-[14px] leading-relaxed text-ink-dim"
              >
              {competition.description}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-3">
            <div className="flex flex-wrap gap-2">
              {facts.map((fact, i) => (
                <span
                  key={fact}
                  className={cn(
                    'inline-flex items-center border px-2.5 py-1 font-mono text-[10.5px] uppercase tracking-[0.13em]',
                    i === 0 && here.hot
                      ? 'border-live/45 bg-live/10 text-live'
                      : 'border-line bg-surface-2 text-ink-dim',
                  )}
                >
                  {fact}
                </span>
              ))}
            </div>

            <div className="flex flex-wrap gap-2.5 sm:ml-auto">
              {here.cta && (
                <Link
                  href={`/competitions/${competition.id}`}
                  className="inline-flex items-center gap-2 border border-live bg-live px-5 py-2.5 font-mono text-[11px] font-semibold tracking-[0.14em] uppercase text-white transition-opacity hover:opacity-90"
                >
                  {here.cta}
                  <ArrowRight aria-hidden size={14} strokeWidth={2.5} />
                </Link>
              )}

              <button
                type="button"
                onClick={() => setRulesOpen(true)}
                className="inline-flex items-center border border-line bg-surface-2 px-5 py-2.5 font-mono text-[11px] font-semibold tracking-[0.14em] uppercase text-ink transition-colors hover:bg-surface-3"
              >
                Read the rules
              </button>
            </div>
          </div>
        </div>
      </div>

      {countdown && !countdown.done && here.countdownLabel && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-3 border border-t-0 border-line bg-surface-1 px-5 py-3">
          <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-faint">
            {here.countdownLabel}
          </span>

          <div className="flex gap-1.5">
            {(
              [
                [countdown.days, 'D'],
                [countdown.hours, 'H'],
                [countdown.minutes, 'M'],
                [countdown.seconds, 'S'],
              ] as const
            ).map(([value, unit]) => (
              <span
                key={unit}
                className="min-w-[56px] border border-line bg-surface-2 px-1 py-1.5 text-center"
              >
                <b className="block font-display text-[22px] leading-none font-black tabular-nums">
                  {String(value).padStart(2, '0')}
                </b>
                <span className="mt-0.5 block font-mono text-[9px] tracking-[0.16em] text-ink-faint">
                  {unit}
                </span>
              </span>
            ))}
          </div>
        </div>
      )}

      <CompetitionRulesDialog
        competition={competition}
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
      />
    </section>
  );
}
