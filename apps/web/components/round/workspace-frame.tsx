'use client';

import Link from 'next/link';
import { useEffect, useState, type ReactNode } from 'react';
import { ArrowLeft, CheckCheck, Code2, FileText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { SymbolRow } from '@/components/round/symbol-row';
import { useShellFocus } from '@/components/shell-focus';
import { useVisualViewport } from '@/lib/use-visual-viewport';
import { cn } from '@/lib/cn';

type Tab = 'problem' | 'code' | 'results';

const TABS = [
  { id: 'problem', label: 'Problem', icon: FileText },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'results', label: 'Results', icon: CheckCheck },
] as const;

/// What a page supplies around a view: the round's own header and the things
/// that belong to the round rather than to one problem.
export interface WorkspaceChrome {
  title: string;
  /// Where "back" goes. Absent in the organizer preview, which has its own.
  backHref?: string;
  badge?: ReactNode;
  /// Above the problem: round rules, the switch between problems.
  problemTop?: ReactNode;
  /// Below the problem: the way out of the round.
  problemBottom?: ReactNode;
  /// Below the results: finishing this part of the round.
  resultsBottom?: ReactNode;
  /// `screen` fills the window and takes over from the app shell; `embedded`
  /// sits in a page of its own height, as in the organizer preview.
  variant?: 'screen' | 'embedded';
}

export interface WorkspaceFrameProps extends WorkspaceChrome {
  subtitle?: ReactNode;
  timeLabel: string | null;
  /// A strip under the top bar, for something that must always be in view.
  notice?: ReactNode;

  problem: ReactNode;
  toolbar: ReactNode;
  editor: ReactNode;
  /// What the results pane shows: notices, errors and the verdict. Null renders
  /// the empty state.
  results: ReactNode;
  emptyResults: string;

  onInsert?: (text: string) => void;
  onRun: () => void;
  onSubmit: () => void;
  running: boolean;
  submitting: boolean;
  submitLabel: string;
  /// What is being handed in, for the confirmation: "solution" or "fix".
  noun: string;

  /// What the last action produced, and a value that changes each time there is a
  /// new one. A submission switches to the results; a run only leaves a note.
  resultsKind: 'run' | 'submit' | null;
  resultsVersion: unknown;
  /// One line about the last run, shown above the dock.
  runSummary: string | null;
}

