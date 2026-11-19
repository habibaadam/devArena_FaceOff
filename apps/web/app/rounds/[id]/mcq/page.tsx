'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { useSearchParams } from 'next/navigation';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthGate } from '@/components/auth-gate';
import { Shell } from '@/components/shell';
import { RoundSegmentGate } from '@/components/round-start-gate';
import { useRoundClock } from '@/lib/use-round-clock';
import { Button } from '@/components/ui/button';
import { Badge, RoundStateBadge } from '@/components/ui/badge';
import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { useMcqProgress, useRound } from '@/lib/hooks';
import { RoundRules } from '@/components/round-rules';
import { RoundClosed, RoundExitLinks, isRoundClosed } from '@/components/round-exit';
import { FinishPart } from '@/components/round/finish-part';
import { McqHud } from '@/components/mcq-hud';
import { McqPager } from '@/components/mcq-pager';
import { McqStreakSummary } from '@/components/mcq-streak';
import { useMcqSession, type McqFeedback } from '@/lib/use-mcq-session';
import type { Challenge, McqSubmitResponse } from '@/lib/types';
import { McqQuestion } from '@/components/round/mcq-question';
import { QuestionClockBar } from '@/components/round/question-clock-bar';
import { IntegrityWarning } from '@/components/round/integrity-warning';
import { useIntegrityGuard } from '@/lib/use-integrity-guard';
import { useQuestionClock } from '@/lib/use-question-clock';
import { failedAfterServe, shouldRetryLoad } from '@/lib/question-load';
import { cn } from '@/lib/cn';


