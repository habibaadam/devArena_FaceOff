import { ForbiddenException } from '@nestjs/common';
import {
  ChallengeType,
  ParticipationMode,
  SubmissionKind,
  SubmissionStatus,
} from '@prisma/client';
import { assertTeamAttemptsRemain, teamAttemptCap } from './team-attempts';
import type { PrismaService } from '../prisma/prisma.service';

const TEAM = [
  { userId: 'ama', user: { profile: { displayName: 'Ama Boateng' } } },
  { userId: 'kofi', user: { profile: { displayName: 'Kofi Mensah' } } },
  { userId: 'sara', user: { profile: { displayName: 'Sara Owusu' } } },
  { userId: 'yaw', user: { profile: { displayName: 'Yaw Darko' } } },
  { userId: 'adwoa', user: { profile: { displayName: 'Adwoa Asante' } } },
];

function build({
  caps = {},
  mode = ParticipationMode.TEAM,
  answeredBy = [] as string[],
  submittedBy = [] as string[],
  teamed = true,
}: {
  caps?: Partial<{
    mcqTeamAttempts: number | null;
    codingTeamAttempts: number | null;
    debuggingTeamAttempts: number | null;
  }>;
  mode?: ParticipationMode;
  answeredBy?: string[];
  submittedBy?: string[];
  teamed?: boolean;
} = {}) {
  const prisma = {
    teamMember: {
      findUnique: jest.fn().mockResolvedValue(teamed ? { teamId: 'team-1' } : null),
      findMany: jest.fn().mockResolvedValue(TEAM),
    },
    mCQAttempt: {
      findMany: jest.fn().mockResolvedValue(answeredBy.map((userId) => ({ userId }))),
    },
    submission: {
      findMany: jest.fn().mockResolvedValue(submittedBy.map((userId) => ({ userId }))),
    },
  } as unknown as PrismaService;

  const round = {
    id: 'r1',
    participationMode: mode,
    mcqTeamAttempts: null,
    codingTeamAttempts: null,
    debuggingTeamAttempts: null,
    ...caps,
  };

  return { prisma, round };
}

const check = (
  args: ReturnType<typeof build>,
  userId: string,
  // Annotated: a default of ChallengeType.MCQ narrows the parameter to that
  // literal, so passing CODING would not type-check.
  challengeType: ChallengeType = ChallengeType.MCQ,
) =>
  assertTeamAttemptsRemain(args.prisma, {
    round: args.round,
    challengeId: 'c1',
    challengeType,
    userId,
  });

describe('teamAttemptCap', () => {
  it('reads the column for each kind', () => {
    const round = {
      mcqTeamAttempts: 3,
      codingTeamAttempts: 1,
      debuggingTeamAttempts: null,
    };

    expect(teamAttemptCap(round, ChallengeType.MCQ)).toBe(3);
    expect(teamAttemptCap(round, ChallengeType.CODING)).toBe(1);
    // Uncapped, which is how every round behaved before this existed.
    expect(teamAttemptCap(round, ChallengeType.DEBUGGING)).toBeNull();
  });
});

