'use client';

import { useEffect, useRef } from 'react';
import type { Scene } from './director';
import type { LivePayload, TeamRow } from './public-api';
import { gainSize } from './stage-sound-plan';
import {
  clockWarning, momentSound, nextRoundEvent, sceneChanged, scoreRises,
} from './stage-sound-triggers';
import type { StageSound } from './use-stage-sound';
import type { StageState } from './use-stage';

/** Delay between the lead sound and the celebration sting, so the sting lands as the cutaway appears. */
const STING_DELAY_MS = 400;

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
) {
  const onRoundRef = useRef(onRound);
  useEffect(() => {
    onRoundRef.current = onRound;
  });

  const prevTeams = useRef<TeamRow[]>([]);
  useEffect(() => {
    const rises = scoreRises(prevTeams.current, teams);
    prevTeams.current = teams;
    if (rises.length > 0) play('score', { size: gainSize(rises[0].delta) });
  }, [teams, play]);

  const lastSeq = useRef(moments.seq);
  const stingTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => {
    if (moments.seq === lastSeq.current) return;
    lastSeq.current = moments.seq;
    const sound = momentSound(moments.list);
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
}
