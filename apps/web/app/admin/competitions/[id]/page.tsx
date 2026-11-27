'use client';

import Link from 'next/link';
import { use, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AuthGate } from '@/components/auth-gate';
import { ConsoleShell } from '@/components/console-shell';
import { Button } from '@/components/ui/button';
import { Badge, CompetitionStateBadge, RoundStateBadge } from '@/components/ui/badge';
import { Field } from '@/components/ui/input';
import { SelectField } from '@/components/ui/select';
import { StateMenu, type StateOption } from '@/components/ui/state-menu';
import { TextAreaField } from '@/components/ui/textarea';
import { SkeletonRows } from '@/components/ui/skeleton';
import { api, ApiError, describeError } from '@/lib/api';
import type {
  ChallengeType,
  Competition,
  CompetitionState,
  RoundSummary,
} from '@/lib/types';
import { cn } from '@/lib/cn';
import { integrityText } from '@/lib/integrity-rules';
import { RoundIntegrityPanel } from '@/components/admin/round-integrity-panel';
import { ScoreAdjustmentsPanel } from '@/components/admin/score-adjustments-panel';
import { CHALLENGE_TYPE_NAME, SEGMENT_LABEL, describeContents } from '@/lib/taxonomy';
import { ROUND_ACTIONS, TRANSITION_TOAST } from '@/lib/round-actions';
import { partControls } from '@/lib/part-open';
import {
  RoundScoringFields,
  scoringBody,
  type RoundScoringValues,
} from '@/components/round-scoring-fields';
import {
  RoundComposition,
  PLAN_KINDS,
  planBody,
  planFromRound,
  plansCode,
  plansQuestions,
  type RoundPlan,
} from '@/components/round-composition';
import { RoundLanguageFields } from '@/components/round-language-fields';
import { useToast } from '@/components/ui/toast';
import { ConfirmDialog } from '@/components/ui/confirm-dialog';
import { CompetitionSettings } from '@/components/competition-settings';
import { MatchupPlanner } from '@/components/matchup-planner';

interface ChallengeRow {
  id: string;
  type: 'MCQ' | 'CODING' | 'DEBUGGING';
  title: string;
  points: number;
  isPublished: boolean;
}

/// A competition's state is the single most consequential switch an organizer
/// touches — it decides whether anyone can register or compete — and it used to
/// change silently from a dropdown, with no confirmation of any kind.
const COMPETITION_TOAST: Record<string, string> = {
  DRAFT: 'Competition moved back to draft, hidden from participants',
  REGISTRATION: 'Registration is open, participants can join',
  LIVE: 'Competition is live',
  COMPLETED: 'Competition completed',
  ARCHIVED: 'Competition archived',
};

/// What each state does, shown in the menu before it is chosen.
///
/// These were discoverable only by pressing. The REGISTRATION line matters
/// most: it now notifies every account on the platform, which is not something
/// an organizer should find out afterwards.
const COMPETITION_STATES: StateOption<CompetitionState>[] = [
  {
    value: 'DRAFT',
    label: 'Draft',
    hint: 'Hidden from participants. Nobody can see or join it.',
    tone: 'neutral',
  },
  {
    value: 'REGISTRATION',
    label: 'Registration open',
    hint: 'Anyone can join. Notifies every account once.',
    tone: 'brand',
  },
  {
    value: 'LIVE',
    label: 'Live',
    hint: 'Rounds can run and record scores. Teams lock.',
    tone: 'live',
  },
  {
    value: 'COMPLETED',
    label: 'Completed',
    hint: 'Closes the competition. Standings stay readable.',
    tone: 'success',
  },
  {
    value: 'ARCHIVED',
    label: 'Archived',
    hint: 'Retired and moved out of the main list.',
    tone: 'neutral',
  },
];

/// What an auto-fill draw asked for against what the library could give.
interface LibraryDraw {
  wanted: Partial<Record<ChallengeType, number>>;
  drawn: Partial<Record<ChallengeType, number>>;
}

const DRAW_NOUN: Record<ChallengeType, [string, string]> = {
  MCQ: ['question', 'questions'],
  CODING: ['coding problem', 'coding problems'],
  DEBUGGING: ['bug hunt', 'bug hunts'],
};

/// Which kinds the draw could not fill, phrased for a toast.
function shortfall(draw: LibraryDraw | undefined): string[] {
  if (!draw) return [];

  const out: string[] = [];
  for (const kind of ['MCQ', 'CODING', 'DEBUGGING'] as ChallengeType[]) {
    const wanted = draw.wanted[kind] ?? 0;
    if (!wanted) continue;

    const drawn = draw.drawn[kind] ?? 0;
    if (drawn >= wanted) continue;

    const [one, many] = DRAW_NOUN[kind];
    out.push(`${drawn} of ${wanted} ${wanted === 1 ? one : many}`);
  }
  return out;
}