function McqRound({ roundId }: { roundId: string }) {
  const { data: round, isLoading, error } = useRound(roundId);
  const integrity = useIntegrityGuard({
    roundId,
    enabled: round?.integrityPenaltyPercent != null && round?.state === 'LIVE',
  });
  const { data: progress } = useMcqProgress(roundId);
  const timedQuestions = round?.mcqQuestionSeconds != null;
  // This participant's clock, not the round's. `round.endsAt` is only ever an
  // organizer's scheduled close; the time that bounds THIS person started when
  // they pressed Start.
  const { label, remainingMs } = useRoundClock(roundId, 'MCQ');

  const results = useSearchParams().get('view') === 'results';

  const resultsQuery = useQuery({
    queryKey: ['mcq-results', roundId],
    queryFn: () => api<McqResults>(`/submissions/mcq/rounds/${roundId}/results`),
    enabled: results,
    retry: false,
  });

  // Answers given since this page loaded. `progress` is the source of truth but
  // arrives a refetch later, and the gap was long enough that paging back to a
  // question you had just answered showed it as still open — and let you spend
  // a second attempt the server would then refuse.
  const [justAnswered, setJustAnswered] = useState<string[]>([]);

  const answeredIds = useMemo(() => {
    const fromServer = progress ? progress.answered.map((a) => a.challengeId) : [];
    return [...new Set([...fromServer, ...justAnswered])];
  }, [progress, justAnswered]);

  // Counted from `answeredIds`, not from the server's `answeredCount`, so the
  // rail, the bar and the complete panel all move on the same answer rather
  // than the rail jumping and the rest catching up a refetch later.
  const complete = Boolean(
    progress && progress.totalQuestions > 0 && answeredIds.length >= progress.totalQuestions,
  );

  const questions = useQuery({
    // Only this round's MCQ challenges. A round holds challenges of any
    // kind now, so an unfiltered manifest would page this workspace through
    // problems it cannot render.
    queryKey: ['round-question-ids', roundId, 'MCQ'],
    queryFn: () =>
      api<{ challengeIds: string[] }>(`/rounds/${roundId}/challenge-ids?type=MCQ`),
    retry: false,
  });

  // Memoised because the `?? []` fallback would otherwise be a fresh array on
  // every render, re-running the prefetch and resume effects each time.
  const challengeIds = useMemo(() => questions.data?.challengeIds ?? [], [questions.data]);
  const [current, setCurrent] = useState(0);
  const [direction, setDirection] = useState(1);
  const queryClient = useQueryClient();

  // A streak can only be built from answers given in this sitting, and only
  // where the round reveals them — see the note on useMcqSession.
  const immediate = round?.revealMode === 'IMMEDIATE';
  const session = useMcqSession(roundId, immediate);

  const go = useCallback(
    (index: number) => {
      if (index < 0 || index > challengeIds.length - 1) return;
      setDirection(index >= current ? 1 : -1);
      setCurrent(index);
    },
    [challengeIds.length, current],
  );

  // Resume where they stopped. Runs once, when both lists have arrived: a
  // participant coming back to a half-finished round should not have to page
  // past everything they already answered.
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !progress || challengeIds.length === 0) return;
    resumed.current = true;

    const answered = new Set(progress.answered.map((a) => a.challengeId));
    const next = challengeIds.findIndex((id) => !answered.has(id));
    if (next > 0) setCurrent(next);
  }, [progress, challengeIds]);

  // The next question's body is fetched while this one is being read, so Next
  // lands on content rather than on a skeleton. One ahead only: prefetching the
  // whole round is what the long page was already doing.
  useEffect(() => {
    const nextId = challengeIds[current + 1];
    if (!nextId) return;
    // Serving a question starts its clock on a timed round, so the next one
    // must not be fetched until it is the one on screen.
    if (timedQuestions) return;

    void queryClient.prefetchQuery({
      queryKey: ['challenge', nextId, roundId],
      queryFn: () => api<Challenge>(`/challenges/${nextId}/in-round/${roundId}`),
    });
  }, [challengeIds, current, queryClient, roundId, timedQuestions]);

  // Arrow keys page through, which matters most under a clock. Deliberately no
  // shortcut for choosing or submitting an answer: there is one attempt per
  // question and no undo, so a stray keypress must not be able to spend it.
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;

      // Leave the native radio-group arrow behaviour alone.
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;

      if (event.key === 'ArrowLeft') go(current - 1);
      if (event.key === 'ArrowRight') go(current + 1);
    };

    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [current, go]);

  if (isLoading) return <SkeletonRows rows={4} />;

  if (error) {
    return (
      <div className="panel p-6 sm:p-10 text-center">
        <h1 className="text-lg">Round unavailable</h1>
        <p className="mt-2 text-[14px] text-ink-dim">
          {error instanceof ApiError ? error.displayMessage : 'Please try again.'}
        </p>
      </div>
    );
  }

  if (!round) return null;

  if (results) {
    if (resultsQuery.isLoading) return <SkeletonRows rows={3} />;

    if (resultsQuery.error) {
      return (
        <div className="panel p-6 sm:p-10 text-center">
          <h1 className="text-lg">Results not available yet</h1>
          <p className="mt-2 text-[14px] text-ink-dim">
            {resultsQuery.error instanceof ApiError
              ? resultsQuery.error.displayMessage
              : 'Try again later.'}
          </p>
        </div>
      );
    }

    return <McqResultsView data={resultsQuery.data!} />;
  }

  return (
    <>
      <IntegrityWarning
        warning={integrity.warning}
        freeWarnings={round.integrityFreeWarnings ?? 1}
        penaltyPercent={round.integrityPenaltyPercent ?? 0}
        onAcknowledge={integrity.acknowledge}
      />
      <header className="mb-5">
        <div className="flex flex-wrap items-center gap-2.5">
          <h1 className="text-3xl">{round.name}</h1>
          <RoundStateBadge state={round.state} />
        </div>
      </header>

      {progress && challengeIds.length > 0 && (
        <McqHud
          position={current + 1}
          total={challengeIds.length}
          answered={answeredIds.length}
          challengeIds={challengeIds}
          answeredIds={answeredIds}
          verdicts={session.verdicts}
          onJump={go}
          remainingMs={remainingMs}
          label={label}
          immediate={immediate}
          earned={session.earned}
          streak={session.streak}
          event={session.event}
          finished={complete}
        />
      )}

      <RoundRules round={round} kinds={['MCQ']} />

      {/* The round ending is a different thing from finishing every question,
          and only the second was handled. Someone whose round was ended by the
          organizer mid-way saw no change but a badge. */}
      {isRoundClosed(round.state) && (
        <div className="mb-6">
          <RoundClosed competitionId={round.competitionId} state={round.state} />
        </div>
      )}

      {/* No longer scrolled to. With one question on screen the page is short
          enough that this panel is already in view when the last answer lands —
          the scroll existed only because the question list was metres long. */}
      {complete && progress && (
        <RoundComplete
          roundId={roundId}
          competitionId={round.competitionId}
          answered={answeredIds.length}
          bestStreak={immediate ? session.best : 0}
        />
      )}

      {questions.isLoading && <Skeleton className="h-64 w-full rounded-xl" />}

      {challengeIds.length > 0 && (
        <>
          <LoadedQuestion
            // Keyed so each question gets its own component instance: option
            // state must not survive a move to the next one.
            key={challengeIds[current]}
            roundId={roundId}
            challengeId={challengeIds[current]}
            index={current}
            total={challengeIds.length}
            answered={answeredIds.includes(challengeIds[current])}
            feedback={session.feedbackFor(challengeIds[current])}
            isLast={current === challengeIds.length - 1}
            direction={direction}
            penalty={Number(round.negativeMarking ?? 0)}
            questionSeconds={round.mcqQuestionSeconds ?? null}
            lateCapPercent={round.mcqLateCapPercent ?? 50}
            onAnswered={(id, result) => {
              setJustAnswered((prev) => (prev.includes(id) ? prev : [...prev, id]));
              session.record(id, result);
            }}
            onNext={() => go(current + 1)}
          />

          <McqPager
            challengeIds={challengeIds}
            current={current}
            onJump={go}
          />

          {/* Only one part of a round is timed at a time. Answering the last
              question closes this part by itself, so this is for somebody
              leaving questions unanswered to go and do another part. */}
          {/* Once every question is answered the part has already closed, so
              there is nothing left to finish. */}
          <div className={complete ? 'hidden' : 'mt-6 flex justify-center'}>
            <FinishPart
              roundId={roundId}
              segment="MCQ"
              unanswered={Math.max(0, challengeIds.length - answeredIds.length)}
            />
          </div>

          <RoundExitLinks competitionId={round.competitionId} roundId={roundId} />
        </>
      )}
    </>
  );
}

