import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { CompetitionState, RoundState } from '@prisma/client';
import { allowedTransitions, canTransition } from './competition-state';
import { PrismaService } from '../prisma/prisma.service';
import { CHALLENGE_TYPE_SELECT, countByType } from '../rounds/challenge-counts';
import { NotificationsService } from '../notifications/notifications.service';
import { TeamsService } from '../teams/teams.service';
import { StageActivity } from '../public/stage-activity';
import { competitionOpenForRegistration } from '../notifications/notification-templates';
import type { CreateCompetitionDto, UpdateCompetitionDto } from './dto/competition.dto';

// Rounds in DRAFT are invisible to participants: a round still being authored
// must not reveal its existence, name or timing before the organizer publishes it.
const PARTICIPANT_ROUND_STATES = [
  RoundState.SCHEDULED,
  RoundState.LIVE,
  RoundState.PAUSED,
  RoundState.COMPLETED,
  RoundState.FINALIZED,
  RoundState.ARCHIVED,
];

@Injectable()
export class CompetitionsService {
  private readonly logger = new Logger(CompetitionsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly notifications: NotificationsService,
    private readonly teams: TeamsService,
    private readonly stageActivity: StageActivity,
  ) {}

  async create(dto: CreateCompetitionDto) {
    this.assertRegistrationWindow(dto.registrationOpensAt, dto.registrationClosesAt);

    return this.prisma.competition.create({
      data: {
        name: dto.name,
        slug: dto.slug,
        description: dto.description,
        registrationOpensAt: dto.registrationOpensAt
          ? new Date(dto.registrationOpensAt)
          : null,
        registrationClosesAt: dto.registrationClosesAt
          ? new Date(dto.registrationClosesAt)
          : null,
        coverUrl: dto.coverUrl,
      },
    });
  }

  /// `actorId` is only used to keep the organizer out of their own
  /// announcement, so it is optional: it carries no authorization weight, and a
  /// caller without a user context should still be able to update. The role
  /// check lives on the route.
  async update(id: string, dto: UpdateCompetitionDto, actorId?: string) {
    const existing = await this.prisma.competition.findUnique({ where: { id } });
    if (!existing) throw new NotFoundException('Competition not found');

    this.assertRegistrationWindow(
      dto.registrationOpensAt ?? existing.registrationOpensAt?.toISOString(),
      dto.registrationClosesAt ?? existing.registrationClosesAt?.toISOString(),
    );

    // Compared against the stored state, not merely present: the organizer edit
    // form sends the current state with every PATCH, so testing `dto.state`
    // alone would refuse an ordinary name change on a live competition.
    if (dto.state && dto.state !== existing.state) {
      if (!canTransition(existing.state, dto.state)) {
        const allowed = allowedTransitions(existing.state);
        throw new ConflictException(
          `A competition cannot go from ${existing.state} to ${dto.state}. ` +
            `From here it can only become: ${allowed.join(', ') || 'nothing'}.`,
        );
      }
    }

    // Featuring is exclusive: at most one competition leads the platform, so
    // turning it on here turns it off everywhere else. Done in the same
    // transaction as the write, because two organizers featuring different
    // competitions at the same moment would otherwise leave both set, and every
    // reader takes the first match — meaning the front page would then depend
    // on row order again, which is the bug this flag exists to fix.
    const [updated] = await this.prisma.$transaction([
      this.prisma.competition.update({
        where: { id },
        data: {
          name: dto.name,
          description: dto.description,
          state: dto.state,
          coverUrl: dto.coverUrl,
          publicStandings: dto.publicStandings,
          featured: dto.featured,
          registrationOpensAt: dto.registrationOpensAt
            ? new Date(dto.registrationOpensAt)
            : undefined,
          registrationClosesAt: dto.registrationClosesAt
            ? new Date(dto.registrationClosesAt)
            : undefined,
          },
      }),
      // A no-op when `featured` is absent or false, so an ordinary save does
      // not touch any other row. The empty `in` is what makes it a no-op:
      // Prisma renders it as a false predicate, whereas a sentinel like
      // `id: ''` would be sent to Postgres as a uuid cast and fail.
      this.prisma.competition.updateMany({
        where:
          dto.featured === true
            ? { id: { not: id }, featured: true }
            : { id: { in: [] } },
        data: { featured: false },
      }),
    ]);

    if (dto.publicStandings === false || updated.state === CompetitionState.DRAFT) {
      this.stageActivity.unpublished(id);
    }

    // The transition *into* REGISTRATION, not merely a save that happens to
    // carry that state. An organizer editing the name of a competition already
    // open for registration sends `state: 'REGISTRATION'` with every PATCH, and
    // without this comparison each of those would be an opening announcement.
    //
    // `dedupeKey` would catch the repeat anyway; this avoids the pointless
    // platform-wide query in the first place.
    if (
      dto.state === CompetitionState.REGISTRATION &&
      existing.state !== CompetitionState.REGISTRATION
    ) {
      await this.announceRegistrationOpen(updated, actorId);
    }

    // Going live is the moment team membership stops changing, so it is also
    // the moment whoever entered alone needs a team to be scored in.
    if (dto.state === CompetitionState.LIVE && existing.state !== CompetitionState.LIVE) {
      await this.assignSoloTeams(id);
    }

    return updated;
  }

