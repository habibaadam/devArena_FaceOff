'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { useReducedMotion } from 'framer-motion';
import { ArrowRight, CalendarClock, Radio, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CompetitionStateBadge, RoundStateBadge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { FaceOffRule } from '@/components/brand-mark';
import { useCompetition } from '@/lib/hooks';
import { ROUND_PATH } from '@/lib/taxonomy';
import type { CompetitionListItem } from '@/lib/types';
import { cn } from '@/lib/cn';

const DATE = new Intl.DateTimeFormat(undefined, {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

const ADVANCE_MS = 7000;
const SWIPE_THRESHOLD_PX = 44;

/// The round strip, filled in for whichever slide is showing.
///
/// Only the active slide's detail is requested, so a participant with six open
/// competitions still costs one `/competitions/:id` call rather than six. React
/// Query keeps what it has already fetched, so sliding back is instant.
function RoundStrip({
  competitionId,
  active,
  isLive,
}: {
  competitionId: string;
  active: boolean;
  isLive: boolean;
}) {
  const { data } = useCompetition(active ? competitionId : '');

  const live = data?.rounds.find((r) => r.state === 'LIVE');
  const next = data?.rounds.find((r) => r.state === 'SCHEDULED');
  const focus = live ?? next;

  // Nothing open: say nothing. This strip used to fall back to the heading
  // "Rounds" and the line "No rounds are open right now", which landed
  // directly above RoundSchedule — also headed ROUNDS, and already showing
  // every round and its state. Two panels, one question, and the less
  // informative one on top.
  if (data && !focus) return null;

  return (
    <div
      className={cn(
        'flex flex-wrap items-center justify-between gap-x-6 gap-y-3 border-t px-4 py-3.5 sm:px-6 sm:py-4',
        isLive ? 'border-live/20 bg-live/[0.04]' : 'border-line bg-surface-2/30',
      )}
    >
      <div className="min-w-0">
        <p className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.2em] text-ink-dim">
          {isLive ? (
            <Radio aria-hidden size={13} strokeWidth={1.75} className="text-live" />
          ) : (
            <CalendarClock aria-hidden size={13} strokeWidth={1.5} />
          )}
          {!data ? 'Rounds' : live ? 'Happening now' : next ? 'Up next' : 'Rounds'}
        </p>

        {!data ? (
          <Skeleton className="mt-2 h-[1.15rem] w-48 rounded" />
        ) : focus ? (
          <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1">
            <h3 className="text-[15px] font-medium text-ink">{focus.name}</h3>
            <RoundStateBadge state={focus.state} />
            <span className="text-[13px] text-ink-faint">
              {focus._count.challenges} {focus.type === 'MCQ' ? 'questions' : 'problems'}
            </span>
          </div>
        ) : (
          <p className="mt-1.5 text-[14px] text-ink-dim">No rounds are open right now.</p>
        )}
      </div>

      {focus?.state === 'LIVE' && data?.joined && (
        <Link href={`/rounds/${focus.id}/${ROUND_PATH[focus.type]}`} className="w-full sm:w-auto">
          <Button icon={<ArrowRight />} className="w-full">
            Enter round
          </Button>
        </Link>
      )}
    </div>
  );
}

/// Short tab labels that still tell the competitions apart.
///
/// Truncation is the whole problem a tab row has: "Software Engineering
/// Face-Off" and "Software Engineering Face-Off — Season 1" both clip to
/// "Software Engineeri…", so the one thing the reader needs is the first thing
/// cut. Dropping the shared opening words puts the difference at the front
/// instead, where it survives.
///
/// Whole words only, and backed off until every label still has something in
/// it — strip "Software Engineering Face-Off" entirely and one of these two
/// becomes empty. Falls back to the full names whenever that cannot be done,
/// which includes the ordinary case of names with nothing in common.
export function tabLabels(names: string[]): string[] {
  if (names.length < 2) return names;

  const words = names.map((name) => name.split(/\s+/).filter(Boolean));
  const shortest = Math.min(...words.map((w) => w.length));

  let shared = 0;
  while (shared < shortest && words.every((w) => w[shared] === words[0][shared])) {
    shared += 1;
  }

  // Leave at least one word on the shortest name, so no label comes back empty.
  const drop = Math.min(shared, shortest - 1);
  if (drop < 1) return names;

  return words.map(
    (w, i) =>
      // A name that began with a separator after the shared words — "— Season
      // 1" — would otherwise lead with punctuation.
      w.slice(drop).join(' ').replace(/^[\s\u2013\u2014\-:·|]+/, '').trim() || names[i],
  );
}

function Slide({
  competition,
  active,
}: {
  competition: CompetitionListItem;
  active: boolean;
}) {
  const isLive = competition.state === 'LIVE';
  const closes = competition.registrationClosesAt
    ? new Date(competition.registrationClosesAt)
    : null;

  return (
    <article
      // Inert to the keyboard and to screen readers while off-screen, so tabbing
      // does not travel through three hidden slides to reach the page below.
      aria-hidden={!active}
      inert={!active}
      // min-w-0 matters here: a flex item's automatic minimum size is its
      // min-content width, so without it `shrink-0` lets a long competition
      // name or an unbreakable word make the slide WIDER than the viewport.
      // The track is clipped, so that shows up as a cut-off card rather than
      // as a scrollbar — which is why it reads as "the carousel overflows".
      className="w-full min-w-0 shrink-0"
    >
      <div
        className={cn(
          'overflow-hidden rounded-xl border bg-surface-1',
          isLive ? 'border-live/25' : 'border-line',
        )}
      >
        <FaceOffRule live={isLive} />

        {/* The tint is the whole reason this reads as "featured" rather than as
            another card: a wash that fades out before the round strip, so the
            two halves stay distinct without a second border. */}
        <div
          className={cn(
            'bg-gradient-to-br',
            isLive ? 'from-live/[0.05] via-transparent to-transparent' : 'from-brand/[0.04] via-transparent to-transparent',
          )}
        >
          <div className="flex flex-wrap items-start justify-between gap-x-6 gap-y-3.5 p-4 sm:gap-y-4 sm:p-6">
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1.5">
                {/* break-words is the other half of the slide's min-w-0: a long
                    competition name with no space in it would otherwise set the
                    slide's min-content width and push it past the screen. */}
                <h2 className="min-w-0 break-words text-xl leading-tight sm:text-2xl">
                  {competition.name}
                </h2>
                <CompetitionStateBadge state={competition.state} />
              </div>

              {competition.description && (
                <p className="mt-2 line-clamp-2 max-w-xl text-[13px] leading-relaxed text-ink-dim sm:line-clamp-none sm:text-[14px]">
                  {competition.description}
                </p>
              )}

              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] text-ink-faint">
                {typeof competition._count?.participants === 'number' && (
                  <span className="inline-flex items-center gap-1.5">
                    <Users aria-hidden size={13} strokeWidth={1.5} />
                    <span className="tabular-nums">{competition._count.participants}</span>
                    <span>{competition._count.participants === 1 ? 'entrant' : 'entrants'}</span>
                  </span>
                )}
                {closes && (
                  <span className="inline-flex items-center gap-1.5">
                    <CalendarClock aria-hidden size={13} strokeWidth={1.5} />
                    Registration closes {DATE.format(closes)}
                  </span>
                )}
              </div>
            </div>

            <div className="flex w-full shrink-0 gap-2 sm:w-auto">
              <Link href={`/leaderboard/${competition.id}`} className="flex-1 sm:flex-none">
                <Button variant="secondary" size="sm" className="w-full">
                  Standings
                </Button>
              </Link>
              <Link href={`/competitions/${competition.id}`} className="flex-1 sm:flex-none">
                <Button variant="secondary" size="sm" icon={<ArrowRight />} className="w-full">
                  Open
                </Button>
              </Link>
            </div>
          </div>
        </div>

        <RoundStrip competitionId={competition.id} active={active} isLive={isLive} />
      </div>
    </article>
  );
}

/// The competitions a participant can act on, one at a time.
///
/// A dashboard with three open seasons used to stack three full panels and push
/// everything else past the fold. Showing one and letting the rest cycle keeps
/// the page one screen tall whether there is one competition or six.
///
/// With a single competition this renders as a plain panel: no dots, no timer,
/// no swipe. A carousel of one is just a card with extra machinery.
export function CompetitionCarousel({
  competitions,
  onActiveChange,
}: {
  competitions: CompetitionListItem[];
  onActiveChange?: (competition: CompetitionListItem) => void;
}) {
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const reduceMotion = useReducedMotion();
  const touchStartX = useRef<number | null>(null);

  const count = competitions.length;
  const many = count > 1;

  // A competition finishing mid-session shortens the list; without this the
  // track would sit translated past its own end, showing nothing.
  useEffect(() => {
    if (index > count - 1) setIndex(0);
  }, [count, index]);

  // Deliberately NOT on every slide change.
  //
  // The panels below this carousel — the live round, the team, the standings —
  // all key off whichever competition is announced here. Announcing the
  // autoplay's slides meant those four panels re-pointed at a different
  // competition every seven seconds and dropped into their loading states, so
  // the whole page appeared to reload on a timer. Only a deliberate move says
  // "I want to look at this one"; the timer is just showing what exists.
  const announce = useCallback(
    (competition: CompetitionListItem) => onActiveChange?.(competition),
    [onActiveChange],
  );

  useEffect(() => {
    const first = competitions[0];
    if (first) announce(first);
    // Once, for the initial target. Later changes come from `go`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const go = useCallback(
    (next: number) => {
      const target = ((next % count) + count) % count;
      setIndex(target);
      const competition = competitions[target];
      if (competition) announce(competition);
    },
    [count, competitions, announce],
  );

  // Autoplay stops for reduced motion, for a single slide, and while the
  // participant is reading this one — hovering, focusing or mid-swipe.
  // Phones get no autoplay. The tab row makes the choice explicit, and a tab
  // that reselects itself every seven seconds reads as a bug rather than as a
  // tour. Measured in an effect, so the first render is identical on server and
  // client and only the timer depends on width.
  const [wide, setWide] = useState(false);
  useEffect(() => {
    const mq = window.matchMedia('(min-width: 640px)');
    setWide(mq.matches);
    const onChange = (e: MediaQueryListEvent) => setWide(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (!many || paused || reduceMotion || !wide) return;
    const timer = setInterval(() => setIndex((i) => (i + 1) % count), ADVANCE_MS);
    return () => clearInterval(timer);
  }, [many, paused, reduceMotion, wide, count]);

  if (count === 0) return null;

  // The index can briefly point past the end: the list shrinks during render
  // and the effect that resets it runs afterwards.
  const showing = competitions[index] ?? competitions[0];
  const labels = tabLabels(competitions.map((c) => c.name));

  return (
    <section
      aria-roledescription={many ? 'carousel' : undefined}
      aria-label={many ? 'Competitions you can enter' : undefined}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onFocusCapture={() => setPaused(true)}
      onBlurCapture={() => setPaused(false)}
      onKeyDown={(e) => {
        if (!many) return;
        if (e.key === 'ArrowRight') { e.preventDefault(); go(index + 1); }
        if (e.key === 'ArrowLeft') { e.preventDefault(); go(index - 1); }
      }}
      // Horizontal drags here belong to the carousel, not to the page. Without
      // this the browser may treat the same gesture as a pan, which is what
      // made a swipe on the carousel start the whole layout moving.
      style={{ touchAction: 'pan-y' }}
      onTouchStart={(e) => {
        setPaused(true);
        touchStartX.current = e.touches[0].clientX;
      }}
      onTouchEnd={(e) => {
        setPaused(false);
        const from = touchStartX.current;
        touchStartX.current = null;
        if (from === null || !many) return;
        const dx = e.changedTouches[0].clientX - from;
        if (Math.abs(dx) > SWIPE_THRESHOLD_PX) go(index + (dx < 0 ? 1 : -1));
      }}
    >
      {/* Phone: the showing competition on its own, with no flex track and no
          transform. A sliding track puts every other slide off to the right of
          the viewport, which is correct but leaves the layout one missing
          `min-w-0` away from dragging the whole page sideways. Rendering one
          card removes that possibility rather than containing it, and a card
          sized to the screen reads as deliberate where a swipeable strip reads
          as something that did not fit. Switching still works — the dots below,
          and the swipe handler on the section. */}
      <div className="sm:hidden">
        {many && (
          // Wraps rather than scrolls. A scrolling tab strip would put the
          // sideways movement straight back, and with two or three
          // competitions each tab gets half the screen — enough for a label
          // the shared prefix has already been taken off.
          <div role="tablist" aria-label="Competitions" className="mb-2 flex flex-wrap gap-1.5">
            {competitions.map((c, i) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={i === index}
                // The visible label is shortened; the full name goes to screen
                // readers, which have no width to run out of.
                aria-label={c.name}
                onClick={() => go(i)}
                className={cn(
                  // Exactly two per row, by arithmetic rather than by growth:
                  // half the row minus half the 6px gap. `flex-1` was fighting
                  // `basis-[42%]` — both set flex-basis, and which won came
                  // down to the order Tailwind emitted them, so the pair could
                  // total more than the row and the second tab ran off the
                  // edge. A third competition now wraps to a second line
                  // instead of squeezing three onto one.
                  'min-w-0 grow basis-[calc(50%-0.1875rem)] truncate rounded-full border px-2.5 py-2 font-mono text-[11px] font-semibold tracking-[0.04em] transition-colors',
                  i === index
                    ? 'border-brand bg-brand text-white'
                    : 'border-line bg-surface-1 text-ink-faint hover:text-ink',
                )}
              >
                {c.state === 'LIVE' && (
                  <span
                    aria-hidden
                    className={cn(
                      'mr-1.5 inline-block size-1.5 rounded-full align-middle',
                      i === index ? 'bg-white' : 'bg-live',
                    )}
                  />
                )}
                {labels[i]}
              </button>
            ))}
          </div>
        )}
        <Slide competition={showing} active />
      </div>

      {/* Tablet up: the sliding track, where there is room for the motion to
          mean something. overflow-hidden clips the off-screen slides; the track
          itself is the only thing that moves. */}
      <div className="hidden overflow-hidden sm:block">
        <div
          className={cn(
            'flex',
            reduceMotion ? '' : 'transition-transform duration-500 ease-out-expo',
          )}
          style={{ transform: `translateX(-${index * 100}%)` }}
        >
          {competitions.map((c, i) => (
            <Slide key={c.id} competition={c} active={i === index} />
          ))}
        </div>
      </div>

      {/* Hidden on a phone: the tab row above already says which competition is
          showing, and two controls for one value is one too many. */}
      {many && (
        <div className="mt-3 hidden items-center justify-center gap-2 sm:flex">
          {competitions.map((c, i) => (
            <button
              key={c.id}
              type="button"
              onClick={() => go(i)}
              aria-label={`Show ${c.name}`}
              aria-current={i === index}
              // Hit area is 32px while the dot itself is 6px. 24px is the bare
              // WCAG minimum and reads as fiddly under a thumb; the extra 8px
              // costs nothing visually because the target is invisible.
              className="group grid size-8 place-items-center"
            >
              <span
                className={cn(
                  'block h-1.5 rounded-full transition-all duration-300',
                  i === index ? 'w-5 bg-brand' : 'w-1.5 bg-line-bright group-hover:bg-ink-faint',
                )}
              />
            </button>
          ))}
        </div>
      )}
    </section>
  );
}
