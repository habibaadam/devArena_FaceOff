'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthGate } from '@/components/auth-gate';
import { Shell } from '@/components/shell';
import { Button } from '@/components/ui/button';
import { TeamFixtures } from '@/components/team-fixtures';
import { TeamJoinRequests } from '@/components/team-join-requests';
import { TeamContribution } from '@/components/team-contribution';
import { MemberDisc, TeamList, TeamSection } from '@/components/team-section';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { SkeletonRows } from '@/components/ui/skeleton';
import { useToast } from '@/components/ui/toast';
import { api, ApiError } from '@/lib/api';
import { useCurrentUser } from '@/lib/hooks';
import type { Team, TeamMemberSummary } from '@/lib/types';
import { cn } from '@/lib/cn';

const message = (error: unknown, fallback: string) =>
  error instanceof ApiError ? error.displayMessage : fallback;

function MemberRow({
  member,
  team,
  isCaptain,
  meId,
  onRemove,
  onPromote,
  promoting,
}: Readonly<{
  member: TeamMemberSummary;
  team: Team;
  isCaptain: boolean;
  meId?: string;
  onRemove: (member: TeamMemberSummary) => void;
  onPromote: (member: TeamMemberSummary) => void;
  promoting: boolean;
}>) {
  const name = member.user.profile?.displayName ?? 'Participant';
  const isTheCaptain = member.userId === team.captainId;
  const isMe = member.userId === meId;

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-3 py-3.5">
      <MemberDisc name={name} captain={isTheCaptain} />

      <div className="min-w-0 flex-1">
        <p className="truncate text-[15px] font-semibold tracking-[-0.01em]">
          {name}
          {isMe && (
            <span className="ml-2 rounded-md bg-brand/15 px-1.5 py-0.5 font-mono text-[10px] font-medium tracking-[0.12em] text-brand-bright uppercase">
              You
            </span>
          )}
        </p>
        {member.user.profile?.country && (
          <p className="text-[12.5px] text-ink-faint">{member.user.profile.country}</p>
        )}
      </div>

      {isTheCaptain && (
        <span className="rounded-full border border-brand-bright bg-brand/10 px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] text-brand-bright uppercase">
          Captain
        </span>
      )}

      {isCaptain && !isTheCaptain && (
        <div className="flex gap-2">
          <Button
            size="sm"
            variant="secondary"
            className="rounded-full!"
            loading={promoting}
            onClick={() => onPromote(member)}
          >
            Make captain
          </Button>
          <Button
            size="sm"
            variant="danger"
            className="rounded-full!"
            onClick={() => onRemove(member)}
          >
            Remove
          </Button>
        </div>
      )}
    </li>
  );
}

