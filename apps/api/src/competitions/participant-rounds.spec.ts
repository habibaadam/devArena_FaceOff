import { RoundState } from '@prisma/client';
import { CompetitionsService } from './competitions.service';
import type { PrismaService } from '../prisma/prisma.service';

/// Which rounds the participant's competition view asks the database for.
async function statesAskedFor(): Promise<RoundState[]> {
  const findFirst = jest.fn().mockResolvedValue(null);
  const prisma = { competition: { findFirst } } as unknown as PrismaService;
  const service = new CompetitionsService(prisma, {} as never, {} as never, {} as never);

  await service.findOneForParticipant('c1', 'u1').catch(() => undefined);

  return findFirst.mock.calls[0][0].select.rounds.where.state.in;
}

describe('the rounds a participant can see', () => {
  it('never includes a draft', async () => {
    expect(await statesAskedFor()).not.toContain(RoundState.DRAFT);
  });

  // Both come after a round has been revealed, so hiding them only made it
  // vanish from a participant's pages while paused or once results were final.
  it('keeps a round while it is paused and after it is finalized', async () => {
    expect(await statesAskedFor()).toEqual(
      expect.arrayContaining([RoundState.PAUSED, RoundState.FINALIZED]),
    );
  });
});