/// Shown once every question in the round has been answered. Without it a
/// participant finishes the last question and is simply left on the page with no
/// indication they are done or anywhere to go.
function RoundComplete({
  roundId,
  competitionId,
  answered,
  bestStreak,
}: {
  roundId: string;
  competitionId: string;
  answered: number;
  bestStreak: number;
}) {
  return (
    <motion.section
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.3, ease: [0.16, 1, 0.3, 1] }}
      className="panel hairline bracketed mb-6 p-4 sm:p-6 text-center"
      role="status"
    >
      <div
        aria-hidden
        className="mx-auto grid size-11 place-items-center rounded-full bg-success/15 text-success"
      >
        ✓
      </div>

      <h2 className="mt-4 font-display text-2xl tracking-[-0.02em]">Round complete</h2>
      <p className="mt-2 text-[15px] text-ink-dim">
        You answered all {answered} {answered === 1 ? 'question' : 'questions'}. Your score is
        already counted.
      </p>
      <McqStreakSummary best={bestStreak} />

      <p className="mt-1.5 text-[13px] text-ink-faint">
        Full results and explanations open when the organizer ends the round.
      </p>

      <div className="mt-6 flex flex-wrap justify-center gap-2.5">
        <Link href={`/leaderboard/${competitionId}`}>
          <Button>View leaderboard</Button>
        </Link>
        <Link href={`/competitions/${competitionId}`}>
          <Button variant="secondary">Back to competition</Button>
        </Link>
        <Link href={`/rounds/${roundId}/mcq?view=results`}>
          <Button variant="ghost">Try results</Button>
        </Link>
      </div>
    </motion.section>
  );
}

