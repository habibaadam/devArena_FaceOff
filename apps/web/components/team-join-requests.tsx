'use client';

import { Check, X } from 'lucide-react';
import { Avatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TeamList, TeamSection } from '@/components/team-section';
import { useToast } from '@/components/ui/toast';
import { useAnswerJoinRequest, useTeamJoinRequests } from '@/lib/hooks';
import { ApiError } from '@/lib/api';
import { relativeTime } from '@/lib/notifications';

/// Pending requests, with approve and decline. Captain only — the endpoint
/// refuses anyone else regardless.
export function TeamJoinRequests({
  teamId,
  competitionId,
  isCaptain,
}: Readonly<{
  teamId: string;
  /// The competition whose team lists to refresh after an answer. Optional,
  /// because a team now exists independently of any competition and may be in
  /// none — approving a request then has no competition view to invalidate.
  competitionId?: string;
  isCaptain: boolean;
}>) {
  const { data: requests, isLoading } = useTeamJoinRequests(teamId, isCaptain);
  const answer = useAnswerJoinRequest(competitionId, teamId);
  const toast = useToast();

  if (!isCaptain) return null;
  if (isLoading) return <Skeleton className="h-24 w-full rounded-3xl" />;
  if (!requests || requests.length === 0) return null;

  // Success toast lives in the hook; see the note there.
  const respond = (id: string, approve: boolean, name: string) => {
    answer.mutate(
      { id, approve, name },
      {
        onError: (err) =>
          toast.error(
            approve ? 'Could not approve that request' : 'Could not decline that request',
            err instanceof ApiError ? err.displayMessage : 'Please try again.',
          ),
      },
    );
  };

  return (
    <TeamSection
      id="team-requests"
      title={requests.length === 1 ? '1 person wants to join' : `${requests.length} people want to join`}
      subtitle="Answer these before sharing the invite code."
    >
      <TeamList>
        {requests.map((request) => {
          const name = request.user.profile?.displayName ?? 'A participant';
          const pending = answer.isPending && answer.variables?.id === request.id;

          return (
            <li key={request.id} className="flex flex-wrap items-center gap-3 py-3.5">
              <Avatar name={name} src={request.user.profile?.avatarUrl} size={36} tone="muted" />

              <div className="min-w-0 flex-1">
                <p className="flex items-baseline gap-2">
                  <span className="truncate text-[15px] font-semibold tracking-[-0.01em]">
                    {name}
                  </span>
                  <time
                    dateTime={request.createdAt}
                    className="shrink-0 font-mono text-[11px] tabular-nums text-ink-faint"
                  >
                    {relativeTime(request.createdAt)}
                  </time>
                </p>
                {request.message && (
                  <p className="mt-0.5 line-clamp-2 text-[13px] leading-relaxed text-ink-faint">
                    {request.message}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 gap-2">
                <Button
                  size="sm"
                  className="rounded-full!"
                  loading={pending}
                  icon={<Check />}
                  onClick={() => respond(request.id, true, name)}
                >
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  className="rounded-full!"
                  disabled={pending}
                  icon={<X />}
                  onClick={() => respond(request.id, false, name)}
                >
                  Decline
                </Button>
              </div>
            </li>
          );
        })}
      </TeamList>
    </TeamSection>
  );
}
