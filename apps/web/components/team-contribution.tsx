'use client';

import { useQuery } from '@tanstack/react-query';
import { api } from '@/lib/api';
import { Skeleton } from '@/components/ui/skeleton';
import { MemberDisc, TeamList, TeamSection } from '@/components/team-section';
import { formatGain, formatScore } from '@/lib/score-format';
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
export function TeamContribution({ teamId }: Readonly<{ teamId: string }>) {
  const { data, isLoading } = useQuery({
    queryKey: ['team-contribution', teamId],
    queryFn: () => api<Contribution>(`/teams/${teamId}/contribution`),
    retry: false,
  });

  if (isLoading) return <Skeleton className="h-32 w-full rounded-3xl" />;
  if (!data?.competition || data.members.length === 0) return null;

  // Includes work carried by somebody who has since left. Their points are in
  // the team's score and in none of the member rows, so a total built from the
  // rows alone was lower than the board and the closing line was wrong.
  const unattributedScore = data.unattributedScore ?? 0;
  const total = data.members.reduce((sum, m) => sum + m.contributed, 0) + unattributedScore;
  const carriedTotal = data.members.reduce((n, m) => n + m.carried, 0) + (data.unattributed ?? 0);
  const top = Math.max(...data.members.map((m) => m.contributed), 0);

  return (
    <TeamSection
      id="team-contribution"
      title="Contribution"
      live
      subtitle={`Who carried what in ${data.competition.name}.`}
    >
      <TeamList>
        {data.members.map((member) => {
          const name = member.displayName ?? 'A teammate';
          return (
            <li
              key={member.userId}
              className="grid grid-cols-[36px_minmax(0,1fr)_auto] items-center gap-x-4 py-3.5"
            >
              <MemberDisc name={name} />

              <span className="min-w-0">
                <span className="block truncate text-[15px] font-semibold tracking-[-0.01em]">
                  {name}
                </span>
                {/* A bar rather than a second number: the comparison between
                    members is the point, and a row of percentages makes the
                    reader do the comparing. It scales rather than resizes, so
                    it animates on the compositor. */}
                <span aria-hidden className="mt-2 block h-1 overflow-hidden rounded-full bg-line">
                  <span
                    className="block h-full origin-left rounded-full bg-brand-bright transition-transform duration-1000 ease-out-expo motion-reduce:transition-none"
                    style={{ transform: `scaleX(${top > 0 ? member.contributed / top : 0})` }}
                  />
                </span>
              </span>

              <span className="text-right">
                <span className="block font-mono text-[13px] tabular-nums text-ink-dim">
                  <b className="mr-1 text-[20px] font-medium tracking-[-0.04em] text-ink">
                    {member.carried}
                  </b>
                  of {carriedTotal}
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
          );
        })}
      </TeamList>

      {data.unattributed > 0 && (
        <p className="mt-4 max-w-[62ch] text-[13px] text-ink-faint">
          {data.unattributed}{' '}
          {data.unattributed === 1 ? 'challenge was' : 'challenges were'} carried by somebody no
          longer on the team. Their score still counts.
        </p>
      )}

      <p className="mt-3 max-w-[62ch] text-[13px] text-ink-faint">
        The team scores its best result on each challenge, so these add up to{' '}
        {formatScore(total)} rather than overlapping.
        {unattributedScore > 0 &&
          ` ${formatScore(unattributedScore)} of that was carried by somebody no longer on the team.`}
      </p>

      {/* Corrections are in the team's standing and in no member's row, so
          without this line the rows and the board would not reconcile. */}
      {(data.organizerAdjustment ?? 0) !== 0 && (
        <p className="mt-3 max-w-[62ch] text-[13px] text-ink-faint">
          The organizers also adjusted your score by{' '}
          {formatGain((data.organizerAdjustment ?? 0) / 100)} points. See the standings for the
          total.
        </p>
      )}
    </TeamSection>
  );
}
