'use client';

import { AnimatePresence } from 'framer-motion';
import type { ReactNode } from 'react';
import { CodeEditor } from '@/components/code-editor';
import { Button } from '@/components/ui/button';
import { describeError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { LANGUAGE_LABELS } from '@/lib/taxonomy';
import type { Challenge, Language } from '@/lib/types';

/// One coding problem: statement on the left, editor on the right.
///
/// Presentation only. It fetches nothing, submits nothing and knows nothing
/// about submissions — which is what lets the organizer preview render the
/// identical screen a participant gets. Verdicts arrive through the `verdict`
/// slot, so a real polled submission and a preview's dry-run result both land
/// in the same place without this component learning the difference.
export function ProblemView({
  challenge,
  languages,
  language,
  onLanguage,
  code,
  onCode,
  onRun,
  onSubmit,
  running,
  submitting,
  error,
  autoSubmitted = false,
  verdict,
  submitLabel = 'Submit',
  notice,
}: {
  challenge: Challenge;
  languages: Language[];
  language: Language;
  onLanguage: (language: Language) => void;
  code: string;
  onCode: (code: string) => void;
  onRun: () => void;
  onSubmit: () => void;
  running: boolean;
  submitting: boolean;
  error?: unknown;
  autoSubmitted?: boolean;
  /// Keyed by the caller, so AnimatePresence can cross-fade one verdict for
  /// another.
  verdict?: ReactNode;
  /// "Submit" when playing, "Submit fix" on a debugging round.
  submitLabel?: string;
  /// Rendered above the editor. The preview uses it to say nothing is recorded.
  notice?: ReactNode;
}) {
  const coding = challenge.codingChallenge;
  if (!coding) return null;

  const busy = running || submitting;

  return (
    <div className="grid gap-5 lg:grid-cols-[minmax(0,0.85fr)_minmax(0,1.15fr)]">
      {/* The scroll container is desktop-only.

          On a phone the two panels stack, so capping the problem statement at a
          viewport height and giving it its own scrollbar created a nested
          scroll area: flicking inside it moved the statement, flicking just
          outside moved the page, and reaching the editor meant scrolling
          through the whole problem first. Stacked, it should simply be as tall
          as it needs to be and let the page scroll. */}
      <section className="panel hairline p-4 sm:p-6 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-xl">{challenge.title}</h2>
          <span className="shrink-0 text-[13px] text-ink-faint">{challenge.points} pts</span>
        </div>

        {/* leading-7 rather than leading-relaxed. A statement is mostly short
            numbered rules, and loose leading makes each rule float as its own
            island instead of reading as a list. */}
        <p className="mt-3 whitespace-pre-wrap text-[15px] leading-7 text-ink-dim">
          {coding.statement}
        </p>

        {/* Input and output format are LITERAL GRAMMARS, not narrative, and
            rendering them as prose was wrong in a way that looked merely ugly.

            `key|customer|amountCents` and `LEDGER <count> <total>` are the exact
            shape the judge compares against: the pipe, the token names and the
            spacing are the contract. Set in the body sans-serif at prose
            leading, a pipe reads as a typographic artifact and `<key>` reads as
            markup, while preserved blank lines open voids that break one
            specification into unrelated fragments.

            So they get the same treatment as the sample tests directly below:
            mono, bordered, tight. The two were side by side on screen and only
            one of them looked like a specification. */}
        {([
          ['Input format', coding.inputFormat],
          ['Output format', coding.outputFormat],
        ] as const).map(([heading, value]) =>
          value ? (
            <div key={heading}>
              <h3 className="mt-5 text-[12px] uppercase tracking-[0.1em] text-ink-faint">
                {heading}
              </h3>
              <div className="mt-2 overflow-x-auto rounded-lg border border-line bg-surface-0 p-3">
                {/* leading-6 and no wrapping of the grammar itself: a format
                    line that soft-wraps mid-token is unreadable, so a long one
                    scrolls horizontally inside its own box instead. */}
                <pre className="font-mono text-[12.5px] leading-6 text-ink-dim">
                  <code>{value.trim()}</code>
                </pre>
              </div>
            </div>
          ) : null,
        )}

        {/* Constraints stay prose. They are statements about bounds rather than
            a template to reproduce, and they are usually one line. */}
        {coding.constraints && (
          <>
            <h3 className="mt-5 text-[12px] uppercase tracking-[0.1em] text-ink-faint">
              Constraints
            </h3>
            <p className="mt-1.5 whitespace-pre-wrap text-[14px] leading-6 text-ink-dim">
              {coding.constraints.trim()}
            </p>
          </>
        )}

        {coding.testCases.length > 0 && (
          <>
            <h3 className="mt-5 text-[12px] uppercase tracking-[0.1em] text-ink-faint">
              Sample tests
            </h3>
            <ul className="mt-2 space-y-2">
              {coding.testCases.map((tc) => (
                <li
                  key={tc.id}
                  className="rounded-lg border border-line bg-surface-0 p-3 font-mono text-[12px]"
                >
                  <p className="text-ink-faint">input</p>
                  <p className="mt-0.5 whitespace-pre">{tc.stdin}</p>
                  <p className="mt-2 text-ink-faint">expected</p>
                  <p className="mt-0.5 whitespace-pre">{tc.expectedOutput}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[13px] text-ink-faint">
              Your submission is also graded against hidden tests you cannot see.
            </p>
          </>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Language"
            className="inline-flex rounded-lg border border-line bg-surface-1 p-0.5"
          >
            {languages.map((lang) => (
              <button
                key={lang}
                type="button"
                aria-pressed={language === lang}
                onClick={() => onLanguage(lang)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-[13px] transition-colors duration-150',
                  language === lang ? 'bg-surface-3 text-ink' : 'text-ink-dim hover:text-ink',
                )}
              >
                {LANGUAGE_LABELS[lang] ?? lang}
              </button>
            ))}
          </div>

          <div className="flex gap-2">
            <Button variant="secondary" loading={running} disabled={busy} onClick={onRun}>
              Run
            </Button>
            <Button loading={submitting} disabled={busy} onClick={onSubmit}>
              {submitLabel}
            </Button>
          </div>
        </div>

        {notice}

        {/* Stays on the page, where a toast does not. Someone who looked away
            at the buzzer needs to be able to come back and find out what
            happened to their work. */}
        {autoSubmitted && (
          <p className="rounded-lg border border-brand/30 bg-brand/10 px-3.5 py-2.5 text-[13px] text-brand">
            Time ran out, so we submitted what you had written. You do not need to do anything
            else.
          </p>
        )}

        <CodeEditor value={code} language={language} onChange={onCode} readOnly={busy} />

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger"
          >
            {describeError(error).detail}
          </p>
        ) : null}

        <AnimatePresence mode="wait">{verdict}</AnimatePresence>
      </section>
    </div>
  );
}
