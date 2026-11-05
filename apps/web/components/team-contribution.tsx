'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Skeleton } from '@/components/ui/skeleton';
import { formatScore } from '@/lib/score-format';
import type { TeamContribution as Contribution } from '@/lib/types';

/// Who carried what, for members of the team.
///
/// The team score is its best result on each challenge, so a member's
/// contribution is the challenges where theirs was the best — not merely what
/// they attempted. Both are shown: duplicated effort is still effort, and
/// reading as a flat zero would be unfair to somebody who worked.
///
/// This is what individual excellence counts for instead of being scored.
/// Putting it in the score means averaging or maxing over members, and under
/// division of labour every member's own total is necessarily low — so the
/// formula would tax the coordination the team is being asked for.
export function TeamContribution({ teamId }: { teamId: string }) {
  const { data, isLoading } = useQuery({
    queryKey: ['team-contribution', teamId],
    queryFn: () => api<Contribution>(`/teams/${teamId}/contribution`),
    retry: false,
  });

  if (isLoading) return <Skeleton className="mb-5 h-32 w-full rounded-xl" />;
  if (!data?.competition || data.members.length === 0) return null;

  // Includes work carried by somebody who has since left. Their points are in
  // the team's score and in none of the member rows, so a total built from the
  // rows alone was lower than the board and the closing line was wrong.
  const unattributedScore = data.unattributedScore ?? 0;
  const total = data.members.reduce((sum, m) => sum + m.contributed, 0) + unattributedScore;
  const carriedTotal = data.members.reduce((n, m) => n + m.carried, 0) + (data.unattributed ?? 0);
  const top = Math.max(...data.members.map((m) => m.contributed), 0);

  return (
    <section className="panel hairline mb-5 p-4 sm:p-5">
      <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-faint">
          Who carried what
        </h2>
        <span className="text-[13px] text-ink-faint">{data.competition.name}</span>
      </div>

      <ul className="space-y-2.5">
        {data.members.map((member) => (
          <li key={member.userId} className="flex items-center gap-3">
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14px] text-ink">
                {member.displayName ?? 'A teammate'}
              </span>
              {/* A bar rather than a second number: the comparison between
                  members is the point, and a row of percentages makes the
                  reader do the comparing. */}
              <span
                aria-hidden
                className="mt-1 block h-1 rounded-full bg-surface-2"
              >
                <span
                  className="block h-1 rounded-full bg-brand"
                  style={{ width: top > 0 ? `${(member.contributed / top) * 100}%` : '0%' }}
                />
              </span>
            </span>

            <span className="shrink-0 text-right">
              <span className="block text-[13px] tabular-nums text-ink-dim">
                {member.carried} of {carriedTotal}
              </span>
              {/* Attempted but not best: worked on it, somebody else scored
                  higher. Only shown when the two differ, or it is noise. */}
              {member.attempted > member.carried && (
                <span className="mt-0.5 block text-[12px] text-ink-faint">
                  {member.attempted - member.carried} also attempted
                </span>
              )}
            </span>
          </li>
        ))}
      </ul>

      {data.unattributed > 0 && (
        <p className="mt-3 text-[13px] text-ink-faint">
          {data.unattributed}{' '}
          {data.unattributed === 1 ? 'challenge was' : 'challenges were'} carried by somebody no
          longer on the team. Their score still counts.
        </p>
      )}

      <p className="mt-3 text-[13px] text-ink-faint">
        The team scores its best result on each challenge, so these add up to{' '}
        {formatScore(total)} rather than overlapping.
        {unattributedScore > 0 &&
          ` ${formatScore(unattributedScore)} of that was carried by somebody no longer on the team.`}
      </p>
    </section>
  );
}
