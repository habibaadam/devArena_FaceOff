'use client';

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { Celebration } from '@/components/stage/celebration';
import { Dock, type DockLine } from '@/components/stage/dock';
import { Hud } from '@/components/stage/hud';
import { PresenceToast } from '@/components/stage/presence-toast';
import { ArenaScene } from '@/components/stage/scenes';
import type { ArenaPulse } from '@/lib/arena-pulses';
import { cn } from '@/lib/cn';
import { initialDirector, nextState, type DirectorContext, type DirectorState } from '@/lib/director';
import type { FieldStatus, LivePayload, PublicRound, StageItem, TeamRow } from '@/lib/public-api';
import { roundCue } from '@/lib/round-cue';
import { feedLine, foldPresence, pulseFor, toastActive, toastLabel, type ToastState } from '@/lib/stage-glue';
import { detectMoments, type Moment } from '@/lib/stage-model';
import { useStageSoundTriggers } from '@/lib/use-stage-sound-triggers';

/// Fake data only. Nothing here talks to the API.

const SEED: [string, number, number][] = [
  ['Team Kestrel', 0.42, 5],
  ['Team Otter', 0.36, 4],
  ['Team Lynx', 0.31, 4],
  ['Team Heron', 0.27, 3],
  ['Team Badger', 0.18, 2],
  ['Team Falcon', 0, 0],
];

const PEOPLE = ['Amara Osei', 'Leo Brandt', 'Mina Haddad', 'Tomas Reyes', 'Ines Varga', 'Kofi Mensah'];

const ROUNDS: PublicRound[] = [
  { id: 'r1', name: 'Round 1: Foundations', type: 'MCQ', state: 'LIVE', orderIndex: 0, durationSeconds: 1800, _count: { challenges: 20 } },
  { id: 'r2', name: 'Round 2: Build It', type: 'CODING', state: 'PENDING', orderIndex: 1, durationSeconds: 2700, _count: { challenges: 6 } },
  { id: 'r3', name: 'Round 3: Bug Hunt', type: 'DEBUGGING', state: 'PENDING', orderIndex: 2, durationSeconds: 2400, _count: { challenges: 4 } },
];

const FIELD: FieldStatus = { enrolled: 18, started: 15, working: 11, finished: 4, notStarted: 3, longestRemainingMs: 1_260_000 };

function ranked(rows: { name: string; finalScore: number; completedChallenges: number }[]): TeamRow[] {
  const sorted = [...rows].sort((a, b) => b.finalScore - a.finalScore);
  return sorted.map((t) => ({
    rank: sorted.findIndex((o) => o.finalScore === t.finalScore) + 1,
    teamId: t.name.toLowerCase().replace(/\s+/g, '-'),
    name: t.name,
    avatarUrl: null,
    memberCount: 3,
    finalScore: Math.round(t.finalScore * 10_000) / 10_000,
    completedChallenges: t.completedChallenges,
  }));
}

const seedTeams = () => ranked(SEED.map(([name, finalScore, completedChallenges]) => ({ name, finalScore, completedChallenges })));

function livePayload(rounds: PublicRound[]): LivePayload {
  const current = rounds.find((r) => r.state === 'LIVE') ?? null;
  return {
    competition: { id: 'preview', slug: 'preview', name: 'Preview Invitational (fake data)', description: null, state: 'LIVE' },
    rounds,
    currentRound: current,
    field: current ? FIELD : null,
    matchups: [],
    serverNow: new Date(0).toISOString(),
  };
}

const CTX = { hasSpotlight: false, hasDuels: false };
const silent = () => {};
const noSound = {
  enabled: false,
  muted: true,
  master: 0,
  musicOn: false,
  onEnable: silent,
  onToggleMute: silent,
  onToggleMusic: silent,
  onMaster: silent,
};

const BUTTON =
  'stage-hud-cut inline-flex min-h-9 items-center justify-center whitespace-nowrap bg-surface-2 px-3 font-sans text-sm font-bold uppercase tracking-[0.04em] text-ink hover:bg-surface-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-brand-bright aria-pressed:shadow-[inset_0_-3px_0_var(--stage-signal)] disabled:cursor-not-allowed disabled:opacity-50';

function Group({ title, note, children }: { title: string; note: string; children: ReactNode }) {
  return (
    <fieldset className="min-w-0 border-l-2 border-[var(--stage-signal)] pl-3">
      <legend className="font-display text-base font-extrabold uppercase leading-none tracking-[0.04em] text-ink">
        {title}
      </legend>
      <p className="mt-1 text-xs font-semibold text-ink-dim">{note}</p>
      <div className="mt-2 flex flex-wrap gap-2">{children}</div>
    </fieldset>
  );
}

