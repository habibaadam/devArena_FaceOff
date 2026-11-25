'use client';

import { Field } from '@/components/ui/input';
import { SelectField } from '@/components/ui/select';
import { asOptions, DIFFICULTIES } from '@/lib/taxonomy';
import { plansCode, plansQuestions, type RoundPlan } from '@/components/round-composition';
import { integrityBody } from '@/lib/integrity-rules';

/// The two optional scoring rules a round can carry.
///
/// Shared by the create and edit forms rather than duplicated: they were missing
/// from both, which meant `attemptLimit` and `negativeMarking` could be set only
/// by calling the API directly. Two copies is how they would go missing from one
/// of them again.
///
/// Both are stored as strings so an empty box means "no rule" and survives being
/// cleared — `Number('')` is 0, and a zero attempt limit would mean nobody can
/// submit at all.
export interface RoundScoringValues {
  attemptLimit: string;
  negativeMarking: string;
  /// Empty means no tier.
  difficulty: string;
  /// Percent of the round's score lost each time a participant leaves the page.
  /// Empty means leaving is not checked at all.
  integrityPenaltyPercent?: string;
  /// How many times they are warned for free before it costs anything.
  integrityFreeWarnings?: string;
  /// The organizer opens each part in turn; only the open part can be started.
  partsOrdered?: boolean;
}

/// Only sends a key when the organizer actually typed something, so clearing a
/// box does not post a 0 the API would take literally.
///
/// Takes the plan so it can drop a rule the round has nothing to apply it to.
/// That matters because the fields are hidden in the same case: sending a value
/// the organizer cannot see on the form would be a rule they have no way to
/// find again. Note this is the plan, not the round's type — the old gate was
/// on `Round.type` and refused an organizer the other half of a mixed round's
/// rules.
export function scoringBody(values: RoundScoringValues, plan: RoundPlan) {
  return {
    ...(values.attemptLimit && plansCode(plan)
      ? { attemptLimit: Number(values.attemptLimit) }
      : {}),
    ...(values.negativeMarking && plansQuestions(plan)
      ? { negativeMarking: Number(values.negativeMarking) }
      : {}),
    ...(values.difficulty ? { difficulty: values.difficulty } : {}),
    ...integrityBody(values.integrityPenaltyPercent, values.integrityFreeWarnings),
    // Always sent, so unticking it on an edit turns the rule back off.
    partsOrdered: Boolean(values.partsOrdered),
  };
}

export function RoundScoringFields({
  values,
  onChange,
  plan,
}: {
  values: RoundScoringValues;
  onChange: (values: RoundScoringValues) => void;
  /// What the round is planned to hold. Decides which of the two rules is worth
  /// asking about: an attempt cap means nothing without code to submit, and
  /// negative marking means nothing without questions to get wrong.
  plan: RoundPlan;
}) {
  const code = plansCode(plan);
  const questions = plansQuestions(plan);
  return (
    <>
      <fieldset className="mb-4 rounded-xl border border-line bg-surface-1 p-4">
        <legend className="px-1 text-[13px] font-medium text-ink-dim">Difficulty</legend>
        {/* No longer tied to timing. It used to prefill a duration and do
            nothing else, which made the tier a label on a round that could be
            filled with anything. It now decides what the library draws, and
            time limits are set per part in the section above. */}
        <p className="mb-3 text-[13px] text-ink-faint">
          Pick a tier and an automatic fill only draws challenges at that tier. Leave it blank
          to draw from the whole library. Hand-picked challenges are never restricted.
        </p>

        <div className="max-w-xs">
          <SelectField
            label="Difficulty tier"
            options={[{ value: '', label: 'Any difficulty' }, ...asOptions(DIFFICULTIES)]}
            value={values.difficulty}
            onChange={(e) => onChange({ ...values, difficulty: e.target.value })}
          />
        </div>
      </fieldset>

    {(code || questions) && (
      <fieldset className="rounded-xl border border-line bg-surface-1 p-4">
        <legend className="px-1 text-[13px] font-medium text-ink-dim">Scoring rules</legend>
        <p className="mb-3 text-[13px] text-ink-faint">
          Optional, and shown to participants before they start. Leave blank for the default.
        </p>

      <div className="grid gap-4 sm:grid-cols-2">
        {code && (
        <Field
          label="Attempt limit"
          type="number"
          min={1}
          max={50}
          placeholder="Unlimited"
          hint="Graded submissions per coding or debugging challenge. Running code stays free and unlimited, and answers are already one per question."
          value={values.attemptLimit}
          onChange={(e) => onChange({ ...values, attemptLimit: e.target.value })}
        />
        )}

        {questions && (
        <Field
          label="Negative marking"
          type="number"
          step="0.5"
          min={0}
          max={100}
          placeholder="0"
          hint="Points lost per wrong answer. Questions only. Never more than the question is worth, and the round floors at zero."
          value={values.negativeMarking}
          onChange={(e) => onChange({ ...values, negativeMarking: e.target.value })}
        />
        )}
      </div>

      <div className="mt-4 grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
        <Field
          label="Penalty for leaving the page (%)"
          type="number"
          min={1}
          max={10}
          placeholder="Not checked"
          hint="Percent of this round's score lost each time a participant leaves the page, up to 10% in all. Blank turns the check off. Also stops problem text being copied."
          value={values.integrityPenaltyPercent ?? ''}
          onChange={(e) => onChange({ ...values, integrityPenaltyPercent: e.target.value })}
        />
        <Field
          label="Free warnings"
          type="number"
          min={0}
          max={5}
          placeholder="1"
          hint="Times they are warned before it costs anything."
          value={values.integrityFreeWarnings ?? ''}
          onChange={(e) => onChange({ ...values, integrityFreeWarnings: e.target.value })}
        />
      </div>

      <label className="mt-4 flex items-start gap-3 border-t border-line pt-4 text-[13.5px]">
        <input
          type="checkbox"
          className="mt-1 size-4"
          checked={Boolean(values.partsOrdered)}
          onChange={(e) => onChange({ ...values, partsOrdered: e.target.checked })}
        />
        <span>
          <span className="font-semibold">Open parts one at a time</span>
          <span className="mt-0.5 block text-ink-dim">
            Participants can only start the part you have opened. Going live opens the first
            part; you open each next one from the round.
          </span>
        </span>
      </label>
      </fieldset>
    )}
    </>
  );
}
