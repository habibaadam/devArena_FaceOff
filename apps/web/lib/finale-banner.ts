import { isPartOpen } from './part-open';
import { formatClock } from './solving-model';
import type {
  AttemptPreview,
  AttemptSegment,
  ChallengeType,
  Competition,
  RoundState,
  RoundSummary,
} from './types';

const FINALE = /\bfinale\b/i;
const RAN: RoundState[] = ['COMPLETED', 'FINALIZED', 'ARCHIVED'];

export type FinaleStage = { kind: 'teaser' } | { kind: 'round'; round: RoundSummary } | null;

/// Which finale banner a participant gets, if any.
///
/// The organizer says so in words: "finale" in the competition's description
/// brings up the teaser, and "finale" in a round's name or description brings up
/// that round once it is scheduled. A draft round is never sent to a
/// participant, and the teaser names nothing even for an organizer, who is.
export function finaleStage(
  competition: Pick<Competition, 'state' | 'description' | 'rounds'>,
): FinaleStage {
  if (competition.state !== 'LIVE') return null;

  const isFinale = (r: RoundSummary) => FINALE.test(r.name) || FINALE.test(r.description ?? '');
  const inState = (state: RoundState) =>
    [...competition.rounds].sort((a, b) => a.orderIndex - b.orderIndex).find((r) => r.state === state);

  const underWay = inState('LIVE') ?? inState('PAUSED') ?? inState('SCHEDULED');
  if (underWay) return isFinale(underWay) ? { kind: 'round', round: underWay } : null;

  // A finale already run ends the teaser. Asked by state, because an organizer
  // is sent drafts too and a drafted finale has not happened.
  const hasRun = (r: RoundSummary) => RAN.includes(r.state);
  if (competition.rounds.some((r) => hasRun(r) && isFinale(r))) return null;

  return FINALE.test(competition.description ?? '') ? { kind: 'teaser' } : null;
}

const PART: Record<ChallengeType, { name: string; inSentence: string; one: string; many: string }> = {
  MCQ: { name: 'Multiple choice', inSentence: 'multiple choice', one: 'question', many: 'questions' },
  CODING: { name: 'Coding', inSentence: 'coding', one: 'problem', many: 'problems' },
  DEBUGGING: { name: 'Bug hunt', inSentence: 'the bug hunt', one: 'bug', many: 'bugs' },
};

export interface Gate {
  segment: ChallengeType;
  name: string;
  count: string;
  tone: 'locked' | 'open' | 'wait' | 'done';
  status: string;
  detail: string;
}

const msLeft = (part: AttemptSegment, now: number) =>
  part.attempt ? Date.parse(part.attempt.expiresAt) - now : 0;

const isOver = (part: AttemptSegment, now: number) =>
  part.closed || Boolean(part.attempt && (part.attempt.endedAt || msLeft(part, now) <= 0));

/// One gate per part of the round, for one participant. `now` is the server's
/// clock. This only describes: the server decides who may start what.
export function finaleGates(roundState: RoundState, preview: AttemptPreview, now: number): Gate[] {
  return preview.segments.map((part, index): Gate => {
    const { name, one, many } = PART[part.segment];
    const gate = (tone: Gate['tone'], status: string, detail: string): Gate => ({
      segment: part.segment,
      name,
      count: `${part.challengeCount} ${part.challengeCount === 1 ? one : many}`,
      tone,
      status,
      detail,
    });

    if (isOver(part, now)) {
      return part.attempt && !part.attempt.endedAt
        ? gate('done', 'Time is up', 'Your clock for this part has run out.')
        : gate('done', 'You have finished', 'Your work is in.');
    }
    if (roundState === 'PAUSED') return gate('locked', 'Paused', 'The organizer has paused the round.');
    if (roundState !== 'LIVE') {
      return gate(
        'locked',
        'Closed',
        index > 0 && preview.partsOrdered ? 'The organizer opens it later.' : 'Opens when the round starts.',
      );
    }
    if (!isPartOpen(preview, part.segment)) {
      return gate('locked', 'Closed', part.attempt ? 'The organizer closed this part.' : 'Not open right now.');
    }
    if (part.attempt) return gate('open', 'Your clock is running', `${formatClock(msLeft(part, now) / 1000)} left.`);

    const blockerAt = preview.segments.findIndex(
      (other) => other.segment === preview.runningSegment && !isOver(other, now),
    );
    if (blockerAt >= 0) {
      const blocker = preview.segments[blockerAt];
      if (isPartOpen(preview, blocker.segment)) {
        return gate('wait', `Finish gate ${blockerAt + 1} first`, 'It is open, but only one timed part can run at a time.');
      }
      // A closed part cannot be finished from its page, so only its clock frees the next one.
      return gate(
        'wait',
        'Not yet',
        `It can start when your ${PART[blocker.segment].inSentence} clock runs out, in ${formatClock(msLeft(blocker, now) / 1000)}.`,
      );
    }
    return gate(
      'open',
      'Open now',
      part.durationSeconds
        ? `Your ${Math.round(part.durationSeconds / 60)} minute clock starts when you do.`
        : 'This part is not timed.',
    );
  });
}

/// The rule that catches people out, or null when fewer than two parts are timed.
export function oneAtATimeLine(segments: AttemptSegment[]): string | null {
  const timed = segments.filter((s) => s.durationSeconds);
  if (timed.length < 2) return null;
  if (timed.length > 2) return 'Only one part is timed at a time. Finish one before you start the next.';
  return `Finish ${PART[timed[0].segment].inSentence} before you start ${PART[timed[1].segment].inSentence}.`;
}

/// The line under the round's name.
export function waitingLine(
  state: RoundState,
  startsAt: string | null,
  now: number,
): { text: string; clock: string | null } {
  if (state === 'LIVE') return { text: 'The finale is live', clock: null };
  if (state === 'PAUSED') return { text: 'The finale is paused', clock: null };

  const left = startsAt ? Math.floor((Date.parse(startsAt) - now) / 1000) : 0;
  if (left <= 0) return { text: "Waiting for the organizer's call", clock: null };

  const hours = Math.floor(left / 3600);
  const rest = formatClock(left % 3600);
  return { text: 'Starts in', clock: hours > 0 ? `${hours}:${rest}` : rest };
}
