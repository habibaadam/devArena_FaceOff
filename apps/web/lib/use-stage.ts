'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  publicApi,
  publicApiBase,
  type LivePayload,
  type Spotlight,
  type SpotlightPayload,
  type StageEventsPayload,
  type StageItem,
  type StandingsPayload,
  type TeamRow,
} from './public-api';
import { mergeFeed, mergePresence, type Moment } from './stage-model';
import {
  STREAM_REFETCH_MS,
  makeTrailingRunner,
  nextMoments,
  nextReconnectMs,
  parseStreamMessage,
  partitionFresh,
  streamUrl,
} from './stage-stream';

export const POLL_FAST_MS = 4000;
export const POLL_SAFETY_MS = 15000;
const SPOTLIGHT_MS = 15000;
const FRESH_CAP = 30;

export interface StageState {
  live: LivePayload | undefined;
  standings: StandingsPayload | undefined;
  teams: TeamRow[];
  feed: StageItem[];
  presence: StageItem[];
  spotlights: Spotlight[];
  moments: { seq: number; list: Moment[] };
  connection: 'live' | 'polling';
  error: boolean;
  /// Activity first seen after the initial events load, oldest first, all kinds.
  fresh: StageItem[];
}

const NO_TEAMS: TeamRow[] = [];
const NO_SPOTLIGHTS: Spotlight[] = [];

export function useStage(slug: string): StageState {
  const queryClient = useQueryClient();
  const [connection, setConnection] = useState<'live' | 'polling'>('polling');
  const [feed, setFeed] = useState<StageItem[]>([]);
  const [presence, setPresence] = useState<StageItem[]>([]);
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
    refetchInterval: streaming ? false : POLL_FAST_MS,
    ...poll,
  });

  const spotlight = useQuery({
    queryKey: ['public-spotlight', slug],
    queryFn: ({ signal }) => publicApi<SpotlightPayload>(`/competitions/${slug}/spotlight`, signal),
    refetchInterval: SPOTLIGHT_MS,
    ...poll,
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
    setPresence((p) => mergePresence(p, incoming));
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
    );
    const refetchLive = makeTrailingRunner(
      () => void queryClient.invalidateQueries({ queryKey: ['public-live', slug] }),
      STREAM_REFETCH_MS,
    );

    const connect = () => {
      const es = new EventSource(streamUrl(slug, publicApiBase()));
      source = es;

      es.onopen = () => {
        attempt = 0;
        setConnection('live');
      };

      es.onmessage = (e: MessageEvent<string>) => {
        const msg = parseStreamMessage(e.data);
        if (!msg || msg.type !== 'activity') return;
        const { item } = msg;

        pendingItem.current = item;
        setFeed((f) => mergeFeed(f, [item]));
        setPresence((p) => mergePresence(p, [item]));
        // The stream has no replay, so its items are live even before the first events load.
        addFresh([item], false);

        refetchStandings.run();
        if (item.kind === 'join' || item.kind === 'start') refetchLive.run();
      };

      // EventSource does not retry after an HTTP error, and the API answers the
      // sixth stream from one IP with a 429, so reconnecting is ours to do.
      es.onerror = () => {
        es.close();
        source = null;
        setConnection('polling');
        if (cancelled) return;
        timer = setTimeout(connect, nextReconnectMs(attempt));
        attempt += 1;
      };
    };

    connect();

    return () => {
      cancelled = true;
      clearTimeout(timer);
      refetchStandings.cancel();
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
    standings: standings.data,
    teams: standings.data?.teams ?? NO_TEAMS,
    feed,
    presence,
    spotlights: spotlight.data?.spotlights ?? NO_SPOTLIGHTS,
    moments,
    connection,
    error: live.isError,
    fresh,
  };
}
