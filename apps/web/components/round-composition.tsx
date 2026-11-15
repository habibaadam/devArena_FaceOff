'use client';

import { Bug, Code2, ListChecks } from 'lucide-react';
import { Field } from '@/components/ui/input';
import type { ChallengeType, RoundSummary } from '@/lib/types';
import { cn } from '@/lib/cn';
import { questionSecondsBody, questionSecondsText } from '@/lib/question-seconds';

/// One planned part of a round: how many challenges, and how long it gets.
export interface PlannedPart {
  count: number;
  /// Minutes, as typed. **Empty means this part is untimed**, which is a
  /// setting rather than an absence — a round may hold untimed questions and a
  /// 45-minute coding problem, because difficulty need not match across kinds.
  durationMinutes: string;
  /// How many members of a team may attempt each challenge of this kind, as
  /// typed. Empty means uncapped.
  teamAttempts: string;
  /// Seconds per question, as typed, on the questions part only. Empty means no
  /// per-question clock. A late answer is still accepted but earns less.
  questionSeconds?: string;
}

/// Which kinds of challenge a round is planned to hold, and the terms for each.
///
/// A kind absent from the record is not part of the round. An empty plan means
/// nothing has been declared, which is not the same as "an empty round": it is
/// how every round created before this existed reads, and callers treat it as
/// "offer everything" rather than "offer nothing".
export type RoundPlan = Partial<Record<ChallengeType, PlannedPart>>;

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
  | 'mcqDurationSeconds'
  | 'codingDurationSeconds'
  | 'debuggingDurationSeconds'
  | 'mcqQuestionSeconds'
  | 'mcqTeamAttempts'
  | 'codingTeamAttempts'
  | 'debuggingTeamAttempts'
  | 'challengeCounts'
  | '_count'
>;

const minutesOf = (seconds: number | null | undefined) =>
  seconds ? String(Math.round(seconds / 60)) : '';

const numberOf = (value: number | null | undefined) => (value ? String(value) : '');

/// The round's declared plan, or its actual contents when it has none.
///
/// The fallback is what makes this safe to use on a round created before the
/// plan existed: such a round declares nothing, but it does hold challenges,
/// and reading it as "no kinds" would present an organizer with an edit form
/// claiming their populated round was empty.
export function planFromRound(round: PlannedFields): RoundPlan {
  const declared: RoundPlan = {};
  if (round.plannedMcqCount != null)
    declared.MCQ = {
      count: round.plannedMcqCount,
      durationMinutes: minutesOf(round.mcqDurationSeconds),
      teamAttempts: numberOf(round.mcqTeamAttempts),
      questionSeconds: questionSecondsText(round.mcqQuestionSeconds),
    };
  if (round.plannedCodingCount != null)
    declared.CODING = {
      count: round.plannedCodingCount,
      durationMinutes: minutesOf(round.codingDurationSeconds),
      teamAttempts: numberOf(round.codingTeamAttempts),
    };
  if (round.plannedDebuggingCount != null)
    declared.DEBUGGING = {
      count: round.plannedDebuggingCount,
      durationMinutes: minutesOf(round.debuggingDurationSeconds),
      teamAttempts: numberOf(round.debuggingTeamAttempts),
    };

  if (Object.keys(declared).length > 0) return declared;

  const actual: RoundPlan = {};
  for (const kind of PLAN_KINDS) {
    const held = round.challengeCounts?.[kind];
    if (!held) continue;
    actual[kind] = {
      count: held,
      durationMinutes: minutesOf(
        kind === 'MCQ'
          ? round.mcqDurationSeconds
          : kind === 'CODING'
            ? round.codingDurationSeconds
            : round.debuggingDurationSeconds,
      ),
      teamAttempts: numberOf(
        kind === 'MCQ'
          ? round.mcqTeamAttempts
          : kind === 'CODING'
            ? round.codingTeamAttempts
            : round.debuggingTeamAttempts,
      ),
    };
  }
  return actual;
}

