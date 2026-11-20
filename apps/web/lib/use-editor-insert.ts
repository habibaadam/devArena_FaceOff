'use client';

import { useCallback, useRef } from 'react';
import type { EditorView } from '@uiw/react-codemirror';

/// A handle on the code editor so something outside it can type into it: the
/// symbol row on a phone, which offers the characters a phone keyboard buries.
/// Inserts at the cursor, replacing any selection, and keeps focus in the
/// editor so the keyboard stays up.
export function useEditorInsert() {
  const view = useRef<EditorView | null>(null);

  const onReady = useCallback((created: EditorView) => {
    view.current = created;
  }, []);

  const insert = useCallback((text: string) => {
    const editor = view.current;
    if (!editor) return;
    editor.dispatch(editor.state.replaceSelection(text), { scrollIntoView: true });
    editor.focus();
  }, []);

  return { onReady, insert };
}
