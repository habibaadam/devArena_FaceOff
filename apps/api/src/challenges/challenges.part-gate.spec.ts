import { ForbiddenException } from '@nestjs/common';
import { ChallengeType, RoundState } from '@prisma/client';
import { ChallengesService } from './challenges.service';
import type { PrismaService } from '../prisma/prisma.service';

const { MCQ, CODING } = ChallengeType;

/// A participant read of one challenge, with the round set up to open its parts
/// one at a time. The content query and the question-clock stamp are spied on
/// because the point of the gate is that neither may run for a closed part.
function build({
  type = CODING as ChallengeType,
  partsOrdered = true,
  openSegments = [] as ChallengeType[],
}: { type?: ChallengeType; partsOrdered?: boolean; openSegments?: ChallengeType[] } = {}) {
  const stamp = jest.fn().mockResolvedValue([{ openedAt: new Date() }]);
  const content = jest.fn().mockResolvedValue({
    id: 'challenge-1',
    type,
    title: 'T',
    mcqQuestion: { id: 'mq-1', prompt: 'p', codeSnippet: null, options: [{ id: 'o1', label: 'A', text: 'x' }] },
  });
  const prisma = {
    roundChallenge: {
      findUnique: jest.fn().mockResolvedValue({
        challenge: { type },
        round: {
          id: 'round-1',
          competitionId: 'comp-1',
          state: RoundState.LIVE,
          startsAt: new Date(Date.now() - 60_000),
          endsAt: null,
          mcqQuestionSeconds: 40,
          partsOrdered,
          openSegments,
        },
      }),
    },
    competitionParticipant: { findUnique: jest.fn().mockResolvedValue({ id: 'cp-1' }) },
    challenge: { findUnique: content },
    $queryRaw: stamp,
  } as unknown as PrismaService;
  return { service: new ChallengesService(prisma), content, stamp };
}

describe('reading a challenge in a round that opens its parts one at a time', () => {
  it('refuses a challenge in a part that is not open, and reads no content', async () => {
    const { service, content } = build({ type: CODING, openSegments: [MCQ] });

    await expect(service.findOneForParticipant('challenge-1', 'round-1', 'user-1')).rejects.toThrow(
      ForbiddenException,
    );
    // Neither the statement nor the options may be fetched for a closed part.
    expect(content).not.toHaveBeenCalled();
  });

  it('does not start a question clock for a part that is not open', async () => {
    // Otherwise a participant could open every question early and start its clock.
    const { service, stamp } = build({ type: MCQ, openSegments: [CODING] });

    await expect(service.findOneForParticipant('challenge-1', 'round-1', 'user-1')).rejects.toThrow(
      /not open yet/i,
    );
    expect(stamp).not.toHaveBeenCalled();
  });

  it('refuses everything while nothing has been opened', async () => {
    const { service } = build({ type: MCQ, openSegments: [] });
    await expect(service.findOneForParticipant('challenge-1', 'round-1', 'user-1')).rejects.toThrow(
      /not open yet/i,
    );
  });

  it('serves a challenge in an open part', async () => {
    const { service, content } = build({ type: CODING, openSegments: [MCQ, CODING] });

    await expect(service.findOneForParticipant('challenge-1', 'round-1', 'user-1')).resolves.toBeDefined();
    expect(content).toHaveBeenCalledTimes(1);
  });

  it('serves everything on a round that does not open parts one at a time', async () => {
    const { service } = build({ type: CODING, partsOrdered: false, openSegments: [] });
    await expect(service.findOneForParticipant('challenge-1', 'round-1', 'user-1')).resolves.toBeDefined();
  });
});
