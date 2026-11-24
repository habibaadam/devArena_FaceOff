import { Role } from '@prisma/client';
import { ROLES_KEY } from '../common/decorators/roles.decorator';
import { ScoreAdjustmentsController } from './score-adjustments.controller';

describe('ScoreAdjustmentsController', () => {
  // A correction moves a published standing, so none of it is for participants.
  it.each(['create', 'list', 'remove'] as const)('%s is organizer-only', (method) => {
    const roles = Reflect.getMetadata(
      ROLES_KEY,
      ScoreAdjustmentsController.prototype[method],
    ) as Role[] | undefined;

    expect(roles).toEqual([Role.ORGANIZER]);
  });
});
