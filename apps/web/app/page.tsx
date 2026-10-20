import Link from 'next/link';
import { HeroBoard } from '@/components/hero-board';
import { LiveBand } from '@/components/live-band';
import { LiveChip } from '@/components/live-chip';
import { LiveCompetitionProvider } from '@/components/live-competition-provider';
import { Reveal } from '@/components/reveal';
import {
  ArrowRight,
  Bug,
  Code2,
  EyeOff,
  ListChecks,
  ServerCog,
  ShieldCheck,
} from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';
import { BrandMark } from '@/components/brand-mark';
import { ProductPreview } from '@/components/product-preview';

// Illustrative weights: organizers set their own per competition.
//
// Question counts and round lengths used to sit under each card. They are set
// per competition too, so stating them here was both noise and a number a
// reader could hold the event to. The weights stay, because how a final score
// is composed is the thing somebody deciding whether to enter actually wants.
const ROUNDS = [
  {
    tag: 'Round 1',
    icon: ListChecks,
    name: 'Knowledge Arena',
    copy: 'Multiple-choice across algorithms, data structures, databases, security and Git. Graded on the server the moment you answer, in an order nobody else sees.',
    weight: '30%',
  },
  {
    tag: 'Round 2',
    icon: Code2,
    name: 'Code Sprint',
    copy: 'Timed problems in any of eight languages, executed in a sandboxed judge against test cases you never see. Partial credit for partial progress.',
    weight: '40%',
  },
  {
    tag: 'Round 3',
    icon: Bug,
    name: 'Bug Hunt',
    copy: 'A bug report, the failing output, and broken code that compiles. Find the fault and fix it. Hidden tests decide whether you actually did.',
    weight: '30%',
  },
];

// Steps 03 to 05 used to name the three rounds one by one — the same three the
// section below sets out in full, with more detail and their weights. Naming
// them twice made the arc look longer than it is and said nothing the second
// time, so the rounds collapse into the single step they actually are.
const TIMELINE = [
  { step: '01', title: 'Register', copy: 'Create an account and join the competition.' },
  { step: '02', title: 'Form a team', copy: 'Start a team, or join one with a six-character code.' },
  { step: '03', title: 'Compete', copy: 'Three rounds, back to back. Each one on its own clock.' },
  { step: '04', title: 'Final standings', copy: 'Weighted across rounds, tie-breaks applied.' },
];

const INTEGRITY = [
  {
    icon: ServerCog,
    title: 'Scored on the server',
    copy: 'Nothing the browser sends is trusted as a score. Every point is computed server-side, and every result can be reconstructed from what was recorded.',
  },
  {
    icon: EyeOff,
    title: 'Tests you never see',
    copy: 'Solutions are graded against hidden test cases. Reading the samples is not enough, because the answer cannot be hard-coded.',
  },
  {
    icon: ShieldCheck,
    title: 'Isolated execution',
    copy: 'Submitted code runs sandboxed, with CPU, memory and process limits, and no network access at all.',
  },
];

