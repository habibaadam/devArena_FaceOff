'use client';

import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Trash2 } from 'lucide-react';
import { api, describeError } from '@/lib/api';
import { Button } from '@/components/ui/button';
import { Field } from '@/components/ui/input';
import { ToggleField } from '@/components/ui/toggle';
import { TextAreaField } from '@/components/ui/textarea';
import { useToast } from '@/components/ui/toast';
import type { Competition } from '@/lib/types';

/// `datetime-local` wants `YYYY-MM-DDTHH:mm` in LOCAL time; the API sends UTC
/// ISO strings. Feeding one straight into the input silently shows the wrong
/// time to anyone not on UTC, so the offset is removed explicitly.
function toLocalInput(iso: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

const toIso = (local: string): string | undefined =>
  local ? new Date(local).toISOString() : undefined;

export function CompetitionSettings({ competition }: { competition: Competition }) {
  const { id } = competition;
  const queryClient = useQueryClient();
  const router = useRouter();
  const toast = useToast();

  const [name, setName] = useState(competition.name);
  const [description, setDescription] = useState(competition.description ?? '');
  const [opensAt, setOpensAt] = useState(toLocalInput(competition.registrationOpensAt));
  const [closesAt, setClosesAt] = useState(toLocalInput(competition.registrationClosesAt));
  const [maxTeamSize, setMaxTeamSize] = useState(String(competition.maxTeamSize ?? ''));
  const [coverUrl, setCoverUrl] = useState(competition.coverUrl ?? '');
  const [publicStandings, setPublicStandings] = useState(Boolean(competition.publicStandings));
  const [featured, setFeatured] = useState(Boolean(competition.featured));

  /// Built from the browser's own origin rather than a configured base URL, so
  /// it is right on localhost, on a preview deploy and in production without
  /// anything to keep in step.
  const audienceUrl =
    typeof window === 'undefined'
      ? ''
      : `${window.location.origin}/competitions/${competition.slug}/live`;

  // Toggling is local state until the form is submitted; the link would 404
  // until then, and silently handing someone a dead URL is worse than saying so.
  const saved = Boolean(competition.publicStandings) === publicStandings;
  const [confirmName, setConfirmName] = useState('');

  const invalidate = () => {
    queryClient.invalidateQueries({ queryKey: ['admin-competition', id] });
    queryClient.invalidateQueries({ queryKey: ['competitions'] });
    queryClient.invalidateQueries({ queryKey: ['competition', id] });
  };

  const save = useMutation({
    mutationFn: () =>
      api(`/competitions/${id}`, {
        method: 'PATCH',
        body: {
          name,
          description: description || null,
          registrationOpensAt: toIso(opensAt),
          registrationClosesAt: toIso(closesAt),
          maxTeamSize: maxTeamSize ? Number(maxTeamSize) : undefined,
          coverUrl: coverUrl.trim() || null,
          publicStandings,
          featured,
        },
      }),
    onSuccess: () => {
      toast.success('Competition updated');
      invalidate();
    },
    onError: (error) => {
      const { title, detail } = describeError(error, 'Could not save');
      toast.error(title, detail);
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>(`/competitions/${id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Competition deleted');
      queryClient.invalidateQueries({ queryKey: ['competitions'] });
      router.push('/admin');
    },
    onError: (error) => {
      const { title, detail } = describeError(error, 'Could not delete');
      toast.error(title, detail);
    },
  });

  // Only a draft can be deleted. Anything further along owns rounds,
  // submissions and score events, and there is no undo. The API enforces this
  // too — hiding the control is a courtesy, not the check.
  const deletable = competition.state === 'DRAFT';

  const onSubmit = (event: FormEvent) => {
    event.preventDefault();
    save.mutate();
  };

  return (
    <section className="panel hairline overflow-hidden">
      <div className="border-b border-line p-4">
        <h2 className="text-lg">Settings</h2>
        <p className="mt-0.5 text-[13px] text-ink-faint">
          Name, description and the registration window.
        </p>
      </div>

      <form onSubmit={onSubmit} className="space-y-4 p-4">
        <Field
          label="Name"
          name="name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />

        <TextAreaField
          label="Description"
          name="description"
          rows={3}
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          hint="Shown to participants on their dashboard and the competition page."
        />

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Registration opens"
            name="registrationOpensAt"
            type="datetime-local"
            value={opensAt}
            onChange={(e) => setOpensAt(e.target.value)}
          />
          <Field
            label="Registration closes"
            name="registrationClosesAt"
            type="datetime-local"
            value={closesAt}
            onChange={(e) => setClosesAt(e.target.value)}
          />
        </div>

        <Field
          label="Maximum team size"
          name="maxTeamSize"
          type="number"
          min={1}
          value={maxTeamSize}
          onChange={(e) => setMaxTeamSize(e.target.value)}
        />

        <div>
          <Field
            label="Cover image"
            name="coverUrl"
            value={coverUrl}
            placeholder="/covers/your-event.jpg"
            onChange={(e) => setCoverUrl(e.target.value)}
            hint="Shown behind the competition on every participant's dashboard. Leave empty for none."
          />

          {/* The browser decides this, not the API: img-src in middleware.ts is
              'self' data: blob: googleusercontent, so a cover on any other host
              is fetched and then dropped with no error anywhere. Saying so here
              is cheaper than an empty box nobody can explain. */}
          <p className="mt-2 text-[12.5px] leading-relaxed text-ink-faint">
            Put the file in <code className="font-mono text-ink-dim">apps/web/public/covers/</code>{' '}
            and use its path, for example{' '}
            <code className="font-mono text-ink-dim">/covers/your-event.jpg</code>. Images hosted
            elsewhere are blocked by the site&apos;s content policy and will not appear.
          </p>

          {coverUrl.trim() && (
            <div className="mt-3 overflow-hidden border border-line bg-surface-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={coverUrl.trim()}
                alt=""
                loading="lazy"
                decoding="async"
                className="block h-28 w-full object-cover object-[center_46%]"
                onError={(e) => {
                  e.currentTarget.style.display = 'none';
                  e.currentTarget.insertAdjacentHTML(
                    'afterend',
                    '<p class="px-3 py-6 text-center text-[12.5px] text-danger">That image did not load. Check the path, or whether the host is allowed.</p>',
                  );
                }}
              />
            </div>
          )}
        </div>

        {/* Which competition the platform leads with. Separate from the state
            menu on purpose: going live is about whether a competition runs, and
            this is about whether it is the one on the front page. They used to
            be the same switch, so a second season going live took over the
            landing band and the header chip with no way to say otherwise. */}
        <div className="rounded-xl border border-line bg-surface-2/40 p-4">
          <ToggleField
            label="Feature on the front page"
            hint="Makes this the competition the landing page, the header chip and the dashboard lead with. Only one can be featured, so turning it on here turns it off elsewhere. It changes nothing about who may see the competition: a draft stays hidden."
            checked={featured}
            onChange={setFeatured}
          />
          {featured && !Boolean(competition.featured) && (
            <p className="mt-2.5 text-[12px] text-warn">
              Saving this removes the feature flag from whichever competition currently has it.
            </p>
          )}
        </div>

        {/* Set apart from the fields above: this one is not about how the
            competition runs, it decides who can see it. */}
        <div className="rounded-xl border border-line bg-surface-2/40 p-4">
          <ToggleField
            label="Public audience display"
            hint="Lets anyone with the link watch the standings on a big screen, without an account. Participants' names and scores become publicly readable."
            checked={publicStandings}
            onChange={setPublicStandings}
          />

          {publicStandings && (
            // The link is the point of the toggle. An organizer about to put
            // this on a projector should not have to work out the URL.
            <div className="mt-4 border-t border-line pt-3">
              <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-ink-faint">
                Audience link
              </p>
              <div className="mt-1.5 flex flex-wrap items-center gap-2">
                <code className="min-w-0 flex-1 truncate rounded-lg border border-line bg-surface-1 px-3 py-2 font-mono text-[12px] text-ink-dim">
                  {audienceUrl}
                </code>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    navigator.clipboard
                      ?.writeText(audienceUrl)
                      .then(() => toast.success('Link copied'))
                      .catch(() => toast.error('Could not copy', 'Select the link and copy it.'));
                  }}
                >
                  Copy
                </Button>
                <a href={audienceUrl} target="_blank" rel="noreferrer">
                  <Button type="button" variant="secondary" size="sm">
                    Open
                  </Button>
                </a>
              </div>
              {!saved && (
                <p className="mt-2 text-[12px] text-warn">
                  Save first. The link only works once the change is stored.
                </p>
              )}
            </div>
          )}
        </div>

        <Button type="submit" loading={save.isPending}>
          Save changes
        </Button>
      </form>

      {/* Visually separated from the form above, not stacked onto it: the two
          do different kinds of thing and one of them cannot be undone. */}
      <div className="border-t border-line bg-danger/[0.04] p-4">
        <h3 className="text-[15px] font-medium text-danger">Delete this competition</h3>

        {deletable ? (
          <>
            <p className="mt-1 max-w-prose text-[13px] leading-relaxed text-ink-dim">
              This cannot be undone. The competition and its rounds are removed permanently. Type
              the name below to confirm.
            </p>

            <div className="mt-3 flex flex-wrap items-end gap-3">
              <div className="min-w-[14rem] flex-1">
                <Field
                  label=""
                  aria-label={`Type ${competition.name} to confirm deletion`}
                  placeholder={competition.name}
                  value={confirmName}
                  onChange={(e) => setConfirmName(e.target.value)}
                />
              </div>
              <Button
                variant="danger"
                icon={<Trash2 />}
                loading={remove.isPending}
                disabled={confirmName !== competition.name}
                onClick={() => remove.mutate()}
              >
                Delete
              </Button>
            </div>
          </>
        ) : (
          <p className="mt-1 max-w-prose text-[13px] leading-relaxed text-ink-dim">
            Only a draft can be deleted. This one has left draft, so it may already hold rounds,
            submissions and scores. Set its state to <strong>Archived</strong> instead to retire it
            while keeping its results.
          </p>
        )}
      </div>
    </section>
  );
}
