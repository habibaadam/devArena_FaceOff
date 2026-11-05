'use client'

import { useCallback, useState } from 'react'
import { AuthGate } from '@/components/auth-gate'
import { Shell } from '@/components/shell'
import { SkeletonRows } from '@/components/ui/skeleton'
import { TeamCard } from '@/components/team-card'
import { MyMatchup } from '@/components/my-matchup'
import { VerifyBanner } from '@/components/verify-banner'
import { CompetitionRow } from '@/components/competition-card'
import { CompetitionCarousel } from '@/components/competition-carousel'
import { CompetitionHero } from '@/components/competition-hero'
import { RoundSchedule } from '@/components/round-schedule'
import { StandingCard } from '@/components/standing-card'
import { LiveNow } from '@/components/live-now'
import { ActivityFeed } from '@/components/activity-feed'
import { FaceOffRule } from '@/components/brand-mark'
import { Section } from '@/components/ui/section'
import { useCompetition, useCompetitions, useMyStats, useMyTeams } from '@/lib/hooks'
import { useRoundProgress } from '@/components/round-progress'
import { Trophy } from 'lucide-react'
import type { CompetitionListItem } from '@/lib/types'


/// Groups competitions by what a participant can actually do with them.
///
/// The previous dashboard surfaced one competition — the first LIVE or
/// REGISTRATION match — and dropped the rest into an unlabelled list of names.
/// With more than one season open, or a live competition sitting behind one
/// taking registrations, that hid the thing the participant came for.
function groupByState(competitions: CompetitionListItem[]) {
    return {
        live: competitions.filter((c) => c.state === 'LIVE'),
        open: competitions.filter((c) => c.state === 'REGISTRATION'),
        past: competitions.filter((c) => c.state === 'COMPLETED' || c.state === 'ARCHIVED'),
    }
}