  /// Best effort, with the same contract as announceRegistrationOpen: the state
  /// change has already been written, so throwing here would report a failed
  /// transition that actually happened.
  ///
  /// A failure is loud rather than silent because it has a real consequence —
  /// solo entrants would be missing from the team standings. It is recoverable:
  /// the sweep is idempotent, and anyone enrolling afterwards runs it again.
  private async assignSoloTeams(competitionId: string): Promise<void> {
    try {
      await this.teams.ensureSoloTeams(competitionId);
    } catch (error) {
      this.logger.error(
        `Competition ${competitionId} went live but solo teams were not assigned: ${
          (error as Error).message
        }`,
      );
    }
  }

  /// Tells the whole platform that a competition is taking entrants.
  ///
  /// Best effort, including its own failures: opening registration is the
  /// organizer's instruction and must not fail because a fan-out did. Same
  /// contract as the round transitions and AuditService.record.
  private async announceRegistrationOpen(
    competition: { id: string; name: string },
    actorId?: string,
  ): Promise<void> {
    try {
      await this.notifications.notifyAllUsers(competitionOpenForRegistration(competition), {
        // The organizer who just pressed the button does not need telling.
        exceptUserId: actorId,
        excludeParticipantsOf: competition.id,
      });
    } catch (error) {
      this.logger.error(
        `Competition ${competition.id} opened for registration but nobody was notified: ${
          (error as Error).message
        }`,
      );
    }
  }

  /// Permanently remove a competition, and only while it is still a draft.
  ///
  /// A competition that has left DRAFT may already own rounds, submissions,
  /// score events and leaderboard standings, and deleting it would take a
  /// participant's recorded work with it. There is no undo, so the state check
  /// is the guard rail: ARCHIVED remains the way to retire a competition that
  /// actually ran. The restriction is enforced here rather than in the UI,
  /// because a hidden button is not an authorisation check.
  async remove(id: string) {
    const existing = await this.prisma.competition.findUnique({
      where: { id },
      select: { id: true, state: true },
    });

    if (!existing) throw new NotFoundException('Competition not found');

    // Asked of the data as well as the state. `state` is set by the same role
    // that calls this, so a check against it alone is a check against the
    // caller's own input — which is exactly how a finished competition could be
    // wound back to DRAFT and deleted.
    const [scoreEvents, startedRounds] = await Promise.all([
      this.prisma.scoreEvent.count({ where: { competitionId: id } }),
      this.prisma.round.count({
        where: { competitionId: id, state: { not: RoundState.DRAFT } },
      }),
    ]);

    if (scoreEvents > 0 || startedRounds > 0) {
      throw new ConflictException(
        'This competition has rounds or results recorded. Archive it instead to keep them.',
      );
    }

    if (existing.state !== CompetitionState.DRAFT) {
      throw new ConflictException(
        'Only a draft competition can be deleted. Archive this one instead to keep its results.',
      );
    }

    // Rounds, challenges links and participants cascade from the schema's
    // relations; a draft has no submissions or score events by definition.
    await this.prisma.competition.delete({ where: { id } });
  }

  /// Participants see only competitions that have left DRAFT.
  ///
  /// Featured first, then newest. The dashboard leads with the first row, which
  /// used to make "the current competition" whichever one happened to be
  /// created last.
  async listForParticipants() {
    return this.prisma.competition.findMany({
      where: { state: { not: CompetitionState.DRAFT } },
      orderBy: [{ featured: 'desc' }, { createdAt: 'desc' }],
      select: {
        id: true,
        slug: true,
        name: true,
        description: true,
        state: true,
        featured: true,
        registrationOpensAt: true,
        registrationClosesAt: true,
        coverUrl: true,
        _count: { select: { participants: true } },
      },
    });
  }

  async listForOrganizers() {
    return this.prisma.competition.findMany({
      orderBy: { createdAt: 'desc' },
      include: { _count: { select: { participants: true, rounds: true } } },
    });
  }

