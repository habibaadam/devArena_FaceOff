'use client';

import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AuthGate } from '@/components/auth-gate';
import { Shell } from '@/components/shell';
import { RoundEntryGate } from '@/components/round-start-gate';
import { RoundStateBadge } from '@/components/ui/badge';
import { SkeletonRows } from '@/components/ui/skeleton';
import { api, describeError } from '@/lib/api';
import { useCountdown, useMcqProgress, useMyCodeSubmissions, useRound, useRoundAttempt } from '@/lib/hooks';
import { RoundRules } from '@/components/round-rules';
import { SEGMENT_LABEL } from '@/lib/taxonomy';
import { RoundClosed, RoundExitLinks, isRoundClosed } from '@/components/round-exit';
import {
  RoundManifest,
  splitManifest,
  workspaceFor,
  type ManifestEntry,
  type PartState,
} from '@/components/round/round-manifest';
import type { ChallengeType } from '@/lib/types';

/// The round, as a list of what it holds.
///
/// There was no `/rounds/:id` page before, because a round's type picked the
/// page: `/rounds/:id/mcq`, `/coding` or `/debugging`. A round that holds
/// challenges of several kinds has no single workspace to send anyone to, so
/// this is the entry point and the three workspaces are what it links into.
///
/// The list itself is `RoundManifest`, shared with the organizer preview so
/// that what an organizer checks before publishing is this screen and not a
/// second rendering of it.
function RoundHub({ roundId }: { roundId: string }) {
  const { data: round, isLoading, error } = useRound(roundId);

  // Every part's clock, in one request. The hub is the screen that has to show
  // all of them at once — which part is running, which are waiting, and how
  // long each gets — so it reads the attempt preview directly rather than
  // calling a per-part hook three times.
  const { data: clocks } = useRoundAttempt(roundId);

  const running = clocks?.segments.find((part) => part.attempt && !part.closed) ?? null;
  const { label: runningLabel, remainingMs } = useCountdown(running?.attempt?.expiresAt ?? null);

  const manifest = useQuery({
    // The whole round, unfiltered. Each workspace asks for its own kind with
    // `?type=`; the hub is the one caller that wants everything, and it shares
    // this key with RoundStartGate's prefetch.
    queryKey: ['round-question-ids', roundId],
    queryFn: () =>
      api<{ challengeIds: string[]; challenges: ManifestEntry[] }>(
        `/rounds/${roundId}/challenge-ids`,
      ),
    retry: false,
  });

  const entries: ManifestEntry[] = manifest.data?.challenges ?? [];
  const { questions, problems } = splitManifest(entries);

  const { data: mcqProgress } = useMcqProgress(questions.length > 0 ? roundId : '');
  const { data: submissions } = useMyCodeSubmissions(problems.length > 0 ? roundId : '');

  // Which problems have a graded submission against them. A challenge
  // submitted twice is still one challenge attempted.
  const submitted = new Set((submissions ?? []).map((s) => s.challengeId));

  const kinds = [...new Set(entries.map((c) => c.type))];

  const parts: Partial<Record<ChallengeType, PartState>> = {};
  for (const part of clocks?.segments ?? []) {
    parts[part.segment] = {
      durationSeconds: part.durationSeconds,
      started: Boolean(part.attempt),
      closed: part.closed,
      timeLabel: part.segment === running?.segment ? runningLabel : null,
      blocked: Boolean(clocks?.runningSegment && clocks.runningSegment !== part.segment),
    };
  }

  if (isLoading) return <SkeletonRows rows={4} />;

  if (error) {
    return (
      <div className="panel p-6 text-center sm:p-10">
        <h1 className="text-lg">Round unavailable</h1>
        <p className="mt-2 text-[14px] text-ink-dim">
          {describeError(error, 'Round unavailable').detail}
        </p>
      </div>
    );
  }

  if (!round) return null;

  const answered = mcqProgress?.answeredCount ?? 0;
  const totalQuestions = mcqProgress?.totalQuestions ?? questions.length;

  return (
    <>
      <header className="mb-5 flex flex-wrap items-end justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl">{round.name}</h1>
            <RoundStateBadge state={round.state} />
          </div>
          {round.description && (
            <p className="mt-1.5 max-w-prose text-[14px] leading-relaxed text-ink-dim">
              {round.description}
            </p>
          )}
        </div>

        {running && remainingMs !== null && remainingMs > 0 && (
          <div className="shrink-0 text-right">
            {/* Names the part. A round can have three clocks and only one runs
                at a time, so an unlabelled "Time left" would be ambiguous about
                which. */}
            <p className="text-[11px] uppercase tracking-[0.1em] text-ink-faint">
              {SEGMENT_LABEL[running.segment] ?? running.segment} · time left
            </p>
            <p aria-hidden className="tabular font-mono text-2xl text-live">
              {runningLabel}
            </p>
          </div>
        )}
      </header>

      {isRoundClosed(round.state) ? (
        <RoundClosed competitionId={round.competitionId} state={round.state} />
      ) : (
        <>
          <RoundRules round={round} kinds={kinds} />

          {manifest.isLoading ? (
            <SkeletonRows rows={3} />
          ) : manifest.error ? (
            // The manifest needs a live round, so a SCHEDULED one lands here.
            // The hub is where a participant now arrives for any round, which
            // makes this reachable in a way the three workspaces never were:
            // reporting it as an empty round would be a lie about a round that
            // simply has not opened.
            <p className="panel p-6 text-center text-[14px] text-ink-dim">
              {describeError(manifest.error, 'This round is not open yet').detail}
            </p>
          ) : entries.length === 0 ? (
            <p className="panel p-6 text-center text-[14px] text-ink-dim">
              Nothing has been attached to this round yet. Check back when it opens.
            </p>
          ) : (
            <RoundManifest
              entries={entries}
              parts={parts}
              hrefFor={(target) =>
                target.kind === 'questions'
                  ? `/rounds/${roundId}/mcq`
                  : // `?challenge=` so the workspace opens on this one rather
                    // than on whichever came first in the shuffle.
                    `/rounds/${roundId}/${workspaceFor(target.type)}?challenge=${target.id}`
              }
              progress={
                mcqProgress ? { answered, total: totalQuestions } : null
              }
              submitted={submissions ? submitted : null}
            />
          )}
        </>
      )}

      <RoundExitLinks competitionId={round.competitionId} />
    </>
  );
}

export default function RoundHubPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);

  return (
    <AuthGate>
      <Shell>
        {/* No clock here, deliberately. Each part of the round is timed
            separately and started from its own workspace, so the hub has to be
            readable before anybody's time is running — this gate only says the
            one thing a solo competitor needs told first. */}
        <RoundEntryGate roundId={id}>
          <RoundHub roundId={id} />
        </RoundEntryGate>
      </Shell>
    </AuthGate>
  );
}
