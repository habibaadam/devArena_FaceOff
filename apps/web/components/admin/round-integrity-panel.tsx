'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { api, describeError } from '@/lib/api';
import { useToast } from '@/components/ui/toast';

interface IntegritySummary {
  enabled: boolean;
  penaltyPercent: number | null;
  freeWarnings: number;
  participants: {
    userId: string;
    name: string;
    counted: number;
    waived: number;
    strikes: number;
    penaltyPercent: number;
    events: { id: string; type: string; occurredAt: string; awayMs: number | null; waived: boolean }[];
  }[];
}

const seconds = (ms: number | null) => (ms === null ? 'unknown' : `${Math.round(ms / 1000)}s`);

/// Who left the round, how often, and what it cost them. An organizer can
/// waive a single event, for a notification or an assistive tool that took
/// focus, until the round is finalized; the standings recompute.
export function RoundIntegrityPanel({ roundId }: { roundId: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();
  const key = ['round-integrity', roundId];

  const { data, isLoading, error } = useQuery({
    queryKey: key,
    queryFn: () => api<IntegritySummary>(`/rounds/${roundId}/integrity`),
    retry: false,
  });

  const waive = useMutation({
    mutationFn: (eventId: string) =>
      api(`/integrity-events/${eventId}/waive`, { method: 'PATCH' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: key });
      queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
      toast.success('Waived', 'That event no longer counts.');
    },
    onError: (e) => {
      const { title, detail } = describeError(e, 'Could not waive that event');
      toast.error(title, detail);
    },
  });

  if (isLoading) return <Skeleton className="mt-4 h-24 w-full rounded-xl" />;
  if (error || !data) {
    return <p className="mt-4 text-[13px] text-danger">Could not load who left the round.</p>;
  }
  if (!data.enabled) {
    return (
      <p className="mt-4 text-[13px] text-ink-dim">Leaving the page is not checked in this round.</p>
    );
  }
  if (data.participants.length === 0) {
    return <p className="mt-4 text-[13px] text-ink-dim">Nobody has left the round so far.</p>;
  }

  return (
    <div className="mt-4 space-y-3">
      <p className="text-[13px] text-ink-dim">
        {data.penaltyPercent}% of the round per time after {data.freeWarnings} free, up to 10%.
      </p>
      {data.participants.map((p) => (
        <details key={p.userId} className="rounded-xl border border-line bg-surface-1 p-3">
          <summary className="flex cursor-pointer flex-wrap items-baseline justify-between gap-2 text-[14px]">
            <span className="font-medium">{p.name}</span>
            <span className="font-mono text-[12px] text-ink-dim">
              {p.counted} counted
              {p.waived > 0 ? `, ${p.waived} waived` : ''}, {p.strikes} strike{p.strikes === 1 ? '' : 's'}
              {p.penaltyPercent > 0 ? `, -${p.penaltyPercent}%` : ''}
            </span>
          </summary>
          <ul className="mt-3 space-y-1.5">
            {p.events.map((e) => (
              <li key={e.id} className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                <span className={e.waived ? 'text-ink-faint line-through' : ''}>
                  {new Date(e.occurredAt).toLocaleTimeString()} ·{' '}
                  {e.type === 'TAB_HIDDEN' ? 'Tab hidden' : 'Window lost focus'} for {seconds(e.awayMs)}
                </span>
                {e.waived ? (
                  <span className="text-[12px] text-ink-faint">Waived</span>
                ) : (
                  <Button
                    size="sm"
                    variant="secondary"
                    loading={waive.isPending && waive.variables === e.id}
                    onClick={() => waive.mutate(e.id)}
                  >
                    Waive
                  </Button>
                )}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
