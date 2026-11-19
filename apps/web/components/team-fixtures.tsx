'use client';

import { TeamList, TeamSection } from '@/components/team-section';
import { Skeleton } from '@/components/ui/skeleton';
import { ApiError } from '@/lib/api';
import { useCompetition, useMatchups } from '@/lib/hooks';
import { fixturesForTeam } from '@/lib/matchup-select';
import { fixtureStanding } from '@/lib/fixture-standing';
import { cn } from '@/lib/cn';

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
}: Readonly<{
  teamId: string;
  competitionId: string;
}>) {
  const { data: competition } = useCompetition(competitionId);
  const { data: matchups, isLoading, error } = useMatchups(competitionId);

  if (isLoading) return <Skeleton className="h-44 w-full rounded-3xl" />;

  // Said out loud rather than folded into the empty state. React Query leaves
  // `data` undefined on failure, so a 403 and an empty list are the same value
  // here — and showing "no fixture" for a request that never succeeded sends
  // the reader looking for a pairing that may well exist.
  if (error) {
    return (
      <TeamSection id="team-fixtures" title="Fixtures">
        <div className="mt-4 rounded-2xl border border-danger/40 bg-danger/10 px-4 py-3.5">
          <p className="text-[14px] text-danger">Could not load this team&rsquo;s fixtures.</p>
          <p className="mt-1 text-[13px] text-ink-dim">
            {error instanceof ApiError
              ? `${error.status} · ${error.displayMessage}`
              : 'Check your connection and reload.'}
          </p>
        </div>
      </TeamSection>
    );
  }

  const fixtures = fixturesForTeam(matchups ?? [], teamId, competition?.rounds ?? []);
  const everyone = matchups ?? [];

  // Two different nothings, told apart. "Nobody has been paired yet" is a
  // competition that has not been drawn; "your team was not drawn" is a
  // competition that has. Collapsing them sends a captain to ask the
  // organizer the wrong question.
  if (fixtures.length === 0) {
    return (
      <TeamSection id="team-fixtures" title="Fixtures" subtitle="Who the team is up against.">
        <div className="mt-4 border-y border-line-bright py-6">
          <p className="font-display text-[16px] font-semibold tracking-[-0.01em]">
            {everyone.length === 0 ? 'No fixtures drawn yet' : 'No fixture this round'}
          </p>
          <p className="mt-1.5 max-w-[52ch] text-[14px] leading-relaxed text-ink-dim">
            {everyone.length === 0
              ? 'The organizer has not set any team against another in this competition. This appears as soon as they do.'
              : 'Your team has not been drawn against anyone. You are still scored, and your points still count towards the standings.'}
          </p>
        </div>
      </TeamSection>
    );
  }

  return (
    <TeamSection
      id="team-fixtures"
      title={fixtures.length > 1 ? `Fixtures · ${fixtures.length}` : 'Fixture'}
      subtitle="Who the team is up against."
    >
      <TeamList>
        {fixtures.map(({ matchup, label, live }) => {
          // `fixturesForTeam` turns each fixture round so `a` is this team.
          const result = fixtureStanding(matchup.a, matchup.b, live);
          const started = result.label !== 'Up next';
          return (
            <li
              key={matchup.id}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-6 gap-y-1 py-4 sm:grid-cols-[minmax(0,1fr)_auto_auto]"
            >
              <div className="min-w-0">
                <h3 className="text-[16px] font-semibold tracking-[-0.02em] break-words">
                  against {matchup.b.name}
                </h3>
                <p className="mt-0.5 text-[13px] text-ink-dim">{label}</p>
              </div>

              <span className="font-mono text-[18px] tracking-[-0.04em] whitespace-nowrap tabular-nums">
                {started ? (
                  <>
                    {matchup.a.score}
                    <em className="mx-1.5 font-normal text-ink-faint not-italic">v</em>
                    {matchup.b.score}
                  </>
                ) : (
                  <span className="text-ink-faint">-</span>
                )}
              </span>

              <span
                className={cn(
                  'hidden rounded-full border px-3 py-1.5 font-mono text-[11px] tracking-[0.1em] whitespace-nowrap uppercase sm:inline-block',
                  result.winning
                    ? 'border-brand-bright bg-brand/10 text-brand-bright'
                    : 'border-line-bright text-ink-dim',
                )}
              >
                {result.label}
              </span>
            </li>
          );
        })}
      </TeamList>
    </TeamSection>
  );
}
