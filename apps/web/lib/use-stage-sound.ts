'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { createStageAudio, type StageAudio } from './stage-audio';
import {
  DEFAULT_SETTINGS, RATE_LIMITS_MS, createRateLimiter, parseSettings,
  type SoundEvent, type SoundSettings,
} from './stage-sound-plan';

const KEY = 'stage-sound-v1';

function load(): SoundSettings {
  try {
    return parseSettings(window.localStorage.getItem(KEY));
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function save(s: SoundSettings) {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(s));
  } catch {
    // Storage is optional.
  }
}

export interface StageSound {
  enabled: boolean;
  settings: SoundSettings;
  enable(): void;
  setMuted(m: boolean): void;
  setMaster(v: number): void;
  setMusicOn(on: boolean): void;
  play(event: SoundEvent, opts?: { size?: 0 | 1 | 2 }): void;
}

export function useStageSound(): StageSound {
  // Defaults on the first render so server and client markup agree; stored values load after mount.
  const [settings, setSettingsState] = useState<SoundSettings>({ ...DEFAULT_SETTINGS });
  const [enabled, setEnabled] = useState(false);
  const audio = useRef<StageAudio | null>(null);
  const settingsRef = useRef(settings);
  const enabledRef = useRef(false);
  const limiter = useRef<ReturnType<typeof createRateLimiter> | null>(null);
  limiter.current ??= createRateLimiter(RATE_LIMITS_MS);

  const update = useCallback((patch: Partial<SoundSettings>) => {
    const next = { ...settingsRef.current, ...patch };
    settingsRef.current = next;
    setSettingsState(next);
    save(next);
    audio.current?.setSettings(next);
  }, []);

  useEffect(() => {
    const stored = load();
    settingsRef.current = stored;
    setSettingsState(stored);
    audio.current = createStageAudio();
    const onVisibility = () => {
      if (document.hidden) audio.current?.suspend();
      else audio.current?.resume();
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      audio.current?.dispose();
      audio.current = null;
      enabledRef.current = false;
    };
  }, []);

  const enable = useCallback(() => {
    const a = audio.current;
    if (!a || enabledRef.current) return;
    a.setSettings(settingsRef.current);
    void a.enable().then((ok) => {
      // The hook may have unmounted while the browser resumed the context.
      if (!ok || audio.current !== a) return;
      enabledRef.current = true;
      setEnabled(true);
      if (settingsRef.current.musicOn) a.startMusic();
    });
  }, []);

  const setMusicOn = useCallback(
    (on: boolean) => {
      update({ musicOn: on });
      if (!enabledRef.current) return;
      if (on) audio.current?.startMusic();
      else audio.current?.stopMusic(0.8);
    },
    [update],
  );

  // Muting also stops the sequencer, so no scheduler or nodes run while silent.
  const setMuted = useCallback(
    (muted: boolean) => {
      update({ muted });
      if (!enabledRef.current) return;
      if (muted) audio.current?.stopMusic(0.15);
      else if (settingsRef.current.musicOn) audio.current?.startMusic();
    },
    [update],
  );

  const play = useCallback((event: SoundEvent, opts?: { size?: 0 | 1 | 2 }) => {
    if (!enabledRef.current || settingsRef.current.muted) return;
    if (!limiter.current?.(event, performance.now())) return;
    audio.current?.play(event, opts);
  }, []);

  return {
    enabled,
    settings,
    enable,
    setMuted,
    setMaster: useCallback((master: number) => update({ master }), [update]),
    setMusicOn,
    play,
  };
}
