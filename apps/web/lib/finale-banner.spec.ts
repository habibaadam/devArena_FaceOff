import { finaleGates, finaleStage, oneAtATimeLine, waitingLine } from './finale-banner';
import type { AttemptPreview, AttemptSegment, ChallengeType, RoundSummary } from './types';

const round = (over: Partial<RoundSummary>): RoundSummary =>
  ({ id: 'r', name: 'Round', description: null, state: 'SCHEDULED', orderIndex: 0, startsAt: null, endsAt: null, ...over }) as RoundSummary;

const competition = (rounds: RoundSummary[], description: string | null = 'The finale is here.') => ({
  state: 'LIVE' as const,
  description,
  rounds,
});

describe('finaleStage', () => {
  const past = round({ id: 'r1', state: 'FINALIZED', name: 'Round 1' });

  it('teases before the finale is scheduled, giving away nothing', () => {
    expect(finaleStage(competition([past]))).toEqual({ kind: 'teaser' });
  });

  it('shows nothing early unless the competition says it has reached the finale', () => {
    expect(finaleStage(competition([past], 'A season of rounds.'))).toBeNull();
  });

  it.each(['SCHEDULED', 'LIVE', 'PAUSED'] as const)('shows the round once it is %s', (state) => {
    const last = round({ id: 'r3', orderIndex: 2, state, description: 'Round 3 is the finale.' });
    expect(finaleStage(competition([past, last]))).toEqual({ kind: 'round', round: last });
  });

  it('reads the word in the round name too, whatever its case', () => {
    const last = round({ name: 'FINALE: Under Attack' });
    expect(finaleStage(competition([last], null))).toEqual({ kind: 'round', round: last });
  });

  it('keeps the normal banner while some other round is under way', () => {
    expect(finaleStage(competition([round({ state: 'LIVE', name: 'Round 2' })]))).toBeNull();
  });

  it('prefers the live round to one scheduled after it', () => {
    const live = round({ id: 'a', state: 'LIVE', name: 'Round 2', orderIndex: 1 });
    const next = round({ id: 'b', name: 'Finale', orderIndex: 2 });
    expect(finaleStage(competition([next, live]))).toBeNull();
  });

  it.each(['COMPLETED', 'FINALIZED', 'ARCHIVED'] as const)('does not tease again once the finale is %s', (state) => {
    expect(finaleStage(competition([past, round({ name: 'The finale', state })]))).toBeNull();
  });

  // An organizer is sent every round, drafts included. A drafted finale has not
  // run, so they see what participants see.
  it('shows the organizer the teaser while the finale is still a draft', () => {
    const rounds = [
      round({ id: 'r1', state: 'DRAFT', name: 'Round One - Fundamentals' }),
      round({ id: 'r2', state: 'COMPLETED', name: 'Networking And Security', orderIndex: 1 }),
      round({ id: 'r3', state: 'DRAFT', name: 'Round 3', description: 'It is the finale', orderIndex: 2 }),
    ];
    expect(finaleStage(competition(rounds))).toEqual({ kind: 'teaser' });
  });

  it('does not take "finally" for the finale', () => {
    expect(finaleStage(competition([past], 'Finally, a finalists list.'))).toBeNull();
  });

  it('shows nothing for a competition that is not live', () => {
    expect(finaleStage({ ...competition([past]), state: 'COMPLETED' })).toBeNull();
  });
});

