import {
  statementParagraphs,
  sampleExcerpt,
  calloutFor,
  elapsedSeconds,
  formatClock,
  lastRunLabel,
  leaderRow,
  problemIndex,
  rankTeams,
  splitParagraphs,
} from './solving-model';
import type { SolvingPayload } from './public-api';

const cell = (problemId: string, passed: number, attempts = 1, solved = false, last: number | null = 5) => ({
  problemId,
  passed,
  attempts,
  lastRunSecondsAgo: last,
  solved,
});
const team = (id: string, name: string, c: ReturnType<typeof cell>, minutes: number | null = 10) => ({
  teamId: id,
  name,
  avatarUrl: null,
  minutesUsed: minutes,
  problems: [c],
});

const data = (teams: SolvingPayload['teams']): SolvingPayload => ({
  round: { id: 'r' },
  part: 'CODING',
  durationSeconds: 3600,
  startedAt: '2026-11-28T10:00:00Z',
  serverNow: '2026-11-28T10:20:00Z',
  problems: [],
  teams,
});

describe('rankTeams', () => {
  it('orders by tests passing, then fewer attempts, then name', () => {
    const rows = rankTeams(
      data([
        team('a', 'Zeta', cell('p', 5, 4)),
        team('b', 'Amani', cell('p', 5, 4)),
        team('c', 'Codeweavers', cell('p', 6, 9)),
        team('d', 'Binary', cell('p', 5, 2)),
      ]),
      'p',
    );
    expect(rows.map((r) => r.name)).toEqual(['Codeweavers', 'Binary', 'Amani', 'Zeta']);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
  });

  it('puts a team that has not started last, with no rank', () => {
    const rows = rankTeams(
      data([team('a', 'Idle', cell('p', 0, 0, false, null), null), team('b', 'Busy', cell('p', 1, 1))]),
      'p',
    );
    expect(rows.map((r) => r.name)).toEqual(['Busy', 'Idle']);
    expect(rows[1].started).toBe(false);
  });

  it('reads the chosen problem only', () => {
    const t = { ...team('a', 'A', cell('p1', 2)), problems: [cell('p1', 2), cell('p2', 7)] };
    expect(rankTeams(data([t]), 'p2')[0].passed).toBe(7);
  });
});

describe('calloutFor', () => {
  const before = rankTeams(data([team('a', 'Amani', cell('p', 3)), team('b', 'Codeweavers', cell('p', 2))]), 'p');

  it('announces a lead change', () => {
    const after = rankTeams(data([team('a', 'Amani', cell('p', 3)), team('b', 'Codeweavers', cell('p', 4))]), 'p');
    expect(calloutFor(before, after)).toEqual({ kind: 'Takes the lead', who: 'Codeweavers' });
  });

  it('announces another test passed when the order at the top is unchanged', () => {
    const after = rankTeams(data([team('a', 'Amani', cell('p', 4)), team('b', 'Codeweavers', cell('p', 2))]), 'p');
    expect(calloutFor(before, after)).toEqual({ kind: 'Another test passed', who: 'Amani' });
  });

  it('announces a solve before anything else', () => {
    const after = rankTeams(data([team('a', 'Amani', cell('p', 8, 5, true)), team('b', 'Codeweavers', cell('p', 2))]), 'p');
    expect(calloutFor(before, after)).toEqual({ kind: 'Solved', who: 'Amani' });
  });

  it('says nothing when nobody got further', () => {
    expect(calloutFor(before, before)).toBeNull();
  });

  it('says nothing when a count goes down, which a payload should never show', () => {
    const after = rankTeams(data([team('a', 'Amani', cell('p', 1)), team('b', 'Codeweavers', cell('p', 2))]), 'p');
    expect(calloutFor(before, after)).toBeNull();
  });

  it('says nothing on the very first payload', () => {
    expect(calloutFor([], before)).toBeNull();
  });
});

describe('clock', () => {
  it('formats minutes and seconds with a leading zero', () => {
    expect(formatClock(0)).toBe('00:00');
    expect(formatClock(65)).toBe('01:05');
    expect(formatClock(3725)).toBe('62:05');
  });

  it('never goes negative', () => {
    expect(formatClock(-4)).toBe('00:00');
  });

  it('measures elapsed time against the server clock, not the screen\'s', () => {
    // The screen's clock is an hour fast; the server says 20 minutes have passed.
    const payload = data([]);
    const receivedAt = Date.parse('2026-11-28T11:20:00Z');
    expect(elapsedSeconds(payload, receivedAt, receivedAt)).toBe(1200);
    expect(elapsedSeconds(payload, receivedAt, receivedAt + 30_000)).toBe(1230);
  });

  it('is null before anyone has started', () => {
    expect(elapsedSeconds({ ...data([]), startedAt: null }, 0, 0)).toBeNull();
  });
});