function DashboardContent() {
    const { data: competitions, isLoading } = useCompetitions()

    const { data: stats, isLoading: statsLoading } = useMyStats()

    const { data: myTeams } = useMyTeams()

    // The featured competition when there is one, otherwise the first live one.
    //
    // The fallback is what this used to be on its own, and it made "the current
    // competition" whichever LIVE row came back first — so a second season
    // going live silently took over this hero. Featuring is now how an
    // organizer says which, and the fallback keeps the hero working for a
    // platform where nobody has featured anything.
    const featuredLive = (competitions ?? []).find(
        (competition) => competition.featured && competition.state === 'LIVE'
    )
    const liveCompetition =
        featuredLive ?? (competitions ?? []).find((competition) => competition.state === 'LIVE')

    const { data: liveDetails } = useCompetition(liveCompetition?.id ?? '')

    const liveRound = liveDetails?.rounds.find((round) => round.state === 'LIVE')

    const roundProgress = useRoundProgress(
        liveRound ?? {
            id: '',
            state: 'DRAFT',
            _count: { challenges: 0 },
        }
    )

    const grouped = groupByState(competitions ?? [])

    // Everything a participant can act on goes in the carousel, live first and
    // the featured competition ahead of its peers. The sections below are then
    // only what is left: finished competitions.
    //
    // Named `actionable`, not `featured`. It used to be `featured`, which is
    // also the name of the organizer's flag, and that collision is what made
    // `featured[0]` in the hero below read as "the featured competition" when
    // it only ever meant "the first one you can do something with".
    const byFeatured = (items: CompetitionListItem[]) => [
        ...items.filter((c) => c.featured),
        ...items.filter((c) => !c.featured),
    ]
    const actionable = [...byFeatured(grouped.live), ...byFeatured(grouped.open)]

    // The hero is reserved for a competition an organizer has chosen to feature.
    //
    // It used to render `actionable[0]`, so opening registration on anything
    // took over the top of every participant's dashboard the moment it was
    // saved. Nothing promotes itself now: an unfeatured competition still shows
    // in the carousel and in Happening now, which is where a participant can
    // find it without it being presented as the thing to do.
    const heroCompetition = actionable.find((competition) => competition.featured) ?? null
    const past = grouped.past
    const hasAny = (competitions?.length ?? 0) > 0
    const available = (competitions ?? []).filter(
        (competition) => competition.state === 'REGISTRATION'
    )

    const nextAction = (() => {
        if (!hasAny && !isLoading) {
            return {
                title: 'Explore competitions',
                description: 'Browse the competition space to discover upcoming opportunities.',
                href: '/competitions',
                label: 'Explore competitions',
            }
        }

        if (!liveCompetition && available.length > 0) {
            return {
                title: 'Join a competition',
                description: 'Choose an open competition and register for your next challenge.',
                href: '/competitions',
                label: 'Explore competitions',
            }
        }

        // Only for a FEATURED competition. Otherwise this card named a
        // competition the participant had not joined and had not been shown
        // anywhere else on the page, which is the same promotion the hero was
        // doing. Unfeatured ones fall through to the generic card below, and
        // are still reachable from the carousel.
        if (liveCompetition?.featured && liveDetails?.joined === false) {
            return {
                title: 'Enter the live competition',
                description: `Register for ${liveCompetition.name} to take part in its rounds.`,
                href: `/competitions/${liveCompetition.id}`,
                label: 'View competition',
            }
        }

        if (liveCompetition && liveDetails?.joined && liveRound) {
            if (
                liveRound.participationMode === 'TEAM' &&
                // Any team at all. It used to look for a team in THIS
                // competition, which is what told somebody who had brought
                // their team into a new competition to go and find one.
                (myTeams ?? []).length === 0
            ) {
                return {
                    title: 'Join or create a team',
                    description: `${liveRound.name} requires team participation. Find teammates to continue in ${liveCompetition.name}.`,
                    href: `/competitions/${liveCompetition.id}`,
                    label: 'Find a team',
                }
            }

            if (roundProgress.loading) {
                return {
                    title: 'Continue competing',
                    description: `Check your progress in ${liveRound.name}.`,
                    href: `/rounds/${liveRound.id}`,
                    label: 'View round',
                }
            }

            if (!roundProgress.done) {
                return {
                    title: roundProgress.started ? 'Finish your round' : 'Start your round',
                    description: `${liveRound.name}: ${roundProgress.attempted} of ${roundProgress.total} challenges completed.`,
                    href: `/rounds/${liveRound.id}`,
                    label: roundProgress.started ? 'Continue round' : 'Start round',
                }
            }
        }

        if (liveCompetition) {
            return {
                title: 'Continue competing',
                description: `Visit ${liveCompetition.name} to check your next task and competition updates.`,
                href: `/competitions/${liveCompetition.id}`,
                label: 'Continue',
            }
        }

        return {
            title: 'Get ready for what’s next',
            description:
                'There are no live competitions right now. Check the competition page for upcoming opportunities.',
            href: '/competitions',
            label: 'View competitions',
        }
    })()

    const progressItems = [
        {
            label: 'Competitions entered',
            value: stats?.competitionsEntered,
        },
        {
            label: 'Challenges solved',
            value: stats?.challengesSolved,
        },
        {
            label: 'Best placing',
            value: stats?.bestPlacing
                ? `${stats.bestPlacing.rank}${
                      ['st', 'nd', 'rd'][
                          stats.bestPlacing.rank % 10 === 1 && stats.bestPlacing.rank % 100 !== 11
                              ? 0
                              : stats.bestPlacing.rank % 10 === 2 &&
                                  stats.bestPlacing.rank % 100 !== 12
                                ? 1
                                : stats.bestPlacing.rank % 10 === 3 &&
                                    stats.bestPlacing.rank % 100 !== 13
                                  ? 2
                                  : 3
                      ] ?? 'th'
                  } of ${stats.bestPlacing.outOf}`
                : '-',
            detail: stats?.bestPlacing?.competitionName,
        },
        {
            label: 'Rounds completed',
            value: stats?.roundsCompleted,
        },
    ]

    // The team shown belongs to whichever slide is in view, so it keeps pace with
    // the carousel instead of being pinned to the first competition.
    const [activeId, setActiveId] = useState<string | null>(null)
    const handleActive = useCallback((c: CompetitionListItem) => setActiveId(c.id), [])
    const teamCompetitionId = activeId ?? actionable[0]?.id ?? null

    return (
        <>
            <VerifyBanner />

            {/* No avatar and no name here. Identity belongs in the chrome — the rail
          carries it on desktop, the top strip on mobile — and repeating it at
          the top of the content column is both duplication and the only thing
          on this page that is about the reader rather than the competition.
          What a page head is actually for is orientation, so that is all this
          does. */}
            <header className="mb-5 flex items-baseline justify-between gap-4 border-b border-line pb-3">
                <h1 className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-dim">
                    Dashboard
                </h1>
                {hasAny && (
                    <p className="font-mono text-[11px] tracking-[0.08em] text-ink-faint tabular-nums">
                        {grouped.live.length > 0 && (
                            <span className="text-live">{grouped.live.length} live</span>
                        )}
                        {grouped.live.length > 0 && grouped.open.length > 0 && ' · '}
                        {grouped.open.length > 0 && `${grouped.open.length} open`}
                    </p>
                )}
            </header>

            {/* The event itself, before anything else on the page. One
                competition is the reason a participant opened this; the
                carousel below still carries the rest. Live outranks one
                merely taking registrations. */}
            {!isLoading && heroCompetition && <CompetitionHero competition={heroCompetition} />}

            <section className="mb-6 rounded-xl border border-line bg-surface-1 p-5 sm:p-6">
                <div className="mb-5">
                    <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-faint">
                        Your performance
                    </p>
                    <h2 className="mt-1 text-lg font-semibold">Your Progress</h2>
                    <section className="mb-6 rounded-xl border border-line bg-surface-1 p-5 sm:p-6">
                        <p className="font-mono text-[10px] uppercase tracking-[0.16em] text-ink-faint">
                            Your next step
                        </p>

                        <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <h2 className="text-lg font-semibold">{nextAction.title}</h2>
                                <p className="mt-1 max-w-xl text-sm leading-relaxed text-ink-dim">
                                    {nextAction.description}
                                </p>
                            </div>

                            <a
                                href={nextAction.href}
                                className="inline-flex shrink-0 items-center justify-center rounded-lg bg-accent px-4 py-2.5 text-sm font-medium text-white transition hover:opacity-90"
                            >
                                {nextAction.label}
                            </a>
                        </div>
                    </section>
                    <p className="mt-1 text-sm text-ink-dim">
                        Your achievements across all competitions.
                    </p>
                </div>

                <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
                    {progressItems.map((item) => (
                        <div
                            key={item.label}
                            className="rounded-lg border border-line bg-surface-2 p-4"
                        >
                            <p className="text-xs leading-relaxed text-ink-dim">{item.label}</p>

                            <p className="mt-2 text-2xl font-semibold tracking-tight">
                                {statsLoading ? '-' : (item.value ?? 0)}
                            </p>

                            {item.detail && (
                                <p className="mt-1 truncate text-xs text-ink-faint">
                                    {item.detail}
                                </p>
                            )}
                        </div>
                    ))}
                </div>
            </section>

            {isLoading ? (
                <SkeletonRows rows={3} />
            ) : !hasAny ? (
                <div className="overflow-hidden border border-line bg-surface-1">
                    <FaceOffRule />
                    <div className="p-6 text-center sm:p-10">
                        <h2 className="text-lg">Nothing running yet</h2>
                        <p className="mx-auto mt-2 max-w-md text-[14px] leading-relaxed text-ink-dim">
                            No competition has opened. When an organizer starts the next season it
                            appears here, and you will be able to join from this page.
                        </p>
                        {/* The explanation of what a competition is, in the one place it is
                actually useful: a screen with nothing else on it. On a populated
                dashboard it pushed the live round below the fold. */}
                        <p className="mx-auto mt-4 max-w-md border-t border-line pt-4 text-[13px] leading-relaxed text-ink-faint">
                            A competition runs in timed rounds: answer multiple-choice questions,
                            write code against hidden tests, then fix a broken program.
                        </p>
                    </div>
                </div>
            ) : (
                <>
                    {actionable.length > 0 && teamCompetitionId && (
                        // Two columns from lg up. Collapsing the three old sections into the
                        // carousel left the page about one screen tall with a lot of air
                        // under it; the rail puts the standings and the team beside the
                        // competition instead of leaving the right half empty.
                        <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_300px]">
                            {/* Wide-format panels stay in the wide column. TeamCard lays its
                  three figures out in a row, so in a 300px rail it wrapped into
                  a tall block — which is what made the page read as oversized
                  boxes rather than as a denser layout. */}
                            <div className="space-y-4">
                                <CompetitionCarousel
                                    competitions={actionable}
                                    onActiveChange={handleActive}
                                />
                                {/* Directly under the competition: during an event this is the
                    only panel anyone is actually reading. */}
                                <LiveNow competitionId={teamCompetitionId} />
                                {/* Directly beneath the live round, because the fixture is a
                    property of the round being played. Renders nothing for
                    anyone not in a team. */}
                                <MyMatchup competitionId={teamCompetitionId} />
                                {/* Beneath, not above. A team is a detail of the competition, and
                    it used to sit on top of the thing it belongs to. */}
                                <TeamCard competitionId={teamCompetitionId} />
                                <RoundSchedule competitionId={teamCompetitionId} />
                            </div>

                            {/* Sticky so the standings stay in view while the left column
                  scrolls — a short rail that follows reads as deliberate, where
                  a short rail that scrolls away just leaves a hole.
                  Below the fold on a phone, which is right: a participant on a
                  390px screen wants the live round first, not the standings. */}
                            <aside className="space-y-4 lg:sticky lg:top-6">
                                <StandingCard competitionId={teamCompetitionId} />
                                <ActivityFeed />
                            </aside>
                        </div>
                    )}

                    {past.length > 0 && (
                        <Section
                            icon={Trophy}
                            title="Finished"
                            count={past.length}
                            blurb="Closed to new submissions. Final standings are still readable."
                        >
                            <ul className="space-y-2">
                                {past.map((c) => (
                                    <li key={c.id}>
                                        <CompetitionRow competition={c} />
                                    </li>
                                ))}
                            </ul>
                        </Section>
                    )}
                </>
            )}
        </>
    )
}

export default function DashboardPage() {
    return (
        <AuthGate>
            <Shell>
                <DashboardContent />
            </Shell>
        </AuthGate>
    )
}