describe('finaleGates', () => {
  const NOW = Date.parse('2026-11-28T11:00:00Z');
  const at = (ms: number) => new Date(NOW + ms).toISOString();

  const part = (segment: ChallengeType, over: Partial<AttemptSegment> = {}): AttemptSegment => ({
    segment,
    challengeCount: segment === 'MCQ' ? 40 : 2,
    durationSeconds: segment === 'MCQ' ? 2700 : 2400,
    attempt: null,
    wouldExpireAt: null,
    closed: false,
    ...over,
  });
  const running = (segment: ChallengeType, leftMs: number): AttemptSegment =>
    part(segment, {
      attempt: { id: 'a', roundId: 'r', userId: 'u', segment, startedAt: at(-1000), expiresAt: at(leftMs), endedAt: null },
    });
  const preview = (
    segments: AttemptSegment[],
    openSegments: ChallengeType[],
    runningSegment: ChallengeType | null = null,
  ): AttemptPreview => ({ segments, openSegments, runningSegment, partsOrdered: true, serverNow: at(0) });

  const both = [part('MCQ'), part('DEBUGGING')];
  const brief = (gates: ReturnType<typeof finaleGates>) => gates.map((g) => [g.tone, g.status]);

  it('names each part and counts what the round holds', () => {
    expect(finaleGates('SCHEDULED', preview(both, []), NOW).map((g) => [g.name, g.count])).toEqual([
      ['Multiple choice', '40 questions'],
      ['Bug hunt', '2 bugs'],
    ]);
  });

  it('keeps both gates closed before the round starts', () => {
    const gates = finaleGates('SCHEDULED', preview(both, []), NOW);
    expect(brief(gates)).toEqual([['locked', 'Closed'], ['locked', 'Closed']]);
    expect(gates[1].detail).toBe('The organizer opens it later.');
  });

  it('shows an open part as ready, with the length of its clock', () => {
    const [first, second] = finaleGates('LIVE', preview(both, ['MCQ']), NOW);
    expect([first.status, first.detail]).toEqual(['Open now', 'Your 45 minute clock starts when you do.']);
    expect(second.status).toBe('Closed');
  });

  it('counts down a running part', () => {
    const [first] = finaleGates('LIVE', preview([running('MCQ', 525_000), part('DEBUGGING')], ['MCQ'], 'MCQ'), NOW);
    expect([first.tone, first.status, first.detail]).toEqual(['open', 'Your clock is running', '08:45 left.']);
  });

  it('says why an open bug hunt cannot be started yet', () => {
    const [, second] = finaleGates(
      'LIVE',
      preview([running('MCQ', 60_000), part('DEBUGGING')], ['MCQ', 'DEBUGGING'], 'MCQ'),
      NOW,
    );
    expect([second.tone, second.status]).toEqual(['wait', 'Finish gate 1 first']);
  });

  it('does not tell anyone to finish a part that has been closed on them', () => {
    const [first, second] = finaleGates(
      'LIVE',
      preview([running('MCQ', 60_000), part('DEBUGGING')], ['DEBUGGING'], 'MCQ'),
      NOW,
    );
    expect(first.detail).toBe('The organizer closed this part.');
    expect([second.status, second.detail]).toEqual([
      'Not yet',
      'It can start when your multiple choice clock runs out, in 01:00.',
    ]);
  });

  it('treats an ended part as finished and frees the next one', () => {
    const done = running('MCQ', 60_000);
    done.attempt!.endedAt = at(-10);
    const gates = finaleGates('LIVE', preview([{ ...done, closed: true }, part('DEBUGGING')], ['MCQ', 'DEBUGGING']), NOW);
    expect(brief(gates)).toEqual([['done', 'You have finished'], ['open', 'Open now']]);
  });

  it('notices a clock running out between two reads of the server', () => {
    const [first, second] = finaleGates(
      'LIVE',
      preview([running('MCQ', -1), part('DEBUGGING')], ['MCQ', 'DEBUGGING'], 'MCQ'),
      NOW,
    );
    expect([first.status, second.status]).toEqual(['Time is up', 'Open now']);
  });

  it('closes every unfinished gate while the round is paused', () => {
    expect(brief(finaleGates('PAUSED', preview(both, ['MCQ']), NOW))).toEqual([
      ['locked', 'Paused'],
      ['locked', 'Paused'],
    ]);
  });

  it('leaves every part open in a round that does not open them one at a time', () => {
    const open = { ...preview(both, []), partsOrdered: false };
    expect(brief(finaleGates('LIVE', open, NOW))).toEqual([['open', 'Open now'], ['open', 'Open now']]);
  });

  it('states the one clock rule only when there are two clocks to confuse', () => {
    expect(oneAtATimeLine(both)).toBe('Finish multiple choice before you start the bug hunt.');
    expect(oneAtATimeLine([part('MCQ', { durationSeconds: null }), part('DEBUGGING')])).toBeNull();
    expect(oneAtATimeLine([part('MCQ'), part('CODING'), part('DEBUGGING')])).toBe(
      'Only one part is timed at a time. Finish one before you start the next.',
    );
  });
});

describe('waitingLine', () => {
  const NOW = Date.parse('2026-11-28T09:00:00Z');

  it('counts down to a start time that is still ahead', () => {
    expect(waitingLine('SCHEDULED', '2026-11-28T11:00:05Z', NOW)).toEqual({ text: 'Starts in', clock: '2:00:05' });
  });

  it.each([null, '2026-11-28T08:00:00Z'])('waits for the organizer when the start is %s', (startsAt) => {
    expect(waitingLine('SCHEDULED', startsAt, NOW)).toEqual({ text: "Waiting for the organizer's call", clock: null });
  });

  it('says when the finale is live or paused', () => {
    expect(waitingLine('LIVE', null, NOW).text).toBe('The finale is live');
    expect(waitingLine('PAUSED', null, NOW).text).toBe('The finale is paused');
  });
});
