'use client';

import { barFraction, participationText } from '@/lib/stage-progress';
import type { ProgressPayload } from '@/lib/public-api';

/// How far each team has got in the round that is running. Counts and shares
/// only: how many questions a team has answered, never which or how well, and
/// the best share of its code challenges. Draws nothing when no round is running.
export function ProgressPanel({ progress }: { progress: ProgressPayload | undefined }) {
  if (!progress || !progress.round || progress.teams.length === 0) return null;

  return (
    <section aria-label="Progress" className="mt-6 border-t border-line pt-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="font-display text-lg uppercase tracking-wide">Progress</h2>
        <p className="font-mono text-[12px] text-ink-dim">{participationText(progress.participation)}</p>
      </div>
      <ul className="mt-3 grid gap-2.5 sm:grid-cols-2 xl:grid-cols-3">
        {progress.teams.map((t) => (
          <li key={t.teamId} className="min-w-0">
            <div className="flex items-baseline justify-between gap-2 text-[13px]">
              <span className="truncate font-medium">{t.team}</span>
              {t.of ? (
                <span className="shrink-0 font-mono text-ink-dim">
                  {t.answered} of {t.of}
                </span>
              ) : null}
            </div>
            {t.of ? <Bar fraction={barFraction(t.answered, t.of)} label="Questions answered" /> : null}
            {t.coding !== null && <Bar fraction={t.coding} label="Coding" tone="live" />}
            {t.debugging !== null && <Bar fraction={t.debugging} label="Bug hunt" tone="live" />}
          </li>
        ))}
      </ul>
    </section>
  );
}

function Bar({ fraction, label, tone = 'brand' }: { fraction: number; label: string; tone?: 'brand' | 'live' }) {
  return (
    <div
      role="img"
      aria-label={`${label}: ${Math.round(fraction * 100)}%`}
      className="mt-1 h-1.5 overflow-hidden rounded-full bg-surface-3"
    >
      <div
        className={tone === 'live' ? 'h-full bg-live' : 'h-full bg-brand'}
        style={{ width: `${fraction * 100}%` }}
      />
    </div>
  );
}
