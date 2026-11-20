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
import { IntegrityWarning } from '@/components/round/integrity-warning';
import { useIntegrityGuard } from '@/lib/use-integrity-guard';
import { summarizeRun } from '@/lib/workspace-state';
import { leavingIsWatched } from '@/lib/integrity-rules';
import { RoundRules } from '@/components/round-rules';
import { McqQuestion } from '@/components/round/mcq-question';
import { QuestionClockBar } from '@/components/round/question-clock-bar';
import { useQuestionClock } from '@/lib/use-question-clock';
import { lateCappedScore } from '@/lib/question-clock';
import { ProblemView } from '@/components/round/problem-view';
import { DebuggingView } from '@/components/round/debugging-view';
import {
  DEBUGGING_VERDICT,
  GradedResultPanel,
  RunResults,
} from '@/components/round/coding-results';
import { brokenFor, starterFor, useProblemEditor } from '@/lib/use-problem-editor';
import { CHALLENGE_TYPE_NAME, SEGMENT_LABEL } from '@/lib/taxonomy';
import {
  PROBLEM_NOUN,
  RoundManifest,
  splitManifest,
  workspaceFor,
  type ManifestEntry,
  type PartState,
  type RoundTarget,
} from '@/components/round/round-manifest';
import type {
  Challenge,
  ChallengeType,
  Language,
  McqSubmitResponse,
  PreviewRunResponse,
  PreviewSubmitResponse,
  RoundPreview,
  RunResult,
} from '@/lib/types';

/// Mirrors gradeMcq in apps/api/src/scoring/scoring.ts. Three lines, and it only
/// ever decorates a preview — nothing computed here is recorded.
function previewMcqScore(
  correct: boolean,
  points: number,
  penalty: number,
  late = false,
  lateCapPercent = 50,
): number {
  let raw: number;
  if (correct) raw = points;
  else {
    const deducted = Math.min(Math.abs(penalty), points);
    raw = deducted === 0 ? 0 : -deducted;
  }
  return late ? lateCappedScore(raw, points, lateCapPercent) : raw;
}

/// One clock per PART of the round, run entirely in the browser.
///
/// A participant's clocks come from their RoundAttempt rows, via useRoundClock.
/// The preview has none and must not create any, so each part's countdown
/// starts from that part's own allowance when the organizer starts it, and
/// ticks locally.
///
/// It reuses `useCountdown` rather than formatting its own, so the digits read
/// the same as a participant's, and it enforces the same one-at-a-time rule —
/// otherwise the preview would let an organizer do something no participant
/// can. What it cannot reproduce is a clock that survives a refresh: a
/// participant's expiry is stored server-side, and these restart. Said on the
/// panel rather than left to be discovered.
function usePreviewClocks(round: RoundPreview | undefined) {
  const [expiries, setExpiries] = useState<Partial<Record<ChallengeType, string>>>({});
  const [ended, setEnded] = useState<Partial<Record<ChallengeType, true>>>({});

  const durationOf = (segment: ChallengeType): number | null =>
    (segment === 'MCQ'
      ? round?.mcqDurationSeconds
      : segment === 'CODING'
        ? round?.codingDurationSeconds
        : round?.debuggingDurationSeconds) ?? null;

  // The part whose clock is running, if any. Read before the countdown so the
  // hook order never changes with the data.
  const now = Date.now();
  const running =
    (Object.keys(expiries) as ChallengeType[]).find(
      (segment) =>
        !ended[segment] && new Date(expiries[segment] ?? 0).getTime() > now,
    ) ?? null;

  const { remainingMs, label } = useCountdown(running ? expiries[running] ?? null : null);

  return {
    running,
    remainingMs,
    label,
    durationOf,
    startedAt: (segment: ChallengeType) => expiries[segment] ?? null,
    closed: (segment: ChallengeType) =>
      Boolean(ended[segment]) ||
      (expiries[segment] !== undefined &&
        new Date(expiries[segment] ?? 0).getTime() <= now),
    start: (segment: ChallengeType) => {
      const seconds = durationOf(segment);
      if (!seconds) return;
      setExpiries((previous) => ({
        ...previous,
        [segment]: new Date(Date.now() + seconds * 1000).toISOString(),
      }));
    },
    finish: (segment: ChallengeType) =>
      setEnded((previous) => ({ ...previous, [segment]: true })),
  };
}

