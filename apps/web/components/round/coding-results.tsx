'use client';

import { motion } from 'framer-motion';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';
import { GradingFailed } from '@/components/grading-failed';
import { useSubmission } from '@/lib/hooks';
import { cn } from '@/lib/cn';
import type { RunResult } from '@/lib/types';

/// Verdict rendering for coding and debugging rounds.
///
/// Extracted from the round pages so the organizer preview renders the *same*
/// panels a participant sees. A preview with its own lookalike components would
/// drift, and a preview that has drifted is worse than none: it reports on a
/// screen nobody will actually be shown.

export function OutcomePill({ passed, label }: { passed: boolean; label: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-md px-2 py-0.5 text-[12px] font-medium',
        passed ? 'bg-success/15 text-success' : 'bg-danger/15 text-danger',
      )}
    >
      <span aria-hidden>{passed ? '✓' : '✕'}</span>
      {label}
    </span>
  );
}

/// One row of a graded verdict. The row's wording comes from `VerdictCopy`.
export interface GradedCase {
  key: string;
  hidden: boolean;
  message: string;
  passed: boolean;
}

/// A graded result, however it was produced.
///
/// Two callers with different origins and identical output: a real submission
/// polled from the database, and an organizer preview answered straight from the
/// judge with nothing persisted. Keeping the rendering here is what makes those
/// two look the same, which is the entire claim a preview makes.
export function GradedResultPanel({
  passed,
  total,
  score,
  executionMs,
  compileOutput,
  cases,
  copy = CODING_VERDICT,
}: {
  passed: number;
  total: number;
  score?: { raw: number; max: number } | null;
  executionMs?: number | null;
  compileOutput?: string | null;
  cases: GradedCase[];
  copy?: VerdictCopy;
}) {
  const allPassed = total > 0 && passed === total;

  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
      className="panel hairline overflow-hidden"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3">
        <div className="flex items-center gap-2.5">
          <Badge tone={allPassed ? 'success' : 'warn'}>
            {copy.summary(passed, total, allPassed)}
          </Badge>
          {score && (
            <span className="text-[14px] text-ink-dim">
              {score.raw} / {score.max} pts
            </span>
          )}
        </div>
        {executionMs !== null && executionMs !== undefined && (
          <span className="tabular font-mono text-[13px] text-ink-faint">{executionMs} ms</span>
        )}
      </div>

      {compileOutput && (
        <pre className="max-h-48 overflow-auto border-b border-line bg-surface-0 p-4 font-mono text-[12px] leading-relaxed text-danger">
          <code>{compileOutput}</code>
        </pre>
      )}

      <ul className="divide-y divide-line/60">
        {cases.map((entry, index) => (
          <li key={entry.key} className="flex items-center justify-between gap-3 px-4 py-2.5">
            <span className="text-[14px] text-ink-dim">
              {copy.caseLabel(entry.hidden, index)}
            </span>
            <div className="flex items-center gap-3">
              <span className="text-[13px] text-ink-faint">{entry.message}</span>
              <OutcomePill passed={entry.passed} label={entry.passed ? 'Pass' : 'Fail'} />
            </div>
          </li>
        ))}
      </ul>
    </motion.div>
  );
}

/// The wording around a verdict.
///
/// Coding and debugging rounds had two copies of this panel whose markup was
/// byte-identical and whose *words* differed in four places: a debugging round
/// says "Bug fixed" rather than "4 / 4 tests passed", and calls a visible case a
/// "Reproduction" rather than a "Sample test". The structure is shared and the
/// copy is a parameter, so the two cannot drift apart in layout while still
/// reading correctly for each format.
export interface VerdictCopy {
  queued: string;
  running: string;
  summary: (passed: number, total: number, allPassed: boolean) => string;
  caseLabel: (hidden: boolean, index: number) => string;
}

export const CODING_VERDICT: VerdictCopy = {
  queued: 'Queued for grading…',
  running: 'Running your code…',
  summary: (passed, total) => `${passed} / ${total} tests passed`,
  caseLabel: (hidden, index) =>
    hidden ? `Hidden test ${index + 1}` : `Sample test ${index + 1}`,
};

