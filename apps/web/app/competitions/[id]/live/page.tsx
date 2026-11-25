'use client';

import { use, useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Providers } from '@/components/providers';
import { Celebration } from '@/components/stage/celebration';
import { Dock, type DockLine } from '@/components/stage/dock';
import { Hud } from '@/components/stage/hud';
import { FLASH_MS } from '@/components/stage/momentum-board';
import { ArenaScene, DuelsScene, SpotlightScene, StandingsScene } from '@/components/stage/scenes';
import { SolvingScene } from '@/components/stage/solving-scene';
import type { ArenaPulse } from '@/lib/arena-pulses';
import {
  advance,
  goTo,
  initialDirector,
  nextState,
  togglePin,
  type DirectorContext,
  type DirectorState,
  type Scene,
} from '@/lib/director';
import type { LivePayload, TeamRow } from '@/lib/public-api';
import { roundCue } from '@/lib/round-cue';
import {
  consumeMoments,
  dwellProgress,
  dockLine,
  foldPresence,
  keyAction,
  pulseFor,
  toastActive,
  type ToastState,
} from '@/lib/stage-glue';
import type { Moment } from '@/lib/stage-model';
import { useStage } from '@/lib/use-stage';
import { pickTheme } from '@/lib/stage-theme';
import { useStageSound } from '@/lib/use-stage-sound';
import { useStageSoundTriggers } from '@/lib/use-stage-sound-triggers';

const PULSE_CAP = 20;

type Action =
  | { type: 'tick'; ctx: DirectorContext }
  | { type: 'pin' }
  | { type: 'advance'; ctx: DirectorContext; now: number }
  | { type: 'goto'; scene: Scene; now: number };

interface StageDirector {
  director: DirectorState;
  /// Counts entries into the spotlight scene, so each visit shows the next card.
  spotIndex: number;
}

function reduce(state: StageDirector, action: Action): StageDirector {
  const prev = state.director;
  const director =
    action.type === 'tick'
      ? nextState(prev, action.ctx)
      : action.type === 'pin'
        ? togglePin(prev)
        : action.type === 'goto'
          ? goTo(prev, action.scene, action.now)
          : advance(prev, action.ctx, action.now);
  if (director === prev) return state;
  const entered = director.scene === 'spotlight' && prev.scene !== 'spotlight';
  return { director, spotIndex: entered ? state.spotIndex + 1 : state.spotIndex };
}

interface Latest {
  hasSpotlight: boolean;
  hasDuels: boolean;
  hasSolving: boolean;
  teams: TeamRow[];
  live: LivePayload | undefined;
}

function contextFor(latest: Latest, now: number, moments: Moment[]): DirectorContext {
  return {
    now,
    hasSpotlight: latest.hasSpotlight,
    hasDuels: latest.hasDuels,
    hasSolving: latest.hasSolving,
    moments,
  };
}

async function toggleFullscreen() {
  try {
    if (document.fullscreenElement) await document.exitFullscreen();
    else await document.documentElement.requestFullscreen();
  } catch {
    // Refused (no user gesture, or unsupported): the stage carries on windowed.
  }
}

