'use client';

import { use, useEffect, useState } from 'react';
import { useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthGate } from '@/components/auth-gate';
import { Shell } from '@/components/shell';
import { RoundSegmentGate } from '@/components/round-start-gate';
import { RoundStateBadge } from '@/components/ui/badge';
import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { api, describeError } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { useCurrentUser, useRound } from '@/lib/hooks';
import { useAutoSubmit, useRoundClock } from '@/lib/use-round-clock';
import { IntegrityWarning } from '@/components/round/integrity-warning';
import { useIntegrityGuard } from '@/lib/use-integrity-guard';
import { RoundRules } from '@/components/round-rules';
import { RoundClosed, RoundExitLinks, isRoundClosed } from '@/components/round-exit';
import { FinishPart } from '@/components/round/finish-part';
import { RunResults, SubmissionPanel } from '@/components/round/coding-results';
import { ProblemView } from '@/components/round/problem-view';
import type { WorkspaceChrome } from '@/components/round/workspace-frame';
import { summarizeRun } from '@/lib/workspace-state';
import { starterFor, useProblemEditor } from '@/lib/use-problem-editor';
import type { Challenge, Language, RunResult } from '@/lib/types';
import { cn } from '@/lib/cn';


function Problem({
  roundId,
  challengeId,
  languages,
  chrome,
  protectText = false,
}: Readonly<{
  roundId: string;
  challengeId: string;
  languages: Language[];
  /// The round's own header and what surrounds the problem.
  chrome: WorkspaceChrome;
  /// The round checks for leaving the page, so the problem text is not copyable.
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

  const { data: me } = useCurrentUser();

  // Language, code, seeding and the stored draft. Shared with the organizer
  // preview, which passes persistDraft: false and otherwise behaves identically.
  const { language, setLanguage, code, setCode, draft } = useProblemEditor({
    challenge,
    languages,
    userId: me?.id,
    seed: starterFor,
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
      // Safely on the server now, so a stale local copy must not resurface over
      // a later attempt.
      draft.clear();
      setSubmissionId(data.id);
      setRunResults(null);
      queryClient.invalidateQueries({ queryKey: ['my-submissions', roundId] });
    },
    onError: (error) => {
      const { title, detail } = describeError(error, 'Submission refused');
      toast.error(title, detail);
    },
  });

  // The clock, read here rather than passed down: the round is already in the
  // query cache, so this costs nothing, and the component that holds the code
  // is the only one that can submit it.
  const { remainingMs, label: timeLabel } = useRoundClock(roundId, 'CODING');

  const autoSubmitted = useAutoSubmit({
    remainingMs,
    // Nothing to send if they have not written anything, or if this challenge
    // has already been submitted and is sitting with the judge.
    enabled: Boolean(code.trim()) && !submit.isPending && !submissionId,
    onFire: () => {
      toast.success('Time is up, submitting for you', 'We sent what you had.');
      submit.mutate();
    },
  });

  if (isLoading) return <Skeleton className="h-96 w-full rounded-xl" />;
  if (!challenge?.codingChallenge) return null;

  return (
    <ProblemView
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
      protectText={protectText}
      progress={{ ran: runResults !== null, submitted: submissionId !== null }}
      frame={{ ...chrome, variant: 'screen' }}
      runSummary={summarizeRun(runResults)}
      resultsVersion={submissionId ?? runResults}
      timeLabel={remainingMs !== null && remainingMs > 0 ? timeLabel : null}
      verdict={
        submissionId ? (
          <SubmissionPanel
            key={submissionId}
            submissionId={submissionId}
            // Resubmits the editor's current contents, so a participant who
            // tweaked something after the failure retries what they can see.
            onRetry={() => submit.mutate()}
            retrying={submit.isPending}
          />
        ) : runResults ? (
          <RunResults key="run" results={runResults} />
        ) : null
      }
    />
  );
}

function CodingRound({ roundId }: { roundId: string }) {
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
  const { label, remainingMs } = useRoundClock(roundId, 'CODING');
  const requested = useSearchParams().get('challenge');
  const [activeId, setActiveId] = useState<string | null>(null);

  const { data: ids } = useQuery({
    // Only this round's CODING challenges. A round holds challenges of any
    // kind now, so an unfiltered manifest would page this workspace through
    // problems it cannot render.
    queryKey: ['round-question-ids', roundId, 'CODING'],
    queryFn: () =>
      api<{ challengeIds: string[] }>(`/rounds/${roundId}/challenge-ids?type=CODING`),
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
        <p className="mt-2 text-[14px] text-ink-dim">
          {describeError(error, 'Round unavailable').detail}
        </p>
      </div>
    );
  }

  if (!round) return null;

  const closed = isRoundClosed(round.state);

  // The workspace takes the whole screen. Everything the round puts around a
  // problem moves into it: the header into its top bar, the rules and the
  // switch between problems above the brief, the way out below it, and
  // finishing the part under the results.
  if (!closed && activeId) {
    const chrome: WorkspaceChrome = {
      title: round.name,
      backHref: `/rounds/${roundId}`,
      badge: <RoundStateBadge state={round.state} />,
      problemTop: (
        <>
          <details className="mb-5 rounded-xl border border-line bg-surface-1">
            <summary className="min-h-11 cursor-pointer px-4 py-3 text-[13px] text-ink-dim">
              Round rules
            </summary>
            <div className="border-t border-line p-4">
              <RoundRules round={round} kinds={['CODING']} />
            </div>
          </details>

          {ids && ids.challengeIds.length > 1 && (
            <nav aria-label="Problems" className="mb-5 flex flex-wrap gap-2">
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
                  Problem {index + 1}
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
          <FinishPart roundId={roundId} segment="CODING" />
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
        <Problem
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

  // No workspace: the round has closed, or has no problem to show yet.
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
        <RoundRules round={round} kinds={['CODING']} />
      )}

      <div className="mt-6 flex justify-center">
        <FinishPart roundId={roundId} segment="CODING" />
      </div>

      <RoundExitLinks competitionId={round.competitionId} roundId={roundId} />
    </>
  );
}

export default function CodingRoundPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <Shell>
        {/* The clock is personal and starts on a button, so the round itself
            does not render until this participant has chosen to begin. Untimed
            rounds pass straight through. */}
        <RoundSegmentGate roundId={id} segment="CODING">
          <CodingRound roundId={id} />
        </RoundSegmentGate>
      </Shell>
    </AuthGate>
  );
}
