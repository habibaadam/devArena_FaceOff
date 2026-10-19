'use client';

import Link from 'next/link';
import { motion } from 'framer-motion';
import { useSearchParams } from 'next/navigation';
import { use, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthGate } from '@/components/auth-gate';
import { Shell } from '@/components/shell';
import { RoundStartGate } from '@/components/round-start-gate';
import { useRoundClock } from '@/lib/use-round-clock';
import { Button } from '@/components/ui/button';
import { Badge, RoundStateBadge } from '@/components/ui/badge';
import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { api, ApiError } from '@/lib/api';
import { useMcqProgress, useRound } from '@/lib/hooks';
import { RoundRules } from '@/components/round-rules';
import { RoundClosed, isRoundClosed } from '@/components/round-exit';
import { McqHud } from '@/components/mcq-hud';
import { McqPager } from '@/components/mcq-pager';
import { McqStreakSummary } from '@/components/mcq-streak';
import { useMcqSession, type McqFeedback } from '@/lib/use-mcq-session';
import type { Challenge, McqSubmitResponse } from '@/lib/types';
import { cn } from '@/lib/cn';

function Question({
  roundId,
  challenge,
  index,
  total,
  answered,
  feedback,
  isLast,
  direction,
  penalty,
  onAnswered,
  onNext,
}: {
  roundId: string;
  challenge: Challenge;
  index: number;
  total: number;
  answered: boolean;
  /// Held by the round, not here: the pager unmounts this component the moment
  /// you leave the question, and paging back should still show the verdict.
  feedback: McqFeedback | null;
  isLast: boolean;
  /// +1 moving forward, -1 back. The card enters from the side you came from,
  /// so paging reads as movement through a deck rather than a swap in place.
  direction: number;
  /// Points a wrong answer costs, stated next to the button that spends the
  /// one attempt rather than only in the panel at the top of the round.
  penalty: number;
  onAnswered: (challengeId: string, result: McqSubmitResponse) => void;
  onNext: () => void;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const heading = useRef<HTMLHeadingElement>(null);

  // One question on screen means navigating is a content change with no page
  // load, so the new question is focused and therefore announced.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [challenge.id]);

  const submit = useMutation({
    mutationFn: (optionId: string) =>
      api<McqSubmitResponse>('/submissions/mcq', {
        method: 'POST',
        body: { roundId, challengeId: challenge.id, optionId },
      }),
    onSuccess: (result) => {
      queryClient.invalidateQueries({ queryKey: ['mcq-progress', roundId] });
      onAnswered(challenge.id, result);
    },
  });

  const question = challenge.mcqQuestion;
  if (!question) return null;

  const selectedLabel = question.options.find((o) => o.id === selected)?.label ?? null;

  return (
    <motion.section
      initial={{ opacity: 0, x: direction * 26 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
      aria-labelledby={`q-${challenge.id}`}
    >
      {/* A column rather than a panel. One question on screen does not need a
          box drawn round it — the page is the card — and a measured column is
          what keeps a long prompt readable. */}
      <div className="mx-auto max-w-[42rem]">
        <div className="flex items-center justify-between gap-3">
          <span className="font-mono text-[11.5px] uppercase tracking-[0.16em] text-ink-dim">
            Question <span className="font-semibold text-ink">{index + 1}</span> of {total}
          </span>
          <span className="font-mono text-[12px] text-ink-faint">{challenge.points} pts</span>
        </div>

        <h2
          id={`q-${challenge.id}`}
          ref={heading}
          tabIndex={-1}
          className="mt-5 text-balance font-display text-[clamp(1.15rem,2.6vw,1.5rem)] leading-[1.4] tracking-[-0.015em] outline-none"
        >
          {question.prompt}
        </h2>

        {question.codeSnippet && (
          <pre className="mt-5 overflow-x-auto rounded-xl border border-line bg-surface-1 p-4 font-mono text-[13px] leading-relaxed">
            <code>{question.codeSnippet}</code>
          </pre>
        )}

        <fieldset className="mt-6" disabled={answered || submit.isPending}>
          <legend className="sr-only">Choose one answer</legend>

          <div className="flex flex-col gap-2.5">
            {question.options.map((option) => {
              const active = selected === option.id;
              const isTheAnswer = feedback?.correctOptionId === option.id;
              const isYourWrongPick = Boolean(feedback) && active && !feedback?.isCorrect;

              return (
                <label
                  key={option.id}
                  className={cn(
                    'flex min-h-[3.5rem] cursor-pointer items-center gap-3.5 rounded-full border px-4 py-3 transition-colors duration-150 sm:px-5',
                    isTheAnswer
                      ? 'border-success/60 bg-success/[0.11]'
                      : isYourWrongPick
                        ? 'border-danger/55 bg-danger/10'
                        : active
                          ? 'border-brand bg-brand/[0.14]'
                          : 'border-line bg-surface-2 hover:border-line-bright hover:bg-surface-3',
                    (answered || submit.isPending) && !isTheAnswer && !isYourWrongPick
                      ? 'cursor-not-allowed opacity-70'
                      : '',
                  )}
                >
                  <input
                    type="radio"
                    name={`q-${challenge.id}`}
                    value={option.id}
                    checked={active}
                    onChange={() => setSelected(option.id)}
                    className="sr-only"
                  />

                  <span
                    aria-hidden
                    className={cn(
                      'grid size-[26px] shrink-0 place-items-center rounded-lg border font-mono text-[11.5px]',
                      isTheAnswer
                        ? 'border-success/45 bg-surface-0 text-success'
                        : isYourWrongPick
                          ? 'border-danger/45 bg-surface-0 text-danger'
                          : active
                            ? 'border-brand bg-brand text-white'
                            : 'border-line bg-surface-0 text-ink-faint',
                    )}
                  >
                    {option.label}
                  </span>

                  <span className="min-w-0 flex-1 text-[15px] leading-snug">{option.text}</span>

                  {/* The verdict as a mark on the row itself, so the answer is
                      readable without pairing a colour to a legend. */}
                  {(isTheAnswer || isYourWrongPick) && (
                    <span
                      aria-hidden
                      className={cn(
                        'grid size-6 shrink-0 place-items-center rounded-full text-[13px] font-bold',
                        isTheAnswer ? 'bg-success text-surface-0' : 'bg-danger text-white',
                      )}
                    >
                      {isTheAnswer ? '✓' : '✕'}
                    </span>
                  )}
                </label>
              );
            })}
          </div>
        </fieldset>

        {submit.error && (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger"
          >
            {submit.error instanceof ApiError ? submit.error.displayMessage : 'Could not submit.'}
          </p>
        )}

        {feedback && (
          <motion.div
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            className="mt-5"
            // Announced so a screen-reader user gets the verdict without having
            // to hunt back through the option list for a colour change.
            role="status"
            aria-live="polite"
          >
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
              <span
                className={cn(
                  'inline-flex items-center gap-2 text-[14px] font-medium',
                  feedback.isCorrect ? 'text-success' : 'text-danger',
                )}
              >
                <span aria-hidden>{feedback.isCorrect ? '✓' : '✕'}</span>
                {feedback.isCorrect ? 'Correct' : 'Incorrect'}
              </span>
              <span className="font-mono text-[12.5px] text-ink-dim">
                {feedback.pointsAwarded} of {challenge.points} points
              </span>
            </div>

            {feedback.explanation && (
              <p className="mt-3 rounded-xl border border-line bg-surface-1 px-4 py-3 text-[13.5px] leading-relaxed text-ink-dim">
                {feedback.explanation}
              </p>
            )}
          </motion.div>
        )}

        <div className="mt-7 flex flex-wrap items-center gap-x-4 gap-y-3">
          {answered ? (
            <>
              <Badge tone="success">Answer recorded</Badge>
              {!isLast && (
                <Button variant="secondary" onClick={onNext}>
                  Next question
                </Button>
              )}
            </>
          ) : (
            <>
              <Button
                disabled={!selected}
                loading={submit.isPending}
                onClick={() => selected && submit.mutate(selected)}
              >
                {selectedLabel ? `Lock in ${selectedLabel}` : 'Lock in answer'}
              </Button>
              <p className="text-[13px] text-ink-faint">
                One attempt, no changes after.
                {penalty > 0 && (
                  <span className="text-warn">
                    {' '}
                    A wrong answer costs {penalty} point{penalty === 1 ? '' : 's'}.
                  </span>
                )}
              </p>
            </>
          )}
        </div>
      </div>
    </motion.section>
  );
}

function McqRound({ roundId }: { roundId: string }) {
  const { data: round, isLoading, error } = useRound(roundId);
  const { data: progress } = useMcqProgress(roundId);
  // This participant's clock, not the round's. `round.endsAt` is only ever an
  // organizer's scheduled close; the time that bounds THIS person started when
  // they pressed Start.
  const { label, remainingMs } = useRoundClock(roundId);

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
    queryKey: ['round-question-ids', roundId],
    queryFn: () => api<{ challengeIds: string[] }>(`/rounds/${roundId}/challenge-ids`),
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

    void queryClient.prefetchQuery({
      queryKey: ['challenge', nextId, roundId],
      queryFn: () => api<Challenge>(`/challenges/${nextId}/in-round/${roundId}`),
    });
  }, [challengeIds, current, queryClient, roundId]);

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

      <RoundRules round={round} />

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
        <h1 className="text-3xl">{data.round.name} — results</h1>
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
  onAnswered: (challengeId: string, result: McqSubmitResponse) => void;
  onNext: () => void;
}) {
  const { data, isLoading } = useQuery({
    queryKey: ['challenge', challengeId, roundId],
    queryFn: () => api<Challenge>(`/challenges/${challengeId}/in-round/${roundId}`),
    retry: false,
  });

  if (isLoading) return <Skeleton className="h-64 w-full rounded-xl" />;
  if (!data) return null;

  return (
    <Question
      roundId={roundId}
      challenge={data}
      index={index}
      total={total}
      answered={answered}
      feedback={feedback}
      isLast={isLast}
      direction={direction}
      penalty={penalty}
      onAnswered={onAnswered}
      onNext={onNext}
    />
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
        <RoundStartGate roundId={id}>
          <McqRound roundId={id} />
        </RoundStartGate>
      </Shell>
    </AuthGate>
  );
}
