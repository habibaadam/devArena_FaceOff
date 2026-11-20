'use client';

import { use, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthGate } from '@/components/auth-gate';
import { Shell } from '@/components/shell';
import { RoundSegmentGate } from '@/components/round-start-gate';
import { RoundStateBadge } from '@/components/ui/badge';
import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { useCurrentUser, useRound } from '@/lib/hooks';
import { brokenFor, useProblemEditor } from '@/lib/use-problem-editor';
import { useAutoSubmit, useRoundClock } from '@/lib/use-round-clock';
import { IntegrityWarning } from '@/components/round/integrity-warning';
import { useIntegrityGuard } from '@/lib/use-integrity-guard';
import { RoundRules } from '@/components/round-rules';
import { RoundClosed, RoundExitLinks, isRoundClosed } from '@/components/round-exit';
import { FinishPart } from '@/components/round/finish-part';
import {
  DEBUGGING_VERDICT,
  RunResults,
  SubmissionPanel,
} from '@/components/round/coding-results';
import { DebuggingView } from '@/components/round/debugging-view';
import type { WorkspaceChrome } from '@/components/round/workspace-frame';
import { summarizeRun } from '@/lib/workspace-state';
import type { Challenge, Language, RunResult } from '@/lib/types';
import { cn } from '@/lib/cn';

const message = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.displayMessage : fallback;


function DebuggingWorkspace({
  roundId,
  challengeId,
  languages,
  chrome,
  protectText = false,
}: Readonly<{
  roundId: string;
  challengeId: string;
  languages: Language[];
  /// The round's own header and what surrounds the case.
  chrome: WorkspaceChrome;
  /// The round checks for leaving the page, so the bug report is not copyable.
  protectText?: boolean;
}>) {
  const [submissionId, setSubmissionId] = useState<string | null>(null);
  const [runResults, setRunResults] = useState<RunResult[] | null>(null);
  const queryClient = useQueryClient();
  const toast = useToast();

  const { data: challenge, isLoading } = useQuery({
    queryKey: ['challenge', challengeId, roundId],
    queryFn: () => api<Challenge>(`/challenges/${challengeId}/in-round/${roundId}`),
    retry: false,
  });

  const bug = challenge?.debuggingChallenge;

  const { data: me } = useCurrentUser();

  // Language, code, seeding and the stored draft. Shared with the coding round
  // and with the organizer preview, which passes persistDraft: false.
  //
  // Seeded from brokenCode rather than starterCode: starting from a blank
  // editor would defeat the point, since the participant is meant to read and
  // repair this. A saved draft still takes precedence, because a half-finished
  // repair is worth more than the untouched original.
  const { language, setLanguage, code, setCode, draft } = useProblemEditor({
    challenge,
    languages,
    userId: me?.id,
    seed: brokenFor,
  });

  const run = useMutation({
    mutationFn: () =>
      api<{ results: RunResult[] }>('/submissions/code/run', {
        method: 'POST',
        body: { roundId, challengeId, language, sourceCode: code },
      }),
    onSuccess: (data) => {
      setRunResults(data.results);
      setSubmissionId(null);
    },
  });

  const submit = useMutation({
    mutationFn: () =>
      api<{ id: string }>('/submissions/code', {
        method: 'POST',
        body: { roundId, challengeId, language, sourceCode: code },
      }),
    onSuccess: (data) => {
      // Grading is asynchronous, so without this the button just stops spinning
      // and nothing visibly happens until the poll returns a verdict.
      toast.success('Submitted for grading', 'Your result appears below when the judge finishes.');
      draft.clear();
      setSubmissionId(data.id);
      setRunResults(null);
      queryClient.invalidateQueries({ queryKey: ['my-submissions', roundId] });
    },
    onError: (error) =>
      toast.error(
        'Submission refused',
        error instanceof ApiError ? error.displayMessage : undefined,
      ),
  });

  // Same contract as the coding round: the component holding the code is the
  // only one that can send it, and the round is already in the query cache.
  const { remainingMs, label: timeLabel } = useRoundClock(roundId, 'DEBUGGING');

  const autoSubmitted = useAutoSubmit({
    remainingMs,
    enabled: Boolean(code.trim()) && !submit.isPending && !submissionId,
    onFire: () => {
      toast.success('Time is up, submitting for you', 'We sent what you had.');
      submit.mutate();
    },
  });

  if (isLoading) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (!bug) return null;

  return (
    <DebuggingView
      protectText={protectText}
      challenge={challenge}
      languages={languages}
      language={language}
      onLanguage={setLanguage}
      code={code}
      onCode={setCode}
      onRun={() => run.mutate()}
      onSubmit={() => submit.mutate()}
      running={run.isPending}
      submitting={submit.isPending}
      error={run.error ?? submit.error}
      autoSubmitted={autoSubmitted}
      progress={{ ran: runResults !== null, submitted: submissionId !== null }}
      frame={{ ...chrome, variant: 'screen' }}
      runSummary={summarizeRun(runResults, 'reproductions')}
      resultsVersion={submissionId ?? runResults}
      timeLabel={remainingMs !== null && remainingMs > 0 ? timeLabel : null}
      verdict={
        submissionId ? (
          <SubmissionPanel
            key={submissionId}
            copy={DEBUGGING_VERDICT}
            submissionId={submissionId}
            // Resubmits the editor's current contents, so a participant who
            // adjusted something after the failure retries what they can see.
            onRetry={() => submit.mutate()}
            retrying={submit.isPending}
          />
        ) : runResults ? (
          <RunResults
            key="run"
            results={runResults}
            caseLabel={(index) => `Reproduction ${index + 1}`}
          />
        ) : null
      }
    />
  );
}

