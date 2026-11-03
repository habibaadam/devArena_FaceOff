'use client';

import Link from 'next/link';
import { Database, Megaphone, Trophy } from 'lucide-react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthGate } from '@/components/auth-gate';
import { ConsoleShell } from '@/components/console-shell';
import { Button } from '@/components/ui/button';
import { Badge, CompetitionStateBadge, RoundStateBadge } from '@/components/ui/badge';
import { Skeleton, SkeletonRows } from '@/components/ui/skeleton';
import { Field } from '@/components/ui/input';
import { TextAreaField } from '@/components/ui/textarea';
import { useState } from 'react';
import { api, ApiError, apiUrl } from '@/lib/api';
import type { CompetitionListItem, Overview, RoundSummary } from '@/lib/types';
import { ROUND_ACTIONS, TRANSITION_TOAST } from '@/lib/round-actions';
import { useToast } from '@/components/ui/toast';
import { PageHeader } from '@/components/ui/page-header';
import { Section } from '@/components/ui/section';

function Stat({ label, value, tone }: { label: string; value: number; tone?: 'warn' | 'danger' }) {
  return (
    <div className="panel hairline p-3 sm:p-4">
      {/* Three of these share about 358px on a phone, so roughly 111px each
          less padding. "Participants" at 11px with 0.1em tracking does not fit
          that, and was wrapping to two lines in only one of the three cards —
          which made the row of numbers sit at different heights. */}
      <p className="text-[10px] uppercase tracking-[0.06em] text-ink-faint sm:text-[11px] sm:tracking-[0.1em]">
        {label}
      </p>
      <p
        className={`tabular mt-1 font-display text-xl sm:text-2xl ${
          tone === 'danger' ? 'text-danger' : tone === 'warn' ? 'text-warn' : ''
        }`}
      >
        {value}
      </p>
    </div>
  );
}

function RoundRow({ round, onChanged }: { round: RoundSummary; onChanged: () => void }) {
  const actions = ROUND_ACTIONS[round.state] ?? [];
  const toast = useToast();

  // Tracked so only the button that was pressed shows a spinner — with two
  // actions in a row, a shared `isPending` lights up both.
  const [pending, setPending] = useState<string | null>(null);

  const transition = useMutation({
    mutationFn: (path: string) => api(`/rounds/${round.id}/${path}`, { method: 'POST' }),
    onSuccess: (_data, path) => {
      toast.success(TRANSITION_TOAST[path] ?? 'Round updated', round.name);
      onChanged();
    },
    onError: (error) =>
      toast.error(
        'Could not update the round',
        error instanceof ApiError ? error.displayMessage : undefined,
      ),
    onSettled: () => setPending(null),
  });

  return (
    <li className="flex flex-wrap items-center justify-between gap-3 border-b border-line/60 px-4 py-3 last:border-0">
      <div className="min-w-0">
        <div className="flex flex-wrap items-center gap-2.5">
          <span className="text-[15px]">{round.name}</span>
          <RoundStateBadge state={round.state} />
        </div>
        <p className="mt-0.5 text-[13px] text-ink-faint">
          {round._count.challenges} challenges
          {round.weight !== undefined && ` · weight ${Number(round.weight).toFixed(2)}`}
        </p>
        {transition.error && (
          <p role="alert" className="mt-1 text-[13px] text-danger">
            {transition.error instanceof ApiError
              ? transition.error.displayMessage
              : 'Could not update.'}
          </p>
        )}
      </div>

      {actions.length > 0 && (
        <div className="flex gap-2">
          {actions.map((action) => (
            <Button
              key={action.path}
              size="sm"
              variant={action.variant ?? 'primary'}
              loading={pending === action.path}
              disabled={transition.isPending}
              onClick={() => {
                setPending(action.path);
                transition.mutate(action.path);
              }}
            >
              {action.label}
            </Button>
          ))}
        </div>
      )}
    </li>
  );
}

function CompetitionAdmin({ competition }: { competition: CompetitionListItem }) {
  const queryClient = useQueryClient();

  const { data, isLoading } = useQuery({
    queryKey: ['admin-competition', competition.id],
    queryFn: () => api<{ rounds: RoundSummary[] }>(`/competitions/${competition.id}`),
  });

  if (isLoading) return <Skeleton className="h-40 w-full rounded-xl" />;

  return (
    <section className="panel hairline overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <h2 className="text-lg">{competition.name}</h2>
          <CompetitionStateBadge state={competition.state} />
          {/* Which one the front page leads with. Only visible on the one that
              has it, so the absence of a badge is the answer for the rest. */}
          {competition.featured && <Badge tone="brand">Featured</Badge>}
        </div>

        <div className="flex gap-2">
          <Link href={`/admin/competitions/${competition.id}`}>
            <Button size="sm">Manage</Button>
          </Link>
          <Link href={`/leaderboard/${competition.id}`}>
            <Button size="sm" variant="ghost">Leaderboard</Button>
          </Link>
          {/* A plain link, not fetch(): the browser handles the download and
              sends the session cookie automatically. */}
          <a href={apiUrl(`/admin/competitions/${competition.id}/export.csv`)}>
            <Button size="sm" variant="secondary">Export CSV</Button>
          </a>
        </div>
      </div>

      {data && data.rounds.length > 0 ? (
        <ul>
          {data.rounds.map((round) => (
            <RoundRow
              key={round.id}
              round={round}
              onChanged={() => {
                queryClient.invalidateQueries({ queryKey: ['admin-competition', competition.id] });
                queryClient.invalidateQueries({ queryKey: ['competition', competition.id] });
              }}
            />
          ))}
        </ul>
      ) : (
        <p className="p-4 sm:p-6 text-center text-[14px] text-ink-dim">No rounds yet.</p>
      )}
    </section>
  );
}

