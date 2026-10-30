'use client';

import Link from 'next/link';
import { AuthGate } from '@/components/auth-gate';
import { Shell } from '@/components/shell';
import { SkeletonRows } from '@/components/ui/skeleton';
import { PageHeader } from '@/components/ui/page-header';
import { useCompetitions } from '@/lib/hooks';
import type { CompetitionListItem, CompetitionState } from '@/lib/types';
import { cn } from '@/lib/cn';
import { ChevronRight, Trophy } from 'lucide-react';

const DATE = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });

/// Ordered by what the viewer can do about it, not by when it was published.
/// Recency put a finished season above a competition running right now.
///
/// Archived is last rather than absent: it cannot be acted on, but its teams
/// and standings are still reachable everywhere else, and a list that omits it
/// is how a participant loses track of a season they actually played.
const GROUPS: { label: string; states: CompetitionState[] }[] = [
  { label: 'Live', states: ['LIVE'] },
  { label: 'Open for registration', states: ['REGISTRATION'] },
  { label: 'Finished', states: ['COMPLETED'] },
  { label: 'Archived', states: ['ARCHIVED'] },
];

/// The facts that decide whether this row is worth opening. Only what the list
/// endpoint actually returns — which round is running and where you placed
/// would both need a wider payload.
function meta(competition: CompetitionListItem): string[] {
  const out: string[] = [];
  const closes = competition.registrationClosesAt;
  const opens = competition.registrationOpensAt;

  if (competition.state === 'REGISTRATION') {
    if (opens && new Date(opens) > new Date()) {
      out.push(`Opens ${DATE.format(new Date(opens))}`);
    } else if (closes) {
      out.push(`Closes ${DATE.format(new Date(closes))}`);
    }
  }

  const entrants = competition._count?.participants;
  if (typeof entrants === 'number') {
    out.push(`${entrants} ${entrants === 1 ? 'entrant' : 'entrants'}`);
  }
  if (competition.maxTeamSize) out.push(`Teams of up to ${competition.maxTeamSize}`);

  return out;
}

/// Stands in for a cover the organizer has not set. Initials on the brand's own
/// gradient rather than a grey square, so a competition without artwork still
/// looks deliberate — and, more practically, so every row keeps the same left
/// edge. A missing thumbnail would make the text start in two different places
/// down the column, which reads as broken rather than as empty.
function Monogram({ name }: { name: string }) {
  const initials = name
    .split(/\s+/)
    .filter((word) => /[a-z0-9]/i.test(word[0] ?? ''))
    .slice(0, 2)
    .map((word) => word[0]?.toUpperCase())
    .join('');

  return (
    <span
      aria-hidden
      className="grid h-9 w-14 shrink-0 place-items-center rounded-lg border border-line font-mono text-[11px] font-semibold tracking-[0.06em] text-white sm:h-[52px] sm:w-[84px] sm:text-[13px]"
      style={{
        backgroundImage:
          'linear-gradient(118deg, var(--color-brand-deep) 0%, var(--color-brand) 55%, color-mix(in srgb, var(--color-live) 45%, var(--color-brand)) 100%)',
      }}
    >
      {initials || '··'}
    </span>
  );
}

function Row({
  competition,
  showArt,
  dim,
}: {
  competition: CompetitionListItem;
  showArt: boolean;
  dim: boolean;
}) {
  const facts = meta(competition);

  return (
    <li>
      <Link
        href={`/competitions/${competition.id}`}
        className={cn(
          'flex items-center gap-3 border-b border-line bg-surface-1 px-3.5 py-3 transition-colors last:border-b-0 hover:bg-surface-2 sm:gap-4 sm:px-5 sm:py-3.5',
          competition.state === 'LIVE' && 'bg-live/[0.04] hover:bg-live/[0.07]',
        )}
      >
        {showArt &&
          (competition.coverUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={competition.coverUrl}
              alt=""
              // A list can hold many of these and most start off-screen.
              // width/height are the intrinsic ratio, not the display size —
              // they reserve the box so the row does not jump when the image
              // lands.
              width={84}
              height={52}
              loading="lazy"
              decoding="async"
              className={cn(
                'h-9 w-14 shrink-0 rounded-lg border border-line object-cover sm:h-[52px] sm:w-[84px]',
                // Desaturated rather than hidden: "this one is over" reads
                // before any of the text does.
                dim && 'grayscale',
              )}
            />
          ) : (
            <Monogram name={competition.name} />
          ))}

        <span className="min-w-0 flex-1">
          <span className="block truncate text-[15px] font-semibold tracking-[-0.01em] text-ink">
            {competition.name}
          </span>
          {facts.length > 0 && (
            <span className="mt-1 block font-mono text-[11px] leading-relaxed text-ink-faint">
              {facts.join(' · ')}
            </span>
          )}
        </span>

        <ChevronRight aria-hidden size={17} strokeWidth={1.5} className="shrink-0 text-ink-faint" />
      </Link>
    </li>
  );
}

function CompetitionsList() {
  const { data, isLoading } = useCompetitions();

  if (isLoading) return <SkeletonRows rows={3} />;

  // The thumbnail column earns its place only if at least one competition has
  // artwork. With none, every row would carry an identical monogram — a column
  // of pure noise — so it is dropped entirely and the rows close up.
  const showArt = (data ?? []).some((c) => c.coverUrl);

  const groups = GROUPS.map((group) => ({
    ...group,
    items: (data ?? []).filter((c) => group.states.includes(c.state)),
  })).filter((group) => group.items.length > 0);

  return (
    <>
      <PageHeader
        title="Competitions"
        subtitle="What is running, what you can join, and what has finished."
      />

      {groups.length === 0 ? (
        <div className="panel p-8 text-center sm:p-12">
          <Trophy aria-hidden size={26} strokeWidth={1.25} className="mx-auto text-ink-faint" />
          <p className="mt-3 text-[15px] text-ink-dim">No competitions are published yet.</p>
          <p className="mt-1 text-[13px] text-ink-faint">
            One will appear here as soon as an organizer opens registration.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          {groups.map((group) => (
            <section key={group.label}>
              {/* The state lives in the heading, so the rows below do not each
                  repeat the same badge down the right-hand edge. */}
              <div className="mb-2 flex items-baseline gap-2.5">
                <h2 className="font-mono text-[11px] uppercase tracking-[0.18em] text-ink-faint">
                  {group.label}
                </h2>
                <span className="font-mono text-[11px] text-brand-bright">
                  {group.items.length}
                </span>
                <span aria-hidden className="h-px flex-1 bg-line" />
              </div>

              <ul className="panel hairline overflow-hidden">
                {group.items.map((competition) => (
                  <Row
                    key={competition.id}
                    competition={competition}
                    showArt={showArt}
                    dim={competition.state === 'COMPLETED' || competition.state === 'ARCHIVED'}
                  />
                ))}
              </ul>
            </section>
          ))}
        </div>
      )}
    </>
  );
}

export default function CompetitionsPage() {
  return (
    <AuthGate>
      <Shell>
        <CompetitionsList />
      </Shell>
    </AuthGate>
  );
}
