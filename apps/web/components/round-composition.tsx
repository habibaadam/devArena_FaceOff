'use client';

import { Bug, Code2, ListChecks } from 'lucide-react';
import { Field } from '@/components/ui/input';
import type { ChallengeType, RoundSummary } from '@/lib/types';
import { cn } from '@/lib/cn';

/// Which kinds of challenge a round is planned to hold, and how many of each.
///
/// A kind absent from the record is not part of the round. An empty plan means
/// nothing has been declared, which is not the same as "an empty round": it is
/// how every round created before this existed reads, and callers treat it as
/// "offer everything" rather than "offer nothing".
export type RoundPlan = Partial<Record<ChallengeType, number>>;

export const PLAN_KINDS: readonly ChallengeType[] = ['MCQ', 'CODING', 'DEBUGGING'];

const KIND_LABEL: Record<ChallengeType, string> = {
  MCQ: 'Questions',
  CODING: 'Coding problems',
  DEBUGGING: 'Bug hunts',
};

const KIND_HINT: Record<ChallengeType, string> = {
  MCQ: 'Multiple choice, one answer each. Answer reveal and negative marking apply to these.',
  CODING: 'Write a solution from a starter file. Graded against test cases by the judge.',
  DEBUGGING: 'Find and repair broken code until the tests pass. Also judged.',
};

const KIND_ICON: Record<ChallengeType, typeof Code2> = {
  MCQ: ListChecks,
  CODING: Code2,
  DEBUGGING: Bug,
};

type PlannedFields = Pick<
  RoundSummary,
  | 'plannedMcqCount'
  | 'plannedCodingCount'
  | 'plannedDebuggingCount'
  | 'challengeCounts'
  | '_count'
>;

/// The round's declared plan, or its actual contents when it has none.
///
/// The fallback is what makes this safe to use on a round created before the
/// plan existed: such a round declares nothing, but it does hold challenges,
/// and reading it as "no kinds" would present an organizer with an edit form
/// claiming their populated round was empty.
export function planFromRound(round: PlannedFields): RoundPlan {
  const declared: RoundPlan = {};
  if (round.plannedMcqCount != null) declared.MCQ = round.plannedMcqCount;
  if (round.plannedCodingCount != null) declared.CODING = round.plannedCodingCount;
  if (round.plannedDebuggingCount != null) declared.DEBUGGING = round.plannedDebuggingCount;

  if (Object.keys(declared).length > 0) return declared;

  const actual: RoundPlan = {};
  for (const kind of PLAN_KINDS) {
    const held = round.challengeCounts?.[kind];
    if (held) actual[kind] = held;
  }
  return actual;
}

/// Always sends all three keys, nulling the kinds that are not planned, so that
/// unchecking a kind on the edit form actually clears it. Sending only the
/// chosen ones would leave a dropped kind in place for ever.
export function planBody(plan: RoundPlan) {
  return {
    plannedMcqCount: plan.MCQ ?? null,
    plannedCodingCount: plan.CODING ?? null,
    plannedDebuggingCount: plan.DEBUGGING ?? null,
  };
}

/// Whether the plan involves code, and so whether allowed languages and the
/// attempt cap are rules this round can apply at all.
///
/// An undeclared plan counts as yes. The alternative hides the language picker
/// from somebody who simply has not filled this section in yet, and a round
/// with no languages hands participants an editor they cannot submit from.
export function plansCode(plan: RoundPlan): boolean {
  if (Object.keys(plan).length === 0) return true;
  return plan.CODING !== undefined || plan.DEBUGGING !== undefined;
}

/// Likewise for questions, which is what negative marking and answer reveal
/// apply to.
export function plansQuestions(plan: RoundPlan): boolean {
  if (Object.keys(plan).length === 0) return true;
  return plan.MCQ !== undefined;
}

/// What the round will hold, asked before anything else.
///
/// This is the section that replaced the round's `type` dropdown, and it is a
/// different question: `type` asked "which one format is this round", and the
/// answer constrained every challenge attached to it. This asks what the round
/// is meant to contain and constrains nothing — it decides which form sections
/// are worth showing, which challenges the picker offers, and what the picker
/// counts "4 of 6 chosen" against.
export function RoundComposition({
  plan,
  onChange,
}: {
  plan: RoundPlan;
  onChange: (plan: RoundPlan) => void;
}) {
  const toggle = (kind: ChallengeType) => {
    const next = { ...plan };
    if (next[kind] === undefined) {
      next[kind] = 1;
    } else {
      delete next[kind];
    }
    onChange(next);
  };

  const setCount = (kind: ChallengeType, raw: string) => {
    // An empty box keeps the kind selected rather than dropping it: somebody
    // clearing the field to retype a number has not changed their mind about
    // what the round holds. It reads as 1 until they type something.
    const parsed = Number(raw);
    onChange({
      ...plan,
      [kind]: raw === '' || Number.isNaN(parsed) ? 1 : Math.max(1, Math.min(100, parsed)),
    });
  };

  return (
    <fieldset className="rounded-xl border border-line bg-surface-1 p-4">
      <legend className="px-1 text-[13px] font-medium text-ink-dim">
        What this round holds
      </legend>
      <p className="mb-3 text-[13px] text-ink-faint">
        A round may mix these freely. What you choose here decides which options this form
        asks about and which challenges the picker offers you — it is a plan, not a
        restriction, so you can still attach anything later.
      </p>

      <div className="space-y-2">
        {PLAN_KINDS.map((kind) => {
          const count = plan[kind];
          const checked = count !== undefined;
          const Icon = KIND_ICON[kind];

          return (
            <div
              key={kind}
              className={cn(
                'rounded-lg border transition-colors duration-150',
                checked ? 'border-brand bg-brand/[0.07]' : 'border-line',
              )}
            >
              <label className="flex cursor-pointer items-start gap-2.5 px-3 py-2.5">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => toggle(kind)}
                  className="mt-0.5 size-4 shrink-0 accent-[var(--color-brand)]"
                />
                <Icon
                  aria-hidden
                  size={16}
                  strokeWidth={1.7}
                  className={cn('mt-0.5 shrink-0', checked ? 'text-brand' : 'text-ink-faint')}
                />
                <span className="min-w-0">
                  <span className="block text-[14px] text-ink">{KIND_LABEL[kind]}</span>
                  <span className="mt-0.5 block text-[13px] leading-relaxed text-ink-faint">
                    {KIND_HINT[kind]}
                  </span>
                </span>
              </label>

              {checked && (
                <div className="border-t border-line/60 px-3 py-2.5">
                  <div className="max-w-44">
                    <Field
                      label="How many"
                      type="number"
                      min={1}
                      max={100}
                      hint="A target the picker counts against."
                      value={String(count)}
                      onChange={(e) => setCount(kind, e.target.value)}
                    />
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {Object.keys(plan).length === 0 && (
        <p className="mt-2.5 text-[13px] text-warn">
          Choose at least one, or the challenge picker has nothing to narrow down.
        </p>
      )}
    </fieldset>
  );
}
