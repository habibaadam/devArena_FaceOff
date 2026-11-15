import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { CurrentUser, Roles } from '../common/decorators';
import { IntegrityService } from './integrity.service';
import { RecordIntegrityEventsDto } from './dto/integrity.dto';

@Controller()
export class IntegrityController {
  constructor(private readonly integrity: IntegrityService) {}

  @Post('rounds/:id/integrity-events')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  @HttpCode(HttpStatus.OK)
  record(
    @CurrentUser('id') userId: string,
    @Param('id', ParseUUIDPipe) roundId: string,
    @Body() dto: RecordIntegrityEventsDto,
  ) {
    return this.integrity.record(userId, roundId, dto.events);
  }

  @Get('rounds/:id/integrity')
  @Roles(Role.ORGANIZER)
  summary(@Param('id', ParseUUIDPipe) roundId: string) {
    return this.integrity.summaryForRound(roundId);
  }

  @Patch('integrity-events/:id/waive')
  @Roles(Role.ORGANIZER)
  waive(@CurrentUser('id') organizerId: string, @Param('id', ParseUUIDPipe) eventId: string) {
    return this.integrity.waive(eventId, organizerId);
  }
}
