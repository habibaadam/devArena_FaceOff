'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { SoloTeamNotice } from '@/components/solo-team-notice';
import { useCurrentUser, useMyTeams, useRound, useRoundAttempt, useStartAttempt } from '@/lib/hooks';
import { api, describeError } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import type { Challenge } from '@/lib/types';

function minutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  return `${m} ${m === 1 ? 'minute' : 'minutes'}`;
}

/// Stands between a participant and a timed round until they say they are ready.
///
/// The clock is personal and starts on this button, so it must be pressed
/// deliberately. Starting on page load instead would mean a misclick, a
/// mistyped URL or a curious look at the problem costs real time that cannot be
/// given back — and nobody would know their clock had started.
///
/// Untimed rounds pass straight through: there is nothing to start.
export function RoundStartGate({ roundId, children }: { roundId: string; children: ReactNode }) {
  const { data, isLoading } = useRoundAttempt(roundId);
  const { data: round, isLoading: roundLoading } = useRound(roundId);
  const { data: myTeams, isLoading: teamsLoading } = useMyTeams();
  const { data: me } = useCurrentUser();
  const start = useStartAttempt(roundId);
  const toast = useToast();
  const queryClient = useQueryClient();

  const waiting = Boolean(data?.durationSeconds) && !data?.attempt;

  // An untimed round has no clock to start, so its gate exists only to say the
  // one thing, and asking again on every visit would be nagging rather than
  // informing. Remembered for the sitting, per user and per competition.
  const ackKey =
    me?.id && round ? `faceoff:solo-ack:${me.id}:${round.competitionId}` : null;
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

  // Warm the round's content while the participant is still reading this
  // panel, so pressing Start lands on a rendered question instead of on a
  // skeleton. The clock begins the instant the button is pressed, and the few
  // hundred milliseconds of fetching afterwards came straight out of their
  // time — on a database this far away that is not a rounding error.
  //
  // Safe to do before starting: challenge content is authorized on enrolment
  // and round state, never on having an attempt open.
  useEffect(() => {
    if (!waiting) return;
    let cancelled = false;

    void (async () => {
      const ids = await queryClient
        .fetchQuery({
          queryKey: ['round-question-ids', roundId],
          queryFn: () => api<{ challengeIds: string[] }>(`/rounds/${roundId}/challenge-ids`),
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
  }, [waiting, roundId, queryClient]);

  // A team carries across competitions, so having one is the whole question —
  // this used to ask for a team in THIS competition and showed the solo notice
  // to somebody who already had one. Left undecided until the list has arrived
  // rather than assumed false, which would flash the notice at a team member.
  const teamless = round && myTeams ? myTeams.length === 0 : false;

  // Waits for the team list as well as the attempt. Deciding without it would
  // render the round, then replace it with this gate a moment later when the
  // teams arrived — yanking away a page somebody had already started reading.
  //
  // `isLoading` rather than `isPending`: a disabled query (the team list waits
  // on the current user) is pending forever, and that would deadlock here.
  if (isLoading || roundLoading || teamsLoading) {
    return <Skeleton className="h-48 w-full rounded-xl" />;
  }

  // Mid-round with a clock already running: never interrupt that.
  if (data?.attempt) return <>{children}</>;

  // Untimed. There is no clock to start, so the only reason to stand in the way
  // is the one thing they would otherwise find out too late.
  if (!data?.durationSeconds) {
    if (!teamless || acknowledged || !round) return <>{children}</>;

    return (
      <div className="flex min-h-[62vh] items-center justify-center py-8">
        <section className="w-full max-w-md rounded-2xl border border-line bg-surface-1 p-6 sm:p-8">
          <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-brand-bright">
            Before you start
          </p>

          <p className="mt-4 text-[14px] leading-relaxed text-ink-dim">
            This round is not timed, so there is no clock to worry about. There is one thing worth
            knowing first.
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

  // Capped by the round's own close time, so somebody arriving late is told
  // what they will actually get rather than the headline allowance.
  const full = data.durationSeconds;
  const available = data.wouldExpireAt
    ? Math.max(0, Math.round((new Date(data.wouldExpireAt).getTime() - Date.now()) / 1000))
    : full;
  const shortened = available < full - 60;

  return (
    <div className="flex min-h-[62vh] items-center justify-center py-8">
      <section className="w-full max-w-md rounded-2xl border border-line bg-surface-1 p-6 sm:p-8">
        <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-brand-bright">
          Timed round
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
            competitor actually needs is the three things that are true once
            they press the button. */}
        <ul className="mt-6 space-y-2.5 border-t border-line pt-6">
          {[
            'Your clock starts when you press Start.',
            'It keeps running whether or not this page is open.',
            'At zero, whatever you have is submitted and the round closes.',
          ].map((term) => (
            <li key={term} className="flex gap-3 text-[13.5px] leading-relaxed text-ink-dim">
              <span aria-hidden className="mt-[0.55em] size-1 shrink-0 rounded-full bg-brand" />
              {term}
            </li>
          ))}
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
              start.mutate(undefined, {
                onError: (error) => {
                  const { title, detail } = describeError(error, 'Could not start the round');
                  toast.error(title, detail);
                },
              })
            }
          >
            {/* The label carries the choice, so proceeding alone is a decision
                rather than something that merely happened. */}
            {teamless ? 'Start on my own' : 'Start the round'}
          </Button>
        </div>
      </section>
    </div>
  );
}
