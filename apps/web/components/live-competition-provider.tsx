'use client';

import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { publicApi } from '@/lib/public-api';

export interface Watchable {
  slug: string;
  name: string;
  description: string | null;
  competitors: number;
  currentRound: string | null;
}

/// `null` means "nothing known yet, or nothing to show" — the same thing as far
/// as the landing page is concerned.
const LiveCompetitions = createContext<Watchable[] | null>(null);

const POLL_MS = 30_000;

/// Shares "what is running right now" with the hero.
///
/// The arena backdrop and the live badge both need it, and both are also used
/// on pages where it is irrelevant, so the request lives here instead: wrapping
/// a subtree is what opts it in. The auth pages render the same arena and make
/// no network calls at all.
///
/// Failures are swallowed. The landing page is server-rendered and correct
/// without any of this; an error panel would be the only thing on it referring
/// to a competition that may not exist.
export function LiveCompetitionProvider({ children }: { children: React.ReactNode }) {
  const [competitions, setCompetitions] = useState<Watchable[] | null>(null);
  const stopped = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    stopped.current = false;

    const load = async () => {
      try {
        const data = await publicApi<{ competitions: Watchable[] }>(
          '/competitions',
          controller.signal,
        );
        if (!stopped.current) setCompetitions(data.competitions);
      } catch {
        // Deliberately silent.
      }
      if (!stopped.current) timer = setTimeout(load, POLL_MS);
    };

    void load();

    return () => {
      stopped.current = true;
      controller.abort();
      clearTimeout(timer);
    };
  }, []);

  return <LiveCompetitions.Provider value={competitions}>{children}</LiveCompetitions.Provider>;
}

export function useLiveCompetitions() {
  return useContext(LiveCompetitions);
}