export default function LandingPage() {
  return (
    <main id="main" className="split-page relative isolate">

      {/* ── Hero ─────────────────────────────────────────────────────────── */}
      {/* The provider is what opts the band and the arena into live data.
          Outside it — the auth pages render the same illustration — nothing is
          fetched. */}
      <LiveCompetitionProvider>
        <LiveBand />

        <div className="relative z-10 mx-auto flex max-w-6xl items-center justify-between px-5 pt-5">
          <BrandMark size={30} priority />
          <div className="flex items-center gap-2.5">
            <LiveChip />
            <ThemeToggle />
          </div>
        </div>

        {/*
          Two sides and a hard division between them. The left is the invitation,
          the right is the contest itself — and the seam is where they meet, which
          is the whole idea of a face-off drawn as geometry.
        */}
        <section className="split-stage mt-6 border-y border-line">
          <div aria-hidden className="split-ground-a" />
          <div aria-hidden className="split-ground-b" />
          <div aria-hidden className="split-seam-a" />
          <div aria-hidden className="split-seam-b" />

          <div className="split-panes mx-auto max-w-6xl gap-10 px-5 py-20 sm:py-24">
            <div className="min-w-0">
              <span className="font-mono text-[11px] uppercase tracking-[0.2em] text-brand-bright">
                Season 1 · Akwannya Hub
              </span>

              {/* Archivo at 900, uppercase, set tight. Deliberately smaller than
                  a hero headline usually goes: at display scale this face is
                  already loud, and the extra size was shouting. */}
              <h1 className="mt-5 font-display text-[clamp(2.1rem,5.2vw,3.5rem)] leading-[0.94] font-black tracking-[-0.035em] uppercase">
                Learn.
                <br />
                Build.
                <br />
                <span className="text-brand-bright">Compete.</span>
              </h1>

              <p className="mt-4 font-display text-[clamp(1rem,2vw,1.25rem)] font-semibold tracking-[-0.02em] text-ink-dim uppercase">
                Then do it again, faster.
              </p>

              <p className="mt-6 max-w-[34ch] text-[15px] leading-relaxed text-ink-dim">
                A live competition for software engineers, not a practice site. Real rounds on a
                real schedule, teams head to head, and a leaderboard the whole room watches move.
              </p>

              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  href="/register"
                  className="inline-flex items-center gap-2 border border-brand bg-brand px-6 py-3 font-mono text-[12px] font-semibold tracking-[0.16em] text-white uppercase transition-colors hover:border-brand-bright hover:bg-brand-bright"
                >
                  Enter the arena
                  <ArrowRight aria-hidden size={15} strokeWidth={2} />
                </Link>
                <Link
                  href="/login"
                  className="inline-flex items-center border border-line px-6 py-3 font-mono text-[12px] font-semibold tracking-[0.16em] text-ink uppercase transition-colors hover:border-line-bright"
                >
                  Sign in
                </Link>
              </div>
            </div>

            {/* The contest side: the board, live when there is one. */}
            <div className="min-w-0 self-center sm:pl-6">
              <HeroBoard />
            </div>
          </div>
        </section>
      </LiveCompetitionProvider>

      {/* ── A look inside ────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-5xl px-5 pt-4 pb-6 sm:pt-8">
        <Reveal>
          <h2 className="text-center font-mono text-[11px] uppercase tracking-[0.2em] text-ink-faint">
            What it looks like from the inside
          </h2>
          <p className="mx-auto mt-3 max-w-xl text-center text-[14px] leading-relaxed text-ink-dim">
            Four screens a competitor actually spends the event on.
          </p>
          <div className="mt-7">
            <ProductPreview />
          </div>
        </Reveal>
      </section>

      {/* ── How it runs ──────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="rule-fade" aria-hidden />

        <h2 className="mt-12 font-mono text-[11px] uppercase tracking-[0.2em] text-ink-faint">
          How a Face-Off runs
        </h2>

        <Reveal><ol className="mt-8 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {TIMELINE.map((item, i) => (
            <li key={item.step} className="group relative">
              {/* Connector, drawn only between items on a single row. */}
              {i < TIMELINE.length - 1 && (
                <span
                  aria-hidden
                  className="absolute top-4 left-[3.25rem] hidden h-px w-[calc(100%-2.5rem)] bg-gradient-to-r from-line-bright to-transparent lg:block"
                />
              )}

              <span
                className={`numeral text-[2.5rem] leading-none ${i === 0 ? 'numeral-active' : ''}`}
              >
                {item.step}
              </span>

              <h3 className="mt-3 text-[16px]">{item.title}</h3>
              <p className="mt-1.5 text-[14px] leading-relaxed text-ink-dim">{item.copy}</p>
            </li>
          ))}
        </ol></Reveal>
      </section>

      {/* ── The rounds, framed as a matchup ──────────────────────────────── */}
      {/* On the split stage, because this section was already a matchup in
          everything but its layout. */}
      <section className="split-stage border-y border-line">
        <div aria-hidden className="split-ground-a" />
        <div aria-hidden className="split-ground-b" />
        <div aria-hidden className="split-seam-a" />
        <div aria-hidden className="split-seam-b" />

        <div className="relative mx-auto max-w-6xl px-5 py-20">
          <h2 className="font-mono text-[11px] uppercase tracking-[0.2em] text-ink-faint">
            The rounds
          </h2>

          {/* Cells sharing edges rather than three floating cards: the weights
              are a table of figures, and the brutalist grid says so. */}
          <Reveal className="relative mt-8 grid items-stretch border border-line sm:grid-cols-3">
            {ROUNDS.map((round) => (
              <article
                key={round.tag}
                className="border-b border-line p-6 transition-colors last:border-b-0 hover:bg-surface-1/40 sm:border-r sm:border-b-0 sm:last:border-r-0"
              >
                <div className="flex items-baseline justify-between gap-3">
                  <span className="inline-flex items-center gap-2 font-mono text-[11px] uppercase tracking-[0.16em] text-brand-bright">
                    <round.icon aria-hidden size={14} strokeWidth={2} />
                    {round.tag}
                  </span>
                  <span className="font-display text-[26px] leading-none font-black tabular-nums text-live">
                    {round.weight}
                  </span>
                </div>

                <h3 className="mt-4 font-display text-[20px] font-extrabold tracking-[-0.025em] uppercase">
                  {round.name}
                </h3>
                <p className="mt-3 text-[14.5px] leading-relaxed text-ink-dim">{round.copy}</p>
              </article>
            ))}
          </Reveal>

          <p className="mt-6 max-w-[62ch] text-[14px] leading-relaxed text-ink-faint">
            Round weights combine into one final score. Ties break on challenges completed, then
            total time, then who got there first.
          </p>
        </div>
      </section>

      {/* ── Integrity ────────────────────────────────────────────────────── */}
      <section className="mx-auto max-w-6xl px-5 py-20">
        <div className="max-w-2xl">
          <h2 className="font-display text-[clamp(1.6rem,3.2vw,2.1rem)] leading-[1.05] font-extrabold tracking-[-0.03em] uppercase">
            Built so the result
            <br />
            <span className="text-brand-bright">actually means something</span>
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-dim">
            A competition is only worth entering if it cannot be gamed. These are not features.
            They are the reason the leaderboard can be trusted.
          </p>
        </div>

        <Reveal className="mt-10 grid gap-8 sm:grid-cols-3">
          {INTEGRITY.map((item) => (
            <div key={item.title} className="border-t border-line pt-5">
              <span className="grid size-9 place-items-center rounded-xl border border-line bg-surface-2 text-brand-bright">
                <item.icon aria-hidden size={17} strokeWidth={1.5} />
              </span>
              <h3 className="mt-3 text-[16px]">{item.title}</h3>
              <p className="mt-2 text-[14px] leading-relaxed text-ink-faint">{item.copy}</p>
            </div>
          ))}
        </Reveal>
      </section>

      {/* ── Close ────────────────────────────────────────────────────────── */}
      <section className="relative overflow-hidden border-t border-line">

        <div className="relative mx-auto max-w-6xl px-5 py-24 text-center">
          <h2 className="font-display text-[clamp(1.8rem,4vw,2.6rem)] leading-[1.02] font-black tracking-[-0.035em] uppercase">
            Take your place on the board
          </h2>
          <p className="mx-auto mt-4 max-w-sm text-[15px] leading-relaxed text-ink-dim">
            Create an account, form a team, and see how far you get.
          </p>

          <Link
            href="/register"
            className="glow-brand mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-brand px-7 text-[15px] font-medium text-white transition-colors hover:bg-brand-bright"
          >
            Create an account
            <ArrowRight aria-hidden size={16} strokeWidth={1.75} />
          </Link>

          <p className="mt-16 font-mono text-[12px] tracking-wide text-ink-faint">
            Software Engineering Face-Off · An{' '}
            <a
              href="https://akwannya-hub.org"
              className="text-ink-dim underline underline-offset-4 transition-colors hover:text-brand-bright"
              target="_blank"
              rel="noreferrer"
            >
              Akwannya Hub
            </a>{' '}
            program
          </p>
        </div>
      </section>
    </main>
  );
}
