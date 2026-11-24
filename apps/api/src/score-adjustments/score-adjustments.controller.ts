import { Body, Controller, Delete, Get, Param, ParseUUIDPipe, Post } from '@nestjs/common';
import { Role } from '@prisma/client';
import { CurrentUser, Roles } from '../common/decorators';
import { ScoreAdjustmentsService } from './score-adjustments.service';
import { CreateScoreAdjustmentDto } from './dto/score-adjustment.dto';

@Controller()
export class ScoreAdjustmentsController {
  constructor(private readonly adjustments: ScoreAdjustmentsService) {}

  @Post('competitions/:id/score-adjustments')
  @Roles(Role.ORGANIZER)
  create(
    @CurrentUser('id') organizerId: string,
    @Param('id', ParseUUIDPipe) competitionId: string,
    @Body() dto: CreateScoreAdjustmentDto,
  ) {
    return this.adjustments.create(organizerId, competitionId, dto);
  }

  @Get('competitions/:id/score-adjustments')
  @Roles(Role.ORGANIZER)
  list(@Param('id', ParseUUIDPipe) competitionId: string) {
    return this.adjustments.list(competitionId);
  }

  @Delete('score-adjustments/:id')
  @Roles(Role.ORGANIZER)
  remove(
    @CurrentUser('id') organizerId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.adjustments.remove(organizerId, id);
  }
}
