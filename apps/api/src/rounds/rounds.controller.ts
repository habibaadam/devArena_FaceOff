import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { ChallengeType, Role, RoundState } from '@prisma/client';
import { UseGuards } from '@nestjs/common';
import { CurrentUser, Roles, type AuthenticatedUser } from '../common/decorators';
import { ROLE_RANK } from '../auth/guards/roles.guard';
import { VerifiedEmailGuard } from '../auth/guards/verified-email.guard';
import { RoundsService } from './rounds.service';
import { RoundPreviewService } from './round-preview.service';
import { StagePresence } from '../public/stage-presence';
import {
  CreateRoundDto,
  SetRoundChallengesDto,
  SetRoundWeightDto,
  UpdateRoundDto,
} from './dto/round.dto';
import { PreviewRunDto } from './dto/round-preview.dto';

@Controller()
export class RoundsController {
  constructor(
    private readonly rounds: RoundsService,
    private readonly previewRuns: RoundPreviewService,
    private readonly presence: StagePresence,
  ) {}

  @Post('competitions/:competitionId/rounds')
  @Roles(Role.ORGANIZER)
  create(
    @Param('competitionId', ParseUUIDPipe) competitionId: string,
    @Body() dto: CreateRoundDto,
  ) {
    return this.rounds.create(competitionId, dto);
  }

  @Get('rounds/:id')
  async findOne(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (ROLE_RANK[user.role] >= ROLE_RANK[Role.ORGANIZER]) {
      return this.rounds.findOneForOrganizer(id);
    }
    const round = await this.rounds.findOneForParticipant(id, user.id);
    if (round.enrolled) {
      try {
        this.presence.openedRound(round.competitionId, user.id);
      } catch {
        // The round page must load whatever the stage does.
      }
    }
    return round;
  }

  /// What starting would cost, without starting. The round page needs to show
  /// "you will have 30 minutes" BEFORE the button is pressed.
  @Get('rounds/:id/attempt')
  @UseGuards(VerifiedEmailGuard)
  attempt(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.rounds.attemptPreview(id, user.id);
  }

  /// Starts this participant's clock for one part of the round. Idempotent:
  /// pressing it twice, or refreshing mid-part, returns the attempt already
  /// running rather than handing out a second deadline.
  ///
  /// `segment` is required. A round's parts are timed separately, so there is
  /// no such thing as starting "the round" any more.
  @Post('rounds/:id/attempt')
  @HttpCode(HttpStatus.OK)
  @UseGuards(VerifiedEmailGuard)
  startAttempt(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('segment', new ParseEnumPipe(ChallengeType)) segment: ChallengeType,
  ) {
    return this.rounds.startAttempt(id, user.id, segment);
  }

  /// Ends a part early, so the next one can be started.
  ///
  /// Only one part is timed at a time, so somebody who finishes the questions
  /// in ten of their thirty minutes would otherwise be held there. Answering
  /// the last question closes the part by itself; this is the door for a part
  /// they do not intend to finish.
  @Post('rounds/:id/attempt/finish')
  @HttpCode(HttpStatus.OK)
  @UseGuards(VerifiedEmailGuard)
  finishSegment(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser() user: AuthenticatedUser,
    @Query('segment', new ParseEnumPipe(ChallengeType)) segment: ChallengeType,
  ) {
    return this.rounds.finishSegment(id, user.id, segment);
  }

  /// `?type=` narrows the manifest to one kind of challenge, which is how each
  /// workspace asks for only its own. Omitted, it returns the whole round,
  /// which is what the hub lists.
  @Get('rounds/:id/challenge-ids')
  @UseGuards(VerifiedEmailGuard)
  challengeIds(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
    @Query('type', new ParseEnumPipe(ChallengeType, { optional: true }))
    type?: ChallengeType,
  ) {
    return this.rounds.challengeIdsForParticipant(id, userId, type);
  }

  /// The round as a participant would receive it, for an organizer to read
  /// before anyone competes on it.
  ///
  /// Organizer-only and read-only. It writes nothing: no attempt, no submission,
  /// no score event. Distinct from `GET rounds/:id`, which returns the
  /// organizer's own view of the round's configuration; this returns the
  /// participant's view of its content.
  @Get('rounds/:id/preview')
  @Roles(Role.ORGANIZER)
  preview(
    @Param('id', ParseUUIDPipe) id: string,
    @CurrentUser('id') userId: string,
  ) {
    return this.rounds.previewForOrganizer(id, userId);
  }

  /// What "fill at random" may pick for this round.
  @Get('rounds/:id/draw-pool')
  @Roles(Role.ORGANIZER)
  drawPool(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.drawPool(id);
  }

