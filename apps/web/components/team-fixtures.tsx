'use client';

import { MatchupCard, NoMatchup } from '@/components/matchup-card';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { useCompetition, useMatchups } from '@/lib/hooks';
import { fixturesForTeam } from '@/lib/matchup-select';

/// Who this team is set against, on the team's own page.
///
/// Shows **every** fixture the team is in rather than picking one, because this
/// page is where someone comes to ask the question deliberately — before the
/// event, between rounds, after it is over. The dashboard panel picks a single
/// most-relevant fixture; that is the right call for a glance and the wrong one
/// here.
export function TeamFixtures({
  teamId,
  competitionId,
}: {
  teamId: string;
  competitionId: string;
}) {
  const { data: competition } = useCompetition(competitionId);
  const { data: matchups, isLoading, error } = useMatchups(competitionId);

  if (isLoading) return <Skeleton className="mb-5 h-44 w-full rounded-xl" />;

  // Said out loud rather than folded into the empty state. React Query leaves
  // `data` undefined on failure, so a 403 and an empty card are the same value
  // here — and showing "no fixture" for a request that never succeeded sends
  // the reader looking for a pairing that may well exist.
  if (error) {
    return (
      <section className="mb-5 border border-danger/40 bg-danger/10 px-4 py-3.5">
        <p className="text-[14px] text-danger">Could not load this team&rsquo;s fixtures.</p>
        <p className="mt-1 text-[13px] text-ink-dim">
          {error instanceof ApiError
            ? `${error.status} · ${error.displayMessage}`
            : 'Check your connection and reload.'}
        </p>
      </section>
    );
  }

  const fixtures = fixturesForTeam(matchups ?? [], teamId, competition?.rounds ?? []);

  return (
    <section className="mb-5">
      <h2 className="mb-2.5 font-mono text-[11px] uppercase tracking-[0.14em] text-ink-faint">
        {fixtures.length > 1 ? `Fixtures · ${fixtures.length}` : 'Fixture'}
      </h2>

      {fixtures.length === 0 ? (
        // Two different nothings, told apart. "Nobody has been paired yet" is a
        // competition that has not been drawn; "your team was not drawn" is a
        // competition that has. Collapsing them sends a captain to ask the
        // organizer the wrong question.
        (matchups ?? []).length === 0 ? (
          <div className="border border-line bg-surface-1 px-4 py-6 text-center">
            <p className="font-display text-[15px] font-semibold tracking-[-0.01em]">
              No fixtures drawn yet
            </p>
            <p className="mx-auto mt-1.5 max-w-[42ch] text-[13px] leading-relaxed text-ink-dim">
              The organizer has not set any team against another in this
              competition. This appears as soon as they do.
            </p>
          </div>
        ) : (
          <NoMatchup />
        )
      ) : (
        <div className="space-y-3">
          {fixtures.map(({ matchup, label, live }) => (
            <MatchupCard key={matchup.id} matchup={matchup} roundName={label} live={live} />
          ))}
        </div>
      )}
    </section>
  );
}
