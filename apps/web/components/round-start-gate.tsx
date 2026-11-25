'use client';

import Link from 'next/link';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { startTerms } from '@/lib/integrity-rules';
import { Skeleton } from '@/components/ui/skeleton';
import { SoloTeamNotice } from '@/components/solo-team-notice';
import {
  useCurrentUser,
  useMyTeams,
  useRound,
  useRoundAttempt,
  useStartAttempt,
} from '@/lib/hooks';
import { api, describeError } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { SEGMENT_LABEL } from '@/lib/taxonomy';
import { isPartOpen } from '@/lib/part-open';
import type { Challenge, ChallengeType } from '@/lib/types';

function minutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  return `${m} ${m === 1 ? 'minute' : 'minutes'}`;
}

/// The one thing a solo competitor needs told before they commit to anything,
/// asked once a sitting rather than on every visit.
///
/// Per user and per competition, in sessionStorage: nagging somebody who has
/// already decided to go it alone is worse than not asking.
function useSoloAcknowledgement(competitionId: string | undefined) {
  const { data: me } = useCurrentUser();
  const ackKey = me?.id && competitionId ? `faceoff:solo-ack:${me.id}:${competitionId}` : null;
  const [acknowledged, setAcknowledged] = useState(false);

  useEffect(() => {
    if (!ackKey) return;
    try {
      setAcknowledged(sessionStorage.getItem(ackKey) === '1');
    } catch {
      // No session storage: they are asked once per page load instead, which is
      // the safe direction to fail in.
    }
  }, [ackKey]);

  const acknowledge = useCallback(() => {
    setAcknowledged(true);
    try {
      if (ackKey) sessionStorage.setItem(ackKey, '1');
    } catch {
      // Same as above — the state in memory is enough for this visit.
    }
  }, [ackKey]);

  return { acknowledged, acknowledge };
}

/// Whether this participant is competing without a team.
///
/// A team carries across competitions, so having one is the whole question —
/// this used to ask for a team in a specific competition and showed the notice
/// to somebody who already had one. Left undecided until the list has arrived
/// rather than assumed false, which would flash the notice at a team member.
function useTeamless() {
  const { data: myTeams, isLoading } = useMyTeams();
  return { teamless: myTeams ? myTeams.length === 0 : false, isLoading };
}

/// Stands between a participant and the round hub only long enough to say the
/// one thing they would otherwise find out too late.
///
/// No clock here. A round's parts are timed separately and each is started from
/// the hub, so there is nothing to start on the way in — which is the point:
/// the hub has to be readable before anybody's time is running.
export function RoundEntryGate({ roundId, children }: { roundId: string; children: ReactNode }) {
  const { data: round, isLoading: roundLoading } = useRound(roundId);
  const { teamless, isLoading: teamsLoading } = useTeamless();
  const { acknowledged, acknowledge } = useSoloAcknowledgement(round?.competitionId);

  // `isLoading` rather than `isPending`: a disabled query (the team list waits
  // on the current user) is pending forever, and that would deadlock here.
  if (roundLoading || teamsLoading) {
    return <Skeleton className="h-48 w-full rounded-xl" />;
  }

  if (!teamless || acknowledged || !round) return <>{children}</>;

  return (
    <div className="flex min-h-[62vh] items-center justify-center py-8">
      <section className="w-full max-w-md rounded-2xl border border-line bg-surface-1 p-6 sm:p-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-brand-bright">
          Before you start
        </p>

        <p className="mt-4 text-[14px] leading-relaxed text-ink-dim">
          Nothing is timed until you start a part of this round.
        </p>

        <div className="mt-5">
          <SoloTeamNotice competitionId={round.competitionId} />
        </div>

        <div className="mt-7">
          <Button className="w-full" onClick={acknowledge}>
            Continue on my own
          </Button>
        </div>
      </section>
    </div>
  );
}

