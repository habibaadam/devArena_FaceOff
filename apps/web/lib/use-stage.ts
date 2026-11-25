'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  publicApi,
  publicApiBase,
  type HistoryPayload,
  type HistoryPoint,
  type LivePayload,
  type Spotlight,
  type ProgressPayload,
  type SolvingPayload,
  type SpotlightPayload,
  type StageEventsPayload,
  type StageItem,
  type StandingsPayload,
  type TeamRow,
} from './public-api';
import { mergeFeed, type Moment } from './stage-model';
import {
  STREAM_REFETCH_GAP_MS,
  STREAM_REFETCH_MS,
  STREAM_STALE_MS,
  makeTrailingRunner,
  makeWatchdog,
  nextMoments,
  nextReconnectMs,
  parseStreamMessage,
  partitionFresh,
  stageError,
  streamUrl,
} from './stage-stream';

export const POLL_FAST_MS = 4000;
export const POLL_SAFETY_MS = 15000;
const SPOTLIGHT_MS = 15000;
const SOLVING_MS = 6000;
const HISTORY_MS = 15000;
const FRESH_CAP = 30;

export interface StageState {
  live: LivePayload | undefined;
  teams: TeamRow[];
  feed: StageItem[];
  spotlights: Spotlight[];
  progress: ProgressPayload | undefined;
  solving: SolvingPayload | undefined;
  /// When the solving payload last arrived, so the stage clock is measured from
  /// the response and not from when a scene happened to mount.
  solvingAt: number;
  moments: { seq: number; list: Moment[] };
  connection: 'live' | 'polling';
  error: boolean;
  /// Activity first seen after the initial events load, oldest first, all kinds.
  fresh: StageItem[];
  /// Per-minute team scores, oldest first. Empty until loaded or if the fetch fails.
  history: HistoryPoint[];
}

const NO_TEAMS: TeamRow[] = [];
const NO_SPOTLIGHTS: Spotlight[] = [];
const NO_HISTORY: HistoryPoint[] = [];

