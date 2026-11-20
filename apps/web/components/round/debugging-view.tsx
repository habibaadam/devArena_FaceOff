'use client';

import { AnimatePresence } from 'framer-motion';
import { useState, type ReactNode } from 'react';
import { CodeEditor } from '@/components/code-editor';
import { LanguageSwitch } from '@/components/round/language-switch';
import { WorkspaceFrame, type WorkspaceChrome } from '@/components/round/workspace-frame';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { protectedProps } from '@/components/round/protected-text';
import { reflowProse } from '@/lib/reflow-prose';
import { categoryLabel } from '@/lib/taxonomy';
import { useEditorInsert } from '@/lib/use-editor-insert';
import type { Challenge, Language } from '@/lib/types';

const errorMessage = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.displayMessage : fallback;

/// The files that come with the bug, one at a time.
///
/// A debugging question has no statement field, so the exhibits are where the
/// specification itself lives and none can be left out of sight. Chips choose
/// which one is open instead of stacking every file in its own scroll box: on a
/// phone that stack is where a thumb gets caught.
function Exhibits({ files }: Readonly<{ files: [string, string][] }>) {
  const [open, setOpen] = useState(0);
  const current = files[Math.min(open, files.length - 1)];

  return (
    <div className="mt-6">
      <h3 className="font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
        Exhibits · read only
      </h3>
      <div role="group" aria-label="Exhibits" className="mt-2 flex gap-2 overflow-x-auto pb-1">
        {files.map(([name], index) => (
          <button
            key={name}
            type="button"
            aria-pressed={open === index}
            onClick={() => setOpen(index)}
            className={cn(
              'flex min-h-11 shrink-0 items-center gap-2 rounded-full border px-4 font-mono text-[12.5px] transition-colors',
              open === index
                ? 'border-live/60 bg-live/10 text-live'
                : 'border-line-bright text-ink-dim hover:text-ink',
            )}
          >
            <span className="text-[10px] tracking-[0.1em] uppercase opacity-70">
              EX {String.fromCharCode(65 + index)}
            </span>
            {name}
          </button>
        ))}
      </div>
      <pre
        // The key makes a changed file a new element, so scroll position does
        // not carry over from the one before.
        key={current[0]}
        className="mt-2 overflow-x-auto rounded-xl border border-line bg-surface-1 p-3.5 font-mono text-[12px] leading-relaxed text-ink-dim"
      >
        <code>{current[1]}</code>
      </pre>
    </div>
  );
}

