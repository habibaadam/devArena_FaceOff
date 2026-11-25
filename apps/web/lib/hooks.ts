'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { api } from './api';
import { useToast } from '@/components/ui/toast';
import type { UserStats, Matchup } from './types';
import type {
  Challenge,
  ChallengeType,
  Competition,
  CompetitionListItem,
  CurrentUser,
  Leaderboard,
  CodeSubmissionSummary,
  AttemptPreview,
  McqProgress,
  RoundAttempt,
  MyTeam,
  NotificationPage,
  Profile,
  TeamJoinRequest,
  RoundSummary,
  SubmissionDetail,
} from './types';

export function useCurrentUser() {
  return useQuery({
    queryKey: ['me'],
    queryFn: () => api<{ user: CurrentUser }>('/auth/me').then((r) => r.user),
    // Deliberately no `retry: false`. The provider's policy already refuses to
    // retry a 4xx while retrying 5xx and network faults twice — and a dropped
    // connection or a restarting API must not read as "signed out".
    staleTime: 60_000,
  });
}

export function useProfile() {
  return useQuery({
    queryKey: ['profile'],
    queryFn: () => api<Profile>('/users/me'),
    retry: false,
  });
}

export function useMyStats() {
  return useQuery({
    queryKey: ['user-stats'],
    queryFn: () => api<UserStats>('/users/me/stats'),
    retry: false,
  });
}

export function useCompetitions() {
  return useQuery({
    queryKey: ['competitions'],
    queryFn: () => api<CompetitionListItem[]>('/competitions'),
  });
}

export function useCompetition(id: string) {
  return useQuery({
    queryKey: ['competition', id],
    queryFn: () => api<Competition>(`/competitions/${id}`),
    enabled: Boolean(id),
  });
}

export function useRound(id: string) {
  return useQuery({
    queryKey: ['round', id],
    queryFn: () =>
      api<RoundSummary & { competitionId: string; enrolled: boolean; serverNow: string }>(
        `/rounds/${id}`,
      ),
    enabled: Boolean(id),
    // Polled only while there is something to notice. A round ends on a
    // schedule now rather than when an organizer presses a button, so without
    // this a participant sits on a page that went stale minutes ago and only
    // discovers it when a submission is refused.
    //
    // Stops once the round is no longer running: a COMPLETED round will not
    // change again, and a closed page polling forever is how a projector in a
    // corner quietly burns a rate limit all afternoon.
    refetchInterval: (query) => {
      const state = query.state.data?.state;
      return state === 'LIVE' || state === 'PAUSED' ? 15_000 : false;
    },
  });
}

/// This participant's clock for a round: how long they would get, or how long
/// they have left if it is already running.
///
/// Polled, because the deadline can move: an organizer resuming a paused round
/// pushes every live attempt out, and the page should notice without a refresh.
export function useRoundAttempt(roundId: string) {
  return useQuery({
    queryKey: ['round-attempt', roundId],
    queryFn: () => api<AttemptPreview>(`/rounds/${roundId}/attempt`),
    enabled: Boolean(roundId),
    // Quicker when the organizer opens parts by hand: somebody on the waiting
    // screen should see the next part open within a few seconds, not half a
    // minute.
    refetchInterval: (query) => (query.state.data?.partsOrdered ? 5_000 : 30_000),
    refetchIntervalInBackground: false,
  });
}

/// Starts the clock for one part of the round. The API is idempotent, so a
/// double click or a retry after a dropped connection returns the attempt
/// already running.
///
/// Takes the part, because a round no longer has a single clock to start. The
/// server refuses a second part while one is running.
export function useStartAttempt(roundId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (segment: ChallengeType) =>
      api<RoundAttempt>(`/rounds/${roundId}/attempt?segment=${segment}`, { method: 'POST' }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['round-attempt', roundId] });
    },
  });
}

/// Ends a part early, so the next one can be started.
///
/// Only one part is timed at a time, so somebody who finishes the questions in
/// ten of their thirty minutes would otherwise be held there until the clock
/// ran out.
export function useFinishSegment(roundId: string) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (segment: ChallengeType) =>
      api<{ finished: boolean }>(`/rounds/${roundId}/attempt/finish?segment=${segment}`, {
        method: 'POST',
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['round-attempt', roundId] });
    },
  });
}

