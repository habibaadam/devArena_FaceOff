export type SolvingPart = 'CODING' | 'DEBUGGING';

export interface SolvingProblem {
  id: string;
  title: string;
  statement: string;
  inputFormat: string | null;
  outputFormat: string | null;
  constraints: string | null;
  /// One visible test, the same one a participant sees. Null when there is none.
  sample: { input: string; output: string } | null;
  /// Every test the problem is graded on, visible or not. A count, nothing more.
  totalTests: number;
}

export interface SolvingInput {
  part: SolvingPart;
  problems: SolvingProblem[];
  teams: { id: string; name: string; avatarUrl: string | null }[];
  /// What Run recorded, one row per person per problem. Counts only.
  stats: { teamId: string; challengeId: string; bestPassed: number; runs: number; lastRunAt: Date }[];
  /// Graded submissions, as counts.
  submissions: {
    teamId: string;
    challengeId: string;
    passedTests: number;
    totalTests: number;
    submittedAt: Date;
  }[];
  /// When each member started the open part.
  starts: { teamId: string; startedAt: Date }[];
  now: Date;
}

export interface SolvingCell {
  problemId: string;
  passed: number;
  attempts: number;
  lastRunSecondsAgo: number | null;
  solved: boolean;
}

export interface SolvingTeam {
  teamId: string;
  name: string;
  avatarUrl: string | null;
  minutesUsed: number | null;
  problems: SolvingCell[];
}

export interface Solving {
  part: SolvingPart;
  problems: SolvingProblem[];
  teams: SolvingTeam[];
}

/// What the audience sees of a coding or debugging part: the problems, and for
/// each team how far along it is on each.
///
/// Counts only, by construction. The inputs carry no source code, no output,
/// no hidden test and no person, so there is nothing here to leak. A person's
/// id never enters: stats and submissions are already folded to their team.
export function buildSolving(input: SolvingInput): Solving {
  const totals = new Map(input.problems.map((p) => [p.id, p.totalTests]));

  const teams = input.teams.map((team): SolvingTeam => {
    const starts = input.starts.filter((s) => s.teamId === team.id);
    const earliest = starts.length ? Math.min(...starts.map((s) => s.startedAt.getTime())) : null;

    return {
      teamId: team.id,
      name: team.name,
      avatarUrl: team.avatarUrl,
      minutesUsed: earliest === null ? null : Math.max(0, Math.floor((input.now.getTime() - earliest) / 60_000)),
      problems: input.problems.map((problem): SolvingCell => {
        const stats = input.stats.filter((s) => s.teamId === team.id && s.challengeId === problem.id);
        const subs = input.submissions.filter((s) => s.teamId === team.id && s.challengeId === problem.id);
        const total = totals.get(problem.id) ?? 0;

        const best = Math.max(
          0,
          ...stats.map((s) => s.bestPassed),
          ...subs.map((s) => s.passedTests),
        );
        const lastAt = Math.max(
          0,
          ...stats.map((s) => s.lastRunAt.getTime()),
          ...subs.map((s) => s.submittedAt.getTime()),
        );

        return {
          problemId: problem.id,
          passed: Math.min(best, total),
          attempts: stats.reduce((n, s) => n + s.runs, 0) + subs.length,
          lastRunSecondsAgo: lastAt === 0 ? null : Math.max(0, Math.round((input.now.getTime() - lastAt) / 1000)),
          solved: total > 0 && subs.some((s) => s.passedTests >= total),
        };
      }),
    };
  });

  return { part: input.part, problems: input.problems, teams };
}

/// Which part the stage should show problems for, or null when there is nothing
/// to show.
///
/// A round that opens its parts one at a time follows the organizer's open parts. Otherwise
/// anyone can work on any part, so the coding problems are shown, then the bug
/// hunt. A question set never has a problem to put on screen.
export function pickPart(
  round: { partsOrdered: boolean; openSegments: readonly string[] },
  held: readonly string[],
): SolvingPart | null {
  // Several parts can be open together; coding is shown ahead of the bug hunt.
  if (round.partsOrdered) {
    if (round.openSegments.includes('CODING')) return 'CODING';
    if (round.openSegments.includes('DEBUGGING')) return 'DEBUGGING';
    return null;
  }
  if (held.includes('CODING')) return 'CODING';
  if (held.includes('DEBUGGING')) return 'DEBUGGING';
  return null;
}
