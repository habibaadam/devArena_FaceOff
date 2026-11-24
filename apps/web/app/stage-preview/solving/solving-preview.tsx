'use client';

import { useEffect, useState } from 'react';
import { SolvingScene } from '@/components/stage/solving-scene';
import type { SolvingPayload } from '@/lib/public-api';

/// Fake data only. Nothing here talks to the API.

const PROBLEMS: SolvingPayload['problems'] = [
  {
    id: 'p1',
    title: 'Sliding Window Rate Limiter',
    statement:
      'A server lets one client make at most K requests in any window of W seconds. You are given the time, in whole seconds, of each request in order.\n\nA request at time t is allowed if fewer than K allowed requests happened between t - W + 1 and t. Otherwise it is denied. Denied requests do not count toward the limit.',
    inputFormat: 'K W, then N, then N times',
    outputFormat: 'allow or deny for each request',
    constraints: 'K <= 1000, W <= 10^6, N <= 10^5',
    sample: { input: '3 10\n5\n1 2 3 4 12', output: 'allow allow allow\ndeny allow' },
    totalTests: 8,
  },
  {
    id: 'p2',
    title: 'Redirect Chain Length',
    statement:
      'A browser follows redirects until it reaches a page that does not redirect. Given a list of redirects as pairs, report how many hops it takes from a starting address, or -1 if it would loop forever.',
    inputFormat: 'M pairs, then a start address',
    outputFormat: 'one integer',
    constraints: 'M <= 10^5',
    sample: { input: '3\na b\nb c\nc d\na', output: '3' },
    totalTests: 6,
  },
];

const NAMES = ['Codeweavers', 'Amani', 'Star-Nova', 'Own Lane Technologies', 'Byte force', 'Code Titans', 'Binary Battalions'];

function seed(): SolvingPayload['teams'] {
  const start = [5, 4, 3, 2, 1, 0, null] as const;
  return NAMES.map((name, i) => ({
    teamId: `t${i}`,
    name,
    avatarUrl: null,
    minutesUsed: start[i] === null ? null : 8 + i * 3,
    problems: PROBLEMS.map((p) => ({
      problemId: p.id,
      passed: start[i] === null ? 0 : Math.min(p.totalTests, Math.max(0, start[i]! - (p.id === 'p2' ? 2 : 0))),
      attempts: start[i] === null ? 0 : 2 + i,
      lastRunSecondsAgo: start[i] === null ? null : 10 + i * 17,
      solved: false,
    })),
  }));
}

export function SolvingPreview() {
  const [teams, setTeams] = useState(seed);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    const timer = setInterval(() => {
      setTick((n) => n + 1);
      setTeams((prev) =>
        prev.map((t, i) => {
          if (Math.random() > 0.35) return t;
          return {
            ...t,
            minutesUsed: (t.minutesUsed ?? 0) + 0,
            problems: t.problems.map((c, j) => {
              const total = PROBLEMS[j].totalTests;
              const passed = Math.min(total, c.passed + (Math.random() < 0.7 ? 1 : 0));
              return {
                ...c,
                passed,
                attempts: c.attempts + 1,
                lastRunSecondsAgo: 1,
                solved: passed >= total && i % 2 === 0,
              };
            }),
          };
        }),
      );
    }, 5000);
    return () => clearInterval(timer);
  }, []);

  const data: SolvingPayload = {
    round: { id: 'r' },
    part: 'CODING',
    durationSeconds: 3600,
    startedAt: new Date(Date.now() - 18 * 60_000).toISOString(),
    serverNow: new Date().toISOString(),
    problems: PROBLEMS,
    teams,
  };

  return (
    <main className="stage-theme flex h-dvh flex-col bg-surface-0 p-4 text-ink" data-tick={tick}>
      <div className="min-h-0 flex-1">
        <SolvingScene data={data} roundName="Finale · Round 3" />
      </div>
    </main>
  );
}
