'use client';

import { use, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { ChevronUp, Circle, Users } from 'lucide-react';
import { Providers } from '@/components/providers';
import { useQuery } from '@tanstack/react-query';
import { MatchupCard } from '@/components/matchup-card';
import {
  publicApi,
  type EventsPayload,
  type LivePayload,
  type StandingsPayload,
  type TickerEvent,
} from '@/lib/public-api';
import { formatScore } from '@/lib/score-format';
import { cn } from '@/lib/cn';

/// Fast enough to feel live on a screen people are watching, slow enough that a
/// hall of spectators does not exhaust the shared per-IP rate limit.
const POLL_MS = 4_000;
const SHOWN = 10;

function Clock({ ms }: { ms: number }) {
  const total = Math.floor(ms / 1000);
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return <>{h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`}</>;
}

/// How the field is doing, which replaces the single countdown the original
/// design assumed.
///
/// Every competitor now runs their own clock, so there is no shared number to
/// put on a screen. "Fourteen still working" is the better thing to show
/// anyway: it visibly thins out as the round goes on, which a fixed countdown
/// never does.
function Field({ field }: { field: NonNullable<LivePayload['field']> }) {
  const [remaining, setRemaining] = useState(field.longestRemainingMs);

  // Ticks locally between polls so the number does not sit frozen for four
  // seconds at a time on a screen people are staring at.
  useEffect(() => setRemaining(field.longestRemainingMs), [field.longestRemainingMs]);

  const ticking = remaining !== null;
  useEffect(() => {
    if (!ticking) return;
    const t = setInterval(
      () => setRemaining((r) => (r === null ? null : Math.max(0, r - 1000))),
      1000,
    );
    return () => clearInterval(t);
  }, [ticking]);

  const stat = (value: number, label: string, tone: string) => (
    <div>
      <p className={cn('font-mono text-5xl tabular-nums leading-none xl:text-6xl', tone)}>
        {value}
      </p>
      <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-faint xl:text-[13px]">
        {label}
      </p>
    </div>
  );

  return (
    <div className="flex flex-wrap items-end gap-10 xl:gap-14">
      {stat(field.working, 'still working', 'text-live')}
      {stat(field.finished, 'finished', 'text-brand')}
      {stat(field.notStarted, 'not started', 'text-ink-dim')}

      {remaining !== null && (
        <div className="ml-auto text-right">
          <p className="font-mono text-5xl tabular-nums leading-none text-ink xl:text-6xl">
            <Clock ms={remaining} />
          </p>
          <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-faint xl:text-[13px]">
            longest remaining
          </p>
        </div>
      )}
    </div>
  );
}

function Standings({
  rows,
  deltas,
}: {
  rows: { key: string; rank: number; name: string; score: number; detail: string; avatarUrl?: string | null }[];
  deltas: Map<string, number>;
}) {
  const reduceMotion = useReducedMotion();
  const medal = ['text-medal-gold', 'text-medal-silver', 'text-medal-bronze'];

  return (
    <ol className="space-y-2">
      <AnimatePresence initial={false}>
        {rows.slice(0, SHOWN).map((row, i) => {
          const moved = deltas.get(row.key) ?? 0;

          return (
            <motion.li
              key={row.key}
              // Rows slide between positions rather than snapping. On a big
              // screen this is the whole difference between a scoreboard and a
              // spreadsheet — an overtake should be something you see happen.
              layout={reduceMotion ? false : 'position'}
              transition={{ type: 'spring', stiffness: 420, damping: 36 }}
              className={cn(
                'flex items-center gap-5 rounded-xl border px-5 py-4 xl:px-6 xl:py-5',
                i === 0 ? 'border-medal-gold/40 bg-medal-gold/[0.06]' : 'border-line bg-surface-1',
              )}
            >
              <span
                className={cn(
                  'w-10 shrink-0 text-center font-mono text-3xl tabular-nums xl:text-4xl',
                  medal[i] ?? 'text-ink-faint',
                )}
              >
                {row.rank}
              </span>

              {row.avatarUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={row.avatarUrl}
                  alt=""
                  width={56}
                  height={56}
                  loading="lazy"
                  decoding="async"
                  referrerPolicy="no-referrer"
                  className="size-12 shrink-0 rounded-full object-cover xl:size-14"
                />
              ) : (
                <span className="grid size-12 shrink-0 place-items-center rounded-full bg-brand/15 font-mono text-xl text-brand xl:size-14">
                  {row.name.charAt(0).toUpperCase()}
                </span>
              )}

              <span className="min-w-0 flex-1">
                <span className="block truncate text-2xl text-ink xl:text-3xl">{row.name}</span>
                <span className="block text-[13px] text-ink-faint xl:text-[15px]">{row.detail}</span>
              </span>

              {/* An overtake is the most interesting thing that happens in a
                  competition, and nothing announced it before. */}
              {moved > 0 && (
                <motion.span
                  initial={{ opacity: 0, y: 6 }}
                  animate={{ opacity: 1, y: 0 }}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-success/40 bg-success/10 px-2.5 py-1 font-mono text-[13px] text-success"
                >
                  <ChevronUp aria-hidden size={14} strokeWidth={2.5} />
                  {moved}
                </motion.span>
              )}

              <span className="w-24 shrink-0 text-right font-mono text-3xl tabular-nums text-ink xl:w-28 xl:text-4xl">
                {formatScore(row.score)}
              </span>
            </motion.li>
          );
        })}
      </AnimatePresence>
    </ol>
  );
}

function Ticker({ events }: { events: TickerEvent[] }) {
  const reduceMotion = useReducedMotion();
  if (events.length === 0) return null;

  return (
    <div className="space-y-2">
      <AnimatePresence initial={false}>
        {events.slice(0, 6).map((e) => (
          <motion.p
            key={e.id}
            layout={reduceMotion ? false : 'position'}
            initial={reduceMotion ? false : { opacity: 0, x: 24 }}
            animate={{ opacity: 1, x: 0 }}
            className="truncate rounded-lg border border-line bg-surface-1 px-4 py-3 text-[15px] text-ink-dim xl:text-[17px]"
          >
            <span className="text-ink">{e.team?.name ?? e.who}</span> solved{' '}
            <span className="text-brand">{e.challenge}</span>
          </motion.p>
        ))}
      </AnimatePresence>
    </div>
  );
}

function Display({ slug }: { slug: string }) {
  // Null until the payload says what this competition is about. Nobody is at
  // the keyboard of a projector, so the board it opens on is the board the hall
  // watches all evening — it has to be right without a click.
  const [chosen, setChosen] = useState<'individual' | 'teams' | null>(null);

  const live = useQuery({
    queryKey: ['public-live', slug],
    queryFn: ({ signal }) => publicApi<LivePayload>(`/competitions/${slug}/live`, signal),
    refetchInterval: POLL_MS,
    // A projector in a hall is often a background tab. This is the one place
    // that must keep updating anyway.
    refetchIntervalInBackground: true,
    retry: false,
  });

  const standings = useQuery({
    queryKey: ['public-standings', slug],
    queryFn: ({ signal }) => publicApi<StandingsPayload>(`/competitions/${slug}/standings`, signal),
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: true,
    retry: false,
  });

  // Null until the first payload decides, rather than defaulting to
  // individual: on a projector the board would visibly flip a few seconds
  // after load, in front of the hall.
  const mode = chosen ?? (standings.data ? (standings.data.teamBased ? 'teams' : 'individual') : null);

  const events = useQuery({
    queryKey: ['public-events', slug],
    queryFn: ({ signal }) => publicApi<EventsPayload>(`/competitions/${slug}/events`, signal),
    refetchInterval: POLL_MS,
    refetchIntervalInBackground: true,
    retry: false,
  });

  // Rank movement is diffed between polls, because no rank history is stored.
  // It therefore resets on reload — acceptable for a display, and better than
  // pretending to have history the database does not keep.
  const previous = useRef<Map<string, number>>(new Map());
  const deltas = useRef<Map<string, number>>(new Map());

  const rows =
    mode === 'teams'
      ? (standings.data?.teams ?? []).map((t) => ({
          key: t.teamId,
          rank: t.rank,
          name: t.name,
          score: t.finalScore,
          avatarUrl: t.avatarUrl,
          detail: `${t.memberCount} ${t.memberCount === 1 ? 'member' : 'members'} · ${t.completedChallenges} solved`,
        }))
      : (standings.data?.individual ?? []).map((r) => ({
          key: r.userId,
          rank: r.rank,
          name: r.displayName,
          score: r.finalScore,
          detail: `${r.completedChallenges} solved${r.country ? ` · ${r.country}` : ''}`,
        }));

  useEffect(() => {
    for (const row of rows) {
      const before = previous.current.get(row.key);
      if (before !== undefined && before > row.rank) deltas.current.set(row.key, before - row.rank);
      previous.current.set(row.key, row.rank);
    }
  }, [rows]);

  if (live.isError) {
    return (
      <main className="grid min-h-dvh place-items-center px-6 text-center">
        <div>
          <h1 className="text-3xl">This competition is not public</h1>
          <p className="mt-3 text-ink-dim">
            An organizer has to turn on public standings before it can be shown here.
          </p>
        </div>
      </main>
    );
  }

  const competition = live.data?.competition;
  const round = live.data?.currentRound;

  return (
    <main className="min-h-dvh px-6 py-7 xl:px-12 xl:py-10">
      <header className="flex flex-wrap items-start justify-between gap-6">
        <div className="min-w-0">
          <h1 className="truncate text-4xl leading-tight xl:text-6xl">
            {competition?.name ?? '-'}
          </h1>
          {round ? (
            <p className="mt-2 inline-flex items-center gap-2.5 font-mono text-sm uppercase tracking-[0.18em] text-live xl:text-base">
              <Circle aria-hidden size={9} strokeWidth={0} className="fill-live" />
              {round.name}
            </p>
          ) : (
            <p className="mt-2 font-mono text-sm uppercase tracking-[0.18em] text-ink-faint xl:text-base">
              No round running
            </p>
          )}
        </div>

        <div className="flex gap-2">
          {(['teams', 'individual'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setChosen(m)}
              className={cn(
                'rounded-full border px-4 py-2 text-sm capitalize transition-colors xl:text-base',
                mode === m
                  ? 'border-brand/50 bg-brand/10 text-ink'
                  : 'border-line text-ink-faint hover:text-ink',
              )}
            >
              {m}
            </button>
          ))}
        </div>
      </header>

      {live.data?.field && (
        <section className="mt-8 border-y border-line py-7 xl:mt-10 xl:py-9">
          <Field field={live.data.field} />
        </section>
      )}

      {(live.data?.matchups.length ?? 0) > 0 && (
        <section className="mt-8 xl:mt-10">
          <h2 className="mb-3 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-faint xl:text-[13px]">
            {round ? `Head to head · ${round.name}` : 'The card'}
          </h2>
          {/* Three across on a projector, one on a phone. The card itself is
              sized to a dashboard panel, and at three columns on a 1080p
              display that is about the width it wants. */}
          <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
            {live.data?.matchups.map((matchup) => (
              <MatchupCard key={matchup.id} matchup={matchup} live={Boolean(round)} />
            ))}
          </div>
        </section>
      )}

      <section className="mt-8 grid gap-8 xl:mt-10 xl:grid-cols-[minmax(0,1fr)_380px] xl:gap-10">
        <div>
          {rows.length === 0 ? (
            <p className="rounded-xl border border-line bg-surface-1 px-6 py-10 text-center text-xl text-ink-faint">
              Nobody has scored yet
            </p>
          ) : (
            <Standings rows={rows} deltas={deltas.current} />
          )}
        </div>

        <aside>
          <h2 className="mb-3 font-mono text-[11px] uppercase tracking-[0.18em] text-ink-faint xl:text-[13px]">
            Just now
          </h2>
          <Ticker events={events.data?.events ?? []} />
          {(events.data?.events.length ?? 0) === 0 && (
            <p className="rounded-lg border border-line bg-surface-1 px-4 py-6 text-center text-ink-faint">
              Waiting for the first solve
            </p>
          )}

          <p className="mt-8 inline-flex items-center gap-2 font-mono text-[12px] uppercase tracking-[0.16em] text-ink-faint">
            <Users aria-hidden size={13} strokeWidth={1.5} />
            {live.data?.field?.enrolled ?? 0} competing
          </p>
        </aside>
      </section>
    </main>
  );
}

/// The audience display.
///
/// No AuthGate and no Shell: spectators have no account, and the sidebar, bell
/// and profile are participant furniture that would only eat projector space.
///
/// The route segment is `[id]` but carries a **slug**. Next refuses two
/// different dynamic names at the same level ("you cannot use different slug
/// names for the same dynamic path"), and `/competitions/[id]` already exists —
/// so the public URL is still the one the spec asks for,
/// `/competitions/<slug>/live`, and only the folder name is a compromise.
export default function LivePage({ params }: { params: Promise<{ id: string }> }) {
  const { id: slug } = use(params);
  return (
    <Providers>
      <Display slug={slug} />
    </Providers>
  );
}
