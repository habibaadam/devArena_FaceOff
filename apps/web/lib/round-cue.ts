import type { LivePayload, PublicRound, TeamRow } from './public-api';
import { formatScore } from './score-format';
import { segmentLabel } from './stage-glue';

/// A full-screen card for a round opening or closing; shown by the director like a moment.
export interface RoundCue {
  kind: 'round-start' | 'round-finish';
  key: string;
  kicker: string;
  title: string;
  line: string;
  /// Big ghost numeral behind the text, e.g. "R1"; null when the round's number is unknown.
  mark: string | null;
  weight: number;
}

export function isRoundCue(cue: { kind: string }): cue is RoundCue {
  return cue.kind === 'round-start' || cue.kind === 'round-finish';
}

/// As heavy as a lead change, so neither one cuts the other off.
export const ROUND_WEIGHT = 3;

const NUMBERED = /^round\s+(\d+)\s*(?:[:\-–—.]\s*(.*))?$/i;

/// "Round 1: Foundations" -> number 1, title "Foundations". A name without that
/// prefix falls back to the round's position among all the competition's rounds.
function nameParts(round: PublicRound, rounds: PublicRound[]): { n: number | null; title: string } {
  const m = NUMBERED.exec(round.name.trim());
  if (m) return { n: Number(m[1]), title: m[2]?.trim() || round.name.trim() };
  const ordered = [...rounds].sort((a, b) => a.orderIndex - b.orderIndex);
  const at = ordered.findIndex((r) => r.id === round.id);
  return { n: at >= 0 ? at + 1 : null, title: round.name.trim() };
}

function minutes(seconds: number): string {
  const m = Math.round(seconds / 60);
  if (m >= 60 && m % 60 === 0) return `${m / 60} h`;
  return `${m} min`;
}

/// What the round is, from the round row alone: its kind, its size and the clock each competitor gets.
export function roundStartLine(round: PublicRound): string {
  const parts: string[] = [];
  const kind = segmentLabel(round.type);
  if (kind) parts.push(`${kind} round`);
  const count = round._count?.challenges ?? 0;
  if (round.type !== 'MCQ' && count > 0) parts.push(`${count} ${count === 1 ? 'challenge' : 'challenges'}`);
  if (round.durationSeconds && round.durationSeconds > 0) {
    parts.push(`${minutes(round.durationSeconds)} on each competitor's clock`);
  }
  // A mixed round times each part separately and the public row carries no
  // single type or length, so say the one thing that is always true.
  return parts.length > 0 ? parts.join(' · ') : "Each competitor's clock starts when they begin a part";
}

/// The leader of the standings as one line, or '' when there is nobody to name.
export function leaderLine(teams: TeamRow[]): string {
  const leaders = teams.filter((t) => t.rank === 1);
  const top = leaders[0];
  if (!top || top.finalScore <= 0) return '';
  if (leaders.length === 1) return `${top.name} lead with ${formatScore(top.finalScore)}`;
  return `${leaders.length} teams share the lead on ${formatScore(top.finalScore)}`;
}

export function roundCue(
  event: 'start' | 'finish',
  roundId: string,
  live: LivePayload | undefined,
  teams: TeamRow[],
): RoundCue | null {
  if (!live || roundId === '') return null;
  const round =
    live.rounds.find((r) => r.id === roundId) ??
    (live.currentRound?.id === roundId ? live.currentRound : null);
  if (!round) return null;
  const { n, title } = nameParts(round, live.rounds);
  const label = n === null ? 'Round' : `Round ${n}`;

  if (event === 'start') {
    return {
      kind: 'round-start',
      key: `start-${round.id}`,
      kicker: `${label} is live`,
      title,
      line: roundStartLine(round),
      mark: n === null ? null : `R${n}`,
      weight: ROUND_WEIGHT,
    };
  }
  return {
    kind: 'round-finish',
    key: `finish-${round.id}`,
    kicker: `${label} complete`,
    title,
    line: leaderLine(teams),
    mark: null,
    weight: ROUND_WEIGHT,
  };
}
