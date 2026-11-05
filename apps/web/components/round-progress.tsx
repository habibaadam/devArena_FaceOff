'use client';

import Link from 'next/link';
import { ArrowRight, Check } from 'lucide-react';
import { useMcqProgress, useMyCodeSubmissions } from '@/lib/hooks';
import type { ChallengeType, RoundState } from '@/lib/types';
import { cn } from '@/lib/cn';

/// Whether a round can hold any work of yours yet. DRAFT and SCHEDULED cannot,
/// so neither is worth a request — this keeps a three-round page to the one or
/// two queries that can actually return something.
const CAN_HAVE_WORK: RoundState[] = ['LIVE', 'PAUSED', 'COMPLETED', 'FINALIZED', 'ARCHIVED'];

export interface RoundLike {
  id: string;
  state: RoundState;
  _count: { challenges: number };
  /// How many challenges of each kind the round holds. Optional: a response
  /// cached before this field existed will not carry it, and the hook treats
  /// its absence as "could be anything" rather than guessing.
  challengeCounts?: Record<ChallengeType, number>;
}

export interface RoundProgress {
  /// Questions answered, or challenges with at least one submission.
  attempted: number;
  total: number;
  started: boolean;
  done: boolean;
  loading: boolean;
}

/// How far through a round you are, across everything it holds.
///
/// There are two sources and a round can need either or both. Questions report
/// answered-of-total directly. Code has no such endpoint, so progress is the
/// number of distinct challenges with a submission against them — a challenge
/// submitted twice is still one challenge attempted.
///
/// A half the round does not contain is never asked for: `challengeCounts`
/// says which halves exist, so a question-only round still costs one request
/// rather than two.
export function useRoundProgress(round: RoundLike): RoundProgress {
  const relevant = CAN_HAVE_WORK.includes(round.state);

  // `null` means the server did not say, in which case both are asked. Being
  // wrong in this direction costs a request; being wrong the other way would
  // under-report somebody's work.
  const questionCount = round.challengeCounts?.MCQ ?? null;
  const codeCount = round.challengeCounts
    ? round.challengeCounts.CODING + round.challengeCounts.DEBUGGING
    : null;

  const askQuestions = relevant && questionCount !== 0;
  const askCode = relevant && codeCount !== 0;

  const mcq = useMcqProgress(askQuestions ? round.id : '');
  const code = useMyCodeSubmissions(askCode ? round.id : '');

  if (!relevant) {
    return { attempted: 0, total: round._count.challenges, started: false, done: false, loading: false };
  }

  const questionTotal = askQuestions ? (mcq.data?.totalQuestions ?? questionCount ?? 0) : 0;
  const questionsAnswered = mcq.data?.answeredCount ?? 0;

  // Falls back to whatever is not a question, so a round without
  // `challengeCounts` still totals correctly once the MCQ count arrives.
  const codeTotal = askCode
    ? (codeCount ?? Math.max(0, round._count.challenges - questionTotal))
    : 0;
  const codeAttempted = new Set((code.data ?? []).map((s) => s.challengeId)).size;

  const attempted = questionsAnswered + codeAttempted;
  const total = questionTotal + codeTotal;

  return {
    attempted,
    total,
    started: attempted > 0,

    // Strict: everything the round holds. This hook describes one participant,
    // and a looser rule would tell a solo competitor they had finished a round
    // they were halfway through, which is worse than under-claiming.
    //
    // A team that divides the work therefore has no member who reads as done,
    // which is accurate about each of THEM. Whether the team covered the round
    // is a team-level fact and does not belong on a personal chip — it is what
    // `GET /rounds/:id/team-state` and the round hub are for. Until then the
    // `started` branch renders the count, so a member who did their part sees
    // "2/5 Resume" rather than a bare "Enter".
    done: total > 0 && attempted >= total,

    // Each half's flag counts only if that half was asked for. A disabled query
    // stays pending forever, so `mcq.isLoading || code.isLoading` would leave a
    // code-only round loading for ever — the same deadlock RoundStartGate
    // documents.
    loading: (askQuestions && mcq.isLoading) || (askCode && code.isLoading),
  };
}

/// What to show on a round row: how far you got, or a way in.
///
/// Offering "Enter" to someone who has already answered every question reads as
/// though their work did not register. The state they are in is the more useful
/// thing to show, and it is the thing the page already knows.
export function RoundProgressAction({
  round,
  canEnter,
}: {
  round: RoundLike;
  canEnter: boolean;
}) {
  const { attempted, total, started, done, loading } = useRoundProgress(round);

  if (loading) return null;

  if (done) {
    const current = round.state === 'LIVE';
    return (
      <span
        className={cn(
          'inline-flex shrink-0 items-center gap-1 rounded-control border px-2.5 py-1 text-[12px]',
          current
            ? 'border-brand/30 bg-brand/10 font-medium text-brand'
            : 'border-line bg-surface-2 text-ink-dim',
        )}
      >
        <Check aria-hidden size={13} strokeWidth={2.5} />
        {/* This chip is about the PARTICIPANT, while the badge beside it is
            about the ROUND. Both said "Completed", on one row, which read as
            the page repeating itself rather than as two facts. A count says
            the same thing about you and cannot be confused with the round's
            state — and it carries how much you did, which the word did not. */}
        {current ? 'Submitted' : <span className="font-mono tabular-nums">{attempted}/{total}</span>}
      </span>
    );
  }

  if (started) {
    const label = (
      <span className="font-mono tabular-nums">
        {attempted}/{total}
      </span>
    );

    // Part-way through a round that is still open: say where they are, and give
    // them the way back in on the same control.
    if (canEnter) {
      return (
        <Link href={`/rounds/${round.id}`} className="shrink-0">
          <span className="inline-flex items-center gap-1.5 rounded-control border border-brand/30 bg-brand/10 px-2.5 py-1 text-[12px] font-medium text-brand">
            {label}
            Resume
            <ArrowRight aria-hidden size={13} strokeWidth={2} />
          </span>
        </Link>
      );
    }

    return (
      <span className="inline-flex shrink-0 items-center gap-1.5 rounded-control border border-line bg-surface-2 px-2.5 py-1 text-[12px] text-ink-dim">
        {label}
        attempted
      </span>
    );
  }

  if (canEnter) {
    return (
      <Link href={`/rounds/${round.id}`} className="shrink-0">
        <span className="inline-flex items-center gap-1 rounded-control border border-live/30 bg-live/10 px-2.5 py-1 text-[12px] font-medium text-live">
          Enter
          <ArrowRight aria-hidden size={13} strokeWidth={2} />
        </span>
      </Link>
    );
  }

  return null;
}
