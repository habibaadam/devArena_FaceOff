import type { ChallengeType, RoundSummary } from '@/lib/types';

/// The rules a participant is judged by, stated before they commit to anything.
///
/// Both of these used to exist only on the server: the first a participant heard
/// about an attempt cap was a 403 after their last try, and negative marking was
/// invisible until the score came back lower than the questions they got right.
/// Being scored by a rule you were never shown is the complaint this prevents.
///
/// Renders nothing when neither rule applies, so an ordinary round gains no
/// chrome for constraints it does not have.
/// `kinds` is which kinds of challenge this view covers, not the round's
/// format — a round holds challenges of any kind, so each rule is stated where
/// it can actually bite and nowhere else.
export function RoundRules({
  round,
  kinds,
}: {
  round: Pick<
    RoundSummary,
    | 'attemptLimit'
    | 'negativeMarking'
    | 'mcqQuestionSeconds'
    | 'mcqLateCapPercent'
    | 'participationMode'
    | 'mcqTeamAttempts'
    | 'codingTeamAttempts'
    | 'debuggingTeamAttempts'
  >;
  kinds: ChallengeType[];
}) {
  const penalty = Number(round.negativeMarking ?? 0);
  const attempts = round.attemptLimit ?? null;

  const rules: string[] = [];

  // The wording is about running code before submitting it, which does not
  // exist in a question — and the question card already says there is one
  // attempt, so repeating it in a warning box told a participant about a rule
  // that does not apply to what is in front of them.
  const hasCode = kinds.includes('CODING') || kinds.includes('DEBUGGING');

  if (attempts !== null && hasCode) {
    rules.push(
      attempts === 1
        ? 'One graded submission per challenge. Running your code first is free and unlimited.'
        : `${attempts} graded submissions per challenge. Running your code first is free and unlimited.`,
    );
  }

  // Negative marking is scored on MCQ answers only, so it is only a rule
  // where there are questions.
  if (penalty > 0 && kinds.includes('MCQ')) {
    rules.push(
      `A wrong answer costs ${penalty} point${penalty === 1 ? '' : 's'}. Your round score will not go below zero.`,
    );
  }

  // The per-question clock. Stated where the questions are, with what being late
  // costs, so the first a participant hears of it is not a shrunken score.
  if (round.mcqQuestionSeconds && kinds.includes('MCQ')) {
    const cap = round.mcqLateCapPercent ?? 50;
    rules.push(
      `Each question has ${round.mcqQuestionSeconds} seconds. An answer after that is still accepted but earns at most ${cap}% of the points.`,
    );
  }

  // How many of the team may take each challenge of a kind. TEAM rounds only,
  // which is where the server applies it.
  //
  // This is the rule this component was written for and did not yet state: a
  // participant's first notice of the cap was a 403 after somebody else had
  // used the last slot, with the clock running. Stated per kind, because the
  // cap is per kind and a round may hold several.
  if (round.participationMode === 'TEAM') {
    for (const kind of kinds) {
      const cap =
        kind === 'MCQ'
          ? round.mcqTeamAttempts
          : kind === 'CODING'
            ? round.codingTeamAttempts
            : round.debuggingTeamAttempts;

      if (!cap) continue;

      const thing =
        kind === 'MCQ' ? 'question' : kind === 'CODING' ? 'coding problem' : 'bug hunt';

      rules.push(
        cap === 1
          ? `One of your team may take each ${thing}. Check who has it before you start.`
          : `Up to ${cap} of your team may take each ${thing}.`,
      );
    }
  }

  if (rules.length === 0) return null;

  return (
    <aside className="mb-5 rounded-xl border border-warn/35 bg-warn/[0.07] px-4 py-3">
      <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-warn">
        How this round is scored
      </p>
      <ul className="mt-2 space-y-1">
        {rules.map((rule) => (
          <li key={rule} className="text-[14px] leading-relaxed text-ink-dim">
            {rule}
          </li>
        ))}
      </ul>
    </aside>
  );
}
