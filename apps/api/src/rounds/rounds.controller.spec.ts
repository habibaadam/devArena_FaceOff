import { Role } from '@prisma/client';
import { RoundsController } from './rounds.controller';
import type { RoundsService } from './rounds.service';
import type { RoundPreviewService } from './round-preview.service';
import type { StagePresence } from '../public/stage-presence';
import type { AuthenticatedUser } from '../common/decorators';
import { ROLES_KEY } from '../common/decorators/roles.decorator';

function setup(enrolled: boolean, openedRound: jest.Mock = jest.fn()) {
  const round = { id: 'round-1', competitionId: 'comp-1', enrolled };
  const rounds = {
    findOneForParticipant: jest.fn().mockResolvedValue(round),
    findOneForOrganizer: jest.fn().mockResolvedValue({ id: 'round-1' }),
  };
  const presence = { loggedIn: jest.fn(), openedRound };
  const controller = new RoundsController(
    rounds as unknown as RoundsService,
    {} as RoundPreviewService,
    presence as unknown as StagePresence,
  );
  return { controller, presence, round };
}

const participant = { id: 'user-1', role: Role.PARTICIPANT } as AuthenticatedUser;

describe('RoundsController GET rounds/:id stage presence', () => {
  it('announces an enrolled participant opening the round, response unchanged', async () => {
    const { controller, presence, round } = setup(true);
    await expect(controller.findOne('round-1', participant)).resolves.toBe(round);
    expect(presence.openedRound).toHaveBeenCalledWith('comp-1', 'user-1');
  });

  it('announces nothing for someone not enrolled', async () => {
    const { controller, presence } = setup(false);
    await controller.findOne('round-1', participant);
    expect(presence.openedRound).not.toHaveBeenCalled();
  });

  it('announces nothing for an organizer', async () => {
    const { controller, presence } = setup(true);
    await controller.findOne('round-1', { id: 'org', role: Role.ORGANIZER } as AuthenticatedUser);
    expect(presence.openedRound).not.toHaveBeenCalled();
  });

  it('still serves the round when the announcement throws', async () => {
    const { controller, round } = setup(
      true,
      jest.fn().mockImplementation(() => {
        throw new Error('stage down');
      }),
    );
    await expect(controller.findOne('round-1', participant)).resolves.toBe(round);
  });
});

describe('RoundsController POST rounds/:id/open-part', () => {
  it('is organizer-only, so a participant cannot open a part for themselves', () => {
    const roles = Reflect.getMetadata(
      ROLES_KEY,
      RoundsController.prototype.openPart,
    ) as Role[] | undefined;

    expect(roles).toEqual([Role.ORGANIZER]);
  });
});

describe('RoundsController POST rounds/:id/close-part', () => {
  it('is organizer-only, so a participant cannot close a part', () => {
    const roles = Reflect.getMetadata(
      ROLES_KEY,
      RoundsController.prototype.closePart,
    ) as Role[] | undefined;

    expect(roles).toEqual([Role.ORGANIZER]);
  });
});