/// The case file: the report, the evidence, the exhibits and the reproduction
/// cases. It scrolls as part of its pane and holds no scroll areas of its own.
function CaseFile({
  challenge,
  protectText,
}: Readonly<{ challenge: Challenge; protectText: boolean }>) {
  const bug = challenge.debuggingChallenge;
  if (!bug) return null;

  const contextFiles = Object.entries(bug.contextFiles ?? {});

  return (
    <div
      className={cn('min-w-0', protectText && 'select-none')}
      {...protectedProps(protectText)}
    >
      <div className="flex flex-wrap gap-2">
        {bug.testCases.length > 0 && (
          <span className="rounded-full border border-live/55 bg-live/10 px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] text-live uppercase">
            Reproducible
          </span>
        )}
        <span className="rounded-full border border-line-bright px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] text-ink-dim uppercase">
          {challenge.points} pts
        </span>
      </div>

      <h2 className="mt-4 text-[clamp(1.35rem,5vw,1.8rem)] leading-tight">{challenge.title}</h2>

      {/* A rule rather than a box. The report is the complaint; the evidence below
          it is the thing to examine, and two boxes of equal weight gave no
          reading order. */}
      <div className="mt-5 max-w-[68ch] border-l-2 border-live pl-3.5">
        <p className="font-mono text-[10.5px] tracking-[0.14em] text-ink-faint uppercase">
          Reported
        </p>
        <p className="mt-1.5 text-[15px] leading-7 whitespace-pre-wrap text-ink-dim">
          {reflowProse(bug.bugReport)}
        </p>
      </div>

      {/* The failing output is the evidence. Without it this would just be a
          coding problem with unusually messy starter code. */}
      <div className="mt-6">
        <h3 className="flex items-center justify-between font-mono text-[11px] tracking-[0.16em] text-live uppercase">
          Evidence
          <span className="tracking-[0.1em] text-ink-faint">as reported</span>
        </h3>
        <pre className="mt-2 overflow-x-auto rounded-xl border border-danger/25 bg-danger/10 p-3.5 font-mono text-[12px] leading-relaxed text-danger">
          <code>{bug.failingTestOutput}</code>
        </pre>
      </div>

      {contextFiles.length > 0 && <Exhibits files={contextFiles} />}

      {bug.testCases.length > 0 && (
        <div className="mt-6">
          <h3 className="font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
            Reproduction
          </h3>
          <ul className="mt-2 space-y-2">
            {bug.testCases.map((tc) => (
              <li
                key={tc.id}
                className="overflow-x-auto rounded-xl border border-line bg-surface-1 p-3.5 font-mono text-[12px]"
              >
                <p className="text-ink-faint">input</p>
                <p className="mt-0.5 whitespace-pre">{tc.stdin}</p>
                <p className="mt-2 text-ink-faint">should produce</p>
                <p className="mt-0.5 whitespace-pre">{tc.expectedOutput}</p>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[13px] text-ink-faint">
            Hidden tests also run against your fix, so repairing only this case will not be enough.
          </p>
        </div>
      )}
    </div>
  );
}

/// One debugging challenge in the workspace: the case file, the editor, and where
/// the results land.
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
  progress,
  frame,
  runSummary = null,
  resultsVersion,
}: Readonly<{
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
  /// Always in view, under the top bar. The preview uses it to say nothing is
  /// recorded.
  notice?: ReactNode;
  /// Formatted time remaining, or null on an untimed round. It sits in the top
  /// bar, which stays in view however long the report is.
  timeLabel?: string | null;
  /// True on a round that checks for leaving the page: the bug report and the
  /// failing output cannot be selected or copied.
  protectText?: boolean;
  /// Whether a run or a submission has happened, so a submission can bring the
  /// participant to its result.
  progress?: { ran: boolean; submitted: boolean };
  /// The round's own header and what surrounds the case. Absent in the organizer
  /// preview, which sits in a page of its own.
  frame?: WorkspaceChrome;
  /// One line about the last run, shown above the phone dock.
  runSummary?: string | null;
  /// Changes each time there is a new result to look at.
  resultsVersion?: unknown;
}>) {
  const editor = useEditorInsert();
  const bug = challenge.debuggingChallenge;
  if (!bug) return null;

  const busy = running || submitting;

  // A short, stable reference for the case, taken from the challenge id rather
  // than invented. Participants and organizers quoting "case 7F3A" are quoting
  // the same thing, and it is short enough to say out loud.
  const caseRef = challenge.id.replace(/-/g, '').slice(-4).toUpperCase();

  return (
    <WorkspaceFrame
      title={frame?.title ?? challenge.title}
      backHref={frame?.backHref}
      badge={frame?.badge}
      problemTop={frame?.problemTop}
      problemBottom={frame?.problemBottom}
      resultsBottom={frame?.resultsBottom}
      variant={frame?.variant}
      subtitle={
        <p className="mt-0.5 font-mono text-[10.5px] tracking-[0.15em] text-live uppercase">
          Case {caseRef}
          <span className="text-ink-faint"> · {categoryLabel(challenge.category)}</span>
        </p>
      }
      timeLabel={timeLabel ?? null}
      notice={notice}
      problem={<CaseFile challenge={challenge} protectText={protectText} />}
      toolbar={<LanguageSwitch languages={languages} language={language} onLanguage={onLanguage} />}
      editor={
        <CodeEditor
          fill
          value={code}
          language={language}
          onChange={onCode}
          readOnly={busy}
          onReady={editor.onReady}
        />
      }
      onInsert={editor.insert}
      results={
        autoSubmitted || error || verdict ? (
          <>
            {autoSubmitted && (
              <p className="rounded-xl border border-brand/30 bg-brand/10 px-3.5 py-2.5 text-[13px] text-brand">
                Time ran out, so we submitted the fix you had written. You do not need to do
                anything else.
              </p>
            )}
            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger"
              >
                {errorMessage(error, 'Something went wrong.')}
              </p>
            ) : null}
            <AnimatePresence mode="wait">{verdict}</AnimatePresence>
          </>
        ) : null
      }
      emptyResults="Run your fix to check it against the reproduction cases. Hidden tests run when you submit."
      onRun={onRun}
      onSubmit={onSubmit}
      running={running}
      submitting={submitting}
      submitLabel="Submit fix"
      noun="fix"
      resultsKind={progress?.submitted ? 'submit' : progress?.ran ? 'run' : null}
      resultsVersion={resultsVersion}
      runSummary={runSummary}
    />
  );
}
