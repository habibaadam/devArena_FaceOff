'use client';

import { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { MatchupCard } from '@/components/matchup-card';
import { useToast } from '@/components/ui/toast';
import { api, ApiError } from '@/lib/api';
import { cn } from '@/lib/cn';
import type { Competition, Matchup, TeamListItem } from '@/lib/types';

/// One row of the card being edited. An empty side is a legitimate state: the
/// row exists on screen before the organizer has chosen who is in it.
interface Draft {
  key: string;
  a: string;
  b: string;
}

/// Scope value standing in for "not tied to any round". The API models this as
/// a null `roundId`; a select cannot hold null, so it travels as this string
/// and is converted at the edges.
const WHOLE = 'whole';

let keySeed = 0;
const nextKey = () => `draft-${(keySeed += 1)}`;

/// Chooses fixtures for the teams that are still unpaired.
///
/// Called by the "Pair remaining" button with the teams that appear in no
/// fixture yet. Whatever comes back is appended to the card, and the organizer
/// can still edit or remove any row before saving — so this only has to be a
/// sensible opening draw, not a final one.
///
/// Teams of a similar size are drawn against each other: sorted by roster size
/// and paired with their neighbour, so a four-person team meets another
/// four-person team rather than a lone entrant. The sort is by size and then by
/// name, never by the order the API happened to return, which makes the draw
/// **reproducible** — clicking the button twice on the same teams gives the
/// same card. A shuffle would be fairer across many rounds but an organizer who
/// clicks twice and sees a different card reasonably assumes something is
/// broken.
///
/// With an odd number of teams the smallest sits out. It is the team hardest to
/// balance against anyone, and sitting out costs nothing: an unpaired team still
/// competes and its points still count towards the standings.
function autoPair(teams: TeamListItem[]): Draft[] {
  const ordered = [...teams].sort(
    (x, y) =>
      y._count.members - x._count.members || x.name.localeCompare(y.name),
  );

  const drawn: Draft[] = [];
  // Steps in twos and stops short of a lone final team, so the bounds check is
  // the loop condition rather than a guard inside it.
  for (let i = 0; i + 1 < ordered.length; i += 2) {
    drawn.push({ key: nextKey(), a: ordered[i].id, b: ordered[i + 1].id });
  }
  return drawn;
}

function TeamSelect({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: string;
  options: TeamListItem[];
  onChange: (id: string) => void;
}) {
  return (
    <label className="min-w-0 flex-1">
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-label={label}
        className={cn(
          'h-10 w-full rounded-lg border bg-surface-1 px-3 text-[14px] text-ink',
          'transition-colors duration-150 hover:border-line-bright',
          'focus:border-brand focus:outline-none',
          value ? 'border-line' : 'border-warn/60',
        )}
      >
        <option value="">Choose a team…</option>
        {options.map((team) => (
          <option key={team.id} value={team.id}>
            {team.name}
          </option>
        ))}
      </select>
    </label>
  );
}

export function MatchupPlanner({ competition }: { competition: Competition }) {
  const queryClient = useQueryClient();
  const toast = useToast();

  const [scope, setScope] = useState<string>(WHOLE);
  const [pairs, setPairs] = useState<Draft[]>([]);
  const [preview, setPreview] = useState(false);

  const { data: teams } = useQuery({
    queryKey: ['teams', competition.id],
    queryFn: () => api<TeamListItem[]>(`/competitions/${competition.id}/teams`),
  });

  // Every fixture in the competition, fetched once and filtered by scope in the
  // browser. Two reasons, not one: the organizer flicks between rounds while
  // planning and should not wait for a request each time, and a refetch landing
  // mid-edit would overwrite a card the organizer has not saved yet — hence
  // `refetchOnWindowFocus: false`, which the shared `useMatchups` hook does not
  // turn off because the read-only surfaces want it on.
  const { data: saved } = useQuery({
    queryKey: ['matchups', competition.id, 'all'],
    queryFn: () => api<Matchup[]>(`/competitions/${competition.id}/matchups`),
    refetchOnWindowFocus: false,
  });

  const savedHere = useMemo(
    () =>
      (saved ?? []).filter((m) =>
        scope === WHOLE ? m.roundId === null : m.roundId === scope,
      ),
    [saved, scope],
  );

  // Re-seed the editor from the server whenever the scope changes or a save
  // lands. `savedHere` is memoised on the query data, so this does not fire on
  // every render.
  useEffect(() => {
    setPairs(savedHere.map((m) => ({ key: m.id, a: m.a.teamId, b: m.b.teamId })));
  }, [savedHere]);

  const byId = useMemo(
    () => new Map((teams ?? []).map((team) => [team.id, team])),
    [teams],
  );

  const used = new Set(pairs.flatMap((p) => [p.a, p.b]).filter(Boolean));
  const unpaired = (teams ?? []).filter((team) => !used.has(team.id));

  /// Options for one side: the teams nobody has claimed, plus whoever is
  /// already in this slot. Because the lists are disjoint by construction, the
  /// organizer *cannot* book a team into two fixtures — the server still checks,
  /// but as a backstop rather than the thing standing between a bad card and
  /// the database.
  const optionsFor = (current: string) => {
    const mine = byId.get(current);
    return mine ? [mine, ...unpaired] : unpaired;
  };

  const incomplete = pairs.some((p) => !p.a || !p.b);
  const dirty =
    pairs.length !== savedHere.length ||
    pairs.some((p, i) => p.a !== savedHere[i]?.a.teamId || p.b !== savedHere[i]?.b.teamId);

  const save = useMutation({
    mutationFn: () =>
      api<Matchup[]>(`/competitions/${competition.id}/matchups`, {
        method: 'PUT',
        body: {
          roundId: scope === WHOLE ? null : scope,
          pairs: pairs.map((p) => ({ teamAId: p.a, teamBId: p.b })),
        },
      }),
    onSuccess: (data) => {
      toast.success(
        data.length === 0
          ? 'Fixtures cleared'
          : `${data.length} fixture${data.length === 1 ? '' : 's'} saved`,
      );
      queryClient.invalidateQueries({ queryKey: ['matchups'] });
    },
    onError: (error) =>
      toast.error(
        'Could not save the fixtures',
        error instanceof ApiError ? error.displayMessage : undefined,
      ),
  });

  const scopeName =
    scope === WHOLE
      ? 'the competition'
      : (competition.rounds.find((r) => r.id === scope)?.name ?? 'this round');

  if (teams && teams.length < 2) {
    return (
      <section className="panel hairline p-5">
        <h2 className="text-lg">Matchups</h2>
        <p className="mt-1.5 max-w-[60ch] text-[14px] leading-relaxed text-ink-dim">
          Two teams have to exist before any of them can be set against each other.
          This competition has {teams.length === 0 ? 'none' : 'one'} so far.
        </p>
      </section>
    );
  }

  return (
    <section className="panel hairline overflow-hidden">
      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-4">
        <div className="min-w-0">
          <h2 className="text-lg">Matchups</h2>
          <p className="mt-0.5 text-[13px] text-ink-faint">
            Who goes up against whom. Participants see their own fixture on the
            dashboard, and the audience display shows the whole card.
          </p>
        </div>

        <label className="min-w-48">
          <span className="mb-1.5 block text-[13px] font-medium text-ink-dim">
            Fixtures for
          </span>
          <select
            value={scope}
            onChange={(event) => setScope(event.target.value)}
            className="h-10 w-full rounded-lg border border-line bg-surface-1 px-3 text-[14px] text-ink hover:border-line-bright focus:border-brand focus:outline-none"
          >
            <option value={WHOLE}>The whole competition</option>
            {competition.rounds.map((round) => (
              <option key={round.id} value={round.id}>
                {round.name}
              </option>
            ))}
          </select>
        </label>
      </div>

      <div className="space-y-3 p-4">
        {pairs.length === 0 ? (
          <p className="rounded-xl border border-dashed border-line px-4 py-6 text-center text-[14px] text-ink-dim">
            No fixtures set for {scopeName}. Add one, or pair everyone at once.
          </p>
        ) : (
          <ol className="space-y-2">
            {pairs.map((pair, index) => (
              <li
                key={pair.key}
                className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-surface-1 p-2.5 sm:flex-nowrap"
              >
                <span className="w-6 shrink-0 text-center font-mono text-[12px] text-ink-faint">
                  {index + 1}
                </span>
                <TeamSelect
                  label={`Fixture ${index + 1}, first team`}
                  value={pair.a}
                  options={optionsFor(pair.a)}
                  onChange={(id) =>
                    setPairs((current) =>
                      current.map((p) => (p.key === pair.key ? { ...p, a: id } : p)),
                    )
                  }
                />
                <span className="shrink-0 px-1 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-faint">
                  vs
                </span>
                <TeamSelect
                  label={`Fixture ${index + 1}, second team`}
                  value={pair.b}
                  options={optionsFor(pair.b)}
                  onChange={(id) =>
                    setPairs((current) =>
                      current.map((p) => (p.key === pair.key ? { ...p, b: id } : p)),
                    )
                  }
                />
                <button
                  type="button"
                  onClick={() =>
                    setPairs((current) => current.filter((p) => p.key !== pair.key))
                  }
                  aria-label={`Remove fixture ${index + 1}`}
                  className="shrink-0 rounded-lg border border-line px-2.5 py-2 text-[13px] text-ink-dim transition-colors hover:border-danger/60 hover:text-danger"
                >
                  Remove
                </button>
              </li>
            ))}
          </ol>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            disabled={unpaired.length < 2}
            onClick={() =>
              setPairs((current) => [...current, { key: nextKey(), a: '', b: '' }])
            }
          >
            Add fixture
          </Button>
          <Button
            variant="secondary"
            size="sm"
            disabled={unpaired.length < 2}
            onClick={() => setPairs((current) => [...current, ...autoPair(unpaired)])}
          >
            Pair remaining
          </Button>
          {pairs.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => setPairs([])}>
              Clear
            </Button>
          )}
          <span className="ml-auto flex items-center gap-2">
            {incomplete && (
              <span className="text-[13px] text-warn">Every fixture needs two teams</span>
            )}
            <Button
              size="sm"
              loading={save.isPending}
              disabled={!dirty || incomplete || save.isPending}
              onClick={() => save.mutate()}
            >
              {pairs.length === 0 ? 'Save (clears fixtures)' : 'Save card'}
            </Button>
          </span>
        </div>

        {unpaired.length > 0 && (
          <div className="rounded-xl border border-line bg-surface-1 p-3">
            <p className="mb-2 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-faint">
              Not in a fixture · {unpaired.length}
            </p>
            <ul className="flex flex-wrap gap-1.5">
              {unpaired.map((team) => (
                <li
                  key={team.id}
                  className="rounded-lg border border-line bg-surface-2 px-2.5 py-1 text-[13px] text-ink-dim"
                >
                  {team.name}
                  <span className="ml-1.5 text-ink-faint">{team._count.members}</span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[12px] leading-relaxed text-ink-faint">
              An unpaired team still competes and still scores. Its members see a
              &ldquo;no fixture this round&rdquo; note rather than an empty panel.
            </p>
          </div>
        )}
      </div>

      {savedHere.length > 0 && (
        <div className="border-t border-line bg-surface-1/50 p-4">
          <button
            type="button"
            onClick={() => setPreview((open) => !open)}
            className="text-[13px] text-brand-bright underline underline-offset-4"
          >
            {preview ? 'Hide' : 'Show'} what participants see
          </button>
          {preview && (
            <div className="mt-3 grid gap-3 lg:grid-cols-2">
              {savedHere.map((matchup) => (
                <MatchupCard
                  key={matchup.id}
                  matchup={matchup}
                  roundName={
                    matchup.roundId
                      ? competition.rounds.find((r) => r.id === matchup.roundId)?.name
                      : 'Whole competition'
                  }
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
