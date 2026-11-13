'use client';

import { useCallback, useEffect, useRef } from 'react';
import type { Scene } from './director';
import type { LivePayload, TeamRow } from './public-api';
import { settleIntensity, targetIntensity, topGap, type Settled } from './stage-intensity';
import type { Intensity } from './stage-score';
import { gainSize } from './stage-sound-plan';
import {
  clockWarning, momentSound, nextRoundEvent, sceneChanged, scoreRises,
} from './stage-sound-triggers';
import type { StageSound } from './use-stage-sound';
import type { StageState } from './use-stage';

/** Delay between the lead sound and the celebration sting, so the sting lands as the cutaway appears. */
const STING_DELAY_MS = 400;
/** How often the music intensity is re-read, so time-based rules (a lead change fading) take effect. */
const INTENSITY_POLL_MS = 2000;

/**
 * Plays stage sounds from changes in the data. Every previous-value ref starts
 * undefined/empty, so the first value of each signal is silent. The caller keys
 * `Display` by slug, so a new competition remounts this hook with fresh refs.
 */
export function useStageSoundTriggers(
  teams: TeamRow[],
  live: LivePayload | undefined,
  moments: StageState['moments'],
  scene: Scene,
  play: StageSound['play'],
  /** Told of every round transition the sound plays for, with the round it concerns. */
  onRound?: (event: 'start' | 'finish', roundId: string) => void,
  /** Told the music intensity whenever the race changes it. */
  setIntensity?: (level: Intensity) => void,
) {
  const onRoundRef = useRef(onRound);
  const setIntensityRef = useRef(setIntensity);
  useEffect(() => {
    onRoundRef.current = onRound;
    setIntensityRef.current = setIntensity;
  });

  // Times of the race signals the music intensity reads; null until first seen.
  const race = useRef({ activityAt: null as number | null, leadAt: null as number | null, startAt: null as number | null });

  const prevTeams = useRef<TeamRow[]>([]);
  useEffect(() => {
    const rises = scoreRises(prevTeams.current, teams);
    prevTeams.current = teams;
    if (rises.length > 0) {
      race.current.activityAt = Date.now();
      play('score', { size: gainSize(rises[0].delta) });
    }
  }, [teams, play]);

  const lastSeq = useRef(moments.seq);
  const stingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (moments.seq === lastSeq.current) return;
    lastSeq.current = moments.seq;
    if (moments.list.length > 0) race.current.activityAt = Date.now();
    const sound = momentSound(moments.list);
    if (sound === 'lead') race.current.leadAt = Date.now();
    if (sound === null) return;
    play(sound);
    if (sound === 'lead') {
      clearTimeout(stingTimer.current);
      stingTimer.current = setTimeout(() => play('sting'), STING_DELAY_MS);
    }
  }, [moments, play]);
  useEffect(() => () => clearTimeout(stingTimer.current), []);

  const prevScene = useRef<Scene | null>(null);
  useEffect(() => {
    if (sceneChanged(prevScene.current, scene)) play('scene');
    prevScene.current = scene;
  }, [scene, play]);

  // Known limit: a LIVE round A directly followed by LIVE round B yields only 'start'; A's finish is not signalled.
  const prevRound = useRef<{ id: string; state: string } | undefined>(undefined);
  const roundId = live ? (live.currentRound?.id ?? '') : undefined;
  const roundState = live ? (live.currentRound?.state ?? '') : undefined;
  useEffect(() => {
    if (roundId === undefined || roundState === undefined) return;
    const { event, stored, subject } = nextRoundEvent(prevRound.current, roundId, roundState);
    prevRound.current = stored;
    if (!event) return;
    if (event === 'start') race.current.startAt = Date.now();
    play(event);
    onRoundRef.current?.(event, subject);
  }, [roundId, roundState, play]);

  const prevClock = useRef<number | null | undefined>(undefined);
  const clock = live ? (live.field?.longestRemainingMs ?? null) : undefined;
  useEffect(() => {
    if (clock === undefined) return;
    if (clockWarning(prevClock.current, clock)) play('clock');
    prevClock.current = clock;
  }, [clock, play]);

  // Music intensity: re-read on every data change and on a slow poll; only changes are sent.
  const latest = useRef({ teams, live });
  const settled = useRef<Settled | null>(null);
  const sent = useRef<Intensity | null>(null);
  const evaluate = useCallback(() => {
    const set = setIntensityRef.current;
    if (!set) return;
    const now = Date.now();
    const { teams: t, live: l } = latest.current;
    const since = (at: number | null) => (at === null ? null : now - at);
    const target = targetIntensity({
      live: l?.currentRound?.state === 'LIVE',
      remainingMs: l?.field?.longestRemainingMs ?? null,
      gap: topGap(t),
      sinceLeadChangeMs: since(race.current.leadAt),
      sinceActivityMs: since(race.current.activityAt),
      sinceStartMs: since(race.current.startAt),
    });
    settled.current = settleIntensity(settled.current, target, now);
    if (settled.current.level === sent.current) return;
    sent.current = settled.current.level;
    set(settled.current.level);
  }, []);
  useEffect(() => {
    latest.current = { teams, live };
    evaluate();
  }, [teams, live, moments, evaluate]);
  useEffect(() => {
    const id = setInterval(evaluate, INTENSITY_POLL_MS);
    return () => clearInterval(id);
  }, [evaluate]);
}