function NewCompetitionForm({ onDone }: { onDone: () => void }) {
  const toast = useToast();
  const [form, setForm] = useState({ name: '', slug: '', description: '', maxTeamSize: '' });

  const create = useMutation({
    mutationFn: () =>
      api('/competitions', {
        method: 'POST',
        body: {
          name: form.name,
          slug: form.slug,
          ...(form.description ? { description: form.description } : {}),
          // Blank means uncapped, so send nothing rather than a zero.
          ...(form.maxTeamSize ? { maxTeamSize: Number(form.maxTeamSize) } : {}),
        },
      }),
    onSuccess: () => {
      toast.success('Competition created', form.name);
      onDone();
    },
  });

  // Derive the slug from the name until the organizer edits it themselves; the
  // API rejects anything that is not lowercase-hyphenated.
  const setName = (name: string) =>
    setForm((prev) => ({
      ...prev,
      name,
      slug:
        prev.slug === slugify(prev.name)
          ? slugify(name)
          : prev.slug,
    }));

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate();
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" required value={form.name} onChange={(e) => setName(e.target.value)} />
        <Field
          label="Slug"
          required
          hint="Lowercase words separated by hyphens"
          value={form.slug}
          onChange={(e) => setForm({ ...form, slug: e.target.value })}
        />
      </div>

      <TextAreaField
        label="Description"
        className="min-h-16"
        value={form.description}
        onChange={(e) => setForm({ ...form, description: e.target.value })}
      />

      <div className="sm:max-w-[16rem]">
        <Field
          label="Max team size"
          type="number"
          min={1}
          max={20}
          placeholder="Uncapped"
          hint="Team scores are the sum of member scores, so a cap keeps larger teams from winning on headcount."
          value={form.maxTeamSize}
          onChange={(e) => setForm({ ...form, maxTeamSize: e.target.value })}
        />
      </div>

      {create.error && (
        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger">
          {create.error instanceof ApiError ? create.error.displayMessage : 'Could not create.'}
        </p>
      )}

      <Button type="submit" loading={create.isPending}>
        Create competition
      </Button>
    </form>
  );
}

const slugify = (value: string) =>
  value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');

function AdminContent() {
  const [creating, setCreating] = useState(false);
  const queryClient = useQueryClient();

  const { data: overview } = useQuery({
    queryKey: ['admin-overview'],
    queryFn: () => api<Overview>('/admin/overview'),
    refetchInterval: 10_000,
  });

  const { data: competitions, isLoading } = useQuery({
    queryKey: ['competitions'],
    queryFn: () => api<CompetitionListItem[]>('/competitions'),
  });

  return (
    <>
      <PageHeader
        title="Organizer console"
        subtitle="Create competitions and rounds, author challenges, run the event."
        actions={
          <>
            {/* Announcing is an action, not a records page, so it belongs beside
                the other actions here. It was reachable only as the fifth small
                link in the strip above, where it sat at the same size and weight
                as the readout labels and went unnoticed. */}
            <Link href="/admin/announcements">
              <Button variant="secondary" icon={<Megaphone />}>
                Announce
              </Button>
            </Link>
            <Link href="/admin/challenges">
              <Button variant="secondary">Challenge library</Button>
            </Link>
            <Button
              variant={creating ? 'secondary' : 'primary'}
              onClick={() => setCreating(!creating)}
            >
              {creating ? 'Cancel' : 'New competition'}
            </Button>
          </>
        }
      />

      {creating && (
        <section className="panel hairline mb-6 p-4 sm:p-6">
          <h2 className="mb-4 text-lg">New competition</h2>
          <NewCompetitionForm
            onDone={() => {
              setCreating(false);
              queryClient.invalidateQueries({ queryKey: ['competitions'] });
            }}
          />
        </section>
      )}

      {/* Inventory totals only. Live rounds and queue health belong to the
          console strip, which is on every staff page — repeating them here
          would just be two places to read the same number. */}
      <Section
        icon={Database}
        title="Totals"
        blurb="Everything on the platform, not just this season."
        className="mt-0"
      >
        <div className="grid grid-cols-3 gap-3">
          {overview ? (
            <>
              <Stat label="Competitions" value={overview.competitions} />
              <Stat label="Participants" value={overview.participants} />
              <Stat label="Submissions" value={overview.submissions} />
            </>
          ) : (
            Array.from({ length: 3 }, (_, i) => (
              <Skeleton key={i} className="h-[76px] rounded-xl" />
            ))
          )}
        </div>
      </Section>

      <Section
        icon={Trophy}
        title="Competitions"
        count={competitions?.length}
        blurb="Every competition and its rounds. Open one to edit challenges and scheduling."
      >
        {isLoading ? (
          <SkeletonRows rows={3} />
        ) : (
          <div className="space-y-4">
            {competitions?.map((competition) => (
              <CompetitionAdmin key={competition.id} competition={competition} />
            ))}
          </div>
        )}
      </Section>
    </>
  );
}

export default function AdminPage() {
  return (
    <AuthGate requireStaff>
      <ConsoleShell>
        <AdminContent />
      </ConsoleShell>
    </AuthGate>
  );
}