export function useStage(slug: string): StageState {
  const queryClient = useQueryClient();
  const [connection, setConnection] = useState<'live' | 'polling'>('polling');
  const [feed, setFeed] = useState<StageItem[]>([]);
  const [moments, setMoments] = useState<StageState['moments']>({ seq: 0, list: [] });
  const [fresh, setFresh] = useState<StageItem[]>([]);

  const seen = useRef<Set<string>>(new Set());
  const initialLoaded = useRef(false);

  const prevTeams = useRef<TeamRow[]>([]);
  const pendingItem = useRef<StageItem | null>(null);

  const streaming = connection === 'live';
  const fastMs = streaming ? POLL_SAFETY_MS : POLL_FAST_MS;

  const poll = { refetchIntervalInBackground: true, retry: false } as const;

  const live = useQuery({
    queryKey: ['public-live', slug],
    queryFn: ({ signal }) => publicApi<LivePayload>(`/competitions/${slug}/live`, signal),
    refetchInterval: fastMs,
    ...poll,
  });

  const standings = useQuery({
    queryKey: ['public-standings', slug],
    queryFn: ({ signal }) => publicApi<StandingsPayload>(`/competitions/${slug}/standings`, signal),
    refetchInterval: fastMs,
    ...poll,
  });

  const events = useQuery({
    queryKey: ['public-stage-events', slug],
    queryFn: ({ signal }) =>
      publicApi<StageEventsPayload>(`/competitions/${slug}/events`, signal),
    // Keeps polling until a first payload has landed, even while streaming.
    refetchInterval: (q) => (streaming && q.state.data ? false : POLL_FAST_MS),
    ...poll,
  });

  const progress = useQuery({
    queryKey: ['public-progress', slug],
    queryFn: ({ signal }) => publicApi<ProgressPayload>(`/competitions/${slug}/progress`, signal),
    refetchInterval: SPOTLIGHT_MS,
    ...poll,
  });

  // The open coding part, for the "Now open" scene. Cheap when nothing is open,
  // and the server caches it for 5 seconds.
  const solving = useQuery({
    queryKey: ['public-solving', slug],
    queryFn: ({ signal }) => publicApi<SolvingPayload>(`/competitions/${slug}/solving`, signal),
    refetchInterval: SOLVING_MS,
    ...poll,
  });

  const spotlight = useQuery({
    queryKey: ['public-spotlight', slug],
    queryFn: ({ signal }) => publicApi<SpotlightPayload>(`/competitions/${slug}/spotlight`, signal),
    refetchInterval: SPOTLIGHT_MS,
    ...poll,
  });

  // Decoration only: its failure is deliberately left out of `error`.
  const history = useQuery({
    queryKey: ['public-history', slug],
    queryFn: ({ signal }) => publicApi<HistoryPayload>(`/competitions/${slug}/history`, signal),
    refetchInterval: HISTORY_MS,
    ...poll,
    // Unlike the other polls, hidden tabs pause this one.
    refetchIntervalInBackground: false,
  });

  // Declared before the effects that read `seen`, so on a slug change it runs first.
  useEffect(() => {
    seen.current = new Set();
    initialLoaded.current = false;
    setFresh([]);
  }, [slug]);

  const addFresh = useCallback((incoming: StageItem[], initial: boolean) => {
    const items = partitionFresh(seen.current, incoming, initial);
    if (items.length > 0) setFresh((f) => [...f, ...items].slice(-FRESH_CAP));
  }, []);

  // Seeds the feed and folds in later polls; mergeFeed dedupes by id, so the
  // stream and the poll never double-count.
  useEffect(() => {
    const incoming = events.data?.events;
    if (!incoming) return;
    // The payload is newest first; `fresh` is oldest first.
    addFresh(
      [...incoming].sort((a, b) => a.at.localeCompare(b.at)),
      !initialLoaded.current,
    );
    initialLoaded.current = true;
    setFeed((f) => mergeFeed(f, incoming));
  }, [events.data, addFresh]);

  useEffect(() => {
    if (typeof EventSource === 'undefined') return;

    let source: EventSource | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let attempt = 0;
    let cancelled = false;

    const refetchStandings = makeTrailingRunner(
      () => void queryClient.invalidateQueries({ queryKey: ['public-standings', slug] }),
      STREAM_REFETCH_MS,
      STREAM_REFETCH_GAP_MS,
    );
    const refetchHistory = makeTrailingRunner(
      () => void queryClient.invalidateQueries({ queryKey: ['public-history', slug] }),
      STREAM_REFETCH_MS,
      STREAM_REFETCH_GAP_MS,
    );
    const refetchLive = makeTrailingRunner(
      () => void queryClient.invalidateQueries({ queryKey: ['public-live', slug] }),
      STREAM_REFETCH_MS,
      STREAM_REFETCH_GAP_MS,
    );

    // EventSource does not retry after an HTTP error, and the API answers a
    // stream over the per-IP cap with a 429, so reconnecting is ours to do.
    const drop = () => {
      watchdog.cancel();
      source?.close();
      source = null;
      setConnection('polling');
      if (cancelled) return;
      timer = setTimeout(connect, nextReconnectMs(attempt));
      attempt += 1;
    };
    // A half-open connection or a buffering proxy raises no error; the server
    // pings on connect and every 15s, so silence this long means it is dead.
    const watchdog = makeWatchdog(drop, STREAM_STALE_MS);

    const connect = () => {
      const es = new EventSource(streamUrl(slug, publicApiBase()));
      source = es;
      let receiving = false;

      es.onopen = () => watchdog.kick();

      es.onmessage = (e: MessageEvent<string>) => {
        watchdog.kick();
        // Live on the first data, not on open: an open stream may still be silent.
        if (!receiving) {
          receiving = true;
          attempt = 0;
          setConnection('live');
          // Covers whatever happened while the events poll was off or the stream was down.
          void queryClient.invalidateQueries({ queryKey: ['public-stage-events', slug] });
        }

        const msg = parseStreamMessage(e.data);
        if (!msg || msg.type !== 'activity') return;
        const { item } = msg;

        pendingItem.current = item;
        setFeed((f) => mergeFeed(f, [item]));
        // The stream has no replay, so its items are live even before the first events load.
        addFresh([item], false);

        refetchStandings.run();
        refetchHistory.run();
        if (item.kind === 'join' || item.kind === 'start') refetchLive.run();
      };

      es.onerror = drop;
    };

    connect();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      watchdog.cancel();
      refetchStandings.cancel();
      refetchHistory.cancel();
      refetchLive.cancel();
      source?.close();
      setConnection('polling');
    };
  }, [slug, queryClient, addFresh]);

  useEffect(() => {
    const next = standings.data?.teams;
    if (!next) return;
    const result = nextMoments(prevTeams.current, next, pendingItem.current, moments.seq);
    prevTeams.current = next;
    pendingItem.current = null;
    if (result.list.length > 0) setMoments(result);
    // Only a new standings payload should run this; `moments.seq` is read, not a trigger.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [standings.data]);

  return {
    live: live.data,
    teams: standings.data?.teams ?? NO_TEAMS,
    feed,
    spotlights: spotlight.data?.spotlights ?? NO_SPOTLIGHTS,
    progress: progress.data,
    solving: solving.data,
    solvingAt: solving.dataUpdatedAt,
    moments,
    connection,
    error: stageError(live.isError, live.data !== undefined, live.error?.message),
    fresh,
    history: history.data?.points ?? NO_HISTORY,
  };
}
