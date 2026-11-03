'use client';

import Link from 'next/link';
import { ArrowRight, Bug, Check, Code2, ListChecks } from 'lucide-react';
import { CHALLENGE_TYPE_NAME } from '@/lib/taxonomy';
import type { ChallengeType } from '@/lib/types';
import { cn } from '@/lib/cn';

/// One entry in the round's manifest. No challenge content: `type`, `title` and
/// `points` are all a participant can already fetch per challenge, and the body
/// still goes through the per-challenge authorization in ChallengesService.
export interface ManifestEntry {
  id: string;
  type: ChallengeType;
  title: string;
  points: number;
}

/// What a row leads to. The question set is one target however many questions
/// it holds, because the MCQ workspace is a pager over all of them.
export type RoundTarget =
  | { kind: 'questions' }
  | { kind: 'problem'; id: string; type: ChallengeType };

/// Which workspace serves a kind of challenge.
///
/// Coding and debugging are separate pages with separate navigation, so two
/// problems of different kinds are not peers of each other. The organizer
/// preview has to honour that or its problem list would offer a route no
/// participant has.
export function workspaceFor(type: ChallengeType): 'mcq' | 'coding' | 'debugging' {
  if (type === 'MCQ') return 'mcq';
  return type === 'DEBUGGING' ? 'debugging' : 'coding';
}

/// What each workspace calls its nth problem.
export const PROBLEM_NOUN: Record<'coding' | 'debugging', string> = {
  coding: 'Problem',
  debugging: 'Bug',
};

export function splitManifest<T extends { type: ChallengeType }>(entries: readonly T[]) {
  return {
    questions: entries.filter((entry) => entry.type === 'MCQ'),
    problems: entries.filter((entry) => entry.type !== 'MCQ'),
  };
}

const ICON: Record<ChallengeType, typeof Code2> = {
  MCQ: ListChecks,
  CODING: Code2,
  DEBUGGING: Bug,
};

/// A row on the hub: what it is, what it is worth, and how far you got.
///
/// A link when it navigates, a button when it does not. The participant hub
/// navigates, so its rows are links — keyboard-reachable and openable in a
/// second tab, which somebody working under a clock will do whether or not it
/// is designed for. The organizer preview switches a view in place, because it
/// has no routes of its own and must not create any.
function Row({
  href,
  onOpen,
  icon: Icon,
  kind,
  title,
  points,
  status,
  done,
}: {
  href?: string;
  onOpen?: () => void;
  icon: typeof Code2;
  kind: string;
  title: string;
  points: number;
  /// Progress, in words. Null before it is known, so the row does not flicker
  /// between "not started" and the real figure.
  status: string | null;
  done: boolean;
}) {
  const className = cn(
    'group flex w-full items-center gap-3.5 rounded-xl border px-4 py-3.5 text-left transition-colors duration-150',
    done
      ? 'border-line bg-surface-2 hover:border-line-bright'
      : 'border-line bg-surface-1 hover:border-brand/40',
  );

  const body = (
    <>
      <span
        aria-hidden
        className={cn(
          'grid size-9 shrink-0 place-items-center rounded-lg',
          done ? 'bg-brand/15 text-brand' : 'bg-surface-2 text-ink-dim',
        )}
      >
        {done ? <Check size={17} strokeWidth={2.5} /> : <Icon size={17} strokeWidth={1.6} />}
      </span>

      <span className="min-w-0 flex-1">
        <span className="block font-mono text-[11px] uppercase tracking-[0.14em] text-ink-faint">
          {kind}
        </span>
        <span className="mt-0.5 block truncate text-[15px] text-ink">{title}</span>
      </span>

      <span className="shrink-0 text-right">
        <span className="block text-[13px] text-ink-dim">
          {points} {points === 1 ? 'pt' : 'pts'}
        </span>
        {status && (
          <span className="mt-0.5 block font-mono text-[12px] tabular-nums text-ink-faint">
            {status}
          </span>
        )}
      </span>

      <ArrowRight
        aria-hidden
        size={15}
        strokeWidth={1.75}
        className="shrink-0 text-ink-faint transition-colors group-hover:text-ink-dim"
      />
    </>
  );

  return (
    <li>
      {href ? (
        <Link href={href} className={className}>
          {body}
        </Link>
      ) : (
        <button type="button" onClick={onOpen} className={className}>
          {body}
        </button>
      )}
    </li>
  );
}

/// The round, as a list of what it holds.
///
/// Shared by the participant hub and the organizer preview, deliberately. The
/// preview's job is to show the round as a participant meets it, and the way it
/// stops being able to do that is by growing its own copy of this list — which
/// is what it had: questions in one section and problems in another, on one
/// page, which is not a screen any participant has ever seen.
export function RoundManifest({
  entries,
  hrefFor,
  onOpen,
  progress,
  submitted,
}: {
  entries: readonly ManifestEntry[];
  /// Where a target leads, when the caller navigates. Omit it and the rows
  /// become buttons calling `onOpen`.
  hrefFor?: (target: RoundTarget) => string;
  onOpen?: (target: RoundTarget) => void;
  /// Answers so far, or null while unknown. Separate from the manifest because
  /// the participant hub reads it from the API and the preview counts it in
  /// local state.
  progress: { answered: number; total: number } | null;
  /// Which problems have a graded submission against them, or null while
  /// unknown. A challenge submitted twice is still one challenge attempted.
  submitted: ReadonlySet<string> | null;
}) {
  const { questions, problems } = splitManifest(entries);
  const questionPoints = questions.reduce((sum, q) => sum + q.points, 0);

  const target = (t: RoundTarget) =>
    hrefFor ? { href: hrefFor(t) } : { onOpen: () => onOpen?.(t) };

  return (
    <>
      <ul className="space-y-2.5">
        {/* The question set is one entry, not one per question: the MCQ
            workspace is a pager over all of them and splitting it here would
            send somebody to the same page six times. */}
        {questions.length > 0 && (
          <Row
            {...target({ kind: 'questions' })}
            icon={ICON.MCQ}
            kind={`${questions.length} ${questions.length === 1 ? 'question' : 'questions'}`}
            title="Question set"
            points={questionPoints}
            status={progress ? `${progress.answered}/${progress.total}` : null}
            done={progress !== null && progress.total > 0 && progress.answered >= progress.total}
          />
        )}

        {problems.map((problem) => (
          <Row
            key={problem.id}
            {...target({ kind: 'problem', id: problem.id, type: problem.type })}
            icon={ICON[problem.type]}
            kind={CHALLENGE_TYPE_NAME[problem.type] ?? problem.type}
            title={problem.title}
            points={problem.points}
            status={submitted ? (submitted.has(problem.id) ? 'Submitted' : null) : null}
            done={submitted?.has(problem.id) ?? false}
          />
        ))}
      </ul>

      {/* Said once, on the page that lists the round rather than on each
          workspace: the order is this participant's own, so "number three"
          means nothing to a teammate. */}
      {entries.length > 1 && (
        <p className="mt-4 text-[13px] leading-relaxed text-ink-faint">
          This order is yours. Teammates see the same challenges in a different order, so refer
          to them by name.
        </p>
      )}
    </>
  );
}
