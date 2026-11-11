export interface StageItem {
  id: string;
  at: string;
  kind: 'solve' | 'answer' | 'join' | 'start';
  who: string;
  team: { name: string; avatarUrl: string | null } | null;
  round: string;
  challenge?: string;
  points?: number;
  segment?: 'MCQ' | 'CODING' | 'DEBUGGING';
}

export interface StageScoreRow {
  id: string;
  updatedAt: Date;
  rawScore: unknown;
  source: 'MCQ' | 'CODING';
  challengeId: string;
  user: { profile: { displayName: string } | null };
  team: { name: string; avatarUrl: string | null } | null;
  round: { name: string };
}

/// The only place a score row becomes something an anonymous viewer can see.
///
/// An MCQ row never carries `challenge` or `points`: the question title and
/// the score would both say whether the answer was right, and the feed is
/// public while the round is still running.
export function toStageItem(row: StageScoreRow, titles: Map<string, string>): StageItem {
  const base = {
    id: row.id,
    at: row.updatedAt.toISOString(),
    who: row.user.profile?.displayName ?? 'A competitor',
    team: row.team ? { name: row.team.name, avatarUrl: row.team.avatarUrl } : null,
    round: row.round.name,
  };

  if (row.source === 'MCQ') return { ...base, kind: 'answer', segment: 'MCQ' };

  return {
    ...base,
    kind: 'solve',
    segment: 'CODING',
    challenge: titles.get(row.challengeId) ?? 'a challenge',
    points: Number(row.rawScore),
  };
}
