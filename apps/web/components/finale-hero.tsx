'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Big_Shoulders } from 'next/font/google';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useId, useState } from 'react';
import { CompetitionHero } from '@/components/competition-hero';
import { CompetitionRulesDialog } from '@/components/competition-rules-dialog';
import { api } from '@/lib/api';
import { cn } from '@/lib/cn';
import { finaleGates, finaleStage, oneAtATimeLine, waitingLine } from '@/lib/finale-banner';
import { useRoundAttempt } from '@/lib/hooks';
import type { Competition, CompetitionListItem, RoundSummary } from '@/lib/types';
import styles from './finale-hero.module.css';

const display = Big_Shoulders({ subsets: ['latin'], variable: '--font-finale', display: 'swap' });

/// How often the dashboard looks for the round being scheduled, started or
/// paused while a finale banner is up. Nobody waiting should need to reload.
const FINALE_POLL_MS = 10_000;

function useSecondTicker() {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  return now;
}

function Gates({ round }: Readonly<{ round: RoundSummary }>) {
  const { data, dataUpdatedAt, isLoading } = useRoundAttempt(round.id);
  const now = useSecondTicker();

  if (isLoading) {
    return (
      <div className={styles.gates} aria-busy="true" aria-label="Loading the round's parts">
        <div className={styles.placeholder} />
        <div className={styles.placeholder} />
      </div>
    );
  }
  // The banner stands without them; the round page still says what is open.
  if (!data?.segments.length) return null;

  // The server's clock, carried forward by this screen's own ticks.
  const serverNow = Date.parse(data.serverNow) + Math.max(0, now - dataUpdatedAt);
  const rule = oneAtATimeLine(data.segments);

  return (
    <>
      <ol className={styles.gates}>
        {finaleGates(round.state, data, serverNow).map((gate, index) => (
          <li key={gate.segment} className={cn(styles.gate, styles[gate.tone])}>
            <p className={styles.meta}>
              <span>Gate {index + 1}</span>
              <span>{gate.count}</span>
            </p>
            <h3 className={styles.name}>{gate.name}</h3>
            <p className={styles.status}>{gate.status}</p>
            <p className={styles.detail}>{gate.detail}</p>
          </li>
        ))}
      </ol>
      {rule && (
        <p className={styles.rule}>
          <b>One at a time</b>
          <span>{rule}</span>
        </p>
      )}
    </>
  );
}

function Banner({
  competition,
  round,
}: Readonly<{
  competition: Competition;
  /// Null for the teaser, which must say nothing about the challenge.
  round: RoundSummary | null;
}>) {
  const [rulesOpen, setRulesOpen] = useState(false);
  const titleId = useId();
  const now = useSecondTicker();
  const when = round
    ? waitingLine(round.state, round.startsAt, now)
    : { text: 'The challenge is revealed on the day', clock: null };

  return (
    <section aria-labelledby={titleId} className={cn(display.variable, 'mb-10')}>
      <div className={styles.banner}>
        <div className={styles.top}>
          <div className={styles.words}>
            <p className={styles.eyebrow}>{competition.name}</p>
            <h2 id={titleId} className={styles.title}>
              Finale
            </h2>
            {round && <p className={styles.round}>{round.name}</p>}
            <p className={styles.when}>
              <i aria-hidden />
              <span>{when.text}</span>
              {when.clock && <b>{when.clock}</b>}
            </p>
            <div className={styles.actions}>
              {round?.state === 'LIVE' && (
                <Link
                  href={competition.joined ? `/rounds/${round.id}` : `/competitions/${competition.id}`}
                  className={cn(styles.button, styles.go)}
                >
                  {competition.joined ? 'Enter the round' : 'View competition'}
                </Link>
              )}
              <button type="button" onClick={() => setRulesOpen(true)} className={styles.button}>
                Read the rules
              </button>
            </div>
          </div>
          <div className={styles.art} aria-hidden>
            <div className={styles.sideTeal} />
            <div className={styles.sideOrange} />
            <div className={styles.disc}>
              <Image src="/icon.png" alt="" width={176} height={176} priority />
            </div>
          </div>
        </div>
        {round && <Gates round={round} />}
      </div>
      <CompetitionRulesDialog
        competition={competition}
        open={rulesOpen}
        onClose={() => setRulesOpen(false)}
      />
    </section>
  );
}

/// The dashboard's lead banner: the finale poster when the featured competition
/// has reached its finale, and the usual banner at every other time, including
/// while loading or if the details cannot be read.
export function FinaleHero({ competition }: Readonly<{ competition: CompetitionListItem }>) {
  const { data } = useQuery({
    queryKey: ['competition', competition.id],
    queryFn: () => api<Competition>(`/competitions/${competition.id}`),
    refetchInterval: (query) =>
      query.state.data && finaleStage(query.state.data) ? FINALE_POLL_MS : false,
  });
  const stage = data ? finaleStage(data) : null;

  if (!data || !stage) return <CompetitionHero competition={competition} />;

  return <Banner competition={data} round={stage.kind === 'round' ? stage.round : null} />;
}
