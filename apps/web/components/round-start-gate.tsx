'use client';

import type { ReactNode } from 'react';
import { Clock, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useRoundAttempt, useStartAttempt } from '@/lib/hooks';
import { describeError } from '@/lib/api';
import { useToast } from '@/components/ui/toast';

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
