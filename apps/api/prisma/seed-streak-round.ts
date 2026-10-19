/**
 * A throwaway MCQ round for exercising the streak UI.
 *
 *   pnpm db:seed:streak <competition-slug-or-id>
 *
 * Creates a DRAFT round with revealMode IMMEDIATE, which is the only mode that
 * sends a verdict back per answer and therefore the only one a streak can be
 * built from. Six easy version-control questions, so three in a row is quick.
 *
 * Deliberately weight 0: it contributes nothing to anyone's final score even if
 * a real participant stumbles into it, and it leaves the competition's weight
 * budget untouched. Idempotent — running it twice does not make a second round.
 *
 * The competition must be named explicitly. Nothing here guesses which database
 * or which competition to write to.
 */
import { ChallengeType, Category, Difficulty, PrismaClient, RevealMode, RoundType } from '@prisma/client';

const prisma = new PrismaClient();

const ROUND_NAME = 'Streak test — version control';

/// Six questions, correct answers spread across the labels so a streak cannot
/// be run by picking A every time.
const QUESTIONS = [
  {
    title: 'Streak test: staging changes',
    prompt: 'Which command stages every modified and newly added file in the current directory for the next commit?',
    explanation: '`git add .` stages everything under the current path. `git commit -a` skips untracked files.',
    options: [
      ['A', 'git add .', true],
      ['B', 'git stage --all --force', false],
      ['C', 'git commit -a', false],
      ['D', 'git push --set-upstream', false],
    ],
  },
  {
    title: 'Streak test: fetch versus pull',
    prompt: 'Which command downloads new commits from the remote without changing your working branch?',
    explanation: '`git fetch` updates remote-tracking branches only. `git pull` is a fetch followed by a merge or rebase.',
    options: [
      ['A', 'git pull', false],
      ['B', 'git fetch', true],
      ['C', 'git clone --mirror', false],
      ['D', 'git checkout origin/main', false],
    ],
  },
  {
    title: 'Streak test: undoing a local commit',
    prompt: 'You committed to the wrong branch and have not pushed. Which command removes the commit but keeps its changes staged?',
    explanation: '`--soft` moves the branch pointer and leaves the index intact. `--hard` would discard the work.',
    options: [
      ['A', 'git reset --hard HEAD~1', false],
      ['B', 'git revert HEAD', false],
      ['C', 'git reset --soft HEAD~1', true],
      ['D', 'git clean -fd', false],
    ],
  },
  {
    title: 'Streak test: conflict markers',
    prompt: 'In a conflicted file, what does the section directly below `<<<<<<< HEAD` contain?',
    explanation: 'The first half is the version already on your current branch; the half after `=======` is the incoming one.',
    options: [
      ['A', 'The incoming change being merged in', false],
      ['B', 'The common ancestor of both versions', false],
      ['C', 'A backup Git made before merging', false],
      ['D', "The version on the branch you are currently on", true],
    ],
  },
  {
    title: 'Streak test: branching in one step',
    prompt: 'Which command creates a branch called `feature` and switches to it in a single step?',
    explanation: '`git switch -c` is the modern form; `git checkout -b feature` does the same thing.',
    options: [
      ['A', 'git switch -c feature', true],
      ['B', 'git branch feature', false],
      ['C', 'git switch feature', false],
      ['D', 'git merge feature', false],
    ],
  },
  {
    title: 'Streak test: what rebase does',
    prompt: 'Running `git rebase main` while on your feature branch has what effect?',
    explanation: 'Rebase replays your commits on top of the target branch, giving new commit hashes and a linear history.',
    options: [
      ['A', "It merges your branch into main", false],
      ['B', 'It replays your commits on top of main', true],
      ['C', 'It deletes commits that main does not have', false],
      ['D', 'It renames your branch to main', false],
    ],
  },
] as const;