function TeamView({ id }: Readonly<{ id: string }>) {
  const router = useRouter();
  const queryClient = useQueryClient();
  const toast = useToast();
  const { data: me } = useCurrentUser();

  const [copied, setCopied] = useState(false);
  const [pendingRemoval, setPendingRemoval] = useState<TeamMemberSummary | null>(null);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDisband, setConfirmDisband] = useState(false);

  const { data: team, isLoading, error } = useQuery({
    queryKey: ['team', id],
    queryFn: () => api<Team>(`/teams/${id}`),
    retry: false,
  });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ['team', id] });
    queryClient.invalidateQueries({ queryKey: ['my-team'] });
  };

  const leave = useMutation({
    mutationFn: () => api<{ disbanded: boolean }>(`/teams/${id}/leave`, { method: 'POST' }),
    onSuccess: (result) => {
      toast.success(
        result.disbanded ? 'Team disbanded' : 'You left the team',
        result.disbanded ? 'You were the last member.' : 'You can now join or create another.',
      );
      setConfirmLeave(false);

      // Same reason as disband: a lone captain's "Disband team" button routes
      // through here, so without this the competition page still lists a team
      // that no longer exists.
      // EVERY competition the team was in, not one. A team carries across
      // competitions now, so losing it changes the team list and the team
      // standings in each of them.
      const competitionIds = (team?.competitions ?? []).map((c) => c.id);
      queryClient.removeQueries({ queryKey: ['team', id] });
      queryClient.invalidateQueries({ queryKey: ['my-team'] });
      for (const competitionId of competitionIds) {
        queryClient.invalidateQueries({ queryKey: ['competition', competitionId] });
        queryClient.invalidateQueries({ queryKey: ['teams', competitionId] });
        queryClient.invalidateQueries({ queryKey: ['leaderboard-teams', competitionId] });
      }

      router.push(
        competitionIds[0] ? `/competitions/${competitionIds[0]}` : '/dashboard',
      );
    },
    onError: (err) => {
      setConfirmLeave(false);
      toast.error('Could not leave the team', message(err, 'Please try again.'));
    },
  });

  const removeMember = useMutation({
    mutationFn: (userId: string) => api(`/teams/${id}/members/${userId}`, { method: 'DELETE' }),
    onSuccess: (_data, userId) => {
      const name =
        team?.members.find((m) => m.userId === userId)?.user.profile?.displayName ?? 'Member';
      toast.success(`${name} removed from the team`);
      setPendingRemoval(null);
      refresh();
    },
    onError: (err) => {
      setPendingRemoval(null);
      toast.error('Could not remove that member', message(err, 'Please try again.'));
    },
  });

  const transfer = useMutation({
    mutationFn: (userId: string) =>
      api(`/teams/${id}/captain`, { method: 'POST', body: { userId } }),
    onSuccess: (_data, userId) => {
      const name =
        team?.members.find((m) => m.userId === userId)?.user.profile?.displayName ?? 'Member';
      toast.success(`${name} is now captain`, 'You are still a member of the team.');
      refresh();
    },
    onError: (err) => toast.error('Could not transfer captaincy', message(err, 'Please try again.')),
  });

  const disband = useMutation({
    mutationFn: () => api(`/teams/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Team disbanded', 'Everyone keeps the points they earned.');

      // Invalidate BEFORE navigating, or the competition page renders a cached
      // team that no longer exists — which looked like "you must refresh to see
      // it is gone". The team query is removed rather than refetched: refetching
      // a deleted team just 404s.
      // EVERY competition the team was in, not one. A team carries across
      // competitions now, so losing it changes the team list and the team
      // standings in each of them.
      const competitionIds = (team?.competitions ?? []).map((c) => c.id);
      queryClient.removeQueries({ queryKey: ['team', id] });
      queryClient.invalidateQueries({ queryKey: ['my-team'] });
      for (const competitionId of competitionIds) {
        queryClient.invalidateQueries({ queryKey: ['competition', competitionId] });
        queryClient.invalidateQueries({ queryKey: ['teams', competitionId] });
        queryClient.invalidateQueries({ queryKey: ['leaderboard-teams', competitionId] });
      }

      router.push(
        competitionIds[0] ? `/competitions/${competitionIds[0]}` : '/dashboard',
      );
    },
    onError: (err) => toast.error('Could not disband the team', message(err, 'Please try again.')),
  });

  if (isLoading) return <SkeletonRows rows={4} />;

  if (error) {
    return (
      <div className="panel p-6 sm:p-10 text-center">
        <h1 className="text-lg">Team unavailable</h1>
        <p className="mt-2 text-[14px] text-ink-dim">{message(error, 'Please try again.')}</p>
        <Link href="/dashboard" className="mt-5 inline-block">
          <Button variant="secondary">Back to dashboard</Button>
        </Link>
      </div>
    );
  }

  if (!team) return null;

  const isCaptain = team.captainId === me?.id;
  const isMember = team.members.some((m) => m.userId === me?.id);

  // The competition this team is currently in, which the API returns first
  // (live, then open, then over). Undefined when no member has entered
  // anything — possible now that a team exists independently of any
  // competition, so the fixtures and leaderboard panels have to cope with
  // having none.
  //
  // Typed by hand because the compiler will not: `noUncheckedIndexedAccess` is
  // off, so TypeScript believes `competitions[0]` is always present and would
  // let an undefined id through to a prop declared as a string.
  const competition: Team['competitions'][number] | undefined = team.competitions[0];

  const hasInvite = isMember && Boolean(team.code);

  return (
    <>
      <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
        <div className="min-w-0">
          <h1 className="font-display text-[clamp(2rem,4.4vw,3.2rem)] leading-none font-extrabold tracking-[-0.045em] break-words">
            {team.name}
          </h1>
          <p className="mt-3 flex flex-wrap items-center gap-3 text-[15px] text-ink-dim">
            {isCaptain && (
              <span className="rounded-full border border-brand-bright bg-brand/10 px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] text-brand-bright uppercase">
                You captain this team
              </span>
            )}
            {`${team.members.length} ${team.members.length === 1 ? 'member' : 'members'}`}
          </p>
        </div>

        <div className="flex flex-wrap gap-2.5">
          {competition && (
            <Link href={`/leaderboard/${competition.id}`}>
              <Button variant="secondary" className="rounded-full!">
                Leaderboard
              </Button>
            </Link>
          )}
          {/* A lone captain leaving IS a disband, so say so — searching for
              "delete" and finding only "leave" reads as no option at all. */}
          {isMember && isCaptain && team.members.length === 1 && (
            <Button variant="danger" className="rounded-full!" onClick={() => setConfirmLeave(true)}>
              Disband team
            </Button>
          )}

          {/* A captain with members gets both: step out, or end the team. */}
          {isMember && isCaptain && team.members.length > 1 && (
            <>
              <Button
                variant="danger"
                className="rounded-full!"
                onClick={() => setConfirmLeave(true)}
              >
                Leave team
              </Button>
              <Button
                variant="danger"
                className="rounded-full!"
                onClick={() => setConfirmDisband(true)}
              >
                Disband team
              </Button>
            </>
          )}

          {isMember && !isCaptain && (
            <Button variant="danger" className="rounded-full!" onClick={() => setConfirmLeave(true)}>
              Leave team
            </Button>
          )}
        </div>
      </header>

      {/* Which competitions this team is in, which is new information: a team
          used to belong to exactly one, so there was nothing to list. Shown
          only when there is more than one, because with one the fixtures and
          leaderboard below already say which. */}
      {team.competitions.length > 1 && (
        <div className="mt-6 flex flex-wrap items-center gap-2.5">
          <span className="font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
            Competing in
          </span>
          {team.competitions.map((entry) => (
            <Link
              key={entry.id}
              href={`/competitions/${entry.id}`}
              className={cn(
                'rounded-full border px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] uppercase transition-colors',
                entry.state === 'LIVE'
                  ? 'border-brand-bright bg-brand/10 text-brand-bright'
                  : 'border-line-bright text-ink-dim hover:border-brand-bright',
              )}
            >
              {entry.name}
            </Link>
          ))}
        </div>
      )}

      {/* The questions a team asks, in order, with the invite code beside them
          from `xl` up. */}
      <div
        className={cn(
          'mt-9 grid gap-x-14 gap-y-11',
          hasInvite && 'xl:grid-cols-[minmax(0,1fr)_320px] xl:items-start',
        )}
      >
        <div className="grid min-w-0 gap-12">
          {/* Members only, enforced server-side. First, because "who is pulling
              their weight" is a question a captain has while the competition is
              running, not afterwards. */}
          {isMember && <TeamContribution teamId={team.id} />}

          {/* Who the team is up against is the question people open this page
              to answer, and it holds whether or not anything is running. */}
          {isMember && competition && <TeamFixtures teamId={team.id} competitionId={competition.id} />}

          {/* Before the roster: a captain with people waiting should answer
              them before anything else. */}
          <TeamJoinRequests
            teamId={team.id}
            competitionId={competition?.id}
            isCaptain={isCaptain}
          />

          <TeamSection id="team-roster" title="Roster">
            <TeamList>
              {team.members.map((member) => (
                <MemberRow
                  key={member.userId}
                  member={member}
                  team={team}
                  isCaptain={isCaptain}
                  meId={me?.id}
                  promoting={transfer.isPending}
                  onRemove={setPendingRemoval}
                  onPromote={(m) => transfer.mutate(m.userId)}
                />
              ))}
            </TeamList>

            {isCaptain && team.members.length > 1 && (
              <p className="mt-4 max-w-[62ch] text-[13px] text-ink-faint">
                As captain you must hand over captaincy before you can leave, so the team is never
                left without one.
              </p>
            )}
          </TeamSection>
        </div>

        {hasInvite && (
          <aside className="xl:sticky xl:top-6 xl:border-l xl:border-line xl:pl-10">
            <TeamSection id="team-invite" title="Invite code">
              <div className="glass-panel mt-4">
                <p className="font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
                  Share this to add people
                </p>
                <p className="mt-2.5 font-mono text-[clamp(1.6rem,3vw,2.1rem)] font-medium tracking-[0.2em] break-all">
                  {team.code}
                </p>
                <p className="mt-2.5 mb-5 text-[13.5px] text-ink-dim">
                  Share this so others can join. Case and spacing do not matter.
                </p>
                <Button
                  className="w-full rounded-full!"
                  onClick={() => {
                    void navigator.clipboard.writeText(team.code!);
                    setCopied(true);
                    toast.success('Invite code copied');
                    setTimeout(() => setCopied(false), 2000);
                  }}
                >
                  {copied ? 'Copied' : 'Copy code'}
                </Button>
              </div>
            </TeamSection>
          </aside>
        )}
      </div>

      <ConfirmDialog
        open={pendingRemoval !== null}
        title="Remove this member?"
        description={`${
          pendingRemoval?.user.profile?.displayName ?? 'This participant'
        } will be removed from ${team.name}. Any points they have already scored stay on the leaderboard, and they can join another team afterwards.`}
        confirmLabel="Remove member"
        loading={removeMember.isPending}
        onConfirm={() => pendingRemoval && removeMember.mutate(pendingRemoval.userId)}
        onCancel={() => setPendingRemoval(null)}
      />

      <ConfirmDialog
        open={confirmLeave}
        title={team.members.length === 1 ? `Disband ${team.name}?` : 'Leave this team?'}
        description={
          team.members.length === 1
            ? `You are the last member, so the team will be removed. Points you have already scored are kept.`
            : `You will leave ${team.name}. Points you have already scored are kept, and you can join another team afterwards.`
        }
        confirmLabel={team.members.length === 1 ? 'Disband team' : 'Leave team'}
        loading={leave.isPending}
        onConfirm={() => leave.mutate()}
        onCancel={() => setConfirmLeave(false)}
      />

      <ConfirmDialog
        open={confirmDisband}
        title={`Disband ${team.name}?`}
        description={`This removes the team and its ${team.members.length} members. Everyone keeps the points they have already scored. Only the team itself goes.`}
        confirmLabel="Disband team"
        loading={disband.isPending}
        onConfirm={() => disband.mutate()}
        onCancel={() => setConfirmDisband(false)}
      />
    </>
  );
}

export default function TeamPage({ params }: Readonly<{ params: Promise<{ id: string }> }>) {
  const { id } = use(params);
  return (
    <AuthGate>
      <Shell>
        <TeamView id={id} />
      </Shell>
    </AuthGate>
  );
}