interface McqResults {
  round: { id: string; name: string; state: string };
  attempts: {
    isCorrect: boolean;
    rawScore: string;
    selectedOptionId: string;
    correctOptionId: string;
    challenge: { id: string; title: string; points: number };
    question: {
      prompt: string;
      explanation: string | null;
      options: { id: string; label: string; text: string }[];
    };
  }[];
  earned: number;
  available: number;
}

function McqResultsView({ data }: { data: McqResults }) {
  return (
    <>
      <header className="mb-6">
        <h1 className="text-3xl">{data.round.name} results</h1>
        <p className="mt-1.5 text-[15px] text-ink-dim">
          You scored <strong className="text-ink">{data.earned}</strong> of {data.available} points.
        </p>
      </header>

      <ul className="space-y-3">
        {data.attempts.map((attempt) => (
          <li key={attempt.challenge.id} className="panel hairline p-4 sm:p-5">
            <div className="flex items-start justify-between gap-3">
              <h2 className="text-[17px] leading-snug">{attempt.question.prompt}</h2>
              <Badge tone={attempt.isCorrect ? 'success' : 'neutral'}>
                {attempt.isCorrect ? 'Correct' : 'Incorrect'}
              </Badge>
            </div>

            <ul className="mt-4 space-y-1.5">
              {attempt.question.options.map((option) => {
                const isCorrect = option.id === attempt.correctOptionId;
                const isYours = option.id === attempt.selectedOptionId;

                return (
                  <li
                    key={option.id}
                    className={cn(
                      'flex items-start gap-3 rounded-lg border px-3.5 py-2.5 text-[14px]',
                      isCorrect
                        ? 'border-success/40 bg-success/10'
                        : isYours
                          ? 'border-danger/40 bg-danger/10'
                          : 'border-line bg-surface-1',
                    )}
                  >
                    <span className="font-mono text-[12px] text-ink-dim">{option.label}</span>
                    <span className="flex-1">{option.text}</span>
                    {isCorrect && <span className="text-[12px] text-success">Correct answer</span>}
                    {isYours && !isCorrect && (
                      <span className="text-[12px] text-danger">Your answer</span>
                    )}
                  </li>
                );
              })}
            </ul>

            {attempt.question.explanation && (
              <p className="mt-3.5 rounded-lg border border-line bg-surface-0 px-3.5 py-3 text-[14px] leading-relaxed text-ink-dim">
                {attempt.question.explanation}
              </p>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}

/// One question's body, fetched on demand.
///
/// The round used to mount every one of these at once, so a twenty-question
/// round opened with twenty requests. Now it is the current question and, by
/// the prefetch above, the one after it.
/// Fetches one question and owns the posting of its answer.
///
/// The mutation lives here rather than in McqQuestion so the organizer preview
/// can render the same component without a submission path. Invalidating
/// mcq-progress is the reason it has to be a mutation and not a bare fetch: the
/// HUD at the top of the round reads that query.
function LoadedQuestion({
  roundId,
  challengeId,
  index,
  total,
  answered,
  feedback,
  isLast,
  direction,
  penalty,
  questionSeconds,
  lateCapPercent,
  onAnswered,
  onNext,
}: {
  roundId: string;
  challengeId: string;
  index: number;
  total: number;
  answered: boolean;
  feedback: McqFeedback | null;
  isLast: boolean;
  direction: number;
  penalty: number;
  /// Null on a round with no per-question clock.
  questionSeconds: number | null;
  lateCapPercent: number;
  onAnswered: (challengeId: string, result: McqSubmitResponse) => void;
  onNext: () => void;
}) {
  const queryClient = useQueryClient();

  // Fetching the same question again is safe: the first serve fixes its clock.
  // So a failed load is retried, rather than leaving the participant on a blank
  // page with a clock running.
  const { data, error, isLoading, isFetching, refetch, dataUpdatedAt } = useQuery({
    queryKey: ['challenge', challengeId, roundId],
    queryFn: () => api<Challenge>(`/challenges/${challengeId}/in-round/${roundId}`),
    retry: shouldRetryLoad,
    retryDelay: 700,
  });

  // The server stamps the question when it serves it and sends that time with
  // it, so the clock needs no second request. Measured from when this reply
  // arrived, so showing cached data again cannot skew it.
  const served = useMemo(
    () =>
      data === undefined
        ? undefined
        : data.clock
          ? { ...data.clock, receivedAt: dataUpdatedAt }
          : null,
    [data, dataUpdatedAt],
  );
  const clock = useQuestionClock({
    roundId,
    challengeId,
    seconds: questionSeconds,
    active: !answered,
    served,
  });

  const submit = useMutation({
    mutationFn: (optionId: string) =>
      api<McqSubmitResponse>('/submissions/mcq', {
        method: 'POST',
        body: { roundId, challengeId, optionId },
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['mcq-progress', roundId] });
      onAnswered(challengeId, result);
    },
  });

  if (isLoading) return <QuestionLoading />;
  if (!data) {
    return (
      <QuestionLoadFailed
        timed={questionSeconds !== null && failedAfterServe(error)}
        retrying={isFetching}
        onRetry={() => void refetch()}
      />
    );
  }

  return (
    <McqQuestion
      challenge={data}
      index={index}
      total={total}
      answered={answered}
      feedback={feedback}
      isLast={isLast}
      direction={direction}
      penalty={penalty}
      onSubmit={(optionId) => submit.mutate(optionId)}
      submitting={submit.isPending}
      submitError={submit.error}
      onNext={onNext}
      clockBar={<QuestionClockBar clock={clock} lateCapPercent={lateCapPercent} />}
    />
  );
}

/// What the page shows while a question's body is on its way: a moving bar and
/// a line of text, so a slow load reads as loading and not as a broken page.
function QuestionLoading() {
  return (
    <div role="status" aria-live="polite" className="space-y-3">
      <div className="h-1 overflow-hidden rounded-full bg-surface-3">
        <div className="h-full w-1/3 animate-pulse rounded-full bg-brand" />
      </div>
      <p className="font-mono text-[12px] text-ink-dim">Loading the question…</p>
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}

/// The load failed even after retrying. Says so, and says what is true about the
/// clock, instead of rendering nothing.
function QuestionLoadFailed({
  timed,
  retrying,
  onRetry,
}: {
  timed: boolean;
  retrying: boolean;
  onRetry: () => void;
}) {
  return (
    <div role="alert" className="panel space-y-3 p-6 text-center">
      <p className="font-display text-lg">This question did not load</p>
      <p className="text-[13.5px] leading-relaxed text-ink-dim">
        {timed
          ? 'Your clock for this question is already running. Try again now.'
          : 'Check your connection and try again.'}
      </p>
      <Button onClick={onRetry} loading={retrying}>
        Try again
      </Button>
    </div>
  );
}

export default function McqRoundPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate>
      <Shell>
        {/* The clock is personal and starts on a button, so the round itself
            does not render until this participant has chosen to begin. Untimed
            rounds pass straight through. */}
        <RoundSegmentGate roundId={id} segment="MCQ">
          <McqRound roundId={id} />
        </RoundSegmentGate>
      </Shell>
    </AuthGate>
  );
}
