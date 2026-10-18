'use client';

import { useEffect, useState } from 'react';
import { useLiveCompetitions, type Watchable } from '@/components/live-competition-provider';
import { publicApi, type StandingsPayload } from '@/lib/public-api';
import { useMockStandings, type MockTeam } from '@/lib/use-mock-standings';

/// How many nodes the bowl has orbits for.
const NODES = 5;

/// Faster than the index poll: this is the part that moves.
const POLL_MS = 8_000;

/// Below this the simulation stays. One or two dots drifting around an empty
/// bowl reads as broken rather than as a small competition.
const MIN_ROWS = 3;

/// What the arena is showing, when it is showing something real.
export function useArenaStandings() {
  const mock = useMockStandings();
  const competitions = useLiveCompetitions();
  const target: Watchable | null = competitions?.[0] ?? null;

  const [real, setReal] = useState<MockTeam[] | null>(null);

  // Keyed on the slug, not on `target`: the index poll hands back a fresh
  // object every 30s, and depending on it would tear this loop down and drop
  // the request in flight each time.
  const slug = target?.slug ?? null;

  useEffect(() => {
    if (!slug) {
      setReal(null);
      return;
    }

    const controller = new AbortController();
    let stopped = false;
    let timer: ReturnType<typeof setTimeout>;

    const load = async () => {
      // Nothing to animate in a tab nobody is looking at, and this is the
      // established pattern for every other poll in the app.
      if (typeof document !== 'undefined' && document.hidden) {
        timer = setTimeout(load, POLL_MS);
        return;
      }

      try {
        const data = await publicApi<StandingsPayload>(
          `/competitions/${slug}/standings`,
          controller.signal,
        );
        if (!stopped) setReal(topNodes(data));
      } catch {
        // Keep whatever is on screen; the simulation is still behind it.
      }
      if (!stopped) timer = setTimeout(load, POLL_MS);
    };

    void load();

    return () => {
      stopped = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, [slug]);

  const live = real && real.length >= MIN_ROWS ? target : null;

  return {
    teams: live && real ? real : mock.teams,
    clock: live ? null : mock.clock,
    label: live ? `LIVE · ${live.currentRound ?? live.name}` : 'LIVE · ROUND 2',
    reduceMotion: mock.reduceMotion,
    live,
  };
}

/// Teams if this competition has them, competitors otherwise — whichever board
/// the event is actually being scored on.
function topNodes(data: StandingsPayload): MockTeam[] {
  const rows: MockTeam[] =
    data.teams.length > 0
      ? data.teams.map((t) => ({ id: t.teamId, name: t.name, score: t.finalScore }))
      : data.individual.map((r) => ({ id: r.userId, name: r.displayName, score: r.finalScore }));

  return rows.slice(0, NODES);
}