  async findOneForParticipant(id: string, userId: string) {
    const competition = await this.prisma.competition.findFirst({
      where: { id, state: { not: CompetitionState.DRAFT } },
      select: {
        id: true,
        slug: true,
        name: true,
        description: true,
        state: true,
        // So the dashboard can offer the audience link, and only when there is
        // actually something at the other end of it.
        publicStandings: true,
        featured: true,
        registrationOpensAt: true,
        registrationClosesAt: true,
        // Not sensitive, and the team panel needs it to show "n of N members"
        // and to tell someone a team is full before they try to join it.
        rounds: {
          where: { state: { in: PARTICIPANT_ROUND_STATES } },
          orderBy: { orderIndex: 'asc' },
          select: {
            id: true,
            name: true,
            description: true,
            state: true,
            orderIndex: true,
            startsAt: true,
            endsAt: true,
            // So the dashboard can say "45 minutes" about a round that has not
            // started yet, and count down once it has.
            durationSeconds: true,
            mcqDurationSeconds: true,
            codingDurationSeconds: true,
            debuggingDurationSeconds: true,
            difficulty: true,
            allowedLanguages: true,
            // A participant needs to know a round scores through their team
            // before it starts, not when their submission is refused.
            participationMode: true,
            _count: { select: { challenges: true } },
            challenges: CHALLENGE_TYPE_SELECT,
          },
        },
      },
    });

    if (!competition) throw new NotFoundException('Competition not found');

    const participation = await this.prisma.competitionParticipant.findUnique({
      where: { competitionId_userId: { competitionId: id, userId } },
      select: { joinedAt: true },
    });

    return {
      ...competition,
      // The raw link rows are replaced by their tally: the client needs to know
      // what the round holds, not to receive a row per challenge.
      rounds: competition.rounds.map(({ challenges, ...round }) => ({
        ...round,
        challengeCounts: countByType(challenges),
      })),
      joined: participation !== null,
      joinedAt: participation?.joinedAt ?? null,
    };
  }

  async findOneForOrganizer(id: string) {
    const competition = await this.prisma.competition.findUnique({
      where: { id },
      include: {
        rounds: {
          orderBy: { orderIndex: 'asc' },
          include: {
            _count: { select: { challenges: true } },
            challenges: CHALLENGE_TYPE_SELECT,
          },
        },
        _count: { select: { participants: true } },
      },
    });

    if (!competition) throw new NotFoundException('Competition not found');

    return {
      ...competition,
      rounds: competition.rounds.map(({ challenges, ...round }) => ({
        ...round,
        challengeCounts: countByType(challenges),
      })),
    };
  }

  async join(competitionId: string, userId: string) {
    const competition = await this.prisma.competition.findUnique({
      where: { id: competitionId },
      select: {
        id: true,
        state: true,
        registrationOpensAt: true,
        registrationClosesAt: true,
      },
    });

    if (!competition || competition.state === CompetitionState.DRAFT) {
      throw new NotFoundException('Competition not found');
    }

    if (
      competition.state === CompetitionState.COMPLETED ||
      competition.state === CompetitionState.ARCHIVED
    ) {
      throw new ForbiddenException('This competition has already finished');
    }

    const now = new Date();

    // Both messages name the moment. "Registration has not opened yet" left a
    // participant with no idea whether to wait five minutes or a week — and it
    // was especially baffling because the badge beside it said "Registration",
    // the state and the window being two different things that can disagree.
    //
    // The UI now hides the Join button in this case (see lib/registration.ts),
    // so reaching here means a stale page or a clock skew. The date is what
    // makes that self-explanatory rather than a contradiction.
    if (competition.registrationOpensAt && now < competition.registrationOpensAt) {
      throw new ForbiddenException(
        `Registration opens on ${formatUtc(competition.registrationOpensAt)}`,
      );
    }

    if (competition.registrationClosesAt && now > competition.registrationClosesAt) {
      throw new ForbiddenException(
        `Registration closed on ${formatUtc(competition.registrationClosesAt)}`,
      );
    }

    const already = await this.prisma.competitionParticipant.findUnique({
      where: { competitionId_userId: { competitionId, userId } },
      select: { id: true },
    });

    const participant = await this.prisma.competitionParticipant.upsert({
      where: { competitionId_userId: { competitionId, userId } },
      create: { competitionId, userId },
      update: {},
    });

    // Enrolling after the competition went live means the sweep has already
    // been and gone, so this entrant would otherwise never get a team.
    if (competition.state === CompetitionState.LIVE) {
      await this.assignSoloTeams(competitionId);
    }

    // After the solo-team sweep, so a late entrant already has the team the
    // announcement shows.
    if (!already) this.stageActivity.joined(competitionId, userId, participant.id);

    return { joined: true };
  }

  private assertRegistrationWindow(opensAt?: string | null, closesAt?: string | null): void {
    if (opensAt && closesAt && new Date(closesAt) <= new Date(opensAt)) {
      throw new BadRequestException('Registration must close after it opens');
    }
  }
}

/// A timestamp a participant can read, in UTC.
///
/// Raw ISO ("2026-10-15T09:43:00.000Z") is precise and unreadable. The server
/// does not know the caller's timezone, so UTC is stated explicitly rather than
/// implied — the frontend renders the same instant in local time, and this is
/// only reached when a page is stale.
function formatUtc(date: Date): string {
  const formatted = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'long',
    timeStyle: 'short',
    timeZone: 'UTC',
  }).format(date);

  return `${formatted} UTC`;
}