/// Always sends all six keys, nulling the kinds that are not planned, so that
/// unchecking a kind on the edit form actually clears it. Sending only the
/// chosen ones would leave a dropped kind in place for ever.
///
/// A blank duration sends null, which is what makes "untimed" expressible.
export function planBody(plan: RoundPlan) {
  const seconds = (kind: ChallengeType) => {
    const typed = plan[kind]?.durationMinutes;
    if (plan[kind] === undefined || !typed) return null;
    return Number(typed) * 60;
  };

  const attempts = (kind: ChallengeType) => {
    const typed = plan[kind]?.teamAttempts;
    return plan[kind] === undefined || !typed ? null : Number(typed);
  };

  return {
    plannedMcqCount: plan.MCQ?.count ?? null,
    plannedCodingCount: plan.CODING?.count ?? null,
    plannedDebuggingCount: plan.DEBUGGING?.count ?? null,
    mcqDurationSeconds: seconds('MCQ'),
    mcqQuestionSeconds: plan.MCQ === undefined ? null : questionSecondsBody(plan.MCQ.questionSeconds),
    codingDurationSeconds: seconds('CODING'),
    debuggingDurationSeconds: seconds('DEBUGGING'),
    mcqTeamAttempts: attempts('MCQ'),
    codingTeamAttempts: attempts('CODING'),
    debuggingTeamAttempts: attempts('DEBUGGING'),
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

/// What the round will hold, and on what terms, asked before anything else.
///
/// This is the section that replaced the round's `type` dropdown, and it is a
/// different question: `type` asked "which one format is this round", and the
/// answer constrained every challenge attached to it. This asks what the round
/// is meant to contain and constrains nothing — it decides which form sections
/// are worth showing, which challenges the picker offers, and what the picker
/// counts "4 of 6 chosen" against.
///
/// Each part also carries its own time limit, because a round is timed per part
/// rather than as a whole. One clock for the round gave 15 questions and a bug
/// hunt 30 minutes between them.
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
      next[kind] = { count: 1, durationMinutes: '', teamAttempts: '' };
    } else {
      delete next[kind];
    }
    onChange(next);
  };

  const edit = (kind: ChallengeType, part: Partial<PlannedPart>) => {
    const current = plan[kind];
    if (!current) return;
    onChange({ ...plan, [kind]: { ...current, ...part } });
  };

  const setCount = (kind: ChallengeType, raw: string) => {
    // An empty box keeps the kind selected rather than dropping it: somebody
    // clearing the field to retype a number has not changed their mind about
    // what the round holds. It reads as 1 until they type something.
    const parsed = Number(raw);
    edit(kind, {
      count: raw === '' || Number.isNaN(parsed) ? 1 : Math.max(1, Math.min(100, parsed)),
    });
  };

  return (
    <fieldset className="rounded-xl border border-line bg-surface-1 p-4">
      <legend className="px-1 text-[13px] font-medium text-ink-dim">
        What this round holds
      </legend>
      <p className="mb-3 text-[13px] text-ink-faint">
        Mix these freely. Each part is timed on its own, and you can still attach anything you
        like later.
      </p>

      <div className="space-y-2">
        {PLAN_KINDS.map((kind) => {
          const part = plan[kind];
          const checked = part !== undefined;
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

              {part && (
                <div className="grid gap-4 border-t border-line/60 px-3 py-2.5 sm:grid-cols-3">
                  <Field
                    label="How many"
                    type="number"
                    min={1}
                    max={100}
                    hint="A target the picker counts against."
                    value={String(part.count)}
                    onChange={(e) => setCount(kind, e.target.value)}
                  />
                  <Field
                    label="Time limit (minutes)"
                    type="number"
                    min={1}
                    max={480}
                    placeholder="Untimed"
                    // Blank is a real answer, not a missing one. Each part gets
                    // its own clock, and leaving this empty means this part has
                    // none — which an organizer wants when the questions are
                    // reading practice and only the coding problem is raced.
                    hint="Blank for untimed."
                    value={part.durationMinutes}
                    onChange={(e) => edit(kind, { durationMinutes: e.target.value })}
                  />
                  {kind === 'MCQ' && (
                    <Field
                      label="Seconds per question"
                      type="number"
                      min={10}
                      max={300}
                      placeholder="No question clock"
                      hint="An answer after this still counts, but earns at most half the points. Blank for none."
                      value={part.questionSeconds ?? ''}
                      onChange={(e) => edit(kind, { questionSeconds: e.target.value })}
                    />
                  )}
                  <Field
                    label="Team attempts"
                    type="number"
                    min={1}
                    max={20}
                    placeholder="Uncapped"
                    // People, not submissions: the attempt limit below bounds
                    // one person's retries, and counting both would charge a
                    // member twice. Per challenge, so a cap of 1 on coding
                    // gives each problem one solver rather than giving one
                    // member all of them.
                    hint="Members who may take each one. Team rounds only."
                    value={part.teamAttempts}
                    onChange={(e) => edit(kind, { teamAttempts: e.target.value })}
                  />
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

      {Object.keys(plan).length > 1 && (
        <p className="mt-3 text-[13px] text-ink-faint">
          Participants start each part separately, in any order, one clock at a time.
        </p>
      )}
    </fieldset>
  );
}