/// The Start panel, mirroring what a participant meets on a timed part.
function PreviewStartGate({
  segment,
  durationSeconds,
  onStart,
}: {
  segment: ChallengeType;
  durationSeconds: number;
  onStart: () => void;
}) {
  const minutes = Math.round(durationSeconds / 60);

  return (
    <div className="flex min-h-[48vh] items-center justify-center py-8">
      <section className="w-full max-w-md rounded-2xl border border-line bg-surface-1 p-6 sm:p-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-brand-bright">
          {SEGMENT_LABEL[segment] ?? segment} · timed
        </p>

        <p className="mt-5 font-mono text-[clamp(2.75rem,12vw,3.5rem)] font-semibold leading-none tabular-nums">
          {minutes}
          <span className="ml-2 align-baseline font-sans text-[15px] font-normal text-ink-dim">
            {minutes === 1 ? 'minute' : 'minutes'}
          </span>
        </p>

        <p className="mt-4 text-[14px] leading-relaxed text-ink-dim">
          This is what a participant gets for this part once they press Start. The other parts
          of the round have their own clocks. Starting here runs a clock in this tab only:
          nothing is recorded, and a refresh resets it.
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
function PreviewNotice({ leavingChecked }: Readonly<{ leavingChecked?: boolean }>) {
  return (
    <p className="rounded-lg border border-warn/40 bg-warn/10 px-3.5 py-2.5 text-[13px] text-warn">
      Preview. Code runs on the real judge, but nothing here is recorded: no attempt, no
      submission, no score.
      {leavingChecked &&
        ' Leaving this page shows the warning a participant would get, counted here only and reset by a reload.'}
    </p>
  );
}

/// The round's questions, answered locally.
///
/// The answer key comes from the preview payload, so selecting an option
/// synthesizes the response `POST /submissions/mcq` would have returned —
/// including honouring revealMode, which is the part an organizer most needs to
/// check before a round goes live.
///
/// Answers are held by the page rather than here, because the hub has to show
/// how far through the set the organizer is, exactly as a participant's hub
/// reads it from `GET /submissions/mcq/progress`.
function McqPreview({
  preview,
  challenges,
  answers,
  onAnswer,
}: {
  preview: RoundPreview;
  /// The round's MCQ challenges, not `preview.challenges`: a mixed round's
  /// coding problems are a different workspace.
  challenges: Challenge[];
  answers: Record<string, McqSubmitResponse>;
  onAnswer: (challengeId: string, response: McqSubmitResponse) => void;
}) {
  const [index, setIndex] = useState(0);

  const challenge = challenges[index];
  const penalty = Math.abs(Number(preview.negativeMarking ?? 0));

  // The participant's clock, run locally: `remote: false` means nothing is
  // posted, so previewing a timed round writes no open record.
  const clock = useQuestionClock({
    roundId: preview.id,
    challengeId: challenge?.id ?? '',
    seconds: preview.mcqQuestionSeconds ?? null,
    active: Boolean(challenge) && !answers[challenge?.id ?? ''],
    remote: false,
  });

  if (!challenge) {
    return (
      <p className="panel p-6 text-center text-[14px] text-ink-dim">
        This round has no questions attached yet.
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
            pointsAwarded: previewMcqScore(
              correct,
              challenge.points,
              penalty,
              clock.late,
              preview.mcqLateCapPercent ?? 50,
            ),
          }
        : { recorded: true, answeredAt: new Date().toISOString(), revealed: false };

    onAnswer(challenge.id, synthesized);
  };

  const result = answers[challenge.id];

  return (
    <>
      <PreviewNotice leavingChecked={preview.integrityPenaltyPercent != null} />

      <div className="mt-4">
        <McqQuestion
          key={challenge.id}
          challenge={challenge}
          index={index}
          total={challenges.length}
          answered={Boolean(result)}
          // McqFeedback is the revealed response itself, so the synthesized
          // one passes straight through: the component takes the identical
          // path a participant's answer would.
          feedback={result && result.revealed ? result : null}
          isLast={index === challenges.length - 1}
          direction={1}
          penalty={penalty}
          onSubmit={answer}
          submitting={false}
          submitError={null}
          onNext={() => setIndex((i) => Math.min(i + 1, challenges.length - 1))}
          clockBar={
            <QuestionClockBar clock={clock} lateCapPercent={preview.mcqLateCapPercent ?? 50} />
          }
        />
      </div>

      {challenges.length > 1 && (
        <nav aria-label="Questions" className="mt-6 flex flex-wrap justify-center gap-2">
          {challenges.map((entry, i) => (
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

/// One coding or debugging problem, played against the real judge.
///
/// Run and Submit go to the preview endpoints, which read the challenge's own
/// test cases server-side. That is why Submit can report hidden cases at all:
/// the preview payload does not contain them, by design.
function CodePreview({
  preview,
  challenge,
  remainingMs,
  timeLabel,
  graded,
  onGraded,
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
  /// Held by the page, keyed by challenge, so leaving a problem and coming back
  /// still shows its verdict — which is what a participant gets, because their
  /// workspace refetches `my-submissions` on mount.
  graded: PreviewSubmitResponse | null;
  onGraded: (challengeId: string, result: PreviewSubmitResponse | null) => void;
}) {
  const [runResults, setRunResults] = useState<RunResult[] | null>(null);

  // The challenge says what it is, not the round: a mixed round holds both
  // coding problems and bug hunts, and each needs a different seed in the
  // editor.
  const debugging = challenge.type === 'DEBUGGING';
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
      onGraded(challenge.id, null);
      setRunResults(data.available ? data.results : null);
      if (!data.available) onGraded(challenge.id, data);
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
      onGraded(challenge.id, data);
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
    // Mirrors the participant: the problem text is protected when the round checks
    // for leaving the page. The guard itself is not run, so previewing records nothing.
    protectText: preview.integrityPenaltyPercent != null,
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
    runSummary: summarizeRun(runResults, debugging ? 'reproductions' : 'cases'),
    resultsVersion: graded ?? runResults,
    timeLabel,
    verdict,
    notice: (
      <>
        <PreviewNotice leavingChecked={preview.integrityPenaltyPercent != null} />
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

/// A link back to the round, matching the step a participant takes to leave a
/// workspace. Their route is the browser's back button and the hub's own URL;
/// the preview has no routes, so this is the equivalent control.
function BackToRound({ onBack }: { onBack: () => void }) {
  return (
    <button
      type="button"
      onClick={onBack}
      className="mb-4 inline-flex items-center gap-1.5 text-[13px] text-ink-dim hover:text-ink"
    >
      <ArrowLeft aria-hidden size={14} />
      Back to the round
    </button>
  );
}

function RoundPreviewBody({ roundId }: { roundId: string }) {
  const { data: me } = useCurrentUser();

  // Which screen of the round is open. Null is the hub, which is where a
  // participant now starts: the preview used to put every challenge on one
  // page, in two stacked sections, which is not a screen anybody competing
  // has ever seen.
  const [view, setView] = useState<RoundTarget | null>(null);

  // Progress, held here because the hub shows it. These stand in for the two
  // endpoints a participant's hub polls — `submissions/mcq/progress` and
  // `my-submissions` — neither of which has anything to return for a preview,
  // since a preview records nothing.
  const [answers, setAnswers] = useState<Record<string, McqSubmitResponse>>({});
  const [graded, setGraded] = useState<Record<string, PreviewSubmitResponse | null>>({});

  const { data, isLoading, error } = useQuery({
    queryKey: ['round-preview', roundId],
    queryFn: () => api<RoundPreview>(`/rounds/${roundId}/preview`),
    retry: false,
  });

  const clocks = usePreviewClocks(data);

  // The same detection and the same warning a participant gets, counted in this
  // page and sent nowhere. Without it an organizer could never see the rule they
  // set, and the first person to meet it would be a competitor.
  //
  // Watched only where a participant is: inside a workspace, and on a timed round
  // only while a part is running. The hub and the start screens are not, or
  // glancing at the question count from another window would raise a warning.
  const timedRound = (['MCQ', 'CODING', 'DEBUGGING'] as const).some((kind) =>
    Boolean(clocks.durationOf(kind)),
  );
  const integrity = useIntegrityGuard({
    roundId,
    enabled:
      data?.integrityPenaltyPercent != null &&
      leavingIsWatched({
        inWorkspace: view !== null,
        timed: timedRound,
        partRunning: clocks.running !== null,
      }),
    simulate: {
      free: data?.integrityFreeWarnings ?? 1,
      percent: data?.integrityPenaltyPercent ?? 0,
    },
  });

  // Memoised, not `data?.challenges ?? []` inline: the fallback array is a new
  // identity on every render, which silently defeated both memos below.
  const challenges = useMemo(() => data?.challenges ?? [], [data]);
  const { questions, problems } = splitManifest(challenges);
  const kinds = useMemo(() => [...new Set(challenges.map((c) => c.type))], [challenges]);

  // The manifest rows, from the same shape the participant hub is given. The
  // preview payload carries the whole challenge; the hub only ever needed four
  // fields of it.
  const entries: ManifestEntry[] = useMemo(
    () =>
      challenges.map((c) => ({
        id: c.id,
        type: c.type,
        title: c.title,
        points: c.points,
      })),
    [challenges],
  );

  // The same PartState the participant hub builds, from local clocks instead of
  // from the API. The manifest is shared, so the preview's hub shows each
  // part's allowance and state exactly as a participant's does.
  const parts: Partial<Record<ChallengeType, PartState>> = {};
  for (const kind of kinds) {
    parts[kind] = {
      durationSeconds: clocks.durationOf(kind),
      started: clocks.startedAt(kind) !== null,
      closed: clocks.closed(kind),
      timeLabel: clocks.running === kind ? clocks.label : null,
      blocked: Boolean(clocks.running && clocks.running !== kind),
    };
  }

  const active = view?.kind === 'problem' ? problems.find((c) => c.id === view.id) ?? null : null;

  // The problems in the SAME workspace as the open one. Coding and debugging
  // are separate pages for a participant, so a bug hunt is not reachable from
  // the coding workspace's problem nav and must not be reachable from the
  // preview's either.
  const workspace = active ? workspaceFor(active.type) : null;
  const peers = workspace ? problems.filter((c) => workspaceFor(c.type) === workspace) : [];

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

  const submitted = new Set(
    Object.entries(graded)
      .filter(([, result]) => result !== null)
      .map(([id]) => id),
  );

  return (
    <>
      <IntegrityWarning
        warning={integrity.warning}
        freeWarnings={data.integrityFreeWarnings ?? 1}
        penaltyPercent={data.integrityPenaltyPercent ?? 0}
        onAcknowledge={integrity.acknowledge}
      />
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
            {/* What the round holds, which is no longer one thing. */}
            {kinds.map((kind) => (
              <Badge key={kind} tone="neutral">
                {CHALLENGE_TYPE_NAME[kind] ?? kind}
              </Badge>
            ))}
          </div>

          {clocks.running && clocks.remainingMs !== null && (
            <div className="text-right">
              <p className="text-[11px] uppercase tracking-[0.1em] text-ink-faint">
                {SEGMENT_LABEL[clocks.running] ?? clocks.running} · time left
              </p>
              <p
                aria-hidden
                className={
                  clocks.remainingMs === 0
                    ? 'tabular font-mono text-2xl text-danger'
                    : 'tabular font-mono text-2xl text-live'
                }
              >
                {clocks.remainingMs === 0 ? "Time's up" : clocks.label}
              </p>
            </div>
          )}
        </div>

        {/* Only on the hub. Inside a workspace the participant's own screen is
            what should be on show, and PreviewNotice already labels it. */}
        {view === null && (
          <p className="mt-2 max-w-prose text-[13.5px] leading-relaxed text-ink-faint">
            This is the round as a participant meets it, starting where they start and moving
            the way they move. Nothing you do here is recorded.{' '}
            {questions.length > 0 &&
              'Option letters are shuffled per participant, so the A to D you see will not match any individual. '}
            {problems.length > 0 &&
              'Code runs on the real judge against the challenge’s own test cases.'}
          </p>
        )}
      </header>

      {challenges.length === 0 ? (
        <p className="panel p-6 text-center text-[14px] text-ink-dim">
          No challenges are attached to this round yet, so there is nothing to preview.
        </p>
      ) : view === null ? (
        <>
          <RoundRules round={data} kinds={kinds} />
          <PreviewNotice leavingChecked={data.integrityPenaltyPercent != null} />
          <div className="mt-4">
            <RoundManifest
              entries={entries}
              parts={parts}
              onOpen={setView}
              progress={{ answered: Object.keys(answers).length, total: questions.length }}
              submitted={submitted}
            />
          </div>
        </>
      ) : view.kind === 'questions' ? (
        <>
          <BackToRound onBack={() => setView(null)} />
          {/* Gated on THIS part's clock, which is what a participant meets:
              they start the question set, not the round. */}
          {clocks.durationOf('MCQ') && !clocks.startedAt('MCQ') ? (
            <PreviewStartGate
              segment="MCQ"
              durationSeconds={clocks.durationOf('MCQ') ?? 0}
              onStart={() => clocks.start('MCQ')}
            />
          ) : (
        <>
          <RoundRules round={data} kinds={['MCQ']} />
          <McqPreview
            preview={data}
            challenges={questions}
            answers={answers}
            onAnswer={(challengeId, response) =>
              setAnswers((previous) => ({ ...previous, [challengeId]: response }))
            }
          />
        </>
          )}
        </>
      ) : active ? (
        <>
          <BackToRound onBack={() => setView(null)} />
          {clocks.durationOf(active.type) && !clocks.startedAt(active.type) ? (
            <PreviewStartGate
              segment={active.type}
              durationSeconds={clocks.durationOf(active.type) ?? 0}
              onStart={() => clocks.start(active.type)}
            />
          ) : (
        <>
          <RoundRules round={data} kinds={[active.type]} />

          {/* The same nav the participant's workspace renders, with the same
              noun and the same "only when there is more than one" rule. */}
          {workspace && workspace !== 'mcq' && peers.length > 1 && (
            <nav
              aria-label={`${PROBLEM_NOUN[workspace]}s`}
              className="mb-5 flex flex-wrap gap-2"
            >
              {peers.map((entry, index) => (
                <Button
                  key={entry.id}
                  size="sm"
                  variant={active.id === entry.id ? 'primary' : 'secondary'}
                  onClick={() => setView({ kind: 'problem', id: entry.id, type: entry.type })}
                >
                  {PROBLEM_NOUN[workspace]} {index + 1}
                </Button>
              ))}
            </nav>
          )}

          {/* Keyed so switching problems resets the editor rather than
              carrying one problem's code into another. */}
          <CodePreview
            key={`${active.id}:${me?.id ?? 'anon'}`}
            preview={data}
            challenge={active}
            // This part's clock, not the round's. Only the running part has a
            // countdown, so auto-submit fires against the right one.
            remainingMs={clocks.running === active.type ? clocks.remainingMs : null}
            timeLabel={
              clocks.running === active.type && clocks.remainingMs ? clocks.label : null
            }
            graded={graded[active.id] ?? null}
            onGraded={(challengeId, result) =>
              setGraded((previous) => ({ ...previous, [challengeId]: result }))
            }
          />
        </>
          )}
        </>
      ) : null}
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
