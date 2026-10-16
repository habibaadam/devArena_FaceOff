'use client';

import { Field } from '@/components/ui/input';
import { SelectField } from '@/components/ui/select';
import { asOptions, DIFFICULTIES } from '@/lib/taxonomy';
import type { RoundType } from '@/lib/types';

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
  /// Minutes, as typed. Empty means untimed, which is every round today.
  durationMinutes: string;
  /// Empty means no tier.
  difficulty: string;
}

/// Only sends a key when the organizer actually typed something, so clearing a
/// box does not post a 0 the API would take literally.
export function scoringBody(values: RoundScoringValues, type: RoundType) {
  return {
    ...(values.attemptLimit ? { attemptLimit: Number(values.attemptLimit) } : {}),
    ...(type === 'MCQ' && values.negativeMarking
      ? { negativeMarking: Number(values.negativeMarking) }
      : {}),
    // Sent in seconds, which is what the round stores. The box is in minutes
    // because no organizer thinks about a round in seconds.
    ...(values.durationMinutes
      ? { durationSeconds: Number(values.durationMinutes) * 60 }
      : {}),
    ...(values.difficulty ? { difficulty: values.difficulty } : {}),
  };
}

export function RoundScoringFields({
  type,
  values,
  onChange,
}: {
  type: RoundType;
  values: RoundScoringValues;
  onChange: (values: RoundScoringValues) => void;
}) {
  /// Choosing a tier fills in a duration, but never overwrites one the
  /// organizer has already typed. Silently replacing a considered 20 with a
  /// suggested 45 is the kind of helpfulness people do not notice until the
  /// round is running.
  const pickDifficulty = (difficulty: string) => {
    const suggested = SUGGESTED_MINUTES[difficulty];
    onChange({
      ...values,
      difficulty,
      durationMinutes:
        values.durationMinutes || suggested === null || suggested === undefined
          ? values.durationMinutes
          : String(suggested),
    });
  };

  return (
    <>
      <fieldset className="mb-4 rounded-xl border border-line bg-surface-1 p-4">
        <legend className="px-1 text-[13px] font-medium text-ink-dim">Time limit</legend>
        <p className="mb-3 text-[13px] text-ink-faint">
          The clock starts when you start the round, not when it was scheduled. Leave the
          duration blank for an untimed round.
        </p>

        <div className="grid gap-4 sm:grid-cols-2">
          <SelectField
            label="Difficulty tier"
            options={[{ value: '', label: 'No tier' }, ...asOptions(DIFFICULTIES)]}
            hint="Only suggests a duration. Nothing is enforced."
            value={values.difficulty}
            onChange={(e) => pickDifficulty(e.target.value)}
          />

          <Field
            label="Duration (minutes)"
            type="number"
            min={1}
            max={480}
            placeholder="Untimed"
            hint="Participants are warned near the end, and unsubmitted code is sent automatically."
            value={values.durationMinutes}
            onChange={(e) => onChange({ ...values, durationMinutes: e.target.value })}
          />
        </div>
      </fieldset>

    <fieldset className="rounded-xl border border-line bg-surface-1 p-4">
      <legend className="px-1 text-[13px] font-medium text-ink-dim">Scoring rules</legend>
      <p className="mb-3 text-[13px] text-ink-faint">
        Both are optional and shown to participants before they answer. Leave blank for the
        default.
      </p>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field
          label="Attempt limit"
          type="number"
          min={1}
          max={50}
          placeholder="Unlimited"
          hint={
            type === 'MCQ'
              ? 'MCQ answers are already one-per-question, so this changes nothing here.'
              : 'Graded submissions per challenge. Running code stays free and unlimited.'
          }
          value={values.attemptLimit}
          onChange={(e) => onChange({ ...values, attemptLimit: e.target.value })}
        />

        {type === 'MCQ' && (
          <Field
            label="Negative marking"
            type="number"
            step="0.5"
            min={0}
            max={100}
            placeholder="0"
            hint="Points lost per wrong answer. Never more than the question is worth, and the round floors at zero."
            value={values.negativeMarking}
            onChange={(e) => onChange({ ...values, negativeMarking: e.target.value })}
          />
        )}
      </div>
    </fieldset>
    </>
  );
}
