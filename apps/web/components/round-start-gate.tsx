'use client';

import { useEffect, type ReactNode } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Clock, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useRoundAttempt, useStartAttempt } from '@/lib/hooks';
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
  const start = useStartAttempt(roundId);
  const toast = useToast();
  const queryClient = useQueryClient();

  const waiting = Boolean(data?.durationSeconds) && !data?.attempt;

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

  if (isLoading) return <Skeleton className="h-48 w-full rounded-xl" />;

  // Untimed, or already running: the round itself.
  if (!data?.durationSeconds || data.attempt) return <>{children}</>;

  // Capped by the round's own close time, so somebody arriving late is told
  // what they will actually get rather than the headline allowance.
  const full = data.durationSeconds;
  const available = data.wouldExpireAt
    ? Math.max(0, Math.round((new Date(data.wouldExpireAt).getTime() - Date.now()) / 1000))
    : full;
  const shortened = available < full - 60;

  return (
    <section className="mx-auto max-w-xl overflow-hidden rounded-xl border border-line bg-surface-1">
      <div className="p-6 text-center sm:p-8">
        <span className="mx-auto grid size-12 place-items-center rounded-full border border-brand/30 bg-brand/10">
          <Clock aria-hidden size={22} strokeWidth={1.5} className="text-brand" />
        </span>

        <h2 className="mt-4 text-xl">This round is timed</h2>

        <p className="mx-auto mt-2 max-w-sm text-[14px] leading-relaxed text-ink-dim">
          Your clock starts when you press the button below, not before. It keeps running
          whether or not this page is open.
        </p>

        <p className="mt-5 font-mono text-3xl tabular-nums text-ink">{minutes(available)}</p>

        {shortened && (
          // Said before they commit, never after. Discovering a shortened clock
          // once it is already running would feel like the platform took time
          // away from them.
          <p className="mx-auto mt-2 max-w-sm text-[13px] leading-relaxed text-warn">
            Less than the usual {minutes(full)}, because the round closes before your full time
            would be up.
          </p>
        )}

        <div className="mt-6">
          <Button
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
            Start the round
          </Button>
        </div>

        <p className="mx-auto mt-4 max-w-sm border-t border-line pt-4 text-[12px] leading-relaxed text-ink-faint">
          When the time is up, whatever you have written is submitted for you and the round
          closes. Keep this tab open so that can happen.
        </p>
      </div>
    </section>
  );
}
