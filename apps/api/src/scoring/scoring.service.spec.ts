import { Logger } from '@nestjs/common';
import { RoundState, ScoreSource } from '@prisma/client';
import { ScoringService, type RecordScoreInput } from './scoring.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { LeaderboardService } from '../leaderboard/leaderboard.service';
import type { StageActivity } from '../public/stage-activity';

const input: RecordScoreInput = {
  competitionId: 'comp-1',
  roundId: 'r1',
  userId: 'u1',
  challengeId: 'ch1',
  source: ScoreSource.CODING,
  rawScore: 1,
  maxRawScore: 1,
  roundWeight: 1,
  roundMaxPoints: 10,
  timeToSolveMs: 1000,
};

function build(state: RoundState) {
  const order: string[] = [];
  const upsert = jest.fn().mockImplementation(async () => {
    order.push('upsert');
    return { id: 'score-1' };
  });
  const prisma = {
    round: { findUnique: jest.fn().mockResolvedValue({ state }) },
    scoreEvent: { upsert },
  } as unknown as PrismaService;
  const leaderboard = { invalidate: jest.fn() } as unknown as LeaderboardService;
  const stage = {
    scored: jest.fn().mockImplementation(() => order.push('scored')),
    joined: jest.fn(),
    started: jest.fn(),
    unpublished: jest.fn(),
  };
  const service = new ScoringService(prisma, leaderboard, stage as unknown as StageActivity);
  return { service, stage, upsert, order };
}

describe('ScoringService.record — audience stream', () => {
  it('announces the score once, after the upsert', async () => {
    const { service, stage, order } = build(RoundState.LIVE);

    await service.record(input);

    expect(stage.scored).toHaveBeenCalledTimes(1);
    expect(stage.scored).toHaveBeenCalledWith('comp-1', 'score-1');
    expect(order).toEqual(['upsert', 'scored']);
  });

  it.each([RoundState.FINALIZED, RoundState.ARCHIVED])(
    'announces nothing when a %s round refuses the write',
    async (state) => {
      jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
      const { service, stage, upsert } = build(state);

      await expect(service.record(input)).resolves.toBeNull();

      expect(upsert).not.toHaveBeenCalled();
      expect(stage.scored).not.toHaveBeenCalled();
    },
  );
});