export function StagePreview() {
  const [teams, setTeams] = useState<TeamRow[]>(seedTeams);
  const [rounds, setRounds] = useState<PublicRound[]>(ROUNDS);
  const [feed, setFeed] = useState<StageItem[]>([]);
  const [pulses, setPulses] = useState<ArenaPulse[]>([]);
  const [toast, setToast] = useState<ToastState | null>(null);
  const [moments, setMoments] = useState<{ seq: number; list: Moment[] }>({ seq: 0, list: [] });
  const [now, setNow] = useState(0);
  const [director, setDirector] = useState<DirectorState>(() => ({ ...initialDirector(0), pinned: 'arena' }));
  const [theme, setTheme] = useState<'light' | 'dark' | null>(null);
  const seq = useRef(0);

  const live = livePayload(rounds);
  const latest = useRef({ live, teams });
  useEffect(() => {
    latest.current = { live, teams };
  });

  const tick = useCallback((extra: Partial<DirectorContext> = {}) => {
    const t = Date.now();
    setNow(t);
    setDirector((d) => nextState(d, { now: t, ...CTX, moments: [], ...extra }));
  }, []);

  useEffect(() => {
    const timer = setInterval(() => tick(), 500);
    return () => clearInterval(timer);
  }, [tick]);

  // The page's own theme comes back when the preview closes.
  useEffect(() => {
    const root = document.documentElement;
    const original = root.dataset.theme;
    setTheme(original === 'light' ? 'light' : 'dark');
    return () => {
      if (original === undefined) delete root.dataset.theme;
      else root.dataset.theme = original;
    };
  }, []);
  const applyTheme = (next: 'light' | 'dark') => {
    document.documentElement.dataset.theme = next;
    setTheme(next);
  };

  // The real round detector; the preview only swaps the sound for silence.
  const onRound = useCallback(
    (event: 'start' | 'finish', roundId: string) => {
      const cue = roundCue(event, roundId, latest.current.live, latest.current.teams);
      if (cue) tick({ round: cue });
    },
    [tick],
  );
  useStageSoundTriggers(teams, live, moments, director.scene, silent, onRound);

  const nextId = () => `preview-${++seq.current}`;

  /// Applies a standings change the way the live stage sees one: moments from the diff.
  const changeStandings = (edit: (rows: TeamRow[]) => TeamRow[], ev: StageItem | null = null) => {
    const next = ranked(edit(teams));
    const found = detectMoments(teams, next, ev);
    setTeams(next);
    if (ev) setFeed((f) => [ev, ...f].slice(0, 10));
    setMoments((m) => ({ seq: m.seq + 1, list: found }));
    tick({ moments: found });
  };

  const bump = (rows: TeamRow[], name: string, by: number, solved = 1) =>
    rows.map((t) =>
      t.name === name ? { ...t, finalScore: t.finalScore + by, completedChallenges: t.completedChallenges + solved } : t,
    );

  const leadChange = () => {
    const [first, second] = teams;
    changeStandings((rows) => bump(rows, second.name, first.finalScore - second.finalScore + 0.03));
  };
  const overtake = () => {
    const [, , third, fourth] = teams;
    changeStandings((rows) => bump(rows, fourth.name, third.finalScore - fourth.finalScore + 0.01));
  };
  const bigJump = () => {
    const [first] = teams;
    changeStandings((rows) => bump(rows, first.name, Math.ceil(first.finalScore * 0.15 * 1000) / 1000 + 0.01));
  };
  const firstSolve = () => {
    let base = teams;
    let target = base.find((t) => t.completedChallenges === 0);
    if (!target) {
      // Every team has scored; put the last one back to zero so there is a first solve to show.
      const last = base[base.length - 1];
      base = ranked(base.map((t) => (t.teamId === last.teamId ? { ...t, finalScore: 0, completedChallenges: 0 } : t)));
      target = base[base.length - 1];
    }
    const ev: StageItem = {
      id: nextId(),
      at: new Date().toISOString(),
      kind: 'solve',
      who: 'Kofi Mensah',
      team: { name: target.name, avatarUrl: null },
      round: live.currentRound?.name ?? 'Round 1: Foundations',
      challenge: 'Two Sum Variants',
      points: 5,
    };
    const next = ranked(bump(base, target.name, 0.05));
    const found = detectMoments(base, next, ev);
    setTeams(next);
    setFeed((f) => [ev, ...f].slice(0, 10));
    setMoments((m) => ({ seq: m.seq + 1, list: found }));
    tick({ moments: found });
  };

  const presence = (kind: 'join' | 'start', segment?: StageItem['segment']) => {
    const team = teams[Math.floor(Math.random() * teams.length)];
    const item: StageItem = {
      id: nextId(),
      at: new Date().toISOString(),
      kind,
      who: PEOPLE[seq.current % PEOPLE.length],
      team: { name: team.name, avatarUrl: null },
      round: live.currentRound?.name ?? '',
      segment,
    };
    const pulse = pulseFor(item, teams);
    if (pulse) setPulses((p) => [...p, pulse].slice(-20));
    const t = Date.now();
    setNow(t);
    setToast((cur) => foldPresence(cur, item, t));
  };

  const roundStart = () =>
    setRounds((rs) => {
      const at = rs.findIndex((r) => r.state === 'LIVE');
      const done = rs.map((r) => r.state === 'COMPLETED').lastIndexOf(true);
      const from = at >= 0 ? at : done;
      const target = (from + 1) % rs.length;
      return rs.map((r, i) => ({
        ...r,
        state: i === target ? 'LIVE' : target === 0 ? 'PENDING' : i < target ? 'COMPLETED' : 'PENDING',
      }));
    });
  const roundFinish = () =>
    setRounds((rs) => rs.map((r) => (r.state === 'LIVE' ? { ...r, state: 'COMPLETED' } : r)));

  const reset = () => {
    setTeams(seedTeams());
    setFeed([]);
    setPulses([]);
    setToast(null);
    setDirector((d) => ({ ...d, cutaway: null, queued: null }));
  };

  const liveRound = live.currentRound;
  const latestItem = feed[0];
  let line: DockLine | null = null;
  if (latestItem) line = { key: latestItem.id, ...feedLine(latestItem) };
  else if (toast && toastActive(toast, now)) line = { key: `toast-${toast.shownAt}`, who: '', text: toastLabel(toast), points: null };

  return (
    <div className="stage-theme flex min-h-dvh flex-col bg-surface-0 text-ink lg:h-dvh">
      <section
        aria-label="Event controls"
        className="shrink-0 border-b-2 border-[var(--stage-signal)] bg-surface-1 px-4 py-3 xl:px-10"
      >
        <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
          <h1 className="font-display text-2xl font-black uppercase leading-none tracking-[0.02em]">
            Stage preview
            <span className="ml-3 font-sans text-sm font-bold tracking-[0.08em] text-live">
              Fake data · development only · not the live stage
            </span>
          </h1>
          <p className="text-xs font-semibold text-ink-dim">
            Each button fires the event through the real stage components and director.
          </p>
        </div>

        <div className="mt-3 grid gap-x-6 gap-y-4 sm:grid-cols-2 xl:grid-cols-[repeat(4,auto)] xl:justify-start">
          <Group title="Moments" note="Lead change, overtake and big jump cut away; a first solve flares only.">
            <button type="button" className={BUTTON} onClick={leadChange}>Lead change</button>
            <button type="button" className={BUTTON} onClick={overtake}>Overtake</button>
            <button type="button" className={BUTTON} onClick={firstSolve}>First solve</button>
            <button type="button" className={BUTTON} onClick={bigJump}>Big jump</button>
          </Group>
          <Group title="Presence" note="Toast bottom left, flare on the team's marker.">
            <button type="button" className={BUTTON} onClick={() => presence('join')}>Join</button>
            <button type="button" className={BUTTON} onClick={() => presence('start', 'MCQ')}>Started MCQ</button>
            <button type="button" className={BUTTON} onClick={() => presence('start', 'CODING')}>Started Coding</button>
            <button type="button" className={BUTTON} onClick={() => presence('start', 'DEBUGGING')}>Started Debugging</button>
          </Group>
          <Group title="Rounds" note={liveRound ? `${liveRound.name} is live` : 'No round live'}>
            <button type="button" className={BUTTON} onClick={roundStart}>Round start</button>
            <button type="button" className={BUTTON} onClick={roundFinish} disabled={!liveRound} title={liveRound ? undefined : 'Start a round first'}>
              Round finish
            </button>
          </Group>
          <Group title="View" note="Theme applies to the whole page while the preview is open.">
            <button type="button" className={BUTTON} aria-pressed={theme === 'dark'} onClick={() => applyTheme('dark')}>Dark</button>
            <button type="button" className={BUTTON} aria-pressed={theme === 'light'} onClick={() => applyTheme('light')}>Light</button>
            <button type="button" className={cn(BUTTON, 'text-ink-dim')} onClick={reset}>Reset</button>
          </Group>
        </div>
      </section>

      <main className="relative flex min-h-[44rem] flex-1 flex-col overflow-hidden lg:min-h-0">
        <Hud
          live={live}
          connection="live"
          scene={director.scene}
          pinned={false}
          available={CTX}
          onPin={silent}
          onNext={silent}
          onGoTo={silent}
          sound={noSound}
        />
        <section className="relative min-h-0 flex-1">
          <div className="absolute inset-0 overflow-y-auto overflow-x-hidden px-4 py-4 xl:px-10 xl:py-8">
            <ArenaScene teams={teams} pulses={pulses} feed={feed} />
          </div>
          <Celebration cue={director.cutaway} />
          <PresenceToast toast={toast} now={now} />
        </section>
        <Dock progress={1} progressKey="preview" line={line} />
      </main>
    </div>
  );
}
