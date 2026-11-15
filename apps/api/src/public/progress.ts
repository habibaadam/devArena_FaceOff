export type ProgressSegment = 'MCQ' | 'CODING' | 'DEBUGGING';

export interface ProgressInput {
  teams: { id: string; name: string; avatarUrl: string | null }[];
  /// How many questions the round has, or null when it has none.
  mcqTotal: number | null;
  /// One row per answer. Only who answered and which question, so the count is
  /// the same whether the answer was right or wrong.
  answers: { teamId: string; challengeId: string }[];
  /// A team's result on one code challenge, as a share of its points (0 to 1).
  code: { teamId: string; type: 'CODING' | 'DEBUGGING'; share: number }[];
  /// Attempts that are open right now.
  attempts: { userId: string; segment: ProgressSegment }[];
}

export interface TeamProgress {
  teamId: string;
  team: string;
  avatarUrl: string | null;
  answered: number;
  of: number | null;
  coding: number | null;
  debugging: number | null;
}

export interface Progress {
  teams: TeamProgress[];
  participation: { mcq: number; coding: number; debugging: number };
}

const clamp = (n: number) => Math.min(1, Math.max(0, n));
const round2 = (n: number) => Math.round(n * 100) / 100;

/// The audience's view of how far each team has got. Counts and shares only: a
/// question is never named and correctness is never carried, because this is
/// public while the round is still running.
export function buildProgress(input: ProgressInput): Progress {
  const answered = new Map<string, Set<string>>();
  for (const a of input.answers) {
    const set = answered.get(a.teamId) ?? new Set<string>();
    set.add(a.challengeId);
    answered.set(a.teamId, set);
  }

  const best = new Map<string, number>();
  for (const c of input.code) {
    const key = `${c.teamId}:${c.type}`;
    best.set(key, Math.max(best.get(key) ?? 0, clamp(c.share)));
  }

  const people: Record<ProgressSegment, Set<string>> = {
    MCQ: new Set(),
    CODING: new Set(),
    DEBUGGING: new Set(),
  };
  for (const a of input.attempts) people[a.segment].add(a.userId);

  return {
    teams: input.teams.map((t) => ({
      teamId: t.id,
      team: t.name,
      avatarUrl: t.avatarUrl,
      answered: answered.get(t.id)?.size ?? 0,
      of: input.mcqTotal,
      coding: best.has(`${t.id}:CODING`) ? round2(best.get(`${t.id}:CODING`)!) : null,
      debugging: best.has(`${t.id}:DEBUGGING`) ? round2(best.get(`${t.id}:DEBUGGING`)!) : null,
    })),
    participation: {
      mcq: people.MCQ.size,
      coding: people.CODING.size,
      debugging: people.DEBUGGING.size,
    },
  };
}