async function main(): Promise<void> {
  const target = process.argv[2];

  if (!target) {
    console.error('Usage: pnpm db:seed:streak <competition-slug-or-id>');
    console.error('Refusing to guess which competition to add a round to.');
    process.exit(1);
  }

  const competition = await prisma.competition.findFirst({
    where: { OR: [{ slug: target }, { id: target }] },
    select: { id: true, name: true, slug: true, state: true },
  });

  if (!competition) {
    console.error(`No competition with slug or id "${target}".`);
    const all = await prisma.competition.findMany({ select: { slug: true, name: true } });
    console.error('Available:');
    for (const c of all) console.error(`  ${c.slug}  ${c.name}`);
    process.exit(1);
  }

  const existing = await prisma.round.findFirst({
    where: { competitionId: competition.id, name: ROUND_NAME },
    select: { id: true, state: true },
  });

  if (existing) {
    console.log(`Round already exists: ${existing.id} (${existing.state})`);
    console.log(`Nothing to do. Delete it first if you want a fresh one.`);
    printKey(existing.id);
    return;
  }

  // Appended after whatever is already there, so this cannot collide with an
  // existing round's position.
  const last = await prisma.round.findFirst({
    where: { competitionId: competition.id },
    orderBy: { orderIndex: 'desc' },
    select: { orderIndex: true },
  });

  const round = await prisma.round.create({
    data: {
      competitionId: competition.id,
      name: ROUND_NAME,
      description: 'Temporary round for testing the streak indicator. Weight 0 — scores nothing.',
      type: RoundType.MCQ,
      orderIndex: (last?.orderIndex ?? -1) + 1,
      weight: 0,
      revealMode: RevealMode.IMMEDIATE,
      durationSeconds: 600,
      attemptLimit: 1,
      negativeMarking: 0,
      difficulty: Difficulty.EASY,
    },
    select: { id: true },
  });

  const challengeIds: string[] = [];

  for (const q of QUESTIONS) {
    const found = await prisma.challenge.findFirst({
      where: { title: q.title, type: ChallengeType.MCQ },
      select: { id: true },
    });

    if (found) {
      challengeIds.push(found.id);
      continue;
    }

    const created = await prisma.challenge.create({
      data: {
        type: ChallengeType.MCQ,
        title: q.title,
        category: Category.GIT_GITHUB,
        difficulty: Difficulty.EASY,
        points: 10,
        isPublished: true,
        mcqQuestion: {
          create: {
            prompt: q.prompt,
            explanation: q.explanation,
            options: {
              create: q.options.map(([label, text, isCorrect], orderIndex) => ({
                label,
                text,
                isCorrect,
                orderIndex,
              })),
            },
          },
        },
      },
      select: { id: true },
    });

    challengeIds.push(created.id);
  }

  await prisma.roundChallenge.createMany({
    data: challengeIds.map((challengeId, orderIndex) => ({
      roundId: round.id,
      challengeId,
      orderIndex,
    })),
  });

  console.log(`Created "${ROUND_NAME}" in ${competition.name} (${competition.slug})`);
  console.log(`  round id      ${round.id}`);
  console.log(`  state         DRAFT — start it from the organizer page to play it`);
  console.log(`  reveal        IMMEDIATE`);
  console.log(`  clock         10 minutes`);
  console.log(`  weight        0 — contributes nothing to any final score`);
  console.log(`  questions     ${challengeIds.length}`);
  printKey(round.id);
}

function printKey(roundId: string): void {
  console.log('');
  console.log(`  play at  /rounds/${roundId}/mcq`);
  console.log('');
  console.log('  answer key, in order — first three give you the 3-streak:');
  QUESTIONS.forEach((q, i) => {
    const correct = q.options.find(([, , isCorrect]) => isCorrect)!;
    console.log(`    ${i + 1}. ${correct[0]} — ${correct[1]}`);
  });
}

main()
  .then(() => prisma.$disconnect())
  .catch(async (error) => {
    console.error(error);
    await prisma.$disconnect();
    process.exit(1);
  });
