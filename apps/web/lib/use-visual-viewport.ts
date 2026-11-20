'use client';

import { useEffect, useState } from 'react';

/// The part of the screen that is actually visible, which on a phone is smaller
/// than the layout viewport while the on-screen keyboard is open. A page sized
/// to `100dvh` keeps its full height under the keyboard, so anything pinned to
/// its bottom (the Run and Submit dock) ends up behind it. Sizing to this
/// instead keeps the whole frame above the keyboard.
///
/// Returns null when there is nothing to adapt to: before mount, where the API
/// does not exist, or when `enabled` is false.
export function useVisualViewport(enabled: boolean): { height: number; offsetTop: number } | null {
  const [viewport, setViewport] = useState<{ height: number; offsetTop: number } | null>(null);

  useEffect(() => {
    const visual = typeof window === 'undefined' ? undefined : window.visualViewport;
    if (!enabled || !visual) return;

    const update = () => setViewport({ height: visual.height, offsetTop: visual.offsetTop });
    update();
    visual.addEventListener('resize', update);
    visual.addEventListener('scroll', update);
    return () => {
      visual.removeEventListener('resize', update);
      visual.removeEventListener('scroll', update);
      setViewport(null);
    };
  }, [enabled]);

  return viewport;
}
