import type { MouseEvent } from 'react';

/// A mouse click leaves focus on the button, which would turn the next Space into a second click
/// of it instead of a pin toggle. Keyboard activation (detail 0) keeps its focus.
export const releaseAfterPointer = (e: MouseEvent<HTMLElement>) => {
  if (e.detail > 0) e.currentTarget.blur();
};
