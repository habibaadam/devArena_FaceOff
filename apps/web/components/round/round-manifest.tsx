'use client';

import Link from 'next/link';
import { ArrowRight, Bug, Check, Clock, Code2, ListChecks, Lock } from 'lucide-react';
import { CHALLENGE_TYPE_NAME, SEGMENT_LABEL } from '@/lib/taxonomy';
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

/// The order parts of a round are listed in. Fixed, so the hub, the preview and
/// the organizer form agree; a participant chooses which to start, so this is
/// presentation rather than policy.
export const SEGMENT_ORDER: readonly ChallengeType[] = ['MCQ', 'CODING', 'DEBUGGING'];

/// Where a participant stands on one part of a round.
///
/// Built from `GET /rounds/:id/attempt` by the caller, because the hub reads it
/// from the API and the organizer preview keeps it in local state.
export interface PartState {
  /// Null means this part is untimed, which is a setting rather than an
  /// absence: a round may hold untimed questions and a timed coding problem.
  durationSeconds: number | null;
  started: boolean;
  /// Finished for them: the clock ran out, or they were marked done.
  closed: boolean;
  /// Formatted time left, when their clock for this part is running.
  timeLabel: string | null;
  /// Another part's clock is running, so this one cannot be started yet.
  blocked: boolean;
}

function partSummary(part: PartState | undefined, count: number, kind: ChallengeType): string {
  const what = `${count} ${count === 1 ? CHALLENGE_TYPE_NAME[kind]?.toLowerCase() ?? kind : (CHALLENGE_TYPE_NAME[kind] ?? kind).toLowerCase() + 's'}`;
  if (!part) return what;
  if (part.durationSeconds === null) return `${what} · untimed`;
  return `${what} · ${Math.round(part.durationSeconds / 60)} min`;
}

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

/// The clock line for one part: what it gets, and where this participant is in
/// it.
///
/// A part is the group of challenges of one kind, and it is the unit that is
/// timed. One clock covered the whole round before, so 15 questions and a bug
/// hunt shared 30 minutes; each part now has its own, and only one runs at a
/// time.
function PartHeader({
  kind,
  count,
  part,
}: {
  kind: ChallengeType;
  count: number;
  part: PartState | undefined;
}) {
  const state = (() => {
    if (!part || part.durationSeconds === null) return null;
    if (part.closed) return { tone: 'text-ink-faint', icon: Lock, text: 'Finished' };
    if (part.started)
      return { tone: 'text-live', icon: Clock, text: part.timeLabel ?? 'Running' };
    if (part.blocked)
      return { tone: 'text-warn', icon: Lock, text: 'Another part is running' };
    return { tone: 'text-ink-dim', icon: Clock, text: 'Not started' };
  })();

  return (
    <div className="mb-2 flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
      <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-faint">
        {SEGMENT_LABEL[kind] ?? kind}
        <span className="ml-2 normal-case tracking-normal text-ink-faint">
          {partSummary(part, count, kind)}
        </span>
      </h2>

      {state && (
        <span className={cn('flex items-center gap-1.5 text-[13px] tabular-nums', state.tone)}>
          <state.icon aria-hidden size={13} strokeWidth={1.8} />
          {state.text}
        </span>
      )}
    </div>
  );
}

/// The round, as a list of what it holds, grouped by part.
///
/// Shared by the participant hub and the organizer preview, deliberately. The
/// preview's job is to show the round as a participant meets it, and the way it
/// stops being able to do that is by growing its own copy of this list — which
/// is what it had: questions in one section and problems in another, on one
/// page, which is not a screen any participant has ever seen.
///
/// Grouped by part rather than one flat list, because each part carries its own
/// clock and a participant has to be able to see all of them before choosing
/// which to start.
export function RoundManifest({
  entries,
  parts,
  hrefFor,
  onOpen,
  progress,
  submitted,
}: {
  entries: readonly ManifestEntry[];
  /// Where this participant stands on each part, keyed by kind. Parts a round
  /// does not hold are simply absent.
  parts?: Partial<Record<ChallengeType, PartState>>;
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
  const { questions } = splitManifest(entries);
  const questionPoints = questions.reduce((sum, q) => sum + q.points, 0);

  const target = (t: RoundTarget) =>
    hrefFor ? { href: hrefFor(t) } : { onOpen: () => onOpen?.(t) };

  const held = SEGMENT_ORDER.filter((kind) => entries.some((e) => e.type === kind));

  return (
    <>
      <div className="space-y-6">
        {held.map((kind) => {
          const ofKind = entries.filter((e) => e.type === kind);
          const part = parts?.[kind];

          return (
            <section key={kind} aria-labelledby={`part-${kind}`}>
              <PartHeader kind={kind} count={ofKind.length} part={part} />

              <ul className="space-y-2.5">
                {kind === 'MCQ' ? (
                  // The question set is one entry, not one per question: the
                  // MCQ workspace is a pager over all of them and splitting it
                  // here would send somebody to the same page six times.
                  <Row
                    {...target({ kind: 'questions' })}
                    icon={ICON.MCQ}
                    kind={`${questions.length} ${questions.length === 1 ? 'question' : 'questions'}`}
                    title="Question set"
                    points={questionPoints}
                    status={progress ? `${progress.answered}/${progress.total}` : null}
                    done={
                      progress !== null &&
                      progress.total > 0 &&
                      progress.answered >= progress.total
                    }
                  />
                ) : (
                  ofKind.map((problem) => (
                    <Row
                      key={problem.id}
                      {...target({ kind: 'problem', id: problem.id, type: problem.type })}
                      icon={ICON[problem.type]}
                      kind={CHALLENGE_TYPE_NAME[problem.type] ?? problem.type}
                      title={problem.title}
                      points={problem.points}
                      status={
                        submitted ? (submitted.has(problem.id) ? 'Submitted' : null) : null
                      }
                      done={submitted?.has(problem.id) ?? false}
                    />
                  ))
                )}
              </ul>
            </section>
          );
        })}
      </div>

      {/* Said once, on the page that lists the round rather than on each
          workspace: the order is this participant's own, so "number three"
          means nothing to a teammate. */}
      {entries.length > 1 && (
        <p className="mt-5 text-[13px] leading-relaxed text-ink-faint">
          This order is yours. Teammates see the same challenges in a different order, so refer
          to them by name.
        </p>
      )}

      {/* The rule, stated where the parts are listed rather than discovered by
          pressing Start on a second one. */}
      {held.length > 1 && (
        <p className="mt-2 text-[13px] leading-relaxed text-ink-faint">
          Each part has its own clock and only one runs at a time.
        </p>
      )}
    </>
  );
}
