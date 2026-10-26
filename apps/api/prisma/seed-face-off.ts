/**
 * Creates the Software Engineering Face-Off competition.
 *
 *   pnpm db:seed:faceoff --draft   # create it as a draft, promote it yourself
 *   pnpm db:seed:faceoff            # create it already in REGISTRATION
 *   pnpm db:seed:faceoff --draft --opens 2026-11-07T09:00:00Z --closes 2026-11-20T18:00:00Z
 *
 * DRAFT is visible in the organizer console and invisible to participants:
 * `listForParticipants` filters it out, so nothing appears on anyone's
 * dashboard until you move it on. REGISTRATION with `registrationOpensAt` in
 * the FUTURE is the state that makes the hero read "Opening soon" with a
 * countdown and no register button.
 *
 * Everything else is left for the organizer to fill in later. Idempotent on the
 * slug, and it never edits a competition that already exists.
 */
import { CompetitionState, PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const SLUG = 'software-engineering-face-off';
const COVER = '/covers/software-engineering-face-off.jpg';

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

function when(value: string | undefined, fallbackDays: number): Date {
  if (value) {
    const parsed = new Date(value);
    if (Number.isNaN(parsed.getTime())) {
      console.error(`Could not read "${value}" as a date. Use an ISO value.`);
      process.exit(1);
    }
    return parsed;
  }
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + fallbackDays);
  return d;
}

async function main(): Promise<void> {
  const existing = await prisma.competition.findUnique({
    where: { slug: SLUG },
    select: { id: true, name: true, state: true, coverUrl: true, registrationOpensAt: true },
  });

  if (existing) {
    console.log(`Already exists: ${existing.name}`);
    console.log(`  id      ${existing.id}`);
    console.log(`  state   ${existing.state}`);
    console.log(`  cover   ${existing.coverUrl ?? '(none)'}`);
    console.log(`  opens   ${existing.registrationOpensAt?.toISOString() ?? '(unset)'}`);
    console.log('\nNothing changed. Edit it from the organizer pages.');
    return;
  }

  const draft = process.argv.includes('--draft');
  const opensAt = when(arg('opens'), 7);
  const closesAt = when(arg('closes'), 20);

  if (closesAt <= opensAt) {
    console.error('Registration must close after it opens.');
    process.exit(1);
  }

  const competition = await prisma.competition.create({
    data: {
      slug: SLUG,
      name: 'Software Engineering Face-Off',
      description:
        'Teams head to head across timed rounds. Every point is computed on the server, ' +
        'and solutions are graded against tests you never see.',
      state: draft ? CompetitionState.DRAFT : CompetitionState.REGISTRATION,
      registrationOpensAt: opensAt,
      registrationClosesAt: closesAt,
      maxTeamSize: 4,
      coverUrl: COVER,
    },
    select: { id: true, slug: true },
  });

  console.log('Created Software Engineering Face-Off');
  console.log(`  id       ${competition.id}`);
  console.log(`  slug     ${competition.slug}`);
  console.log(`  state    ${draft ? 'DRAFT' : 'REGISTRATION'}`);
  console.log(`  opens    ${opensAt.toISOString()}`);
  console.log(`  closes   ${closesAt.toISOString()}`);
  console.log(`  cover    ${COVER}`);
  console.log('');
  if (draft) {
    console.log('Visible in the organizer console only. Participants see nothing until you');
    console.log('move it to REGISTRATION, which the settings page will let you do.');
  } else {
    console.log('The hero reads "Opening soon" with a countdown until the opening date');
    console.log('passes, then switches to "Registration open" and shows the register button.');
  }
  console.log('');
  console.log('Rounds are deliberately not created — add them from the organizer pages.');
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