function NewRoundForm({
  competitionId,
  remainingWeight,
  onDone,
}: {
  competitionId: string;
  /// What is left of the 1.00 budget. The form opens on this rather than a flat
  /// 0.5, which used to walk organizers into a dead end: two rounds at 0.5 spend
  /// the whole budget, and a third round then cannot be created at any weight
  /// until an existing one is edited down first.
  remainingWeight: number;
  onDone: () => void;
}) {
  const toast = useToast();
  const [form, setForm] = useState({
    name: '',
    description: '',
    // Rounded to the step the input uses, so the field never opens on a value
    // the stepper cannot reproduce.
    weight: Math.max(0, Math.round(remainingWeight * 20) / 20),
    revealMode: 'ON_ROUND_END',
    // Team, because that is what this platform runs. The default was
    // INDIVIDUAL, which quietly kept a round's scores out of the team
    // standings — a round named for teams, scored for individuals, and nothing
    // on screen saying which.
    participationMode: 'TEAM',
    allowedLanguages: ['PYTHON', 'JAVASCRIPT'] as string[],
  });
  const [scoring, setScoring] = useState<RoundScoringValues>({
    attemptLimit: '',
    negativeMarking: '',
    difficulty: '',
  });

  // Opens on a question set, which is what most rounds are, rather than empty.
  // An empty plan is legal — it reads as "not decided yet" and the picker then
  // offers every kind — but opening there makes every organizer answer a
  // question they usually have the same answer to.
  const [plan, setPlan] = useState<RoundPlan>({
    MCQ: { count: 5, durationMinutes: '', teamAttempts: '' },
  });

  // Off by default. Drawing challenges automatically is a convenience, and an
  // organizer who has a specific set in mind should not have to undo a draw
  // they did not ask for.
  const [autoFill, setAutoFill] = useState(false);

  const create = useMutation({
    mutationFn: () =>
      api<{ libraryDraw?: LibraryDraw }>(`/competitions/${competitionId}/rounds`, {
        method: 'POST',
        body: {
          name: form.name,
          ...(form.description ? { description: form.description } : {}),
          // orderIndex deliberately omitted: the server places the round after
          // the last one. The form used to default it to 0 on every mount, so a
          // third round collided with the first and the organizer got
          // "A record with those values already exists" with no clue which
          // field was meant.
          weight: Number(form.weight),
          revealMode: form.revealMode,
          participationMode: form.participationMode,
          // Nothing to submit in without code in the round, and sending the
          // default two would leave a question round claiming to accept Python.
          allowedLanguages: plansCode(plan) ? form.allowedLanguages : [],
          ...planBody(plan),
          ...scoringBody(scoring, plan),
          ...(autoFill ? { autoFillFromLibrary: true } : {}),
        },
      }),
    onSuccess: (created) => {
      const short = shortfall(created.libraryDraw);

      if (short.length > 0) {
        // A warning, not a success note. The draw is best effort and a library
        // without enough of a kind -- or without enough at the chosen tier --
        // silently produced a short round, with the only record in a server log
        // the organizer never sees.
        toast.error(
          'Round created, but short',
          `${short.join(', ')}. This competition had no more unused ones to draw, so add them in Challenges.`,
        );
      } else {
        toast.success(
          'Round created',
          autoFill
            ? `${form.name}. Check the challenges it drew before starting it.`
            : form.name,
        );
      }

      onDone();
    },
  });

  return (
    <form
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        create.mutate();
      }}
    >
      <Field
        label="Round name"
        required
        value={form.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
      />

      <TextAreaField
        label="Description"
        className="min-h-16"
        value={form.description}
        onChange={(e) => setForm({ ...form, description: e.target.value })}
      />

      {/* First, because it decides what the rest of the form asks. */}
      <RoundComposition plan={plan} onChange={setPlan} />

      {/* Offered here rather than in the picker because this is where the
          counts are, and the counts are what it draws against. */}
      {Object.keys(plan).length > 0 && (
        <label
          className={cn(
            'flex cursor-pointer items-start gap-2.5 rounded-xl border px-4 py-3 transition-colors',
            autoFill ? 'border-brand bg-brand/[0.07]' : 'border-line bg-surface-1',
          )}
        >
          <input
            type="checkbox"
            checked={autoFill}
            onChange={(e) => setAutoFill(e.target.checked)}
            className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]"
          />
          <span className="min-w-0">
            <span className="block text-[14px] text-ink">
              Fill it from the library for me
            </span>
            <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-faint">
              Draws at random to the counts above from published challenges filed under
              this competition, skipping any its rounds already use. Shared library
              challenges are never drawn. Change them afterwards with Challenges.
            </span>
          </span>
        </label>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <SelectField
          label="Scored as"
          options={[
            { value: 'INDIVIDUAL', label: 'Individual' },
            { value: 'TEAM', label: 'Team' },
            { value: 'HYBRID', label: 'Both' },
          ]}
          hint={
            form.participationMode === 'INDIVIDUAL'
              ? // Said plainly, because the omission is invisible otherwise:
                // teamId is written at score time only on TEAM and HYBRID
                // rounds, so an Individual round can never appear in the team
                // standings, not even later.
                'Scores stay off the team standings.'
              : 'Participants must be in a team to take part.'
          }
          value={form.participationMode}
          onChange={(e) => setForm({ ...form, participationMode: e.target.value })}
        />
        <Field
          label="Weight"
          type="number"
          step="0.05"
          min={0}
          max={1}
          hint={
            remainingWeight > 0
              ? `Share of the final score. ${remainingWeight.toFixed(2)} of the 1.00 budget is unspent.`
              : 'Share of the final score. The 1.00 budget is fully spent, so lower an existing round first.'
          }
          value={form.weight}
          onChange={(e) => setForm({ ...form, weight: Number(e.target.value) })}
        />
        {plansQuestions(plan) && (
          <SelectField
            label="Answer reveal"
            options={[
              { value: 'ON_ROUND_END', label: 'When round ends' },
              { value: 'IMMEDIATE', label: 'Immediately' },
              { value: 'NEVER', label: 'Never' },
            ]}
            hint="Applies to the round's questions. Fixed once the round goes live."
            value={form.revealMode}
            onChange={(e) => setForm({ ...form, revealMode: e.target.value })}
          />
        )}
      </div>

      <RoundScoringFields values={scoring} onChange={setScoring} plan={plan} />

      {/* Only when the round plans code. Shown unconditionally before, which
          meant a question round carried a language list that nothing in it
          could ever use. */}
      {plansCode(plan) && (
        <RoundLanguageFields
          value={form.allowedLanguages}
          onChange={(allowedLanguages) => setForm({ ...form, allowedLanguages })}
        />
      )}

      {create.error && (
        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger">
          {create.error instanceof ApiError ? create.error.displayMessage : 'Could not create round.'}
        </p>
      )}

      <Button type="submit" loading={create.isPending}>
        Create round
      </Button>
    </form>
  );
}