  /// Trial run from the preview, against the visible cases only.
  @Post('rounds/:id/preview/run')
  @Roles(Role.ORGANIZER)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  previewRun(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PreviewRunDto,
  ) {
    return this.previewRuns.run(id, dto);
  }

  /// Graded run from the preview, against every case including hidden ones.
  /// Persists nothing: no submission row, no score event.
  @Post('rounds/:id/preview/submit')
  @Roles(Role.ORGANIZER)
  @Throttle({ default: { limit: 30, ttl: 60_000 } })
  previewSubmit(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PreviewRunDto,
  ) {
    return this.previewRuns.submit(id, dto);
  }

  @Patch('rounds/:id')
  @Roles(Role.ORGANIZER)
  update(@Param('id', ParseUUIDPipe) id: string, @Body() dto: UpdateRoundDto) {
    return this.rounds.update(id, dto);
  }

  @Post('rounds/:id/challenges')
  @Roles(Role.ORGANIZER)
  setChallenges(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetRoundChallengesDto,
  ) {
    return this.rounds.setChallenges(id, dto);
  }

  @Post('rounds/:id/schedule')
  @Roles(Role.ORGANIZER)
  schedule(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.transition(id, RoundState.SCHEDULED);
  }

  @Post('rounds/:id/start')
  @Roles(Role.ORGANIZER)
  start(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.transition(id, RoundState.LIVE);
  }

  /// Opens one part of a round that runs its parts one at a time. Only open
  /// parts can be started or submitted to. Other open parts stay open.
  @Post('rounds/:id/open-part')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.ORGANIZER)
  openPart(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('segment', new ParseEnumPipe(ChallengeType)) segment: ChallengeType,
  ) {
    return this.rounds.openPart(id, segment);
  }

  /// Closes one part. A participant's clock keeps running, but they can no
  /// longer start the part or submit to it, so closing a part mid-way costs them
  /// the rest of their time on it. Nothing already submitted is touched.
  @Post('rounds/:id/close-part')
  @HttpCode(HttpStatus.OK)
  @Roles(Role.ORGANIZER)
  closePart(
    @Param('id', ParseUUIDPipe) id: string,
    @Query('segment', new ParseEnumPipe(ChallengeType)) segment: ChallengeType,
  ) {
    return this.rounds.closePart(id, segment);
  }

  @Post('rounds/:id/end')
  @Roles(Role.ORGANIZER)
  end(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.transition(id, RoundState.COMPLETED);
  }

  @Post('rounds/:id/pause')
  @Roles(Role.ORGANIZER)
  pause(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.transition(id, RoundState.PAUSED);
  }

  @Post('rounds/:id/resume')
  @Roles(Role.ORGANIZER)
  resume(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.transition(id, RoundState.LIVE);
  }

  /// Locks the round's scores. Separate from ending it, because an organizer
  /// usually wants to review results before declaring them final.
  @Post('rounds/:id/finalize')
  @Roles(Role.ORGANIZER)
  finalize(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.transition(id, RoundState.FINALIZED);
  }

  /// Weight is scoring policy, not round content, so it stays editable after a
  /// round goes live — unlike PATCH /rounds/:id. Rewrites every score already
  /// recorded for the round so the leaderboard stays consistent.
  @Patch('rounds/:id/weight')
  @Roles(Role.ORGANIZER)
  setWeight(@Param('id', ParseUUIDPipe) id: string, @Body() dto: SetRoundWeightDto) {
    return this.rounds.setWeight(id, dto.weight);
  }

  /// Steps a finalized round back to COMPLETED so a mistake in a published
  /// result can be corrected and the round re-finalized.
  ///
  /// This reopens SCORING, not submissions: the round does not become LIVE, so
  /// nobody can add work after seeing the standings. Named `unlock` rather than
  /// reusing `end`, because "end a round that already ended" would read as a
  /// no-op at the call site and hide what is actually happening.
  @Post('rounds/:id/unlock')
  @Roles(Role.ORGANIZER)
  unlock(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.transition(id, RoundState.COMPLETED);
  }

  @Post('rounds/:id/archive')
  @Roles(Role.ORGANIZER)
  archive(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.transition(id, RoundState.ARCHIVED);
  }

  /// Draft and scheduled rounds only. The service rejects anything that has
  /// opened, because it may own submissions and score events.
  @Delete('rounds/:id')
  @Roles(Role.ORGANIZER)
  @HttpCode(HttpStatus.NO_CONTENT)
  remove(@Param('id', ParseUUIDPipe) id: string) {
    return this.rounds.remove(id);
  }
}
