import type { SolvingPayload } from './public-api';
import { reflowProse } from './reflow-prose';

export interface SolvingRow {
  teamId: string;
  name: string;
  avatarUrl: string | null;
  /// Position among the teams that have started; null for a team that has not.
  rank: number | null;
  passed: number;
  attempts: number;
  solved: boolean;
  started: boolean;
  minutesUsed: number | null;
  lastRunSecondsAgo: number | null;
}

/// The teams on one problem, best first: most tests passing, then fewest
/// attempts, then by name so the order never wobbles between polls. A team that
/// has not started goes last and has no rank.
export function rankTeams(data: SolvingPayload, problemId: string): SolvingRow[] {
  const rows = data.teams.map((team): SolvingRow => {
    const cell = team.problems.find((p) => p.problemId === problemId);
    const passed = cell?.passed ?? 0;
    const attempts = cell?.attempts ?? 0;
    return {
      teamId: team.teamId,
      name: team.name,
      avatarUrl: team.avatarUrl,
      rank: null,
      passed,
      attempts,
      solved: cell?.solved ?? false,
      started: attempts > 0 || passed > 0 || team.minutesUsed !== null,
      minutesUsed: team.minutesUsed,
      lastRunSecondsAgo: cell?.lastRunSecondsAgo ?? null,
    };
  });

  rows.sort(
    (a, b) =>
      Number(b.started) - Number(a.started) ||
      b.passed - a.passed ||
      a.attempts - b.attempts ||
      a.name.localeCompare(b.name),
  );

  let rank = 0;
  return rows.map((row) => (row.started ? { ...row, rank: ++rank } : row));
}

export interface Callout {
  kind: 'Takes the lead' | 'Another test passed' | 'Solved';
  who: string;
}

/// What changed between two polls that is worth a banner: a solve, a new
/// leader, or a team getting another test through. Names a team, never a
/// person and never a test.
export function calloutFor(before: SolvingRow[], after: SolvingRow[]): Callout | null {
  if (before.length === 0) return null;
  const was = new Map(before.map((r) => [r.teamId, r]));

  const solved = after.find((r) => r.solved && was.get(r.teamId) && !was.get(r.teamId)!.solved);
  if (solved) return { kind: 'Solved', who: solved.name };

  const improved = after.filter((r) => r.passed > (was.get(r.teamId)?.passed ?? r.passed));
  if (improved.length === 0) return null;

  const leader = after[0];
  if (leader && leader.teamId !== before[0]?.teamId && improved.some((r) => r.teamId === leader.teamId)) {
    return { kind: 'Takes the lead', who: leader.name };
  }
  return { kind: 'Another test passed', who: improved[0].name };
}

export function formatClock(totalSeconds: number): string {
  const s = Math.max(0, Math.floor(totalSeconds));
  const mm = Math.floor(s / 60);
  const ss = s % 60;
  return `${String(mm).padStart(2, '0')}:${String(ss).padStart(2, '0')}`;
}

/// How long the part has been open, by the server's clock. The screen's own
/// clock is not trusted: a venue laptop can be minutes out, and this number is
/// read aloud by the room.
export function elapsedSeconds(data: SolvingPayload, receivedAt: number, now: number): number | null {
  if (!data.startedAt) return null;
  const atReceipt = (Date.parse(data.serverNow) - Date.parse(data.startedAt)) / 1000;
  return Math.max(0, atReceipt + (now - receivedAt) / 1000);
}

export function lastRunLabel(secondsAgo: number | null, solved: boolean): string {
  if (solved) return 'Solved';
  if (secondsAgo === null) return 'Not run yet';
  return secondsAgo < 60 ? `Last run ${secondsAgo}s ago` : `Last run ${Math.round(secondsAgo / 60)}m ago`;
}

export function splitParagraphs(text: string): string[] {
  return text
    .split(/\n\s*\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

/// A statement as the screen shows it. Question banks wrap their lines at a
/// fixed width, which would otherwise break the text mid-sentence on a wide
/// screen, so it is reflowed the way the participant's view reflows it.
export function statementParagraphs(text: string): string[] {
  return splitParagraphs(reflowProse(text));
}

/// The opening lines of a sample, and how many were left off. A long sample
/// would otherwise push the problem's own text down to a size nobody in the room
/// can read. It never cuts to hide just one line, which the note would take up
/// anyway.
export function sampleExcerpt(sample: string, maxLines: number): { text: string; more: number } {
  const lines = sample.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  if (lines.length <= maxLines + 1) return { text: lines.join('\n'), more: 0 };
  return { text: lines.slice(0, maxLines).join('\n'), more: lines.length - maxLines };
}

/// Which problem to show, from the clock alone. Each period moves to the next,
/// wrapping round. Because it reads the clock and not how long the scene has been
/// on screen, the rotation carries across visits: a part of five problems shows
/// all five, however briefly the scene is up each time.
export function problemIndex(nowMs: number, count: number, periodMs: number): number {
  if (count <= 0) return 0;
  return Math.floor(nowMs / periodMs) % count;
}

/// The team to spotlight, or null while nobody has started. The first team
/// listed is not a leader until it has actually done something.
export function leaderRow(rows: SolvingRow[]): SolvingRow | null {
  return rows[0]?.started ? rows[0] : null;
}
