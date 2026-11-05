import {
  Body,
  Delete,
  Controller,
  Get,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ChallengeType, Role } from '@prisma/client';
import { CurrentUser, Roles } from '../common/decorators';
import { VerifiedEmailGuard } from '../auth/guards/verified-email.guard';
import { ChallengesService } from './challenges.service';
import {
  CreateCodingChallengeDto,
  CreateDebuggingChallengeDto,
  CreateMCQChallengeDto,
  BulkPublishChallengesDto,
  PublishChallengeDto,
} from './dto/challenge.dto';

@Controller('challenges')
export class ChallengesController {
  constructor(private readonly challenges: ChallengesService) {}

  @Get()
  @Roles(Role.ORGANIZER)
  list(
    @Query('type', new ParseEnumPipe(ChallengeType, { optional: true }))
    type?: ChallengeType,
    // Validated, because an unparseable value reached Prisma as a uuid
    // comparison and raised P2023, which the exception filter does not map --
    // so a malformed query string answered 500 instead of 400.
    @Query('competitionId', new ParseUUIDPipe({ optional: true }))
    competitionId?: string,
  ) {
    return this.challenges.listForOrganizer(type, competitionId);
  }

  @Get(':id')
  @Roles(Role.ORGANIZER)
  findOne(@Param('id', ParseUUIDPipe) id: string) {
    return this.challenges.findOneForOrganizer(id);
  }

  // Participants reach challenge content only through a round, never directly,
  // so enrolment and round timing are always part of the authorization check.
  @Get(':id/in-round/:roundId')
  @UseGuards(VerifiedEmailGuard)
  findOneInRound(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('roundId', ParseUUIDPipe) roundId: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.challenges.findOneForParticipant(id, roundId, userId);
  }

  @Post('mcq')
  @Roles(Role.ORGANIZER)
  createMCQ(@Body() dto: CreateMCQChallengeDto) {
    return this.challenges.createMCQ(dto);
  }

  @Post('coding')
  @Roles(Role.ORGANIZER)
  createCoding(@Body() dto: CreateCodingChallengeDto) {
    return this.challenges.createCoding(dto);
  }

  @Post('debugging')
  @Roles(Role.ORGANIZER)
  createDebugging(@Body() dto: CreateDebuggingChallengeDto) {
    return this.challenges.createDebugging(dto);
  }

  @Delete(':id')
  @Roles(Role.ORGANIZER)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.challenges.remove(id);
  }

  /// Declared before the single-challenge route: `publish` is one segment and
  /// `:id/publish` is two, so they cannot collide, but reading them in this
  /// order makes that obvious rather than something to work out.
  @Patch('publish')
  @Roles(Role.ORGANIZER)
  setPublishedMany(@Body() dto: BulkPublishChallengesDto) {
    return this.challenges.setPublishedMany(dto);
  }

  @Patch(':id/publish')
  @Roles(Role.ORGANIZER)
  setPublished(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PublishChallengeDto,
  ) {
    return this.challenges.setPublished(id, dto);
  }
}
