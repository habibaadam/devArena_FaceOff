'use client';

import { use } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AuthGate } from '@/components/auth-gate';
import { Shell } from '@/components/shell';
import { RoundStartGate } from '@/components/round-start-gate';
import { RoundStateBadge } from '@/components/ui/badge';
import { SkeletonRows } from '@/components/ui/skeleton';
import { api, describeError } from '@/lib/api';
import { useMcqProgress, useMyCodeSubmissions, useRound } from '@/lib/hooks';
import { useRoundClock } from '@/lib/use-round-clock';
import { RoundRules } from '@/components/round-rules';
import { RoundClosed, RoundExitLinks, isRoundClosed } from '@/components/round-exit';
import {
  RoundManifest,
  splitManifest,
  workspaceFor,
  type ManifestEntry,
} from '@/components/round/round-manifest';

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
  const { label, remainingMs } = useRoundClock(roundId);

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

        {remainingMs !== null && remainingMs > 0 && (
          <div className="shrink-0 text-right">
            <p className="text-[11px] uppercase tracking-[0.1em] text-ink-faint">Time left</p>
            <p aria-hidden className="tabular font-mono text-2xl text-live">
              {label}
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
        {/* Same gate as every workspace. The clock is personal and starts on a
            button, and the gate passes straight through once an attempt is
            open — so a participant presses Start once, here, and then moves
            between challenges freely. */}
        <RoundStartGate roundId={id}>
          <RoundHub roundId={id} />
        </RoundStartGate>
      </Shell>
    </AuthGate>
  );
}
