'use client';

import Link from 'next/link';
import { use, useMemo, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { AuthGate } from '@/components/auth-gate';
import { ConsoleShell } from '@/components/console-shell';
import { Button } from '@/components/ui/button';
import { Badge, RoundStateBadge } from '@/components/ui/badge';
import { SkeletonRows } from '@/components/ui/skeleton';
import { api, describeError } from '@/lib/api';
import { useCountdown, useCurrentUser } from '@/lib/hooks';
import { useAutoSubmit } from '@/lib/use-round-clock';
import { RoundRules } from '@/components/round-rules';
import { McqQuestion } from '@/components/round/mcq-question';
import { ProblemView } from '@/components/round/problem-view';
import { DebuggingView } from '@/components/round/debugging-view';
import {
  DEBUGGING_VERDICT,
  GradedResultPanel,
  RunResults,
} from '@/components/round/coding-results';
import { brokenFor, starterFor, useProblemEditor } from '@/lib/use-problem-editor';
import { ROUND_TYPE_NAME } from '@/lib/taxonomy';
import type {
  Challenge,
  Language,
  McqSubmitResponse,
  PreviewRunResponse,
  PreviewSubmitResponse,
  RoundPreview,
  RunResult,
} from '@/lib/types';

/// Mirrors gradeMcq in apps/api/src/scoring/scoring.ts. Three lines, and it only
/// ever decorates a preview — nothing computed here is recorded.
function previewMcqScore(correct: boolean, points: number, penalty: number): number {
  if (correct) return points;
  const deducted = Math.min(Math.abs(penalty), points);
  return deducted === 0 ? 0 : -deducted;
}

/// The round's clock, run entirely in the browser.
///
/// A participant's clock comes from their RoundAttempt row, via useRoundClock.
/// The preview has no attempt and must not create one, so the countdown starts
/// from `durationSeconds` when the organizer presses Start and ticks locally.
///
/// It reuses `useCountdown` rather than formatting its own, so the digits read
/// the same as a participant's. What it cannot reproduce is a clock that
/// survives a refresh: a participant's expiry is stored server-side, and this
/// one restarts. Said on the panel rather than left to be discovered.
function usePreviewClock(durationSeconds: number | null | undefined) {
  const [expiresAt, setExpiresAt] = useState<string | null>(null);
  const { remainingMs, label } = useCountdown(expiresAt);

  return {
    timed: Boolean(durationSeconds),
    started: expiresAt !== null,
    remainingMs,
    label,
    start: () =>
      setExpiresAt(new Date(Date.now() + (durationSeconds ?? 0) * 1000).toISOString()),
  };
}

/// The Start panel, mirroring what a participant meets on a timed round.
function PreviewStartGate({
  durationSeconds,
  onStart,
}: {
  durationSeconds: number;
  onStart: () => void;
}) {
  const minutes = Math.round(durationSeconds / 60);

  return (
    <div className="flex min-h-[48vh] items-center justify-center py-8">
      <section className="w-full max-w-md rounded-2xl border border-line bg-surface-1 p-6 sm:p-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-brand-bright">
          Timed round
        </p>

        <p className="mt-5 font-mono text-[clamp(2.75rem,12vw,3.5rem)] font-semibold leading-none tabular-nums">
          {minutes}
          <span className="ml-2 align-baseline font-sans text-[15px] font-normal text-ink-dim">
            {minutes === 1 ? 'minute' : 'minutes'}
          </span>
        </p>

        <p className="mt-4 text-[14px] leading-relaxed text-ink-dim">
          This is what a participant gets once they press Start. Starting here runs a clock in
          this tab only: nothing is recorded, and a refresh resets it.
        </p>

        <Button className="mt-6 w-full" onClick={onStart}>
          Start the preview clock
        </Button>
      </section>
    </div>
  );
}

/// Says, permanently and in every round type, that this is not the real thing.
///
/// Not a toast. An organizer will screenshot this page to show someone a
/// question, and a screenshot of a preview must not be mistakable for a
/// screenshot of a live round.
function PreviewNotice() {
  return (
    <p className="rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-[13px] text-warn">
      Preview. Code runs on the real judge, but nothing here is recorded: no attempt, no
      submission, no score.
    </p>
  );
}

/// An MCQ round, answered locally.
///
/// The answer key comes from the preview payload, so selecting an option
/// synthesizes the response `POST /submissions/mcq` would have returned —
/// including honouring revealMode, which is the part an organizer most needs to
/// check before a round goes live.
function McqPreview({ preview }: { preview: RoundPreview }) {
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState<Record<string, McqSubmitResponse>>({});

  const challenge = preview.challenges[index];
  const penalty = Math.abs(Number(preview.negativeMarking ?? 0));

  if (!challenge) {
    return (
      <p className="panel p-6 text-center text-[14px] text-ink-dim">
        This round has no challenges attached yet.
      </p>
    );
  }

  const answer = (optionId: string) => {
    const key = preview.answerKey[challenge.id];
    const correct = key ? optionId === key.correctOptionId : false;

    // The same discriminated shape the API returns: under any mode other than
    // IMMEDIATE the correctness keys are absent entirely, so the question
    // component takes the identical path a participant's would.
    const synthesized: McqSubmitResponse =
      preview.revealMode === 'IMMEDIATE'
        ? {
            recorded: true,
            answeredAt: new Date().toISOString(),
            revealed: true,
            isCorrect: correct,
            correctOptionId: key?.correctOptionId ?? '',
            explanation: key?.explanation ?? null,
            pointsAwarded: previewMcqScore(correct, challenge.points, penalty),
          }
        : { recorded: true, answeredAt: new Date().toISOString(), revealed: false };

    setAnswers((previous) => ({ ...previous, [challenge.id]: synthesized }));
  };

  const result = answers[challenge.id];

  return (
    <>
      <PreviewNotice />

      <div className="mt-4">
        <McqQuestion
          key={challenge.id}
          challenge={challenge}
          index={index}
          total={preview.challenges.length}
          answered={Boolean(result)}
          // McqFeedback is the revealed response itself, so the synthesized
          // one passes straight through: the component takes the identical
          // path a participant's answer would.
          feedback={result && result.revealed ? result : null}
          isLast={index === preview.challenges.length - 1}
          direction={1}
          penalty={penalty}
          onSubmit={answer}
          submitting={false}
          submitError={null}
          onNext={() => setIndex((i) => Math.min(i + 1, preview.challenges.length - 1))}
        />
      </div>

      {preview.challenges.length > 1 && (
        <nav aria-label="Questions" className="mt-6 flex flex-wrap justify-center gap-2">
          {preview.challenges.map((entry, i) => (
            <button
              key={entry.id}
              type="button"
              aria-current={i === index ? 'true' : undefined}
              onClick={() => setIndex(i)}
              className={
                i === index
                  ? 'size-8 rounded-lg border border-brand bg-brand/10 text-[13px]'
                  : 'size-8 rounded-lg border border-line bg-surface-1 text-[13px] text-ink-dim hover:text-ink'
              }
            >
              {i + 1}
            </button>
          ))}
        </nav>
      )}
    </>
  );
}

/// A coding or debugging round, played against the real judge.
///
/// Run and Submit go to the preview endpoints, which read the challenge's own
/// test cases server-side. That is why Submit can report hidden cases at all:
/// the preview payload does not contain them, by design.
function CodePreview({
  preview,
  challenge,
  remainingMs,
  timeLabel,
}: {
  preview: RoundPreview;
  challenge: Challenge;
  /// From the preview's local clock. Drives the same auto-submit a participant
  /// gets, so an organizer can see what the buzzer actually does rather than
  /// having to imagine it.
  remainingMs: number | null;
  /// Formatted remaining time from the preview's local clock, or null when the
  /// round is untimed or the clock has not been started.
  timeLabel: string | null;
}) {
  const [runResults, setRunResults] = useState<RunResult[] | null>(null);
  const [graded, setGraded] = useState<PreviewSubmitResponse | null>(null);

  const debugging = preview.type === 'DEBUGGING';
  const languages: Language[] =
    preview.allowedLanguages.length > 0 ? preview.allowedLanguages : ['PYTHON'];

  // persistDraft: false. The preview must not touch a participant's stored
  // drafts, and the organizer is a participant somewhere.
  const { language, setLanguage, code, setCode } = useProblemEditor({
    challenge,
    languages,
    userId: undefined,
    seed: debugging ? brokenFor : starterFor,
    persistDraft: false,
  });

  const body = () => ({ challengeId: challenge.id, language, sourceCode: code });

  // The organizer fills starterCode per language and the form offers all eight,
  // so a language left blank hands participants an empty editor with no
  // explanation. Catching that is one of the things this screen is for, and a
  // participant must never see this warning: it is organizer-only by being here
  // rather than in the shared view.
  const seedSource = debugging
    ? challenge.debuggingChallenge?.brokenCode
    : challenge.codingChallenge?.starterCode;
  const missingStarter = !seedSource?.[language]?.trim();

  const run = useMutation({
    mutationFn: () =>
      api<PreviewRunResponse>(`/rounds/${preview.id}/preview/run`, {
        method: 'POST',
        body: body(),
      }),
    onSuccess: (data) => {
      setGraded(null);
      setRunResults(data.available ? data.results : null);
      if (!data.available) setGraded(data);
    },
  });

  const submit = useMutation({
    mutationFn: () =>
      api<PreviewSubmitResponse>(`/rounds/${preview.id}/preview/submit`, {
        method: 'POST',
        body: body(),
      }),
    onSuccess: (data) => {
      setRunResults(null);
      setGraded(data);
    },
  });

  // The same hook the participant pages use, with the same 3-second lead. Worth
  // reusing rather than reimplementing: the behaviour an organizer is checking
  // IS this hook, including that it fires once and that it also fires when a
  // backgrounded tab comes back into view.
  const autoSubmitted = useAutoSubmit({
    remainingMs,
    enabled: Boolean(code.trim()) && !submit.isPending && graded === null,
    onFire: () => submit.mutate(),
  });

  const verdict =
    graded === null ? (
      runResults ? (
        <RunResults
          key="run"
          results={runResults}
          caseLabel={
            debugging ? (index) => `Reproduction ${index + 1}` : undefined
          }
        />
      ) : null
    ) : graded.available ? (
      <GradedResultPanel
        key="graded"
        passed={graded.passedTests}
        total={graded.totalTests}
        score={{ raw: graded.rawScore, max: graded.maxScore }}
        executionMs={graded.executionMs}
        compileOutput={graded.compileOutput}
        copy={debugging ? DEBUGGING_VERDICT : undefined}
        cases={graded.results.map((entry) => ({
          key: entry.testCaseId,
          hidden: entry.hidden,
          message: entry.message,
          passed: entry.passed,
        }))}
      />
    ) : (
      // Distinct from a failed question. Judge0 does not run locally and the
      // tunnel can drop, so this has to read as "could not check" rather than
      // "your question is broken".
      <p
        key="unavailable"
        className="rounded-xl border border-line bg-surface-1 px-4 py-3.5 text-[14px] text-ink-dim"
      >
        {graded.reason} The question itself has not been judged either way.
      </p>
    );

  const shared = {
    challenge,
    languages,
    language,
    onLanguage: setLanguage,
    code,
    onCode: setCode,
    onRun: () => run.mutate(),
    onSubmit: () => submit.mutate(),
    running: run.isPending,
    submitting: submit.isPending,
    error: run.error ?? submit.error,
    autoSubmitted,
    progress: { ran: runResults !== null, submitted: graded !== null },
    timeLabel,
    verdict,
    notice: (
      <>
        <PreviewNotice />
        {missingStarter && (
          <p className="mt-2 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[13px] text-danger">
            No {debugging ? 'code' : 'starter code'} for {language} on this challenge. A
            participant who picks it gets an empty editor and no explanation. Either add it to the
            challenge, or remove {language} from this round&apos;s allowed languages.
          </p>
        )}
      </>
    ),
  };

  return debugging ? <DebuggingView {...shared} /> : <ProblemView {...shared} />;
}

function RoundPreviewBody({ roundId }: { roundId: string }) {
  const { data: me } = useCurrentUser();
  const [activeId, setActiveId] = useState<string | null>(null);

  const { data, isLoading, error } = useQuery({
    queryKey: ['round-preview', roundId],
    queryFn: () => api<RoundPreview>(`/rounds/${roundId}/preview`),
    retry: false,
  });

  const clock = usePreviewClock(data?.durationSeconds);

  const active = useMemo(() => {
    if (!data) return null;
    return data.challenges.find((c) => c.id === activeId) ?? data.challenges[0] ?? null;
  }, [data, activeId]);

  if (isLoading) return <SkeletonRows rows={4} />;

  if (error) {
    return (
      <div className="panel p-6 text-center sm:p-10">
        <h1 className="text-lg">Preview unavailable</h1>
        <p className="mt-2 text-[14px] text-ink-dim">
          {describeError(error, 'Preview unavailable').detail}
        </p>
      </div>
    );
  }

  if (!data) return null;

  return (
    <>
      <header className="mb-5">
        <Link
          href={`/admin/competitions/${data.competitionId}`}
          className="inline-flex items-center gap-1.5 text-[13px] text-ink-dim hover:text-ink"
        >
          <ArrowLeft aria-hidden size={14} />
          Back to the competition
        </Link>

        <div className="mt-3 flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl">{data.name}</h1>
            <RoundStateBadge state={data.state} />
            <Badge tone="neutral">{ROUND_TYPE_NAME[data.type] ?? data.type}</Badge>
          </div>

          {clock.started && clock.remainingMs !== null && (
            <div className="text-right">
              <p className="text-[11px] uppercase tracking-[0.1em] text-ink-faint">
                Time left
              </p>
              <p
                aria-hidden
                className={
                  clock.remainingMs === 0
                    ? 'tabular font-mono text-2xl text-danger'
                    : 'tabular font-mono text-2xl text-live'
                }
              >
                {clock.remainingMs === 0 ? "Time's up" : clock.label}
              </p>
            </div>
          )}
        </div>

        <p className="mt-2 max-w-prose text-[13.5px] leading-relaxed text-ink-faint">
          This is the round as a participant sees it, including the question and option order they
          would get. Answers and submissions here are not recorded.{' '}
          {data.type === 'MCQ'
            ? 'Option letters are shuffled per participant, so the A to D you see will not match any individual.'
            : 'Code runs on the real judge against the challenge’s own test cases.'}
        </p>
      </header>

      <RoundRules round={data} />

      {clock.timed && !clock.started ? (
        <PreviewStartGate durationSeconds={data.durationSeconds ?? 0} onStart={clock.start} />
      ) : data.challenges.length === 0 ? (
        <p className="panel p-6 text-center text-[14px] text-ink-dim">
          No challenges are attached to this round yet, so there is nothing to preview.
        </p>
      ) : data.type === 'MCQ' ? (
        <McqPreview preview={data} />
      ) : (
        <>
          {data.challenges.length > 1 && (
            <nav aria-label="Problems" className="mb-5 flex flex-wrap gap-2">
              {data.challenges.map((entry, index) => (
                <Button
                  key={entry.id}
                  size="sm"
                  variant={active?.id === entry.id ? 'primary' : 'secondary'}
                  onClick={() => setActiveId(entry.id)}
                >
                  Problem {index + 1}
                </Button>
              ))}
            </nav>
          )}

          {active && (
            // Keyed so switching problems resets the editor rather than
            // carrying one problem's code into another.
            <CodePreview
              key={`${active.id}:${me?.id ?? 'anon'}`}
              preview={data}
              challenge={active}
              remainingMs={clock.remainingMs}
              timeLabel={clock.started && clock.remainingMs ? clock.label : null}
            />
          )}
        </>
      )}
    </>
  );
}

export default function RoundPreviewPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  return (
    <AuthGate requireStaff>
      <ConsoleShell>
        <RoundPreviewBody roundId={id} />
      </ConsoleShell>
    </AuthGate>
  );
}