export const DEBUGGING_VERDICT: VerdictCopy = {
  queued: 'Queued…',
  running: 'Running the tests against your fix…',
  summary: (passed, total, allPassed) =>
    allPassed ? 'Bug fixed' : `${passed} of ${total} tests pass`,
  caseLabel: (hidden, index) =>
    hidden ? `Hidden test ${index + 1}` : `Reproduction ${index + 1}`,
};

/// A real submission, polled until the judge finishes.
///
/// Play mode only: it takes a submission id, which exists because a row was
/// written. The preview has no row, so it renders GradedResultPanel directly.
export function SubmissionPanel({
  submissionId,
  onRetry,
  retrying,
  copy = CODING_VERDICT,
}: {
  submissionId: string;
  onRetry: () => void;
  retrying: boolean;
  copy?: VerdictCopy;
}) {
  const { data } = useSubmission(submissionId);

  if (!data) return <Skeleton className="h-24 w-full rounded-xl" />;

  if (data.status === 'QUEUED' || data.status === 'RUNNING') {
    return (
      <div className="flex items-center gap-3 rounded-xl border border-line bg-surface-1 px-4 py-3.5">
        <span
          aria-hidden
          className="size-4 animate-spin rounded-full border-2 border-brand border-r-transparent"
        />
        <p aria-live="polite" className="text-[14px] text-ink-dim">
          {data.status === 'QUEUED' ? copy.queued : copy.running}
        </p>
      </div>
    );
  }

  if (data.status === 'SYSTEM_ERROR') {
    return <GradingFailed onRetry={onRetry} retrying={retrying} />;
  }

  return (
    <GradedResultPanel
      passed={data.passedTests ?? 0}
      total={data.totalTests ?? 0}
      // Unchanged from the original: a null rawScore renders no score at all,
      // rather than "0 pts", because an ungraded submission has no score —
      // which is a different thing from having scored zero.
      score={data.rawScore ? { raw: Number(data.rawScore), max: data.challenge.points } : null}
      executionMs={data.executionMs}
      compileOutput={data.compileOutput}
      copy={copy}
      cases={data.results.map((result) => ({
        key: result.testCaseId,
        hidden: result.hidden,
        message: result.message,
        passed: result.passed,
      }))}
    />
  );
}

/// Sample-case results from Run. Shows the inputs, which is safe because Run
/// only ever executes visible cases.
///
/// `caseLabel` because a debugging round calls these "Reproduction 1" rather
/// than "Sample test 1" — the only difference between the two copies of this
/// markup that used to exist.
export function RunResults({
  results,
  caseLabel = (index) => `Sample test ${index + 1}`,
}: {
  results: RunResult[];
  caseLabel?: (index: number) => string;
}) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 6 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.22 }}
      className="panel hairline divide-y divide-line/60"
    >
      {results.map((result, index) => (
        <div key={result.testCaseId} className="p-4">
          <div className="flex items-center justify-between gap-3">
            <span className="text-[14px]">{caseLabel(index)}</span>
            <OutcomePill passed={result.passed} label={result.message} />
          </div>

          <dl className="mt-3 grid gap-2 font-mono text-[12px] sm:grid-cols-3">
            {[
              ['Input', result.stdin],
              ['Expected', result.expectedOutput],
              ['Yours', result.actualOutput ?? '—'],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="mb-1 text-[11px] uppercase tracking-wide text-ink-faint">
                  {label}
                </dt>
                <dd className="overflow-x-auto whitespace-pre rounded-md border border-line bg-surface-0 px-2.5 py-1.5">
                  {value}
                </dd>
              </div>
            ))}
          </dl>

          {(result.stderr || result.compileOutput) && (
            <pre className="mt-3 max-h-40 overflow-auto rounded-md border border-danger/30 bg-danger/5 p-3 font-mono text-[12px] text-danger">
              <code>{result.compileOutput ?? result.stderr}</code>
            </pre>
          )}
        </div>
      ))}
    </motion.div>
  );
}
