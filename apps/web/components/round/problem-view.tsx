'use client';

import { AnimatePresence } from 'framer-motion';
import type { ReactNode } from 'react';
import { CodeEditor } from '@/components/code-editor';
import { LanguageSwitch } from '@/components/round/language-switch';
import { WorkspaceFrame, type WorkspaceChrome } from '@/components/round/workspace-frame';
import { describeError } from '@/lib/api';
import { cn } from '@/lib/cn';
import { protectedProps } from '@/components/round/protected-text';
import { reflowProse, tidyGrammar } from '@/lib/reflow-prose';
import { categoryLabel } from '@/lib/taxonomy';
import { useEditorInsert } from '@/lib/use-editor-insert';
import type { Challenge, Language } from '@/lib/types';

const STAGES = ['Brief', 'Build', 'Run', 'Submit'];

/// Where you are in the problem. Dots on a phone, where the bar has no room for
/// words, and the names from a container width of 56rem.
function StageSteps({ index }: Readonly<{ index: number }>) {
  return (
    <ol className="mt-0.5 flex items-center gap-2 font-mono text-[10px] tracking-[0.1em] uppercase">
      {STAGES.map((stage, i) => (
        <li
          key={stage}
          aria-current={i === index ? 'step' : undefined}
          className={cn(
            'flex items-center gap-1.5',
            i < index && 'text-brand-bright',
            i === index && 'text-ink',
            i > index && 'text-ink-faint',
          )}
        >
          <span
            aria-hidden
            className={cn(
              'size-1.5 rounded-full @4xl:hidden',
              i <= index ? 'bg-brand-bright' : 'bg-line-bright',
            )}
          />
          <span className={cn('@max-4xl:sr-only')}>{stage}</span>
        </li>
      ))}
    </ol>
  );
}

/// The brief itself: statement, the two literal grammars, constraints, and the
/// worked examples. It scrolls as part of its pane and holds no scroll areas of
/// its own, apart from a code block moving sideways inside itself.
function Brief({
  challenge,
  protectText,
}: Readonly<{ challenge: Challenge; protectText: boolean }>) {
  const coding = challenge.codingChallenge;
  if (!coding) return null;

  return (
    <div
      className={cn('min-w-0', protectText && 'select-none')}
      {...protectedProps(protectText)}
    >
      <div className="flex flex-wrap gap-2">
        <span className="rounded-full border border-brand-bright bg-brand/10 px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] text-brand-bright uppercase">
          {categoryLabel(challenge.category)}
        </span>
        <span className="rounded-full border border-line-bright px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] text-ink-dim uppercase">
          {challenge.points} pts
        </span>
      </div>

      <h2 className="mt-4 text-[clamp(1.4rem,5vw,1.9rem)] leading-tight">{challenge.title}</h2>

      {/* leading-7 rather than leading-relaxed. A statement is mostly short
          numbered rules, and loose leading makes each rule float as its own
          island instead of reading as a list. A rule down the brief, so the
          contract below reads as a separate kind of thing rather than more
          prose. */}
      <p className="mt-5 max-w-[68ch] border-l-2 border-brand pl-3.5 text-[15px] leading-7 whitespace-pre-wrap text-ink-dim">
        {reflowProse(coding.statement)}
      </p>

      {/* Input and output format are LITERAL GRAMMARS, not narrative.

          `key|customer|amountCents` and `LEDGER <count> <total>` are the exact
          shape the judge compares against: the pipe, the token names and the
          spacing are the contract. Set in the body sans-serif at prose leading, a
          pipe reads as a typographic artifact and `<key>` reads as markup. So
          they are mono, bordered and tight, like the sample tests below, and a
          long line scrolls sideways inside its own box instead of wrapping
          mid-token. */}
      {([
        ['Input format', coding.inputFormat],
        ['Output format', coding.outputFormat],
      ] as const).map(([heading, value]) =>
        value ? (
          <div key={heading} className="mt-6">
            <h3 className="font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
              {heading}
            </h3>
            <div className="mt-2 overflow-x-auto rounded-xl border border-line bg-surface-1 p-3.5">
              <pre className="font-mono text-[12.5px] leading-6 text-ink-dim">
                <code>{tidyGrammar(value)}</code>
              </pre>
            </div>
          </div>
        ) : null,
      )}

      {/* Constraints stay prose. They are statements about bounds rather than a
          template to reproduce, and they are usually one line. */}
      {coding.constraints && (
        <div className="mt-6">
          <h3 className="font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
            Constraints
          </h3>
          <p className="mt-2 max-w-[68ch] text-[14px] leading-6 whitespace-pre-wrap text-ink-dim">
            {reflowProse(coding.constraints.trim())}
          </p>
        </div>
      )}

      {/* The contract: what arrives and what to print, side by side, because
          getting the output shape wrong is the commonest way to fail a scenario
          question and the two are meant to be compared. */}
      {coding.testCases.length > 0 && (
        <div className="mt-6">
          <h3 className="font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
            The contract
          </h3>
          <div className="mt-2 overflow-hidden rounded-xl border border-line bg-surface-1">
            {coding.testCases.map((tc, index) => (
              <div
                key={tc.id}
                className={cn('grid min-[420px]:grid-cols-2', index > 0 && 'border-t border-line')}
              >
                <div className="min-w-0 border-b border-line p-3.5 min-[420px]:border-r min-[420px]:border-b-0">
                  <p className="font-mono text-[10px] tracking-[0.13em] text-ink-faint uppercase">
                    You receive
                  </p>
                  <pre className="mt-1.5 overflow-x-auto font-mono text-[12px] leading-6 whitespace-pre text-ink-dim">
                    <code>{tc.stdin}</code>
                  </pre>
                </div>
                <div className="min-w-0 p-3.5">
                  <p className="font-mono text-[10px] tracking-[0.13em] text-brand-bright uppercase">
                    You print
                  </p>
                  <pre className="mt-1.5 overflow-x-auto font-mono text-[12px] leading-6 whitespace-pre text-ink-dim">
                    <code>{tc.expectedOutput}</code>
                  </pre>
                </div>
              </div>
            ))}
          </div>
          <p className="mt-3 text-[13px] text-ink-faint">Hidden tests also run against your submission.</p>
        </div>
      )}
    </div>
  );
}

