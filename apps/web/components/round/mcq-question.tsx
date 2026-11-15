'use client';

import { motion } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { McqFeedback } from '@/lib/use-mcq-session';
import type { Challenge } from '@/lib/types';

/// One multiple-choice question.
///
/// Presentation only. It fetches nothing and posts nothing: recording an answer
/// goes through `onSubmit`, so the round page can post it while the organizer
/// preview answers locally from the round's answer key. Same component either
/// way, which is the only reason a preview is worth trusting.
export function McqQuestion({
  challenge,
  index,
  total,
  answered,
  feedback,
  isLast,
  direction,
  penalty,
  onSubmit,
  submitting,
  submitError,
  onNext,
  clockBar,
}: {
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
  /// Records the answer. The round page posts it; the organizer preview
  /// answers it locally from the round's answer key, so nothing is written.
  onSubmit: (optionId: string) => void;
  submitting: boolean;
  submitError: unknown;
  onNext: () => void;
  /// The per-question clock, drawn under the header on a timed round.
  clockBar?: ReactNode;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  // One question on screen means navigating is a content change with no page
  // load, so the new question is focused and therefore announced.
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
  }, [challenge.id]);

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

        {clockBar}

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

        <fieldset className="mt-6" disabled={answered || submitting}>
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
                    (answered || submitting) && !isTheAnswer && !isYourWrongPick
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

        {submitError ? (
          <p
            role="alert"
            className="mt-4 rounded-xl border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger"
          >
            {submitError instanceof ApiError ? submitError.displayMessage : 'Could not submit.'}
          </p>
        ) : null}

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
                loading={submitting}
                onClick={() => selected && onSubmit(selected)}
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
