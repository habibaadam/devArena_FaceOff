'use client';

import { AnimatePresence } from 'framer-motion';
import type { ReactNode } from 'react';
import { CodeEditor } from '@/components/code-editor';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { protectedProps } from '@/components/round/protected-text';
import { reflowProse } from '@/lib/reflow-prose';
import { categoryLabel, LANGUAGE_LABELS } from '@/lib/taxonomy';
import type { Challenge, Language } from '@/lib/types';

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.displayMessage : fallback;

/// One debugging challenge: the bug report and its evidence on the left, the
/// editor on the right.
///
/// Presentation only, like ProblemView. It fetches nothing and submits nothing,
/// so the organizer preview renders the identical screen a participant gets.
/// Verdicts arrive through the `verdict` slot.
export function DebuggingView({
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
  notice,
  timeLabel,
  protectText = false,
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
  verdict?: ReactNode;
  /// Rendered above the editor. The preview uses it to say nothing is recorded.
  notice?: ReactNode;
  /// Formatted time remaining, or null on an untimed round. Shown on the case
  /// bar for the same reason the coding round shows it on its stage strip: the
  /// round header scrolls away, and on a long bug report that happens exactly
  /// when the clock starts to matter.
  timeLabel?: string | null;
  /// True on a round that checks for leaving the page: the bug report and the
  /// failing output cannot be selected or copied.
  protectText?: boolean;
}) {
  const bug = challenge.debuggingChallenge;
  if (!bug) return null;

  const busy = running || submitting;
  const contextFiles = Object.entries(bug.contextFiles ?? {});

  // A short, stable reference for the case, taken from the challenge id rather
  // than invented. Participants and organizers quoting "case 7F3A" are quoting
  // the same thing, and it is short enough to say out loud.
  const caseRef = challenge.id.replace(/-/g, '').slice(-4).toUpperCase();

  return (
    <div className="min-w-0 space-y-4">
      {/* The case bar. Everything on it is real: the reference derives from the
          challenge id, the category is the challenge's own, and "reproducible"
          is true exactly when reproduction cases exist. */}
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border border-line bg-surface-2 px-3.5 py-2.5 sm:px-4">
        <p className="font-mono text-[10.5px] uppercase tracking-[0.15em] text-live">
          Case {caseRef}
          <span className="text-ink-faint"> · {categoryLabel(challenge.category)}</span>
        </p>
        <span className="flex items-center gap-3">
          {bug.testCases.length > 0 && (
            <span className="border border-live/55 px-2 py-0.5 font-mono text-[9.5px] uppercase tracking-[0.14em] text-live">
              Reproducible
            </span>
          )}
          {timeLabel && (
            <span className="font-mono text-[11px] tabular-nums text-ink-dim">
              {timeLabel} left
            </span>
          )}
        </span>
      </div>

      <div className="grid min-w-0 gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)]">
      {/* Desktop-only scroll container, matching the coding round.
          
          Stacked on a phone this created a nested scroll area: flicking inside
          moved the bug report, flicking just outside moved the page, and
          reaching the editor meant scrolling the whole report first. */}
      <section
        className={cn(
          'min-w-0 space-y-4 lg:sticky lg:top-20 lg:max-h-[calc(100dvh-9rem)] lg:overflow-y-auto scroll-panel',
          protectText && 'select-none',
        )}
        {...protectedProps(protectText)}
      >
        <div>
          <h2 className="text-lg leading-snug">{challenge.title}</h2>
          {/* A rule rather than a box. The report is the complaint; the evidence
              below it is the thing to examine, and two boxes of equal weight
              gave no reading order. */}
          <div className="mt-3 border-l-2 border-live pl-3.5">
            <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint">
              Reported
            </p>
            <p className="mt-1.5 whitespace-pre-wrap text-[14.5px] leading-7 text-ink-dim">
              {reflowProse(bug.bugReport)}
            </p>
          </div>
        </div>

        {/* The failing output is the evidence. Without it this would just be a
            coding problem with unusually messy starter code. */}
        <div className="panel hairline overflow-hidden">
          <p className="flex items-center gap-3 border-b border-line bg-surface-2 px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-live">
            Evidence
            <span className="ml-auto tracking-[0.1em] text-ink-faint">as reported</span>
          </p>
          <pre className="max-h-64 overflow-auto bg-surface-0 p-4 font-mono text-[12px] leading-relaxed text-danger">
            <code>{bug.failingTestOutput}</code>
          </pre>
        </div>

        {contextFiles.length > 0 && (
          <div className="panel hairline overflow-hidden">
            <p className="border-b border-line bg-surface-2 px-4 py-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint">
              Exhibits · read only
            </p>
            {contextFiles.map(([name, content], index) => (
              // Every exhibit is open. These used to be genuinely
              // supplementary -- a file you consult if you want it -- but a
              // debugging question has no statement field, so the exhibits are
              // now where the specification itself lives. Collapsed, a
              // participant could sit looking at a bug report with no idea the
              // rules they are judged against are one click away.
              //
              // Opening only the first would have been enough if "first" meant
              // anything: contextFiles is a jsonb column, and Postgres does not
              // preserve object key order, so index 0 is whichever filename
              // happens to sort first. Each body is already height-capped and
              // scrollable, so opening all of them costs nothing.
              <details
                key={name}
                open
                className="border-b border-line/60 last:border-0"
              >
                <summary className="flex cursor-pointer items-center gap-2.5 px-4 py-2.5 font-mono text-[12.5px] text-ink-dim hover:text-ink">
                  <span className="border border-line-bright px-1.5 text-[9px] uppercase tracking-[0.1em] text-ink-faint">
                    EX {String.fromCharCode(65 + index)}
                  </span>
                  <span className="min-w-0 truncate">{name}</span>
                </summary>
                <pre className="max-h-56 overflow-auto bg-surface-0 p-4 font-mono text-[12px] leading-relaxed">
                  <code>{content}</code>
                </pre>
              </details>
            ))}
          </div>
        )}

        {bug.testCases.length > 0 && (
          <div className="panel hairline p-4 sm:p-5">
            <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-faint">
              Reproduction
            </p>
            <ul className="mt-2.5 space-y-2">
              {bug.testCases.map((tc) => (
                <li key={tc.id} className="rounded-lg border border-line bg-surface-0 p-3 font-mono text-[12px]">
                  <p className="text-ink-faint">input</p>
                  <p className="mt-0.5 whitespace-pre">{tc.stdin}</p>
                  <p className="mt-2 text-ink-faint">should produce</p>
                  <p className="mt-0.5 whitespace-pre">{tc.expectedOutput}</p>
                </li>
              ))}
            </ul>
            <p className="mt-3 text-[13px] text-ink-faint">
              Hidden tests also run against your fix, so repairing only this case will not be
              enough.
            </p>
          </div>
        )}
      </section>

      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div
            role="group"
            aria-label="Language"
            className="inline-flex flex-wrap rounded-lg border border-line bg-surface-1 p-0.5"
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
            <Button
              variant="secondary"
              loading={running}
              disabled={busy}
              onClick={onRun}
            >
              Run
            </Button>
            <Button loading={submitting} disabled={busy} onClick={onSubmit}>
              Submit fix
            </Button>
          </div>
        </div>

        {autoSubmitted && (
          <p className="rounded-lg border border-brand/30 bg-brand/10 px-3.5 py-2.5 text-[13px] text-brand">
            Time ran out, so we submitted the fix you had written. You do not need to do
            anything else.
          </p>
        )}

        {notice}

        <CodeEditor value={code} language={language} onChange={onCode} readOnly={busy} />

        {error ? (
          <p
            role="alert"
            className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger"
          >
            {errorMessage(error, 'Something went wrong.')}
          </p>
        ) : null}

        <AnimatePresence mode="wait">{verdict}</AnimatePresence>
        </section>
      </div>
    </div>
  );
}