/// One coding problem in the workspace: the brief, the editor, and where the
/// results land.
///
/// Presentation only. It fetches nothing, submits nothing and knows nothing
/// about submissions, which is what lets the organizer preview render the
/// identical screen a participant gets. Verdicts arrive through the `verdict`
/// slot, so a real polled submission and a preview's dry-run result land in the
/// same place without this component learning the difference.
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
  progress,
  timeLabel,
  protectText = false,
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
  /// Keyed by the caller, so AnimatePresence can cross-fade one verdict for
  /// another.
  verdict?: ReactNode;
  /// "Submit" when playing, "Submit fix" on a debugging round.
  submitLabel?: string;
  /// Always in view, under the top bar. The preview uses it to say nothing is
  /// recorded.
  notice?: ReactNode;
  /// Drives the stage dots. Derived by the caller, because only the caller knows
  /// whether a run or a submission has happened: the verdict arrives here as an
  /// opaque node and cannot be inspected.
  progress?: { ran: boolean; submitted: boolean };
  /// Formatted time remaining, or null on an untimed round.
  timeLabel?: string | null;
  /// True on a round that checks for leaving the page: the problem text cannot be
  /// selected or copied.
  protectText?: boolean;
  /// The round's own header and what surrounds the problem. Absent in the
  /// organizer preview, which sits in a page of its own.
  frame?: WorkspaceChrome;
  /// One line about the last run, shown above the phone dock.
  runSummary?: string | null;
  /// Changes each time there is a new result to look at.
  resultsVersion?: unknown;
}>) {
  const editor = useEditorInsert();
  if (!challenge.codingChallenge) return null;

  const busy = running || submitting;

  // Brief is always behind you once the problem has loaded. After that the
  // furthest thing you have done decides where you are.
  const stageIndex = progress?.submitted ? 3 : progress?.ran ? 2 : 1;

  return (
    <WorkspaceFrame
      title={frame?.title ?? challenge.title}
      backHref={frame?.backHref}
      badge={frame?.badge}
      problemTop={frame?.problemTop}
      problemBottom={frame?.problemBottom}
      resultsBottom={frame?.resultsBottom}
      variant={frame?.variant}
      subtitle={<StageSteps index={stageIndex} />}
      timeLabel={timeLabel ?? null}
      notice={notice}
      problem={<Brief challenge={challenge} protectText={protectText} />}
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
            {/* Stays on the page, where a toast does not. Someone who looked away
                at the buzzer needs to be able to come back and find out what
                happened to their work. */}
            {autoSubmitted && (
              <p className="rounded-xl border border-brand/30 bg-brand/10 px-3.5 py-2.5 text-[13px] text-brand">
                Time ran out, so we submitted what you had written. You do not need to do anything
                else.
              </p>
            )}
            {error ? (
              <p
                role="alert"
                className="rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger"
              >
                {describeError(error).detail}
              </p>
            ) : null}
            <AnimatePresence mode="wait">{verdict}</AnimatePresence>
          </>
        ) : null
      }
      emptyResults="Run your code to see how it does against the visible cases. Hidden tests run when you submit."
      onRun={onRun}
      onSubmit={onSubmit}
      running={running}
      submitting={submitting}
      submitLabel={submitLabel}
      noun="solution"
      resultsKind={progress?.submitted ? 'submit' : progress?.ran ? 'run' : null}
      resultsVersion={resultsVersion}
      runSummary={runSummary}
    />
  );
}