function DebuggingRound({ roundId }: { roundId: string }) {
  const { data: round, isLoading, error } = useRound(roundId);
  // Whether leaving this page is checked for, which is a setting of the round.
  const integrityOn = round?.integrityPenaltyPercent != null;
  const integrity = useIntegrityGuard({
    roundId,
    enabled: integrityOn && round?.state === 'LIVE',
  });
  // This participant's clock, not the round's. `round.endsAt` is only ever an
  // organizer's scheduled close; the time that bounds THIS person started when
  // they pressed Start.
  const { label, remainingMs } = useRoundClock(roundId, 'DEBUGGING');
  const requested = useSearchParams().get('challenge');
  const [activeId, setActiveId] = useState<string | null>(null);

  const { data: ids } = useQuery({
    // Only this round's DEBUGGING challenges. A round holds challenges of any
    // kind now, so an unfiltered manifest would page this workspace through
    // problems it cannot render.
    queryKey: ['round-question-ids', roundId, 'DEBUGGING'],
    queryFn: () =>
      api<{ challengeIds: string[] }>(`/rounds/${roundId}/challenge-ids?type=DEBUGGING`),
    retry: false,
  });

  // Opens on the problem the hub linked to, when it linked to one. Checked
  // against the manifest rather than trusted: a stale link, or one for a
  // challenge in another round, falls back to the first instead of rendering
  // an empty workspace.
  useEffect(() => {
    if (activeId || !ids || ids.challengeIds.length === 0) return;
    setActiveId(
      requested && ids.challengeIds.includes(requested) ? requested : ids.challengeIds[0],
    );
  }, [ids, activeId, requested]);

  if (isLoading) return <SkeletonRows rows={4} />;

  if (error) {
    return (
      <div className="panel p-6 sm:p-10 text-center">
        <h1 className="text-lg">Round unavailable</h1>
        <p className="mt-2 text-[14px] text-ink-dim">{message(error, 'Please try again.')}</p>
      </div>
    );
  }

  if (!round) return null;

  const closed = isRoundClosed(round.state);

  // The workspace takes the whole screen. Everything the round puts around a bug
  // moves into it: the header into its top bar, the rules and the switch between
  // bugs above the case file, the way out below it, and finishing the part under
  // the results.
  if (!closed && activeId) {
    const chrome: WorkspaceChrome = {
      title: round.name,
      backHref: `/rounds/${roundId}`,
      badge: <RoundStateBadge state={round.state} />,
      problemTop: (
        <>
          <p className="mb-4 text-[14px] text-ink-faint">
            Read the report, find the cause, make the tests pass.
          </p>

          <details className="mb-5 rounded-xl border border-line bg-surface-1">
            <summary className="min-h-11 cursor-pointer px-4 py-3 text-[13px] text-ink-dim">
              Round rules
            </summary>
            <div className="border-t border-line p-4">
              <RoundRules round={round} kinds={['DEBUGGING']} />
            </div>
          </details>

          {ids && ids.challengeIds.length > 1 && (
            <nav aria-label="Bugs" className="mb-5 flex flex-wrap gap-2">
              {ids.challengeIds.map((id, index) => (
                <button
                  key={id}
                  type="button"
                  aria-current={activeId === id ? 'true' : undefined}
                  onClick={() => setActiveId(id)}
                  className={cn(
                    'min-h-11 rounded-full border px-4 text-[13px] transition-colors duration-150',
                    activeId === id
                      ? 'border-brand bg-brand/10 text-ink'
                      : 'border-line bg-surface-1 text-ink-dim hover:border-line-bright hover:text-ink',
                  )}
                >
                  Bug {index + 1}
                </button>
              ))}
            </nav>
          )}
        </>
      ),
      problemBottom: <RoundExitLinks competitionId={round.competitionId} roundId={roundId} />,
      // Only one part of a round is timed at a time, so finishing this one is
      // how a participant reaches the next without waiting out its clock.
      resultsBottom: (
        <div className="flex justify-center">
          <FinishPart roundId={roundId} segment="DEBUGGING" />
        </div>
      ),
    };

    return (
      <>
        <IntegrityWarning
          warning={integrity.warning}
          freeWarnings={round.integrityFreeWarnings ?? 1}
          penaltyPercent={round.integrityPenaltyPercent ?? 0}
          onAcknowledge={integrity.acknowledge}
        />
        <DebuggingWorkspace
          key={activeId}
          roundId={roundId}
          protectText={integrityOn}
          challengeId={activeId}
          chrome={chrome}
          languages={round.allowedLanguages.length > 0 ? round.allowedLanguages : ['PYTHON']}
        />
      </>
    );
  }

  // No workspace: the round has closed, or has no bug to show yet.
  return (
    <>
      <IntegrityWarning
        warning={integrity.warning}
        freeWarnings={round.integrityFreeWarnings ?? 1}
        penaltyPercent={round.integrityPenaltyPercent ?? 0}
        onAcknowledge={integrity.acknowledge}
      />
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl">{round.name}</h1>
            <RoundStateBadge state={round.state} />
          </div>
          <p className="mt-1 text-[14px] text-ink-faint">
            Read the report, find the cause, make the tests pass.
          </p>
        </div>

        {remainingMs !== null && remainingMs > 0 && (
          <div className="text-right">
            <p className="text-[11px] uppercase tracking-[0.1em] text-ink-faint">Time left</p>
            <p aria-hidden className="tabular font-mono text-2xl text-live">{label}</p>
          </div>
        )}
      </header>

      {closed ? (
        <RoundClosed competitionId={round.competitionId} state={round.state} />
      ) : (
        <RoundRules round={round} kinds={['DEBUGGING']} />
      )}

      <div className="mt-6 flex justify-center">
        <FinishPart roundId={roundId} segment="DEBUGGING" />
      </div>

      <RoundExitLinks competitionId={round.competitionId} roundId={roundId} />
    </>
  );
}

export default function DebuggingRoundPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <Shell>
        {/* The clock is personal and starts on a button, so the round itself
            does not render until this participant has chosen to begin. Untimed
            rounds pass straight through. */}
        <RoundSegmentGate roundId={id} segment="DEBUGGING">
          <DebuggingRound roundId={id} />
        </RoundSegmentGate>
      </Shell>
    </AuthGate>
  );
}
