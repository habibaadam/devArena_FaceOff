'use client';

import { Field } from '@/components/ui/input';
import { SelectField } from '@/components/ui/select';
import { asOptions, DIFFICULTIES } from '@/lib/taxonomy';
import {
  plansCode,
  plansQuestions,
  prefillDurations,
  type RoundPlan,
} from '@/components/round-composition';

/// What each tier suggests, in minutes. Beginner and Easy suggest nothing: a
/// clock on an introductory round mostly adds stress to people still learning
/// where the submit button is.
///
/// These only ever PREFILL the box. A round holds challenges of mixed
/// difficulty, so the tier is a starting point for the organizer's judgement,
/// never a rule — and nothing in the API enforces it.
const SUGGESTED_MINUTES: Record<string, number | null> = {
  BEGINNER: null,
  EASY: null,
  MEDIUM: 30,
  HARD: 45,
  EXPERT: 60,
};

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
  };
}

export function RoundScoringFields({
  values,
  onChange,
  plan,
  onPlanChange,
}: {
  values: RoundScoringValues;
  onChange: (values: RoundScoringValues) => void;
  /// What the round is planned to hold. Decides which of the two rules is worth
  /// asking about: an attempt cap means nothing without code to submit, and
  /// negative marking means nothing without questions to get wrong.
  plan: RoundPlan;
  /// Needed because the difficulty tier suggests a length, and lengths now live
  /// on the parts rather than on the round.
  onPlanChange: (plan: RoundPlan) => void;
}) {
  const code = plansCode(plan);
  const questions = plansQuestions(plan);
  /// Choosing a tier fills in a duration for each PART that has none, but never
  /// overwrites one the organizer has already typed. Silently replacing a
  /// considered 20 with a suggested 45 is the kind of helpfulness people do not
  /// notice until the round is running.
  ///
  /// It used to fill one round-level box. Lengths belong to the parts now,
  /// because a round is timed per part — so the suggestion goes to each of
  /// them.
  const pickDifficulty = (difficulty: string) => {
    onChange({ ...values, difficulty });

    const suggested = SUGGESTED_MINUTES[difficulty];
    if (suggested) onPlanChange(prefillDurations(plan, suggested));
  };

  return (
    <>
      <fieldset className="mb-4 rounded-xl border border-line bg-surface-1 p-4">
        <legend className="px-1 text-[13px] font-medium text-ink-dim">Difficulty</legend>
        {/* The duration box that used to sit here is gone. A round is timed per
            part now, so there is nowhere for one round-level length to apply —
            the boxes are in "What this round holds", beside the counts. */}
        <p className="mb-3 text-[13px] text-ink-faint">
          Advisory. It suggests a time limit for each part of the round, filling in only the
          ones you have left blank, and is not enforced anywhere.
        </p>

        <div className="max-w-xs">
          <SelectField
            label="Difficulty tier"
            options={[{ value: '', label: 'No tier' }, ...asOptions(DIFFICULTIES)]}
            hint="Only suggests a length. Nothing is enforced."
            value={values.difficulty}
            onChange={(e) => pickDifficulty(e.target.value)}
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
      </fieldset>
    )}
    </>
  );
}
