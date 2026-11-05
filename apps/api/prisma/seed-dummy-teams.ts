/**
 * Fills a competition with dummy teams so the organizer pairing screen has
 * something to pair.
 *
 *   pnpm db:seed:teams --list
 *   pnpm db:seed:teams --competition faceoff-season-1
 *   pnpm db:seed:teams --competition <uuid> --teams 10 --members 3
 *   pnpm db:seed:teams --competition faceoff-season-1 --remove
 *
 * Add --remote to any of those when DATABASE_URL is not a local host.
 *
 * Every row it creates is marked: captains and members use @dummy.devarena.test
 * addresses and team codes start with DUMMY-, which is what `--remove` matches
 * on. That marking is the whole safety story — it is how the cleanup can be
 * certain it is deleting fixtures and not somebody's real team.
 *
 * Where it will run. A hostname cannot tell a development database from a
 * production one, so the script does not pretend otherwise:
 *
 *   - localhost runs with no ceremony.
 *   - An RDS host is refused outright. Production lives there.
 *   - Any other host — a managed development database, for instance — runs only
 *     with --remote, and prints the host and database it is about to seed first.
 *
 * The --remote flag is the point: nobody's host is written into this file, so
 * seeding a remote database is always a thing someone chose to do on purpose
 * rather than something the script decided was fine. The accounts it creates
 * share one well-known password, which is why that choice has to be deliberate.
 */
import { PrismaClient, Role } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import { MAX_TEAM_SIZE } from '../src/teams/team-size';

const prisma = new PrismaClient();

const DEV_PASSWORD = 'Competition2026';
const EMAIL_DOMAIN = 'dummy.devarena.test';
const CODE_PREFIX = 'DUMMY-';

/// Teams taking part in a competition.
///
/// Inlined rather than imported from src/: a seed script that reaches into
/// application internals breaks whenever they move. It mirrors
/// `teamsInCompetition` in src/teams/team-scope.ts — a team takes part when one
/// of its members has enrolled.
const inCompetition = (competitionId: string) => ({
  members: { some: { user: { participations: { some: { competitionId } } } } },
});

/// Named for an arena draw rather than generically, so a screenshot of the
/// pairing screen reads like a real card instead of "Team 1 vs Team 2".
const TEAM_NAMES = [
  'Kente Coders',
  'Adinkra Syntax',
  'Volta Runtime',
  'Accra Overflow',
  'Ashanti Compilers',
  'Takoradi Threads',
  'Kumasi Kernel',
  'Cape Coast Cache',
  'Tamale Tracebacks',
  'Sekondi Segfaults',
  'Elmina Endpoints',
  'Bolga Buffers',
];

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function count(name: string, fallback: number, max: number): number {
  const raw = arg(name);
  if (raw === undefined) return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > max) {
    console.error(`--${name} must be a whole number between 1 and ${max}.`);
    process.exit(1);
  }
  return n;
}

const LOCAL_HOSTS = ['localhost', '127.0.0.1', '::1'];

/// Hosts that are production by definition. Refused with no way to override,
/// because an override is exactly what a tired person reaches for at 1am.
const FORBIDDEN_HOST = /\.rds\.amazonaws\.com$/i;

/// Decides whether this database may be seeded, and says so out loud.
///
/// An unreadable DATABASE_URL is refused rather than assumed harmless: not
/// knowing where a write is going is the one case where guessing is worst.
function assertSeedable(): void {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('Refusing to seed a production database');
  }

  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set.');
    process.exit(1);
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    console.error('Could not read a host out of DATABASE_URL. Refusing to run.');
    process.exit(1);
  }

  const host = parsed.hostname;
  const database = parsed.pathname.replace(/^\//, '') || '(default)';

  if (FORBIDDEN_HOST.test(host)) {
    console.error(`DATABASE_URL points at "${host}", which is an RDS host.`);
    console.error('Production lives there. Refusing to run, and there is no flag for this.');
    process.exit(1);
  }

  if (LOCAL_HOSTS.includes(host)) return;

  if (!process.argv.includes('--remote')) {
    console.error(`DATABASE_URL points at "${host}", database "${database}".`);
    console.error('');
    console.error('That is not a local host, so this script will not write to it unless you');
    console.error('say so. If that really is your development database, re-run with --remote:');
    console.error('');
    console.error(`  pnpm db:seed:teams --competition <slug> --remote`);
    console.error('');
    console.error('It creates accounts sharing one well-known password, so check the host');
    console.error('and database above before you do.');
    process.exit(1);
  }

  console.log(`Using remote database "${database}" on ${host} (--remote given).`);
}

async function findCompetition(key: string) {
  const competition = await prisma.competition.findFirst({
    where: { OR: [{ slug: key }, ...(/^[0-9a-f-]{36}$/i.test(key) ? [{ id: key }] : [])] },
    select: { id: true, name: true, slug: true },
  });
  if (!competition) {
    console.error(`No competition matches "${key}". Pass a slug or an id.`);
    process.exit(1);
  }
  return competition;
}

