'use client';

import { useEffect, useState } from 'react';
import { useDraft } from '@/lib/use-draft';
import type { Challenge, Language } from '@/lib/types';

/// The starter code for a language, or an empty string.
export function starterFor(challenge: Challenge, language: Language): string {
  const coding = challenge.codingChallenge;
  if (!coding) return '';
  // Keyed lookup rather than a ternary per language — the old two-branch version
  // silently handed Java authors the JavaScript starter.
  return coding.starterCode?.[language] ?? '';
}

/// The broken code for a debugging challenge. Same shape, different field: what
/// makes a debugging round a debugging round is that the editor opens on
/// something already wrong.
export function brokenFor(challenge: Challenge, language: Language): string {
  const bug = challenge.debuggingChallenge;
  if (!bug) return '';
  return bug.brokenCode[language] ?? '';
}

/// Editor state for one problem: the chosen language, the code, and the draft
/// that survives a refresh.
///
/// Extracted from the round pages so the organizer preview holds its editor the
/// same way a participant's does. The two differ in exactly one respect, and it
/// is a parameter rather than a copied file: `persistDraft`.
export function useProblemEditor(opts: {
  challenge: Challenge | undefined;
  languages: Language[];
  userId: string | undefined;
  /// How to seed the editor when the challenge loads or the language changes.
  /// `starterFor` for coding rounds, `brokenFor` for debugging ones.
  seed: (challenge: Challenge, language: Language) => string;
  /// False for the organizer preview, which must not touch a participant's
  /// stored drafts. See the note on `persist` in use-draft.ts.
  persistDraft?: boolean;
}) {
  const { challenge, languages, userId, seed, persistDraft = true } = opts;

  const [language, setLanguage] = useState<Language>(languages[0] ?? 'PYTHON');
  const [code, setCode] = useState('');
  const [seeded, setSeeded] = useState(false);

  const draft = useDraft({
    userId,
    challengeId: challenge?.id,
    language,
    value: code,
    // Nothing is saved until the editor has been seeded, or the first render
    // would write an empty string over a stored draft before restore runs.
    ready: seeded,
    persist: persistDraft,
  });

  // Seed the editor when the challenge loads or the language changes.
  //
  // A stored draft wins over the starter code: if someone was signed out
  // mid-round, or closed the tab, the work they already did is what they expect
  // to find — being handed a blank template instead is the thing this whole
  // mechanism exists to prevent. With persistDraft off, restore() returns null
  // and the seed always wins, which is what a preview should do.
  useEffect(() => {
    if (!challenge) return;

    setSeeded(false);
    const saved = draft.restore();
    setCode(saved ?? seed(challenge, language));
    setSeeded(true);
    // `draft` and `seed` are intentionally omitted: restore() is keyed on the
    // same values this effect already depends on, and including either
    // re-seeds on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [challenge, language, userId]);

  return { language, setLanguage, code, setCode, seeded, draft };
}
