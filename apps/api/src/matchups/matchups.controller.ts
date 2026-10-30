import { Body, Controller, Get, Param, ParseUUIDPipe, Put, Query, UseGuards } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser, Roles } from '../common/decorators';
import { VerifiedEmailGuard } from '../auth/guards/verified-email.guard';
import { MatchupsService } from './matchups.service';
import { SetMatchupsDto } from './dto/matchup.dto';

@Controller('competitions/:competitionId/matchups')
@UseGuards(VerifiedEmailGuard)
export class MatchupsController {
  constructor(private readonly matchups: MatchupsService) {}

  /// Every fixture, for the organizer console and the signed-in board.
  /// `roundId` omitted returns fixtures for every round.
  @Get()
  list(
    @Param('competitionId', ParseUUIDPipe) competitionId: string,
    @Query('roundId') roundId?: string,
  ) {
    return this.matchups.list(competitionId, roundId ?? undefined);
  }

  /// The caller's own fixture, or null. Null is an ordinary answer: with an odd
  /// number of teams somebody is unpaired every round.
  @Get('mine')
  mine(
    @Param('competitionId', ParseUUIDPipe) competitionId: string,
    @CurrentUser('id') userId: string,
    @Query('roundId') roundId?: string,
  ) {
    return this.matchups.forParticipant(competitionId, userId, roundId ?? undefined);
  }

  /// Replaces the whole card for a round. Organizer only.
  @Put()
  @Roles(Role.ORGANIZER)
  set(
    @Param('competitionId', ParseUUIDPipe) competitionId: string,
    @Body() dto: SetMatchupsDto,
  ) {
    return this.matchups.set(competitionId, dto);
  }
}