function Display({ slug }: { slug: string }) {
  const stage = useStage(slug);
  const reduceMotion = useReducedMotion();
  const sound = useStageSound();
  const { play, setIntensity, setTheme } = sound;

  // The score follows the round's name ("Under Load" gets its own); `?mood=arena|load` forces one for rehearsal.
  const roundName = stage.live?.currentRound?.name;
  useEffect(() => {
    const forced = new URLSearchParams(window.location.search).get('mood');
    setTheme(pickTheme(forced, roundName));
  }, [roundName, setTheme]);

  const [{ director, spotIndex }, dispatch] = useReducer(reduce, null, () => ({
    director: initialDirector(Date.now()),
    spotIndex: -1,
  }));
  // Starts at `since`, so the first render's progress is exactly 0 on server and client.
  const [now, setNow] = useState(() => director.since);

  const latest = useRef<Latest>({
    hasSpotlight: false,
    hasDuels: false,
    hasSolving: false,
    teams: [],
    live: undefined,
  });
  useEffect(() => {
    latest.current = {
      hasSpotlight: stage.spotlights.length > 0,
      hasDuels: (stage.live?.matchups?.length ?? 0) > 0,
      hasSolving: (stage.solving?.problems.length ?? 0) > 0,
      teams: stage.teams,
      live: stage.live,
    };
  });

  const onRound = useCallback((event: 'start' | 'finish', roundId: string) => {
    const cue = roundCue(event, roundId, latest.current.live, latest.current.teams);
    if (!cue) return;
    const t = Date.now();
    setNow(t);
    dispatch({ type: 'tick', ctx: { ...contextFor(latest.current, t, []), round: cue } });
  }, []);
  useStageSoundTriggers(stage.teams, stage.live, stage.moments, director.scene, play, onRound, setIntensity);

  useEffect(() => {
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      dispatch({ type: 'tick', ctx: contextFor(latest.current, t, []) });
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  const lastSeq = useRef(stage.moments.seq);
  useEffect(() => {
    const { fresh, seq } = consumeMoments(lastSeq.current, stage.moments);
    lastSeq.current = seq;
    if (fresh.length === 0) return;
    const t = Date.now();
    setNow(t);
    dispatch({ type: 'tick', ctx: contextFor(latest.current, t, fresh) });
  }, [stage.moments]);

  const [flashTeamId, setFlashTeamId] = useState<string | null>(null);
  const [flashKey, setFlashKey] = useState(0);
  const flashTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(flashTimer.current), []);

  const handled = useRef<Set<string>>(new Set());
  const [pulses, setPulses] = useState<ArenaPulse[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);
  useEffect(() => {
    const items = stage.fresh.filter((i) => !handled.current.has(i.id));
    // `fresh` only ever drops its oldest items, and the hook never re-emits an id, so pruning is safe.
    const present = new Set(stage.fresh.map((i) => i.id));
    for (const id of handled.current) if (!present.has(id)) handled.current.delete(id);
    if (items.length === 0) return;
    for (const i of items) handled.current.add(i.id);

    const added = items
      .map((i) => pulseFor(i, latest.current.teams))
      .filter((p): p is ArenaPulse => p !== null);
    if (added.length > 0) setPulses((p) => [...p, ...added].slice(-PULSE_CAP));

    const scored = items.filter((i) => (i.kind === 'solve' || i.kind === 'answer') && i.team).pop();
    const scoredTeam = latest.current.teams.find((t) => t.name === scored?.team?.name);
    if (scoredTeam) {
      setFlashTeamId(scoredTeam.teamId);
      setFlashKey((k) => k + 1);
      clearTimeout(flashTimer.current);
      flashTimer.current = setTimeout(() => setFlashTeamId(null), FLASH_MS);
    }

    const arrivals = items.filter((i) => i.kind === 'join' || i.kind === 'start');
    if (arrivals.length > 0) {
      play('join');
      const t = Date.now();
      setToast((cur) => arrivals.reduce<ToastState | null>((acc, i) => foldPresence(acc, i, t), cur));
    }
  }, [stage.fresh, play]);

  const next = useCallback(() => {
    const t = Date.now();
    setNow(t);
    dispatch({ type: 'advance', ctx: contextFor(latest.current, t, []), now: t });
  }, []);
  const pin = useCallback(() => dispatch({ type: 'pin' }), []);
  const jump = useCallback((scene: Scene) => {
    const t = Date.now();
    setNow(t);
    dispatch({ type: 'goto', scene, now: t });
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat) return;
      const action = keyAction(e.key, { meta: e.metaKey, ctrl: e.ctrlKey, alt: e.altKey });
      // A focused button turns Space into its own click; handling it here too would fire twice.
      if (action === 'pin' && e.target instanceof HTMLElement && e.target.closest('button')) return;
      if (action === 'pin') {
        e.preventDefault();
        pin();
      } else if (action === 'next') {
        next();
      } else if (action === 'fullscreen') {
        void toggleFullscreen();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [next, pin]);

  if (stage.error) {
    return (
      <main className="stage-theme grid min-h-dvh place-items-center bg-surface-0 px-6 text-center text-ink">
        <div>
          <h1 className="text-3xl">This competition is not public</h1>
          <p className="mt-3 text-ink-dim">
            An organizer has to turn on public standings before it can be shown here.
          </p>
        </div>
      </main>
    );
  }

  const hasDuels = (stage.live?.matchups?.length ?? 0) > 0;
  const hasSolving = (stage.solving?.problems.length ?? 0) > 0;
  const spotlight =
    stage.spotlights.length > 0
      ? stage.spotlights[Math.max(0, spotIndex) % stage.spotlights.length]
      : null;

  const latestItem = stage.feed[0];
  let line: DockLine | null = null;
  if (latestItem) line = { key: latestItem.id, ...dockLine(latestItem) };
  const presence = toast && toastActive(toast, now) ? toast : null;

  // Frozen during a cutaway, since the scene's dwell clock is paused then.
  const progress = dwellProgress(director, director.cutaway ? director.cutawayFrom : now);

  return (
    <main className="stage-theme relative flex h-dvh flex-col overflow-hidden bg-surface-0 text-ink">
      <Hud
        live={stage.live}
        connection={stage.connection}
        scene={director.scene}
        pinned={director.pinned !== null}
        available={{ hasDuels, hasSpotlight: stage.spotlights.length > 0, hasSolving }}
        onPin={pin}
        onNext={next}
        onGoTo={jump}
        sound={{
          enabled: sound.enabled,
          muted: sound.settings.muted,
          master: sound.settings.master,
          musicOn: sound.settings.musicOn,
          onEnable: sound.enable,
          onToggleMute: () => sound.setMuted(!sound.settings.muted),
          onToggleMusic: () => sound.setMusicOn(!sound.settings.musicOn),
          onMaster: sound.setMaster,
        }}
      />

      <section className="relative min-h-0 flex-1">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={director.scene}
            initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: -16 }}
            transition={{ duration: reduceMotion ? 0.15 : 0.35, ease: 'easeOut' }}
            className="absolute inset-0 overflow-y-auto overflow-x-hidden px-4 py-4 xl:px-10 xl:py-8"
          >
            {director.scene === 'arena' && (
              <ArenaScene teams={stage.teams} pulses={pulses} feed={stage.feed} rounds={stage.live?.rounds} />
            )}
            {director.scene === 'solving' && stage.solving && (
              <SolvingScene
                data={stage.solving}
                roundName={stage.live?.currentRound?.name}
                receivedAt={stage.solvingAt || undefined}
              />
            )}
            {director.scene === 'standings' && (
              <StandingsScene
                teams={stage.teams}
                history={stage.history}
                now={now}
                flashTeamId={flashTeamId}
                flashKey={flashKey}
                progress={stage.progress}
              />
            )}
            {director.scene === 'duels' && (
              <DuelsScene matchups={stage.live?.matchups ?? []} teams={stage.teams} />
            )}
            {director.scene === 'spotlight' && <SpotlightScene spotlight={spotlight} />}
          </motion.div>
        </AnimatePresence>

        <Celebration cue={director.cutaway} />
      </section>

      <Dock
        progress={progress}
        progressKey={`${director.scene}-${director.since}`}
        line={line}
        presence={presence}
      />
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
      <Display key={slug} slug={slug} />
    </Providers>
  );
}