/// Stands between a participant and one PART of a timed round until they say
/// they are ready.
///
/// The clock is personal, per part, and starts on this button, so it must be
/// pressed deliberately. Starting on page load instead would mean a misclick, a
/// mistyped URL or a curious look at the problem costs real time that cannot be
/// given back — and nobody would know their clock had started.
///
/// An untimed part passes straight through: there is nothing to start. So does
/// a part already running, which must never be interrupted.
export function RoundSegmentGate({
  roundId,
  segment,
  children,
}: {
  roundId: string;
  segment: ChallengeType;
  children: ReactNode;
}) {
  const { data, isLoading } = useRoundAttempt(roundId);
  const { data: round, isLoading: roundLoading } = useRound(roundId);
  const { teamless, isLoading: teamsLoading } = useTeamless();
  const start = useStartAttempt(roundId);
  const toast = useToast();
  const queryClient = useQueryClient();

  const part = data?.segments.find((s) => s.segment === segment) ?? null;
  const notOpen = data ? !isPartOpen(data, segment) : false;
  const waiting = Boolean(part?.durationSeconds) && !part?.attempt && !notOpen;

  // Another part's clock is running. Only one part of a round is timed at a
  // time, because nobody can work on two at once and a second clock would be
  // spending time they are not using.
  const blockedBy =
    data?.runningSegment && data.runningSegment !== segment ? data.runningSegment : null;

  // Warm this part's content while the participant is still reading the panel,
  // so pressing Start lands on a rendered question instead of on a skeleton.
  // The clock begins the instant the button is pressed, and the few hundred
  // milliseconds of fetching afterwards came straight out of their time — on a
  // database this far away that is not a rounding error.
  //
  // Safe to do before starting: challenge content is authorized on enrolment
  // and round state, never on having an attempt open.
  useEffect(() => {
    if (!waiting) return;
    let cancelled = false;

    void (async () => {
      const ids = await queryClient
        .fetchQuery({
          // This part's challenges, not the whole round's: the first challenge
          // of the round may belong to a part they are not starting.
          queryKey: ['round-question-ids', roundId, segment],
          queryFn: () =>
            api<{ challengeIds: string[] }>(
              `/rounds/${roundId}/challenge-ids?type=${segment}`,
            ),
        })
        .catch(() => null);

      const first = ids?.challengeIds[0];
      if (cancelled || !first) return;

      await queryClient
        .prefetchQuery({
          queryKey: ['challenge', first, roundId],
          queryFn: () => api<Challenge>(`/challenges/${first}/in-round/${roundId}`),
        })
        .catch(() => {
          // Nothing to tell anyone: this is an optimisation, and the round
          // fetches what it needs on its own if this never lands.
        });
    })();

    return () => {
      cancelled = true;
    };
  }, [waiting, roundId, segment, queryClient]);

  if (isLoading || roundLoading || teamsLoading) {
    return <Skeleton className="h-48 w-full rounded-xl" />;
  }

  // Ahead of every shortcut below, including the untimed one: an untimed part
  // has nothing to start but must still wait to be opened. The server refuses
  // the same thing, so this is only what the participant is told.
  if (notOpen) {
    return (
      <div className="flex min-h-[62vh] items-center justify-center py-8">
        <section className="w-full max-w-md rounded-2xl border border-line bg-surface-1 p-6 text-center sm:p-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-brand-bright">
            {SEGMENT_LABEL[segment]}
          </p>
          <p className="mt-4 text-[15px] font-semibold">Waiting for the organizer to open this part</p>
          <p className="mt-2 text-[13.5px] leading-relaxed text-ink-dim">
            This page updates by itself. You do not need to refresh.
          </p>
          <Link href={`/rounds/${roundId}`} className="mt-6 block">
            <Button variant="secondary" className="w-full">
              Back to the round
            </Button>
          </Link>
        </section>
      </div>
    );
  }

  // Mid-part with a clock already running: never interrupt that. Also covers a
  // part whose clock has run out, so somebody can still read what they did.
  if (part?.attempt) return <>{children}</>;

  // Untimed, or a kind this round does not hold at all. Nothing to stand in the
  // way of.
  if (!part?.durationSeconds) return <>{children}</>;

  const penaltyTerms = round?.integrityPenaltyPercent
    ? startTerms(round.integrityFreeWarnings ?? 1, round.integrityPenaltyPercent)
    : [];

  if (blockedBy) {
    return (
      <div className="flex min-h-[62vh] items-center justify-center py-8">
        <section className="w-full max-w-md rounded-2xl border border-line bg-surface-1 p-6 text-center sm:p-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-warn">
            One part at a time
          </p>
          <p className="mt-4 text-[14px] leading-relaxed text-ink-dim">
            Your {SEGMENT_LABEL[blockedBy].toLowerCase()} clock is still running. Finish that
            part first.
          </p>
          <Link href={`/rounds/${roundId}`} className="mt-6 block">
            <Button variant="secondary" className="w-full">
              Back to the round
            </Button>
          </Link>
        </section>
      </div>
    );
  }

  const full = part.durationSeconds;
  const available = part.wouldExpireAt
    ? Math.max(0, Math.round((new Date(part.wouldExpireAt).getTime() - Date.now()) / 1000))
    : full;
  const shortened = available < full - 60;

  return (
    <div className="flex min-h-[62vh] items-center justify-center py-8">
      <section className="w-full max-w-md rounded-2xl border border-line bg-surface-1 p-6 sm:p-8">
        {/* Names the part, not the round. A round can hold three of these, each
            with its own allowance, so "Timed round" would be telling somebody
            about the wrong clock. */}
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-brand-bright">
          {SEGMENT_LABEL[segment]} · timed
        </p>

        {/* The number is the point of this panel, so it is the largest thing on
            it. Everything else is the terms attached to it. */}
        <p className="mt-5 font-mono text-[clamp(2.75rem,12vw,3.5rem)] font-semibold leading-none tabular-nums">
          {Math.round(available / 60)}
          <span className="ml-2 align-baseline font-sans text-[15px] font-normal text-ink-dim">
            {Math.round(available / 60) === 1 ? 'minute' : 'minutes'}
          </span>
        </p>

        {shortened && (
          // Said before they commit, never after. Discovering a shortened clock
          // once it is already running would feel like the platform took time
          // away from them.
          <p className="mt-2.5 text-[13px] leading-relaxed text-warn">
            Less than the usual {minutes(full)}, because the round closes before your full time
            would be up.
          </p>
        )}

        {/* Terms, as a list of facts. Prose here read as reassurance; what a
            competitor actually needs is the things that are true once they press
            the button. */}
        <ul className="mt-6 space-y-2.5 border-t border-line pt-6">
          {[
            'Keeps running whether or not this page is open.',
            'At zero, whatever you have is submitted.',
            'Other parts have their own clocks.',
            ...penaltyTerms,
          ].map((term) => {
            // The penalty is the term that costs points, so it is set apart.
            const costs = term === penaltyTerms[0];
            return (
              <li
                key={term}
                className={
                  costs
                    ? 'flex gap-3 rounded-md border border-warn/40 bg-warn/10 px-3 py-2 text-[14px] font-semibold leading-relaxed text-warn'
                    : 'flex gap-3 text-[13.5px] leading-relaxed text-ink-dim'
                }
              >
                <span
                  aria-hidden
                  className={`mt-[0.55em] size-1 shrink-0 rounded-full ${costs ? 'bg-warn' : 'bg-brand'}`}
                />
                {term}
              </li>
            );
          })}
        </ul>

        {teamless && round && (
          <div className="mt-6">
            <SoloTeamNotice competitionId={round.competitionId} />
          </div>
        )}

        <div className="mt-7">
          <Button
            className="w-full"
            icon={<Play />}
            loading={start.isPending}
            disabled={available <= 0}
            onClick={() =>
              start.mutate(segment, {
                onError: (error) => {
                  const { title, detail } = describeError(error, 'Could not start this part');
                  toast.error(title, detail);
                },
              })
            }
          >
            {/* The label carries the choice, so proceeding alone is a decision
                rather than something that merely happened. */}
            {teamless
              ? `Start the ${SEGMENT_LABEL[segment].toLowerCase()} on my own`
              : `Start the ${SEGMENT_LABEL[segment].toLowerCase()}`}
          </Button>
        </div>
      </section>
    </div>
  );
}