/// Every competition with its id, slug and how many teams it already holds.
///
/// This exists because two competitions in this repo's own seed data are called
/// "Software Engineering Face-Off" and "Software Engineering Face-Off — Season
/// 1". Seeding one and opening the other is an easy mistake and looks exactly
/// like the seed having silently failed.
async function list(): Promise<void> {
  const competitions = await prisma.competition.findMany({
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      slug: true,
      name: true,
      state: true,
    },
  });

  if (competitions.length === 0) {
    console.log('No competitions exist yet. Run pnpm db:seed or pnpm db:seed:faceoff first.');
    return;
  }

  console.log('');
  for (const competition of competitions) {
    // Two counts rather than a `_count` on the competition: teams are not a
    // relation of a competition any more, they are derived from enrolment.
    const [teams, dummies] = await Promise.all([
      prisma.team.count({ where: inCompetition(competition.id) }),
      prisma.team.count({
        where: { ...inCompetition(competition.id), code: { startsWith: CODE_PREFIX } },
      }),
    ]);
    console.log(`${competition.name}`);
    console.log(`  id     ${competition.id}`);
    console.log(`  slug   ${competition.slug}`);
    console.log(`  state  ${competition.state}`);
    console.log(`  teams  ${teams}` + (dummies > 0 ? ` (${dummies} dummy)` : ''));
    console.log('');
  }
  console.log('The id is the one in the organizer console URL:');
  console.log('  /admin/competitions/<id>');
}

async function remove(competitionId: string): Promise<void> {
  const teams = await prisma.team.findMany({
    where: { ...inCompetition(competitionId), code: { startsWith: CODE_PREFIX } },
    select: { id: true, name: true },
  });
  if (teams.length === 0) {
    console.log('No dummy teams to remove.');
    return;
  }
  // Teams go first: TeamMember and Matchup both cascade from the team, so this
  // also clears any fixture the dummy teams appeared in.
  await prisma.team.deleteMany({ where: { id: { in: teams.map((t) => t.id) } } });
  await prisma.user.deleteMany({ where: { email: { endsWith: `@${EMAIL_DOMAIN}` } } });
  console.log(`Removed ${teams.length} dummy team(s) and their accounts:`);
  for (const team of teams) console.log(`  ${team.name}`);
}

async function main(): Promise<void> {
  assertSeedable();

  if (process.argv.includes('--list')) {
    await list();
    return;
  }

  const key = arg('competition');
  if (!key) {
    console.error('Pass --competition <slug-or-id>, or --list to see what exists.');
    process.exit(1);
  }

  const competition = await findCompetition(key);
  console.log(`${competition.name}  (${competition.slug})`);

  if (process.argv.includes('--remove')) {
    await remove(competition.id);
    return;
  }

  const teamCount = count('teams', 8, TEAM_NAMES.length);
  // Capped by the platform ceiling, not by the competition. maxTeamSize is
  // retired, and seeding past MAX_TEAM_SIZE produced teams the app would then
  // refuse to let anyone join.
  const perTeam = count('members', 3, MAX_TEAM_SIZE);
  const passwordHash = await bcrypt.hash(DEV_PASSWORD, 12);

  for (let t = 0; t < teamCount; t += 1) {
    const name = TEAM_NAMES[t];
    const slug = name.toLowerCase().replace(/[^a-z]+/g, '-');
    const code = `${CODE_PREFIX}${String(t + 1).padStart(2, '0')}`;

    const members = [];
    for (let m = 0; m < perTeam; m += 1) {
      members.push(
        await prisma.user.upsert({
          where: { email: `${slug}-${m + 1}@${EMAIL_DOMAIN}` },
          update: {},
          create: {
            email: `${slug}-${m + 1}@${EMAIL_DOMAIN}`,
            passwordHash,
            role: Role.PARTICIPANT,
            emailVerified: true,
            profile: {
              create: { displayName: `${name} ${m + 1}`, country: 'Ghana' },
            },
          },
          select: { id: true },
        }),
      );
    }

    // Keyed on the name alone, which is now unique platform-wide. Seeding a
    // second competition therefore reuses these same teams rather than making
    // a parallel set — which is the point of teams carrying across
    // competitions, and worth seeing in the seed data.
    const team = await prisma.team.upsert({
      where: { name },
      update: {},
      create: { name, code, captainId: members[0].id },
      select: { id: true },
    });

    for (const member of members) {
      await prisma.teamMember.upsert({
        where: { teamId_userId: { teamId: team.id, userId: member.id } },
        update: {},
        create: { teamId: team.id, userId: member.id },
      });

      // Enrolment, which this script never did: a team belonged to a
      // competition by column, so its members did not have to have entered.
      // Taking part is now derived from enrolment, so without this the dummy
      // teams would not appear in the competition at all.
      await prisma.competitionParticipant.upsert({
        where: {
          competitionId_userId: { competitionId: competition.id, userId: member.id },
        },
        update: {},
        create: { competitionId: competition.id, userId: member.id },
      });
    }

    console.log(`  ${name.padEnd(20)} ${code}  ${perTeam} member(s)`);
  }

  const total = await prisma.team.count({ where: inCompetition(competition.id) });
  console.log('');
  console.log(`${teamCount} dummy team(s) ready. ${total} team(s) in the competition in all.`);
  console.log(`Sign in as any member with the password ${DEV_PASSWORD}.`);
  console.log('');
  console.log('Pair them from the organizer console: Admin → the competition → Matchups.');
  console.log('Clean up afterwards with --remove.');
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
