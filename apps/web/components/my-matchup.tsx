'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import { MatchupCard } from '@/components/matchup-card';
import { Skeleton } from '@/components/ui/skeleton';
import { api } from '@/lib/api';
import { useCompetition, useMatchups } from '@/lib/hooks';
import { fixturesForTeam } from '@/lib/matchup-select';
import type { Team } from '@/lib/types';

/// Who this participant's team is up against, on their dashboard.
///
/// Shows the single most relevant fixture — see `fixturesForTeam` for what
/// "relevant" means. The team page shows all of them; a dashboard panel that
/// grew with the number of rounds would push everything else off the screen.
///
/// Renders nothing when the viewer is not in a team for this competition, and
/// nothing when the team has no fixture: the dashboard is a glance, and an
/// explanatory empty panel belongs on the team page, where someone went looking
/// for the answer on purpose.
export function MyMatchup({ competitionId }: { competitionId: string }) {
  const { data: competition } = useCompetition(competitionId);

  // Same key and fetcher as TeamCard, so on the dashboard — where both are
  // mounted — this is served from cache rather than being a second request.
  const { data: team, isLoading: loadingTeam } = useQuery({
    queryKey: ['my-team', competitionId],
    queryFn: () => api<Team | null>(`/competitions/${competitionId}/teams/mine`),
    retry: false,
  });

  const { data: matchups, isLoading: loadingMatchups } = useMatchups(competitionId);

  if (loadingTeam || loadingMatchups) {
    return <Skeleton className="h-40 w-full rounded-xl" />;
  }
  if (!team) return null;

  const [fixture] = fixturesForTeam(matchups ?? [], team.id, competition?.rounds ?? []);
  if (!fixture) return null;

  return (
    <div>
      <MatchupCard
        matchup={fixture.matchup}
        roundName={fixture.label}
        live={fixture.live}
      />
      <Link
        href={`/teams/${team.id}`}
        className="mt-2 inline-block text-[13px] text-brand-bright underline underline-offset-4"
      >
        All fixtures
      </Link>
    </div>
  );
}