/// The fair version of `Competition.maxTeamSize`: a team of five and a team of
/// two get the same number of shots at any one challenge, so size stops being
/// an advantage.
describe('assertTeamAttemptsRemain', () => {
  it('lets a member through while the team has slots left', async () => {
    const args = build({ caps: { mcqTeamAttempts: 3 }, answeredBy: ['ama', 'kofi'] });
    await expect(check(args, 'sara')).resolves.toBeUndefined();
  });

  it('refuses the fourth member when three have taken it', async () => {
    const args = build({
      caps: { mcqTeamAttempts: 3 },
      answeredBy: ['ama', 'kofi', 'sara'],
    });

    // A team of five does not get five chances at one question.
    await expect(check(args, 'yaw')).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('names the teammates who used the attempts', async () => {
    const args = build({
      caps: { mcqTeamAttempts: 2 },
      answeredBy: ['ama', 'kofi'],
    });

    // Without the names the team has to work out who covered it in a group
    // chat, while the clock runs.
    await expect(check(args, 'sara')).rejects.toThrow(/Ama Boateng, Kofi Mensah/);
  });

  it('counts people, not submissions', async () => {
    // Three submissions from one person is one slot. `attemptLimit` is what
    // bounds their own retries; charging them here as well would mean a second
    // try consumed a teammate's slot.
    const args = build({
      caps: { codingTeamAttempts: 2 },
      submittedBy: ['ama', 'ama', 'ama'],
    });

    await expect(check(args, 'kofi', ChallengeType.CODING)).resolves.toBeUndefined();
  });

  it('lets a member who already attempted keep going', async () => {
    const args = build({
      caps: { codingTeamAttempts: 1 },
      submittedBy: ['ama'],
    });

    // At the cap, but Ama is the one in it: she is spending her own attempt
    // limit, not a second team slot.
    await expect(check(args, 'ama', ChallengeType.CODING)).resolves.toBeUndefined();
    // Anyone else is refused.
    await expect(check(args, 'kofi', ChallengeType.CODING)).rejects.toThrow(/used up/i);
  });

  it('is uncapped when no cap is set', async () => {
    const args = build({ answeredBy: ['ama', 'kofi', 'sara', 'yaw', 'adwoa'] });
    await expect(check(args, 'yaw')).resolves.toBeUndefined();
  });

  it('does not apply on an INDIVIDUAL round', async () => {
    // Nothing to be fair between: an individual round scores each person for
    // themselves.
    const args = build({
      caps: { mcqTeamAttempts: 1 },
      mode: ParticipationMode.INDIVIDUAL,
      answeredBy: ['ama'],
    });

    await expect(check(args, 'kofi')).resolves.toBeUndefined();
  });

  it('does not apply on a HYBRID round', async () => {
    // A HYBRID round scores individuals as well, so refusing a member would
    // take away points that are theirs rather than the team's.
    const args = build({
      caps: { mcqTeamAttempts: 1 },
      mode: ParticipationMode.HYBRID,
      answeredBy: ['ama'],
    });

    await expect(check(args, 'kofi')).resolves.toBeUndefined();
  });

  it('does not apply to someone with no team', async () => {
    const args = build({
      caps: { mcqTeamAttempts: 1 },
      answeredBy: ['ama'],
      teamed: false,
    });

    await expect(check(args, 'nobody')).resolves.toBeUndefined();
  });

  it('caps each kind independently', async () => {
    // MCQ 3, coding 1: the question set can take three members and the coding
    // problem one, which is the whole point of setting them per kind.
    const args = build({
      caps: { mcqTeamAttempts: 3, codingTeamAttempts: 1 },
      answeredBy: ['ama', 'kofi'],
      submittedBy: ['ama'],
    });

    await expect(check(args, 'sara', ChallengeType.MCQ)).resolves.toBeUndefined();
    await expect(check(args, 'sara', ChallengeType.CODING)).rejects.toThrow(/used up/i);
  });

  it('falls back to a count when teammates have no display name', async () => {
    const args = build({ caps: { mcqTeamAttempts: 1 }, answeredBy: ['ghost'] });
    // An attempt from somebody not in the roster lookup: the message must still
    // say something true rather than naming nobody.
    await expect(check(args, 'ama')).rejects.toThrow(/1 of your teammates/);
  });

  it('does not count a submission that failed on the platform', async () => {
    // The comment in the guard promises this: a judge outage must not burn a
    // team's slot. Asserted on the query itself, because a mocked findMany
    // returns whatever it is told regardless of the filter.
    const args = build({ caps: { codingTeamAttempts: 1 } });

    await check(args, 'ama', ChallengeType.CODING);

    const findMany = (args.prisma as unknown as { submission: { findMany: jest.Mock } }).submission
      .findMany;
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          status: { not: SubmissionStatus.SYSTEM_ERROR },
        }),
      }),
    );
  });

  it('counts graded submissions only, not test runs', async () => {
    // Running code before submitting is free and unlimited, and the round rules
    // say so. Counting a run would spend the team's slot on a dry run.
    const args = build({ caps: { codingTeamAttempts: 1 } });

    await check(args, 'ama', ChallengeType.CODING);

    const findMany = (args.prisma as unknown as { submission: { findMany: jest.Mock } }).submission
      .findMany;
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ kind: SubmissionKind.SUBMIT }),
      }),
    );
  });

  it('asks only about the submitter\'s own teammates', async () => {
    // Never another team's rows: the refusal names people, and naming somebody
    // outside your team would leak who is on it.
    const args = build({ caps: { mcqTeamAttempts: 2 } });

    await check(args, 'ama');

    const findMany = (args.prisma as unknown as { mCQAttempt: { findMany: jest.Mock } }).mCQAttempt
      .findMany;
    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          userId: { in: ['ama', 'kofi', 'sara', 'yaw', 'adwoa'] },
        }),
      }),
    );
  });
});
