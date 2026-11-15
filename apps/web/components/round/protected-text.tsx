import type { CSSProperties, SyntheticEvent } from 'react';

/// For the problem text on a round that checks for leaving the page: spread onto
/// the panel that holds the text, and add `select-none` to its class. It stops
/// selecting, copying, cutting, dragging and the context menu. The code editor
/// is never inside such a panel. A deterrent and not a lock: the text stays
/// readable to screen readers, and a screenshot still works.
export function protectedProps(enabled: boolean): {
  onCopy?: (e: SyntheticEvent) => void;
  onCut?: (e: SyntheticEvent) => void;
  onContextMenu?: (e: SyntheticEvent) => void;
  onDragStart?: (e: SyntheticEvent) => void;
  style?: CSSProperties;
} {
  if (!enabled) return {};
  const block = (event: SyntheticEvent) => event.preventDefault();
  return {
    onCopy: block,
    onCut: block,
    onContextMenu: block,
    onDragStart: block,
    style: { WebkitTouchCallout: 'none' } as CSSProperties,
  };
}