describe('lastRunLabel', () => {
  it.each([
    [null, 'Not run yet'],
    [4, 'Last run 4s ago'],
    [59, 'Last run 59s ago'],
    [60, 'Last run 1m ago'],
    [150, 'Last run 3m ago'],
  ])('%p is %p', (seconds, label) => {
    expect(lastRunLabel(seconds, false)).toBe(label);
  });

  it('says solved instead of a time once a team has solved it', () => {
    expect(lastRunLabel(12, true)).toBe('Solved');
  });
});

describe('splitParagraphs', () => {
  it('splits on blank lines and drops empties', () => {
    expect(splitParagraphs('One.\n\n\nTwo.\n  \nThree.')).toEqual(['One.', 'Two.', 'Three.']);
  });
});

describe('problemIndex', () => {
  it('moves to the next problem every period, from the clock alone', () => {
    expect(problemIndex(0, 3, 11_000)).toBe(0);
    expect(problemIndex(10_999, 3, 11_000)).toBe(0);
    expect(problemIndex(11_000, 3, 11_000)).toBe(1);
    expect(problemIndex(22_000, 3, 11_000)).toBe(2);
  });

  it('wraps, so every problem comes round however many there are', () => {
    // Driven by the clock, not by how long the scene has been on screen, so a
    // part of five problems still shows all five across the scene's visits.
    const seen = new Set([0, 1, 2, 3, 4, 5, 6, 7].map((k) => problemIndex(k * 11_000, 5, 11_000)));
    expect([...seen].sort()).toEqual([0, 1, 2, 3, 4]);
  });

  it('is zero when there are no problems', () => {
    expect(problemIndex(123_456, 0, 11_000)).toBe(0);
  });
});

describe('leaderRow', () => {
  it('is the top team once somebody has started', () => {
    const rows = rankTeams(data([team('a', 'Amani', cell('p', 2)), team('b', 'Zeta', cell('p', 1))]), 'p');
    expect(leaderRow(rows)?.name).toBe('Amani');
  });

  it('is nobody while no team has started, instead of crowning the first name alphabetically', () => {
    const rows = rankTeams(
      data([team('a', 'Amani', cell('p', 0, 0, false, null), null), team('b', 'Zeta', cell('p', 0, 0, false, null), null)]),
      'p',
    );
    expect(leaderRow(rows)).toBeNull();
  });
});

describe('statementParagraphs', () => {
  it('joins a hard-wrapped bug report into flowing paragraphs', () => {
    const wrapped =
      'After signing out, a user can press Back and still see their account page. The\n' +
      'application sends Cache-Control: private, max-age=0 on that page, which means\n' +
      'the copy is already stale.\n\n' +
      'Pages sent with no-store are never kept, which is correct. Pages sent with\n' +
      'public, max-age=300 are kept for five minutes.';

    expect(statementParagraphs(wrapped)).toEqual([
      'After signing out, a user can press Back and still see their account page. The application sends Cache-Control: private, max-age=0 on that page, which means the copy is already stale.',
      'Pages sent with no-store are never kept, which is correct. Pages sent with public, max-age=300 are kept for five minutes.',
    ]);
  });

  it('keeps the lines of a list apart', () => {
    expect(statementParagraphs('Rules:\n\n- one\n- two')).toEqual(['Rules:\n- one\n- two']);
  });
});

describe('sampleExcerpt', () => {
  it('leaves a short sample whole', () => {
    expect(sampleExcerpt('a\nb\nc\n', 6)).toEqual({ text: 'a\nb\nc', more: 0 });
  });

  it('cuts a long sample and says how much is left', () => {
    expect(sampleExcerpt('1\n2\n3\n4\n5\n6\n7\n8', 6)).toEqual({ text: '1\n2\n3\n4\n5\n6', more: 2 });
  });

  it('does not cut to hide a single line', () => {
    expect(sampleExcerpt('1\n2\n3\n4\n5\n6\n7', 6)).toEqual({ text: '1\n2\n3\n4\n5\n6\n7', more: 0 });
  });
});
