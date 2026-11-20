'use client';

import CodeMirror, { type EditorView } from '@uiw/react-codemirror';
import { javascript } from '@codemirror/lang-javascript';
import { python } from '@codemirror/lang-python';
import { tokyoNight } from '@uiw/codemirror-theme-tokyo-night';
import { useMemo } from 'react';
import { cn } from '@/lib/cn';
import type { Language } from '@/lib/types';

export function CodeEditor({
  value,
  language,
  onChange,
  readOnly,
  fill = false,
  onReady,
}: Readonly<{
  value: string;
  language: Language;
  onChange: (next: string) => void;
  readOnly?: boolean;
  /// Fill the parent's height instead of using the fixed cap. The workspace
  /// gives the editor a row of its own, so it takes whatever that row is.
  fill?: boolean;
  /// Hands the editor view to something that needs to type into it.
  onReady?: (view: EditorView) => void;
}>) {
  const extensions = useMemo(
    () => [language === 'PYTHON' ? python() : javascript()],
    [language],
  );

  return (
    // The wrapper only draws the border and clips the corners. The HEIGHT is a
    // max-height on .cm-editor in globals.css, not an exact height here.
    //
    // It was on this wrapper, with height="100%" passed to CodeMirror. The
    // percentage never resolved, so the editor grew to fit the file and this
    // wrapper clipped it: a tall box with nothing to scroll, which the mouse
    // wheel could not move. Capping the editor itself needs no parent height to
    // resolve against. Sizing is unchanged: 52dvh, 520px from lg, floor 280px.
    //
    // `dvh` rather than `vh` because mobile browser chrome shows and hides as
    // you scroll, and `vh` would leave the editor overlapping the address bar.
    <div
      className={cn(
        'overflow-hidden rounded-xl border border-line',
        fill && 'editor-fill h-full min-h-0',
      )}
    >
      <CodeMirror
        value={value}
        height="100%"
        theme={tokyoNight}
        extensions={extensions}
        editable={!readOnly}
        onChange={onChange}
        basicSetup={{
          lineNumbers: true,
          highlightActiveLine: true,
          bracketMatching: true,
          closeBrackets: true,
          autocompletion: true,
          // Tab moves focus out of the editor rather than inserting a tab, so a
          // keyboard user is never trapped inside the code area.
          tabSize: 4,
        }}
        aria-label="Code editor"
        // Phone keyboards capitalise sentences, autocorrect words and
        // spellcheck — all actively wrong in a code editor, where they silently
        // change `const` to `Const` and underline every identifier. CodeMirror
        // writes into a contenteditable, so these are set on that element
        // directly rather than passed as props.
        onCreateEditor={(view) => {
          onReady?.(view);
          view.contentDOM.setAttribute('autocapitalize', 'none');
          view.contentDOM.setAttribute('autocorrect', 'off');
          view.contentDOM.setAttribute('spellcheck', 'false');
          view.contentDOM.setAttribute('autocomplete', 'off');
        }}
      />
    </div>
  );
}