export function useChallengeInRound(challengeId: string, roundId: string) {
  return useQuery({
    queryKey: ['challenge', challengeId, roundId],
    queryFn: () => api<Challenge>(`/challenges/${challengeId}/in-round/${roundId}`),
    enabled: Boolean(challengeId && roundId),
    retry: false,
  });
}

export function useMcqProgress(roundId: string) {
  return useQuery({
    queryKey: ['mcq-progress', roundId],
    queryFn: () => api<McqProgress>(`/submissions/mcq/rounds/${roundId}/progress`),
    enabled: Boolean(roundId),
  });
}

/// Polled rather than pushed. At pilot scale this reads as live without the
/// operational weight of a socket layer; the interval matches the 2s server-side
/// cache so a poll is nearly always a cache hit.
export function useLeaderboard(competitionId: string, intervalMs = 3000) {
  return useQuery({
    queryKey: ['leaderboard', competitionId],
    queryFn: () => api<Leaderboard>(`/leaderboard/${competitionId}`),
    enabled: Boolean(competitionId),
    refetchInterval: intervalMs,
    refetchIntervalInBackground: false,
  });
}

/// A participant's own code submissions in one round.
///
/// The coding counterpart to `useMcqProgress`: there is no answered-of-total
/// for code, so participation is derived from which challenges have at least
/// one SUBMIT against them.
export function useMyCodeSubmissions(roundId: string) {
  return useQuery({
    queryKey: ['code-submissions', roundId],
    queryFn: () => api<CodeSubmissionSummary[]>(`/submissions/code/rounds/${roundId}/mine`),
    enabled: Boolean(roundId),
  });
}

/// Polls a submission until it reaches a terminal state, then stops.
export function useSubmission(submissionId: string | null) {
  return useQuery({
    queryKey: ['submission', submissionId],
    queryFn: () => api<SubmissionDetail>(`/submissions/${submissionId}`),
    enabled: Boolean(submissionId),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      return status === 'QUEUED' || status === 'RUNNING' ? 1200 : false;
    },
  });
}

export function useLogout() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { method: 'POST' }),
    onSuccess: () => queryClient.clear(),
  });
}

/// Send the signed-in user another verification link.
///
/// The endpoint takes no body — it reads the account from the session — and is
/// throttled to 3 per hour per user, so the caller must be ready to surface a
/// 429 as something more useful than "failed".
export function useResendVerification() {
  return useMutation({
    mutationFn: () =>
      api<{ message: string }>('/auth/resend-verification', { method: 'POST' }),
  });
}

/// Re-check verification status when the tab regains focus.
///
/// Verification happens in a *different* tab: the link in the email opens one.
/// The global query policy sets `refetchOnWindowFocus: false` deliberately, so
/// without this the banner would still be sitting there when the user came
/// back, telling them to do the thing they just did. Scoped to the banner so
/// the global policy stays as it is.
export function useRecheckOnFocus(enabled: boolean): void {
  const queryClient = useQueryClient();

  useEffect(() => {
    if (!enabled) return;

    const recheck = () => {
      if (document.visibilityState === 'visible') {
        void queryClient.invalidateQueries({ queryKey: ['me'] });
      }
    };

    document.addEventListener('visibilitychange', recheck);
    window.addEventListener('focus', recheck);
    return () => {
      document.removeEventListener('visibilitychange', recheck);
      window.removeEventListener('focus', recheck);
    };
  }, [enabled, queryClient]);
}

/// Countdown to a round's end. Returns null when there is no deadline.
export function useCountdown(target: string | null): {
  remainingMs: number | null;
  label: string;
} {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!target) return;
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [target]);

  if (!target) return { remainingMs: null, label: '' };

  const remainingMs = Math.max(0, new Date(target).getTime() - now);
  const totalSeconds = Math.floor(remainingMs / 1000);
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  const pad = (n: number) => String(n).padStart(2, '0');
  const label = hours > 0
    ? `${hours}:${pad(minutes)}:${pad(seconds)}`
    : `${pad(minutes)}:${pad(seconds)}`;

  return { remainingMs, label };
}