function ChallengePicker({ round, onDone }: { round: RoundSummary; onDone: () => void }) {
  const toast = useToast();
  const queryClient = useQueryClient();

  // Null until the organizer touches something; the round's current set shows
  // through until then. Holding the override separately rather than seeding
  // state from the query means there is no moment where the list is empty
  // because the fetch has not landed yet.
  const [override, setOverride] = useState<string[] | null>(null);

  const { data } = useQuery({
    queryKey: ['admin-challenges'],
    queryFn: () => api<ChallengeRow[]>('/challenges'),
  });

  // What the round already holds.
  //
  // This screen did not fetch it, and `POST /rounds/:id/challenges` REPLACES
  // the set rather than adding to it — so opening the picker a second time to
  // add one coding problem silently dropped the six questions already there.
  // Harmless while a round was one format and chosen in one sitting; with
  // mixed rounds, filling one in two passes is the normal way to do it.
  const attached = useQuery({
    queryKey: ['admin-round', round.id],
    queryFn: () =>
      api<{ challenges: { challenge: { id: string; type: ChallengeType } }[] }>(
        `/rounds/${round.id}`,
      ),
  });

  // The server decides what a random fill may pick: this competition's own
  // challenges that no other round of it uses.
  const drawPool = useQuery({
    queryKey: ['admin-draw-pool', round.id],
    queryFn: () => api<{ challengeIds: string[] }>(`/rounds/${round.id}/draw-pool`),
    // Another round may have taken some since this was last open.
    staleTime: 0,
  });
  const drawable = new Set(drawPool.data?.challengeIds ?? []);

  const current = (attached.data?.challenges ?? []).map((link) => link.challenge.id);
  const selected = override ?? current;

  const toggle = (id: string) =>
    setOverride(
      selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id],
    );

  const assign = useMutation({
    mutationFn: () =>
      api(`/rounds/${round.id}/challenges`, {
        method: 'POST',
        body: { challengeIds: selected },
      }),
    onSuccess: () => {
      toast.success(
        selected.length === 0
          ? 'Challenges cleared'
          : `${selected.length} ${selected.length === 1 ? 'challenge' : 'challenges'} on this round`,
        round.name,
      );
      // The picker reads this on open, so a stale copy would show the previous
      // set the next time it is opened.
      queryClient.invalidateQueries({ queryKey: ['admin-round', round.id] });
      queryClient.invalidateQueries({ queryKey: ['admin-draw-pool'] });
      onDone();
    },
    onError: (error) =>
      toast.error(
        'Could not save the challenge set',
        error instanceof ApiError ? error.displayMessage : undefined,
      ),
  });

  const published = (data ?? []).filter((c) => c.isPublished);

  // An authored-but-unpublished challenge is the likeliest reason the list looks
  // empty, and it is invisible from here — so say so rather than implying none
  // exist.
  const unpublished = (data ?? []).length - published.length;

  const plan = planFromRound(round);

  // The planned kinds, plus any kind already attached.
  //
  // The second half matters because the plan is not policy: a round can hold a
  // kind it never declared, whether because the plan changed or because the
  // organizer attached one anyway. Offering only the planned kinds would leave
  // those challenges selected but invisible, which is the one state the
  // organizer could not get out of.
  const held = new Set((attached.data?.challenges ?? []).map((l) => l.challenge.type));
  const kinds = PLAN_KINDS.filter(
    (kind) => plan[kind] !== undefined || held.has(kind) || Object.keys(plan).length === 0,
  );

  const dirty =
    selected.length !== current.length || selected.some((id, i) => id !== current[i]);

  return (
    <div className="mt-3 rounded-xl border border-line bg-surface-1 p-4">
      <p className="mb-3 text-[13px] text-ink-dim">
        Only published challenges appear, grouped by what this round is planned to hold.
        Counts are against that plan; nothing stops you from attaching more or fewer.
      </p>

      {published.length === 0 ? (
        <p className="text-[14px] text-ink-faint">
          {unpublished > 0 ? (
            <>
              {unpublished} {unpublished === 1 ? 'challenge' : 'challenges'} authored but not
              published. Publish them in the{' '}
              <Link
                href="/admin/challenges"
                className="text-brand-bright underline underline-offset-4"
              >
                challenge library
              </Link>
              .
            </>
          ) : (
            <>
              No challenges yet.{' '}
              <Link
                href="/admin/challenges"
                className="text-brand-bright underline underline-offset-4"
              >
                create some
              </Link>
              .
            </>
          )}
        </p>
      ) : (
        <>
          <div className="space-y-5">
            {kinds.map((kind) => {
              const ofKind = published.filter((c) => c.type === kind);
              const chosen = ofKind.filter((c) => selected.includes(c.id)).length;
              const target = plan[kind]?.count;
              const spare = ofKind.filter(
                (c) => drawable.has(c.id) && !selected.includes(c.id),
              );

              return (
                <section key={kind}>
                  <div className="mb-2 flex flex-wrap items-baseline justify-between gap-2">
                    <h4 className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-faint">
                      {CHALLENGE_TYPE_NAME[kind] ?? kind}
                    </h4>
                    <span className="flex items-center gap-3">
                      {/* Only when it would change something: a target that is
                          already met needs no button, and one with nothing left
                          in the library cannot be met. */}
                      {target !== undefined && chosen < target && spare.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            const drawn = spare
                              .map((c) => ({ c, k: Math.random() }))
                              .sort((a, b) => a.k - b.k)
                              .slice(0, target - chosen)
                              .map(({ c }) => c.id);
                            setOverride([...selected, ...drawn]);
                          }}
                          className="text-[12px] text-brand-bright underline underline-offset-4 hover:text-ink"
                        >
                          Fill to {target} at random
                        </button>
                      )}
                      {target !== undefined &&
                        chosen < target &&
                        spare.length === 0 &&
                        drawPool.isSuccess && (
                          <span className="text-[12px] text-ink-faint">
                            Nothing unused in this competition to draw
                          </span>
                        )}
                      <span
                        className={cn(
                          'font-mono text-[12px] tabular-nums',
                          target !== undefined && chosen !== target
                            ? 'text-warn'
                            : 'text-ink-faint',
                        )}
                      >
                        {target === undefined
                          ? `${chosen} chosen`
                          : `${chosen} of ${target} chosen`}
                      </span>
                    </span>
                  </div>

                  {ofKind.length === 0 ? (
                    <p className="text-[13px] text-ink-faint">
                      No published challenges of this kind in the library.
                    </p>
                  ) : (
                    <ul className="space-y-1.5">
                      {ofKind.map((challenge) => {
                        const checked = selected.includes(challenge.id);
                        return (
                          <li key={challenge.id}>
                            <label
                              className={cn(
                                'flex cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2 text-[14px]',
                                checked
                                  ? 'border-brand bg-brand/10'
                                  : 'border-line hover:border-line-bright',
                              )}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggle(challenge.id)}
                                className="size-4 accent-[var(--color-brand)]"
                              />
                              <span className="flex-1 truncate">{challenge.title}</span>
                              <span className="shrink-0 text-[13px] text-ink-faint">
                                {challenge.points} pts
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>
              );
            })}
          </div>

          {assign.error && (
            <p role="alert" className="mt-3 text-[13px] text-danger">
              {assign.error instanceof ApiError ? assign.error.displayMessage : 'Could not save.'}
            </p>
          )}

          <div className="mt-4 flex flex-wrap items-center gap-3">
            <Button
              size="sm"
              disabled={!dirty || attached.isLoading}
              loading={assign.isPending}
              onClick={() => assign.mutate()}
            >
              {selected.length === 0 && current.length > 0
                ? 'Remove all challenges'
                : `Save ${selected.length} ${selected.length === 1 ? 'challenge' : 'challenges'}`}
            </Button>
            {dirty && (
              <Button size="sm" variant="ghost" onClick={() => setOverride(null)}>
                Reset
              </Button>
            )}
          </div>
        </>
      )}
    </div>
  );
}

/// Editing a round after it is created.
///
/// The API has allowed this all along (`PATCH /rounds/:id`); there was simply no
/// screen for it, so a round's weight, timing and scoring rules were fixed at
/// creation in practice. Attempt limits in particular could not be set at all.
///
/// Only offered while DRAFT or SCHEDULED, matching the server: once a round is
/// live its terms are frozen, because changing weight or timing mid-round
/// silently rescores work already submitted under the old rules.
function EditRoundForm({ round, onDone }: { round: RoundSummary; onDone: () => void }) {
  const toast = useToast();

  const [form, setForm] = useState({
    name: round.name,
    description: round.description ?? '',
    weight: Number(round.weight ?? 0),
    revealMode: (round.revealMode ?? 'ON_ROUND_END') as string,
    participationMode: (round.participationMode ?? 'INDIVIDUAL') as string,
    allowedLanguages: (round.allowedLanguages ?? []) as string[],
  });

  const [scoring, setScoring] = useState<RoundScoringValues>({
    // A null attemptLimit means unlimited, which is an empty box — not a "0".
    attemptLimit: round.attemptLimit == null ? '' : String(round.attemptLimit),
    difficulty: round.difficulty ?? '',
    integrityPenaltyPercent: integrityText(round.integrityPenaltyPercent),
    integrityFreeWarnings:
      round.integrityPenaltyPercent == null || round.integrityFreeWarnings == null
        ? ''
        : String(round.integrityFreeWarnings),
    negativeMarking:
      round.negativeMarking == null || Number(round.negativeMarking) === 0
        ? ''
        : String(Number(round.negativeMarking)),

    partsOrdered: Boolean(round.partsOrdered),
  });

  // Falls back to the round's actual contents when it declared no plan, so a
  // round created before this section existed opens on what it really holds
  // rather than on three empty checkboxes.
  const [plan, setPlan] = useState<RoundPlan>(() => planFromRound(round));

  const save = useMutation({
    mutationFn: () =>
      api(`/rounds/${round.id}`, {
        method: 'PATCH',
        body: {
          name: form.name,
          description: form.description,
          weight: Number(form.weight),
          revealMode: form.revealMode,
          participationMode: form.participationMode,
          allowedLanguages: plansCode(plan) ? form.allowedLanguages : [],
          ...planBody(plan),
          ...scoringBody(scoring, plan),
        },
      }),
    onSuccess: () => {
      toast.success('Round updated', form.name);
      onDone();
    },
  });

  return (
    <form
      className="mt-3 space-y-4 rounded-xl border border-line bg-surface-1 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        save.mutate();
      }}
    >
      <Field
        label="Round name"
        required
        value={form.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
      />

      <TextAreaField
        label="Description"
        className="min-h-16"
        value={form.description}
        onChange={(e) => setForm({ ...form, description: e.target.value })}
      />

      <RoundComposition plan={plan} onChange={setPlan} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Field
          label="Weight"
          type="number"
          step="0.05"
          min={0}
          max={1}
          hint="Share of the final score"
          value={form.weight}
          onChange={(e) => setForm({ ...form, weight: Number(e.target.value) })}
        />
        <SelectField
          label="Scored as"
          options={[
            { value: 'INDIVIDUAL', label: 'Individual' },
            { value: 'TEAM', label: 'Team' },
            { value: 'HYBRID', label: 'Both' },
          ]}
          // Same warning as the create form. On an edit it matters more: the
          // rounds already scored under Individual keep their null teamId, so
          // switching to Team here does not retrofit them.
          hint={
            form.participationMode === 'INDIVIDUAL'
              ? 'Scores stay off the team standings.'
              : 'Participants must be in a team to take part.'
          }
          value={form.participationMode}
          onChange={(e) => setForm({ ...form, participationMode: e.target.value })}
        />
        {plansQuestions(plan) && (
          <SelectField
            label="Answer reveal"
            options={[
              { value: 'ON_ROUND_END', label: 'When round ends' },
              { value: 'IMMEDIATE', label: 'Immediately' },
              { value: 'NEVER', label: 'Never' },
            ]}
            hint="Applies to the round's questions."
            value={form.revealMode}
            onChange={(e) => setForm({ ...form, revealMode: e.target.value })}
          />
        )}
      </div>

      <RoundScoringFields values={scoring} onChange={setScoring} plan={plan} />

      {plansCode(plan) && (
        <RoundLanguageFields
          value={form.allowedLanguages}
          onChange={(allowedLanguages) => setForm({ ...form, allowedLanguages })}
        />
      )}

      {save.error && (
        <p role="alert" className="rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger">
          {save.error instanceof ApiError ? save.error.displayMessage : 'Could not save.'}
        </p>
      )}

      <div className="flex gap-2">
        <Button type="submit" size="sm" loading={save.isPending}>
          Save changes
        </Button>
        <Button type="button" size="sm" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
      </div>
    </form>
  );
}

