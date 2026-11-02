import { Body, Controller, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { Roles } from '../common/decorators';
import { DryRunService } from './dry-run.service';
import { DryRunDto } from './dto/dry-run.dto';

/// Stateless code execution for organizer tools.
///
/// Two callers: verifying a question's reference solution during import, and the
/// Run and Submit buttons in the round preview. Both need real judge verdicts
/// with nothing persisted.
///
/// **Organizer-only, and that is load-bearing.** Every other path to Judge0 goes
/// through a submission, which requires a live round and a running attempt. This
/// one does not, so it is arbitrary code execution on demand. The sandbox is the
/// same one participants' code runs in (`enable_network: false`, capped CPU,
/// memory and processes), so the risk is not escape — it is one organizer
/// saturating the single shared Judge0 instance and starving a live round.
/// Hence the tight throttle rather than the default.
@Controller('execution')
@Roles(Role.ORGANIZER)
export class DryRunController {
  constructor(private readonly dryRun: DryRunService) {}

  /// Never returns a non-2xx for a code failure. A rejected or unreachable
  /// judge comes back as `{ available: false }`, because the caller has to tell
  /// that apart from a question whose tests genuinely fail, and an exception
  /// would collapse the two.
  @Post('dry-run')
  // 20 a minute. A preview Submit is one call; verifying a 24-question batch is
  // 24. Low enough that it cannot flood Judge0 during a live round, high enough
  // that an organizer working through a batch does not hit it.
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  run(@Body() dto: DryRunDto) {
    return this.dryRun.run(dto);
  }
}