// ── Notifications ──────────────────────────────────────────────────────────
//
// Two queries on purpose: every signed-in page renders the bell, so the timer
// polls a single indexed COUNT and the rows are fetched only when the panel
// is actually opened.

const UNREAD_POLL_MS = 25_000;

export function useUnreadNotificationCount() {
  const { data: user } = useCurrentUser();

  return useQuery({
    queryKey: ['notifications', 'unread-count'],
    queryFn: () => api<{ unreadCount: number }>('/notifications/unread-count'),
    enabled: Boolean(user),
    refetchInterval: UNREAD_POLL_MS,
    // `refetchIntervalInBackground` is left at its default of false, which is
    // what pauses this while the tab is hidden: React Query's focus manager
    // tracks `visibilitychange`, so a backgrounded tab stops polling entirely
    // and resumes when it comes forward. No visibility listener of our own.
    //
    // The global default for this is false, so it is overridden here on
    // purpose: returning to the tab should update the badge immediately rather
    // than up to 25 seconds later.
    refetchOnWindowFocus: true,
    staleTime: 0,
  });
}

/// The list, fetched only while the panel is open.
export function useNotifications(enabled: boolean) {
  return useQuery({
    queryKey: ['notifications', 'list'],
    queryFn: () => api<NotificationPage>('/notifications'),
    enabled,
    // Reopening the panel within a few seconds should not refetch; opening it
    // after a poll has moved the badge should.
    staleTime: 10_000,
  });
}

export function useMarkNotificationRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (id: string) => api<{ read: true }>(`/notifications/${id}/read`, { method: 'POST' }),
    // Optimistic, because the row is marked read as a side effect of clicking
    // through to somewhere else: by the time the request resolves the panel is
    // usually gone, and a badge that stays lit after you have read the thing
    // is the single most irritating way for this feature to be wrong.
    onMutate: async (id) => {
      await queryClient.cancelQueries({ queryKey: ['notifications'] });

      const previousList = queryClient.getQueryData<NotificationPage>(['notifications', 'list']);
      const previousCount = queryClient.getQueryData<{ unreadCount: number }>([
        'notifications',
        'unread-count',
      ]);

      // Only count down if this row was actually unread, or clicking an
      // already-read notification would drive the badge negative.
      const wasUnread = previousList?.items.find((n) => n.id === id)?.readAt === null;

      if (previousList) {
        queryClient.setQueryData<NotificationPage>(['notifications', 'list'], {
          ...previousList,
          items: previousList.items.map((n) =>
            n.id === id && !n.readAt ? { ...n, readAt: new Date().toISOString() } : n,
          ),
          unreadCount: Math.max(0, previousList.unreadCount - (wasUnread ? 1 : 0)),
        });
      }

      if (previousCount && wasUnread) {
        queryClient.setQueryData(['notifications', 'unread-count'], {
          unreadCount: Math.max(0, previousCount.unreadCount - 1),
        });
      }

      return { previousList, previousCount };
    },
    onError: (_error, _id, context) => {
      // Put back exactly what was there. Leaving the optimistic value would
      // show a badge that disagrees with the server until the next poll.
      if (context?.previousList) {
        queryClient.setQueryData(['notifications', 'list'], context.previousList);
      }
      if (context?.previousCount) {
        queryClient.setQueryData(['notifications', 'unread-count'], context.previousCount);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useMarkAllNotificationsRead() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => api<{ read: number }>('/notifications/read-all', { method: 'POST' }),
    // Optimistic for the same reason the single-row version is. This button's
    // entire purpose is to clear the badge, so a badge that survives the press
    // until a round trip completes is the one outcome it must not produce.
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['notifications'] });

      const previousList = queryClient.getQueryData<NotificationPage>(['notifications', 'list']);
      const previousCount = queryClient.getQueryData<{ unreadCount: number }>([
        'notifications',
        'unread-count',
      ]);

      const readAt = new Date().toISOString();

      if (previousList) {
        queryClient.setQueryData<NotificationPage>(['notifications', 'list'], {
          ...previousList,
          items: previousList.items.map((n) => (n.readAt ? n : { ...n, readAt })),
          unreadCount: 0,
        });
      }

      queryClient.setQueryData(['notifications', 'unread-count'], { unreadCount: 0 });

      return { previousList, previousCount };
    },
    onError: (_error, _vars, context) => {
      if (context?.previousList) {
        queryClient.setQueryData(['notifications', 'list'], context.previousList);
      }
      if (context?.previousCount) {
        queryClient.setQueryData(['notifications', 'unread-count'], context.previousCount);
      }
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

export function useSendAnnouncement() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (input: { title: string; body: string; competitionId?: string }) =>
      // `api` stringifies the body itself, so this passes the object.
      api<{ sent: number; audience: 'competition' | 'platform' }>('/admin/announcements', {
        method: 'POST',
        body: input,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });
}

