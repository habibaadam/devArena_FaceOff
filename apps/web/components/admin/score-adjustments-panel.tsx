'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/input';
import { SelectField } from '@/components/ui/select';
import { TextAreaField } from '@/components/ui/textarea';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { Skeleton } from '@/components/ui/skeleton';
import { api, describeError } from '@/lib/api';
import { useToast } from '@/components/ui/toast';
import { formatScore } from '@/lib/score-format';
import { ordinal, parsePoints, previewAdjustment, ADJUSTMENT_LIMIT } from '@/lib/adjustment-preview';
import type { TeamLeaderboard } from '@/lib/types';

interface Adjustment {
  id: string;
  points: string | number;
  reason: string;
  createdAt: string;
  team: { id: string; name: string };
}

const signed = (n: number) => `${n > 0 ? '+' : ''}${n}`;

/// Lets an organizer correct a team's standing without touching the database:
/// a deduction for a broken rule, or a credit for a fault that was ours.
///
/// Every correction needs a reason, is recorded with who made it, and can be
/// undone, which removes it and puts the standing back exactly as it was. The
/// preview shows what the board will read before anything is saved.
export function ScoreAdjustmentsPanel({ competitionId }: { competitionId: string }) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [teamId, setTeamId] = useState('');
  const [pointsText, setPointsText] = useState('');
  const [reason, setReason] = useState('');
  const [undoing, setUndoing] = useState<Adjustment | null>(null);

  const board = useQuery({
    queryKey: ['admin-team-board', competitionId],
    queryFn: () => api<TeamLeaderboard>(`/leaderboard/${competitionId}/teams`),
    retry: false,
  });
  const history = useQuery({
    queryKey: ['score-adjustments', competitionId],
    queryFn: () => api<Adjustment[]>(`/competitions/${competitionId}/score-adjustments`),
    retry: false,
  });

  const points = parsePoints(pointsText);
  const preview =
    board.data && teamId && points !== null
      ? previewAdjustment(board.data.rows, teamId, points)
      : null;
  const reasonOk = reason.trim().length >= 3;
  const canSave = Boolean(teamId) && points !== null && reasonOk;

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['score-adjustments', competitionId] });
    queryClient.invalidateQueries({ queryKey: ['admin-team-board', competitionId] });
    // The public board, the stage and the team page all read these.
    queryClient.invalidateQueries({ queryKey: ['leaderboard'] });
    queryClient.invalidateQueries({ queryKey: ['team-contribution'] });
  };

  const create = useMutation({
    mutationFn: () =>
      api(`/competitions/${competitionId}/score-adjustments`, {
        method: 'POST',
        body: { teamId, points, reason: reason.trim() },
      }),
    onSuccess: () => {
      toast.success('Adjustment saved', 'The standings have been updated.');
      setPointsText('');
      setReason('');
      refresh();
    },
    onError: (error) => {
      const { title, detail } = describeError(error, 'Could not save the adjustment');
      toast.error(title, detail);
    },
  });

  const undo = useMutation({
    mutationFn: (id: string) => api(`/score-adjustments/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Adjustment undone', 'The standing is back to what it was.');
      setUndoing(null);
      refresh();
    },
    onError: (error) => {
      const { title, detail } = describeError(error, 'Could not undo that adjustment');
      toast.error(title, detail);
      setUndoing(null);
    },
  });

  if (board.isLoading || history.isLoading) {
    return <Skeleton className="h-48 w-full rounded-xl" />;
  }
  if (board.error || !board.data) {
    // The team standings are only served for a published competition, but any
    // failure lands here, so say what happened rather than guess why.
    return (
      <p role="alert" className="text-[13px] text-danger">
        Could not load the team standings. Check that the competition is published and that
        you are online, then reload the page.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <p className="max-w-[62ch] text-[13.5px] leading-relaxed text-ink-dim">
        Points are percentage points of the final score, as the board shows it: -0.5 takes a team
        from 57.4% to 56.9%. Up to {ADJUSTMENT_LIMIT} either way. Teams only.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <SelectField
          label="Team"
          value={teamId}
          onChange={(e) => setTeamId(e.target.value)}
          options={[
            { value: '', label: 'Choose a team' },
            ...board.data.rows.map((r) => ({
              value: r.teamId,
              label: `${r.rank}. ${r.name} (${formatScore(r.finalScore)})`,
            })),
          ]}
        />
        <Field
          label="Points"
          placeholder="-0.5"
          hint="Negative deducts, positive credits."
          value={pointsText}
          onChange={(e) => setPointsText(e.target.value)}
          error={
            pointsText && points === null
              ? `A number other than 0, between -${ADJUSTMENT_LIMIT} and ${ADJUSTMENT_LIMIT}, up to 3 decimals`
              : undefined
          }
        />
      </div>

      <TextAreaField
        label="Reason"
        rows={2}
        maxLength={500}
        placeholder="What happened, in a sentence. This is kept with the adjustment."
        value={reason}
        onChange={(e) => setReason(e.target.value)}
      />

      {/* Always in the page so a screen reader is already watching it when the
          preview appears; the box itself only shows once there is something to say. */}
      <div aria-live="polite">
        {preview && (
          <p className="rounded-lg border border-line bg-surface-1 px-4 py-3 text-[14px]">
            <span className="font-mono tabular-nums">
              {formatScore(preview.before)} → {formatScore(preview.after)}
            </span>
            <span className="ml-3 text-ink-dim">
              {preview.rankBefore === preview.rankAfter
                ? `stays ${ordinal(preview.rankAfter)}`
                : `rank ${preview.rankBefore} → ${preview.rankAfter}`}
            </span>
          </p>
        )}
      </div>

      <Button loading={create.isPending} disabled={!canSave} onClick={() => create.mutate()}>
        Save adjustment
      </Button>

      <div className="border-t border-line pt-5">
        <h3 className="text-[14px] font-semibold">Recorded adjustments</h3>
        {history.error ? (
          <p role="alert" className="mt-2 text-[13px] text-danger">
            Could not load the recorded adjustments.
          </p>
        ) : !history.data || history.data.length === 0 ? (
          <p className="mt-2 text-[13px] text-ink-dim">None yet.</p>
        ) : (
          <ul className="mt-3 divide-y divide-line/60">
            {history.data.map((a) => (
              <li key={a.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
                <div className="min-w-0">
                  <p className="text-[14px]">
                    <span className="font-medium">{a.team.name}</span>
                    <span
                      className={`ml-2 font-mono tabular-nums ${Number(a.points) < 0 ? 'text-danger' : 'text-success'}`}
                    >
                      {signed(Number(a.points))}
                    </span>
                  </p>
                  <p className="mt-0.5 max-w-[60ch] text-[13px] text-ink-dim">{a.reason}</p>
                  <p className="mt-0.5 text-[12px] text-ink-faint">
                    {new Date(a.createdAt).toLocaleString()}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  aria-label={`Undo the adjustment for ${a.team.name}`}
                  onClick={() => setUndoing(a)}
                >
                  Undo
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <ConfirmDialog
        open={undoing !== null}
        title="Undo this adjustment?"
        description={
          undoing
            ? `This removes the ${signed(Number(undoing.points))} point adjustment for ${undoing.team.name}. If their score was already at the floor of zero, it may not move by the full amount. The record stays in the audit log.`
            : ''
        }
        confirmLabel="Undo adjustment"
        loading={undo.isPending}
        onConfirm={() => undoing && undo.mutate(undoing.id)}
        onCancel={() => setUndoing(null)}
      />
    </div>
  );
}