function RoundRow({ round, onChanged }: { round: RoundSummary; onChanged: () => void }) {
  const [picking, setPicking] = useState(false);
  const [editing, setEditing] = useState(false);
  const toast = useToast();
  const actions = ROUND_ACTIONS[round.state] ?? [];

  // Tracked so only the pressed button spins — a shared `isPending` lights up
  // every action in the row.
  const [pending, setPending] = useState<string | null>(null);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [weighting, setWeighting] = useState(false);
  const [showStrikes, setShowStrikes] = useState(false);
  const [weight, setWeight] = useState(String(round.weight ?? ''));

  // DRAFT and SCHEDULED are both the states a round can still be edited in and
  // the only ones it can be deleted in — neither has accepted a submission.
  // The server enforces the same rule; this only avoids offering a 409.
  const editable = round.state === 'DRAFT' || round.state === 'SCHEDULED';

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

  // Opening or closing a part only changes which parts participants may start;
  // a participant's running clock is left alone. Each part is its own choice, so
  // opening one never closes another. Offered while the round can accept work,
  // for rounds that opted in.
  const changePart = useMutation({
    mutationFn: ({ kind, open }: { kind: string; open: boolean }) =>
      api(`/rounds/${round.id}/${open ? 'open-part' : 'close-part'}?segment=${kind}`, {
        method: 'POST',
      }),
    onSuccess: (_data, { kind, open }) => {
      toast.success(`${SEGMENT_LABEL[kind] ?? 'Part'} ${open ? 'opened' : 'closed'}`, round.name);
      onChanged();
    },
    onError: (error, { open }) => {
      const { title, detail } = describeError(
        error,
        open ? 'Could not open that part' : 'Could not close that part',
      );
      toast.error(title, detail);
    },
  });
  const canOpenParts = round.state === 'LIVE' || round.state === 'PAUSED';

  // Weight is scoring policy rather than content, so it stays editable after a
  // round goes live. Only finalizing (or archiving) locks it, because that is
  // the point at which a result is published as certified.
  const scoresLocked = round.state === 'FINALIZED' || round.state === 'ARCHIVED';

  const setRoundWeight = useMutation({
    mutationFn: () =>
      api(`/rounds/${round.id}/weight`, {
        method: 'PATCH',
        body: { weight: Number(weight) },
      }),
    onSuccess: () => {
      toast.success('Weight updated', 'Scores already recorded for this round were recalculated.');
      setWeighting(false);
      onChanged();
    },
    onError: (error) => {
      const { title, detail } = describeError(error, 'Could not change the weight');
      toast.error(title, detail);
    },
  });

  const remove = useMutation({
    mutationFn: () => api<void>(`/rounds/${round.id}`, { method: 'DELETE' }),
    onSuccess: () => {
      toast.success('Round deleted', round.name);
      onChanged();
    },
    onError: (error) => {
      const { title, detail } = describeError(error, 'Could not delete the round');
      toast.error(title, detail);
      setConfirmingDelete(false);
    },
  });

  return (
    <li className="border-b border-line/60 px-4 py-3.5 last:border-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="text-[15px]">{round.name}</span>
            <RoundStateBadge state={round.state} />
            {round.participationMode && round.participationMode !== 'INDIVIDUAL' && (
              <Badge tone="brand">
                {round.participationMode === 'TEAM' ? 'Team scored' : 'Team + individual'}
              </Badge>
            )}
          </div>
          <p className="mt-0.5 text-[13px] text-ink-faint">
            {/* What the round holds, with counts. This replaced a single
                "Multiple choice" badge, which could only ever name one format
                and so had nothing to say about a round holding several. */}
            {describeContents(round.challengeCounts, round._count.challenges)} · order{' '}
            {round.orderIndex} · weight{' '}
            <span className="tabular">{Number(round.weight ?? 0).toFixed(2)}</span>
            {round.partsOrdered && (
              <>
                {' · open now: '}
                <span className="text-ink">
                  {round.openSegments && round.openSegments.length > 0
                    ? round.openSegments.map((kind) => SEGMENT_LABEL[kind]).join(', ')
                    : 'nothing yet'}
                </span>
              </>
            )}
          </p>
          {transition.error && (
            <p role="alert" className="mt-1 text-[13px] text-danger">
              {transition.error instanceof ApiError
                ? transition.error.displayMessage
                : 'Could not update.'}
            </p>
          )}
        </div>

        <div className="flex gap-2">
          {/* Available in every state, including DRAFT. The point is to read a
              round before anyone competes on it, which used to mean publishing
              the competition, starting the round and playing it through —
              writing attempt, submission and score rows that cannot be undone
              once a round is FINALIZED. Hidden when there is nothing attached,
              because an empty preview only prompts a support question. */}
          {round._count.challenges > 0 && (
            <Link href={`/admin/rounds/${round.id}/preview`}>
              <Button size="sm" variant="secondary">
                Preview
              </Button>
            </Link>
          )}

          {canOpenParts &&
            partControls(round, round.challengeCounts).map(({ kind, open }) => (
              <Button
                key={kind}
                size="sm"
                variant={open ? 'secondary' : 'primary'}
                loading={
                  changePart.isPending &&
                  changePart.variables?.kind === kind
                }
                onClick={() => changePart.mutate({ kind, open: !open })}
              >
                {open ? 'Close' : 'Open'} {SEGMENT_LABEL[kind].toLowerCase()}
              </Button>
            ))}

          {round.integrityPenaltyPercent != null && (
            <Button size="sm" variant="secondary" onClick={() => setShowStrikes((v) => !v)}>
              {showStrikes ? 'Hide strikes' : 'Strikes'}
            </Button>
          )}

          {editable && (
            <>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  setEditing(!editing);
                  setPicking(false);
                }}
              >
                {editing ? 'Close' : 'Edit'}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  setPicking(!picking);
                  setEditing(false);
                }}
              >
                {picking ? 'Close' : 'Challenges'}
              </Button>

              {/* The shared dialog rather than a bespoke two-step, so every
                  destructive action in the app asks the same way. */}
              <Button
                size="sm"
                variant="ghost"
                loading={remove.isPending}
                onClick={() => setConfirmingDelete(true)}
              >
                Delete
              </Button>
            </>
          )}
          {!scoresLocked && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                setWeighting(!weighting);
                setEditing(false);
                setPicking(false);
              }}
            >
              {weighting ? 'Close' : 'Weight'}
            </Button>
          )}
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
      </div>

      {showStrikes && <RoundIntegrityPanel roundId={round.id} />}

      {weighting && (
        <form
          className="mt-3 flex flex-wrap items-end gap-3 rounded-lg border border-line bg-surface-1 p-3"
          onSubmit={(e) => {
            e.preventDefault();
            setRoundWeight.mutate();
          }}
        >
          <div className="w-36">
            <Field
              label="Weight"
              type="number"
              step="0.01"
              min={0}
              max={1}
              value={weight}
              onChange={(e) => setWeight(e.target.value)}
            />
          </div>

          <Button type="submit" size="sm" loading={setRoundWeight.isPending}>
            Save weight
          </Button>

          {/* Said plainly because it is surprising: this rewrites rows that
              already exist, rather than only affecting future submissions. */}
          <p className="w-full text-[12px] leading-relaxed text-ink-faint">
            Weights across a competition&apos;s rounds must total 1.00. Changing this recalculates
            every score already recorded for this round, so the leaderboard stays consistent.
          </p>
        </form>
      )}

      <ConfirmDialog
        open={confirmingDelete}
        title={`Delete "${round.name}"?`}
        description="This round has not opened, so nothing anyone submitted is lost. It cannot be undone, and its challenges will need attaching again if you recreate it."
        confirmLabel="Delete round"
        loading={remove.isPending}
        onConfirm={() => remove.mutate()}
        onCancel={() => setConfirmingDelete(false)}
      />

      {editing && (
        <EditRoundForm
          round={round}
          onDone={() => {
            setEditing(false);
            onChanged();
          }}
        />
      )}

      {picking && (
        <ChallengePicker
          round={round}
          onDone={() => {
            setPicking(false);
            onChanged();
          }}
        />
      )}
    </li>
  );
}