// ── Team join requests ─────────────────────────────────────────────────────

export function useTeamJoinRequests(teamId: string, enabled: boolean) {
  return useQuery({
    queryKey: ['team-join-requests', teamId],
    queryFn: () => api<TeamJoinRequest[]>(`/teams/${teamId}/join-requests`),
    enabled: enabled && Boolean(teamId),
    refetchInterval: 30_000,
  });
}

/// Any of these can change the team list, the pending list and the team
/// itself. `['team', teamId]` is the members list.
function useRequestMutation<TVars>(
  mutationFn: (vars: TVars) => Promise<unknown>,
  competitionId?: string,
  teamId?: string,
) {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['team-join-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['teams', competitionId] });
      void queryClient.invalidateQueries({ queryKey: ['my-team'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      if (teamId) void queryClient.invalidateQueries({ queryKey: ['team', teamId] });
    },
  });
}

export function useAskToJoin(competitionId: string) {
  return useRequestMutation<{ teamId: string; message?: string }>(
    ({ teamId, message }) =>
      api(`/teams/${teamId}/join-requests`, { method: 'POST', body: { message } }),
    competitionId,
  );
}

export function useWithdrawJoinRequest(competitionId: string) {
  return useRequestMutation<string>(
    (teamId) => api(`/teams/${teamId}/join-requests/mine`, { method: 'DELETE' }),
    competitionId,
  );
}


export function useAnswerJoinRequest(competitionId?: string, teamId?: string) {
  const queryClient = useQueryClient();
  const toast = useToast();

  return useMutation({
    mutationFn: ({ id, approve }: { id: string; approve: boolean; name: string }) =>
      api(`/teams/join-requests/${id}/${approve ? 'approve' : 'decline'}`, { method: 'POST' }),
    onSuccess: (_data, { approve, name }) => {
      toast.success(
        approve ? `${name} joined the team` : `Declined ${name}`,
        approve ? 'They can now score for this team.' : undefined,
      );

      void queryClient.invalidateQueries({ queryKey: ['team-join-requests'] });
      void queryClient.invalidateQueries({ queryKey: ['teams', competitionId] });
      void queryClient.invalidateQueries({ queryKey: ['my-team'] });
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      if (teamId) void queryClient.invalidateQueries({ queryKey: ['team', teamId] });
    },
  });
}

/// Every team the viewer is in, most relevant first.
export function useMyTeams() {
  const { data: user } = useCurrentUser();

  return useQuery({
    queryKey: ['my-teams'],
    queryFn: () => api<MyTeam[]>('/teams/mine'),
    enabled: Boolean(user),
    staleTime: 60_000,
  });
}

/// Every fixture in a competition, optionally narrowed to one round.
export function useMatchups(competitionId: string, roundId?: string) {
  return useQuery({
    queryKey: ['matchups', competitionId, roundId ?? 'all'],
    queryFn: () =>
      api<Matchup[]>(
        `/competitions/${competitionId}/matchups${roundId ? `?roundId=${roundId}` : ''}`,
      ),
    enabled: Boolean(competitionId),
  });
}

/// The viewer's own fixture, or null. Null is an ordinary answer — with an odd
/// number of teams somebody is unpaired — so it is not an error state.
export function useMyMatchup(competitionId: string, roundId?: string) {
  return useQuery({
    queryKey: ['matchup', 'mine', competitionId, roundId ?? 'all'],
    queryFn: () =>
      api<Matchup | null>(
        `/competitions/${competitionId}/matchups/mine${roundId ? `?roundId=${roundId}` : ''}`,
      ),
    enabled: Boolean(competitionId),
  });
}