/// A coding workspace laid out for the screen it is on.
///
/// On a phone it is three tabs, Problem, Code and Results, and only one is on
/// screen at a time. Each is the only thing that scrolls, so there are no
/// scroll areas inside scroll areas for a thumb to get caught in. Run and Submit
/// sit in a dock under the editor, above the keyboard, and the clock stays in
/// the top bar. From a container width of 56rem the problem sits beside the
/// editor with the results beneath it.
///
/// It lays out by the width of its own container rather than the window, so it
/// is right with the desktop rail open or shut and inside the organizer preview.
export function WorkspaceFrame({
  title,
  backHref,
  badge,
  problemTop,
  problemBottom,
  resultsBottom,
  variant = 'embedded',
  subtitle,
  timeLabel,
  notice,
  problem,
  toolbar,
  editor,
  results,
  emptyResults,
  onInsert,
  onRun,
  onSubmit,
  running,
  submitting,
  submitLabel,
  noun,
  resultsKind,
  resultsVersion,
  runSummary,
}: Readonly<WorkspaceFrameProps>) {
  const screen = variant === 'screen';
  useShellFocus(screen);
  const viewport = useVisualViewport(screen);

  const [tab, setTab] = useState<Tab>('problem');
  const [unread, setUnread] = useState(false);
  const [confirming, setConfirming] = useState(false);

  // Handing work in always brings you to what happened to it. A run does not:
  // it would pull you out of the editor mid-thought, so it leaves a summary
  // above the dock and a dot on Results instead.
  useEffect(() => {
    if (submitting) setTab('results');
  }, [submitting]);

  useEffect(() => {
    if (resultsVersion == null) return;
    if (resultsKind === 'submit') setTab('results');
    else setUnread(true);
  }, [resultsVersion, resultsKind]);

  useEffect(() => {
    if (tab === 'results') setUnread(false);
  }, [tab]);

  const busy = running || submitting;
  const pane = (id: Tab) => (tab === id ? 'block' : 'hidden');

  const actions = (
    <>
      <Button
        variant="secondary"
        size="lg"
        className="rounded-full!"
        loading={running}
        disabled={busy}
        onClick={onRun}
      >
        Run
      </Button>
      <Button
        size="lg"
        className="rounded-full!"
        loading={submitting}
        disabled={busy}
        onClick={() => setConfirming(true)}
      >
        {submitLabel}
      </Button>
    </>
  );

  return (
    <>
    <div
      className={cn('@container', screen ? 'h-dvh' : 'h-[min(80dvh,860px)] min-h-[560px]')}
      // Sized to what is visible, so the dock rides above the keyboard.
      style={
        screen && viewport
          ? { height: viewport.height, transform: `translateY(${viewport.offsetTop}px)` }
          : undefined
      }
    >
      <div
        className={cn(
          'flex h-full flex-col bg-surface-0',
          !screen && 'overflow-hidden rounded-2xl border border-line',
        )}
      >
        {/* The top bar: where you are and how long is left, always in view. */}
        <header className="flex min-h-14 shrink-0 items-center gap-2 border-b border-line px-2 sm:px-3">
          {backHref && (
            <Link
              href={backHref}
              aria-label="Back to the round"
              className="grid size-11 shrink-0 place-items-center rounded-xl text-ink-dim transition-colors hover:bg-surface-2 hover:text-ink"
            >
              <ArrowLeft aria-hidden size={20} strokeWidth={1.75} />
            </Link>
          )}

          <div className={cn('min-w-0 flex-1', !backHref && 'pl-2')}>
            <div className="flex items-center gap-2.5">
              <h1 className="truncate text-[16px] font-semibold tracking-tight">{title}</h1>
              {badge && <span className="hidden shrink-0 @4xl:inline-flex">{badge}</span>}
            </div>
            {subtitle}
          </div>

          {timeLabel && (
            <p aria-hidden className="shrink-0 pr-2 font-mono text-xl tabular-nums text-live">
              {timeLabel}
              <span className="ml-1.5 hidden text-[10px] tracking-[0.12em] text-ink-faint uppercase @4xl:inline">
                left
              </span>
            </p>
          )}
        </header>

        {notice && <div className="shrink-0 border-b border-line px-4 py-2.5">{notice}</div>}

        <div className="relative min-h-0 flex-1 @4xl:grid @4xl:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] @4xl:grid-rows-[minmax(0,1.5fr)_minmax(0,1fr)]">
          <section
            id="workspace-problem"
            aria-label="Problem"
            className={cn(
              'h-full overflow-y-auto overscroll-contain p-4 sm:p-6 @4xl:row-span-2 @4xl:block @4xl:border-r @4xl:border-line',
              pane('problem'),
            )}
          >
            {problemTop}
            {problem}
            {problemBottom}
          </section>

          <section
            id="workspace-code"
            aria-label="Code"
            className={cn(
              'h-full min-h-0 grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden p-3 sm:p-4 @4xl:col-start-2 @4xl:row-start-1 @4xl:grid',
              tab === 'code' ? 'grid' : 'hidden',
            )}
          >
            <div className="flex flex-wrap items-center justify-between gap-3">
              {toolbar}
              <div className="hidden gap-2.5 @4xl:flex">{actions}</div>
            </div>
            {editor}
          </section>

          <section
            id="workspace-results"
            aria-label="Results"
            aria-live="polite"
            className={cn(
              'h-full overflow-y-auto overscroll-contain p-4 sm:p-6 @4xl:col-start-2 @4xl:row-start-2 @4xl:block @4xl:border-t @4xl:border-line',
              pane('results'),
            )}
          >
            <h2 className="font-mono text-[11px] font-medium tracking-[0.18em] text-ink-faint uppercase">
              Results
            </h2>
            <div className="mt-4 space-y-4">
              {results ?? (
                <div className="max-w-[46ch] py-6 text-ink-dim">
                  <p className="font-display text-[17px] font-semibold tracking-[-0.01em] text-ink">
                    Nothing run yet
                  </p>
                  <p className="mt-2 text-[14px] leading-relaxed">{emptyResults}</p>
                </div>
              )}
            </div>
            {resultsBottom && <div className="mt-8">{resultsBottom}</div>}
          </section>
        </div>

        {/* The dock: a note on the last run, the symbols a phone keyboard buries,
            and the two actions. Phone only, and only while writing code. */}
        <div
          className={cn(
            'shrink-0 border-t border-line bg-surface-0 px-3 pt-2 pb-2.5 @4xl:hidden',
            tab === 'code' ? 'block' : 'hidden',
          )}
        >
          {runSummary && (
            <button
              type="button"
              onClick={() => setTab('results')}
              className="mb-2 flex min-h-11 w-full items-center justify-between rounded-xl border border-line bg-surface-1 px-3.5 font-mono text-[12.5px] text-ink-dim"
            >
              <span>Ran: {runSummary}</span>
              <span className="text-brand-bright">Details</span>
            </button>
          )}
          {onInsert && <SymbolRow onInsert={onInsert} />}
          <div className="grid grid-cols-[1fr_1.3fr] gap-2.5">{actions}</div>
        </div>

        <nav
          role="tablist"
          aria-label="Sections"
          className="grid shrink-0 grid-cols-3 border-t border-line bg-surface-0 pb-[env(safe-area-inset-bottom)] @4xl:hidden"
        >
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              aria-controls={`workspace-${id}`}
              onClick={() => setTab(id)}
              className={cn(
                'relative grid min-h-14 content-center justify-items-center gap-0.5 text-[12.5px] font-semibold transition-colors',
                tab === id ? 'text-brand-bright' : 'text-ink-faint',
              )}
            >
              {tab === id && (
                <span aria-hidden className="absolute inset-x-[22%] top-0 h-0.5 rounded-b-full bg-brand" />
              )}
              <Icon aria-hidden size={20} strokeWidth={1.5} />
              {label}
              {id === 'results' && unread && (
                <span
                  aria-label="New result"
                  className="absolute top-2.5 left-[calc(50%+14px)] size-2 rounded-full bg-brand-bright"
                />
              )}
            </button>
          ))}
        </nav>
      </div>
    </div>

      <ConfirmDialog
        open={confirming}
        destructive={false}
        title={`Submit your ${noun}?`}
        description="Hidden tests will run against it, and the result counts towards your score."
        confirmLabel={submitLabel}
        cancelLabel="Keep working"
        onConfirm={() => {
          setConfirming(false);
          onSubmit();
        }}
        onCancel={() => setConfirming(false)}
      />
    </>
  );
}
