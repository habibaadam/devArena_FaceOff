'use client';

import { createContext, useContext, useEffect, useLayoutEffect } from 'react';

/// Lets a page ask the app shell to step out of the way.
///
/// A workspace that fills the screen cannot share it with the shell's phone
/// strip and bottom bar: two bars at the bottom, and navigation one stray tap
/// away from a round in play. The workspace asks for focus while it is mounted
/// and the shell restores itself when it goes, so the gate and loading screens
/// around it keep their normal chrome.
export const ShellFocusContext = createContext<(on: boolean) => void>(() => {});

// A layout effect where there is a DOM, so the chrome is gone before first paint
// rather than flashing for a frame. Plain effect on the server, where layout
// effects only warn.
const useIsomorphicLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

export function useShellFocus(active: boolean) {
  const setFocus = useContext(ShellFocusContext);
  useIsomorphicLayoutEffect(() => {
    if (!active) return;
    setFocus(true);
    return () => setFocus(false);
  }, [active, setFocus]);
}