function ManageCompetition({ id }: { id: string }) {
  const [addingRound, setAddingRound] = useState(false);
  const queryClient = useQueryClient();
  const toast = useToast();

  const { data, isLoading } = useQuery({
    queryKey: ['admin-competition', id],
    queryFn: () => api<Competition>(`/competitions/${id}`),
  });

  const setState = useMutation({
    mutationFn: (state: string) =>
      api(`/competitions/${id}`, { method: 'PATCH', body: { state } }),
    onSuccess: (_data, state) => {
      toast.success(COMPETITION_TOAST[state] ?? 'Competition updated');
      queryClient.invalidateQueries({ queryKey: ['admin-competition', id] });
      // The participant-facing lists key off this too, so a competition opening
      // for registration shows up without anyone reloading.
      queryClient.invalidateQueries({ queryKey: ['competitions'] });
      queryClient.invalidateQueries({ queryKey: ['competition', id] });
    },
    onError: (error) =>
      toast.error(
        'Could not change the competition state',
        error instanceof ApiError ? error.displayMessage : undefined,
      ),
  });

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['admin-competition', id] });

  if (isLoading) return <SkeletonRows rows={4} />;
  if (!data) return null;

  const totalWeight = data.rounds.reduce((sum, r) => sum + Number((r as { weight?: number }).weight ?? 0), 0);

  return (
    <>
      <header className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-3xl">{data.name}</h1>
            <CompetitionStateBadge state={data.state} />
          </div>
          <p className="mt-1.5 text-[15px] text-ink-dim">Rounds, challenges and scheduling.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          <StateMenu
            label="Competition state"
            className="w-52"
            value={data.state}
            options={COMPETITION_STATES}
            pending={setState.isPending}
            onChange={(next) => setState.mutate(next)}
          />
          <Link href={`/leaderboard/${id}`}>
            <Button variant="secondary">Leaderboard</Button>
          </Link>
        </div>
      </header>

      {setState.error && (
        <p role="alert" className="mb-4 rounded-lg border border-danger/40 bg-danger/10 px-3.5 py-2.5 text-[14px] text-danger">
          {setState.error instanceof ApiError ? setState.error.displayMessage : 'Could not update.'}
        </p>
      )}

      <div className="mb-5">
        <CompetitionSettings competition={data} />
      </div>

      <section className="panel hairline overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-4">
          <div>
            <h2 className="text-lg">Rounds</h2>
            <p className="mt-0.5 text-[13px] text-ink-faint">
              Weights total {totalWeight.toFixed(2)} of a maximum 1.00
            </p>
          </div>
          <Button
            variant={addingRound ? 'secondary' : 'primary'}
            size="sm"
            onClick={() => setAddingRound(!addingRound)}
          >
            {addingRound ? 'Cancel' : 'New round'}
          </Button>
        </div>

        {addingRound && (
          <div className="border-b border-line bg-surface-1/60 p-4">
            <NewRoundForm
              remainingWeight={Math.max(0, 1 - totalWeight)}
              competitionId={id}
              onDone={() => {
                setAddingRound(false);
                refresh();
              }}
            />
          </div>
        )}

        {data.rounds.length === 0 ? (
          <p className="p-5 sm:p-8 text-center text-[14px] text-ink-dim">
            No rounds yet. Create one to get started.
          </p>
        ) : (
          <ul>
            {data.rounds.map((round) => (
              <RoundRow key={round.id} round={round} onChanged={refresh} />
            ))}
          </ul>
        )}
      </section>

      <div className="mt-5">
        <MatchupPlanner competition={data} />
      </div>

      <section className="panel hairline mt-5 p-4 sm:p-5">
        <h2 className="mb-1 text-[16px] font-semibold">Score adjustments</h2>
        <p className="mb-4 text-[13px] text-ink-dim">
          Deduct or credit a team, with a reason, and undo it later if needed.
        </p>
        <ScoreAdjustmentsPanel competitionId={data.id} />
      </section>
    </>
  );
}

export default function AdminCompetitionPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return (
    <AuthGate requireStaff>
      <ConsoleShell>
        <ManageCompetition id={id} />
      </ConsoleShell>
    </AuthGate>
  );
}
