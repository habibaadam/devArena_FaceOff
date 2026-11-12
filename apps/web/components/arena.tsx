'use client';

import { motion, useAnimationFrame, useMotionValue, useSpring } from 'framer-motion';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useArenaStandings } from '@/lib/use-arena-standings';
import { type MockTeam } from '@/lib/use-mock-standings';
import { dustField } from '@/lib/dust';
import { orbitRadii, ringCountFor, slotFor } from '@/lib/arena-slots';
import { newPulses, seedPulses, type ArenaPulse } from '@/lib/arena-pulses';

/// The arena: an isometric stadium bowl with the field's teams orbiting it.
///
/// Built as geometry rather than an image so it follows the theme toggle and
/// stays crisp at any size. Inside a `LiveCompetitionProvider` the nodes are
/// the real field; everywhere else they are a simulation.
///
/// Composition rules borrowed from the reference illustration: one light
/// source (the column from above), one accent colour (the orange LIVE mark),
/// one subject. Everything else is tone-on-tone so the eye lands where the
/// contest is.

const W = 800;
const H = 560;
const CX = 400;
const CY = 330;
// Isometric squash: an ellipse this flat reads as a circle seen from a stand.
const K = 0.42;

// The bowl. The outer rim is highest and widest; every seat row inward is
// smaller and sits LOWER on screen, so the stands descend to the floor. (A
// pedestal, like the trophy in the reference, would do the opposite.)
const RIM = { rx: 190, dy: -30, wall: 46 };
const ROWS = [
  { rx: 158, dy: -18 },
  { rx: 126, dy: -7 },
  { rx: 96, dy: 3 },
];
const FLOOR = { rx: 66, dy: 12 };
// Height of each step's vertical face, visible on the far side only.
const RISER = 9;

// Wider than the rim and flatter than the tiers: a shadow spreads, and this one
// is cast by a light source high above.
const GROUND = { rx: Math.round(RIM.rx * 1.22), ry: Math.round(RIM.rx * 1.22 * K * 0.62) };

// Where the first node sits. The rest are spread evenly around the ring so
// labels never overlap.
const FIRST_ANGLE = 0.35;

// How long a flare lives on a node.
const FLARE_MS = 1100;

// Radians per second along a ring. A full lap takes over two minutes; the
// motion is felt, not watched.
const DRIFT = 0.024;

const DUST = dustField(96, 20260919, W, H * 0.78);

/// The near face of a short elliptical cylinder: the outer wall of the bowl.
/// Top edge is the near half of the rim ellipse; bottom edge is the same half
/// dropped by `h`. Sweep flags follow SVG's y-down convention.
function drumPath(cx: number, cy: number, rx: number, ry: number, h: number): string {
  return [
    `M ${cx - rx} ${cy}`,
    `A ${rx} ${ry} 0 0 0 ${cx + rx} ${cy}`,
    `L ${cx + rx} ${cy + h}`,
    `A ${rx} ${ry} 0 0 1 ${cx - rx} ${cy + h}`,
    'Z',
  ].join(' ');
}

export function Arena({ backdrop = false }: { backdrop?: boolean } = {}) {
  const { teams, clock, label, reduceMotion } = useArenaStandings();
  return <ArenaView teams={teams} clock={clock} label={label} reduceMotion={reduceMotion} backdrop={backdrop} />;
}

export function ArenaView({
  teams,
  clock = null,
  label,
  reduceMotion,
  backdrop = false,
  pulses,
}: {
  teams: MockTeam[];
  clock?: string | null;
  label: string;
  reduceMotion: boolean | null;
  backdrop?: boolean;
  pulses?: readonly ArenaPulse[];
}) {
  const ringCount = ringCountFor(teams.length);
  const orbits = useMemo(() => orbitRadii(ringCount), [ringCount]);
  const spread = (Math.PI * 2) / ringCount;

  // Each pulse flares once; it is dropped again when its flare has played.
  // Pulses already present at mount are history: the stage remounts this view
  // on every scene cycle and must not replay them.
  const seen = useRef<Set<string> | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const [flares, setFlares] = useState<ArenaPulse[]>([]);
  useEffect(() => {
    if (seen.current === null) {
      seen.current = seedPulses(pulses ?? []);
      return;
    }
    const fresh = newPulses(seen.current, pulses ?? []);
    if (fresh.length === 0) return;
    setFlares((cur) => [...cur, ...fresh]);
    const done = new Set(fresh.map((p) => p.id));
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      setFlares((cur) => cur.filter((p) => !done.has(p.id)));
    }, FLARE_MS + 100);
    timers.current.add(timer);
  }, [pulses]);
  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
      seen.current = null;
      setFlares([]);
    };
  }, []);

  // A node keeps the spot on its ring where it first appeared, so an overtake
  // glides inward instead of teleporting around the bowl. Real teams arrive
  // with UUIDs, so the slot cannot be looked up from a fixed table.
  const slots = useRef(new Map<string, number>());
  const angleFor = (id: string) => {
    return FIRST_ANGLE + slotFor(slots.current, id, ringCount) * spread;
  };

  return (
    <div className="relative">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-auto w-full select-none"
        aria-hidden
        focusable="false"
      >
        <defs>
          <linearGradient id="arena-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--arena-sky-top)" />
            <stop offset="1" stopColor="var(--arena-wall-shadow)" />
          </linearGradient>

          {/* The key light: teal, off-centre and above, like a single stadium lamp. */}
          <radialGradient id="arena-key" cx="0.5" cy="0.42" r="0.5">
            <stop offset="0" stopColor="var(--color-brand)" stopOpacity="0.28" />
            <stop offset="0.55" stopColor="var(--color-brand)" stopOpacity="0.06" />
            <stop offset="1" stopColor="var(--color-brand)" stopOpacity="0" />
          </radialGradient>

          <radialGradient id="arena-floor" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="var(--color-brand-bright)" stopOpacity="0.95" />
            <stop offset="0.6" stopColor="var(--color-brand)" stopOpacity="0.55" />
            <stop offset="1" stopColor="var(--color-brand-deep)" stopOpacity="0.25" />
          </radialGradient>

          <linearGradient id="arena-beam" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="var(--color-brand-bright)" stopOpacity="0" />
            <stop offset="0.7" stopColor="var(--color-brand-bright)" stopOpacity="0.55" />
            <stop offset="1" stopColor="var(--color-brand-bright)" stopOpacity="0.9" />
          </linearGradient>

          {/* The outer wall, lit from the left where the key light falls. */}
          <linearGradient id="arena-wall" x1="0" y1="0" x2="1" y2="0">
            <stop offset="0" stopColor="var(--arena-tier)" />
            <stop offset="0.5" stopColor="var(--arena-tier-deep)" />
            <stop offset="1" stopColor="var(--arena-sky-bottom)" />
          </linearGradient>

          {/* The shadow the bowl casts on the field. Transparent in the dark
              theme, where there is nothing for it to fall on. */}
          <radialGradient id="arena-ground" cx="0.5" cy="0.5" r="0.5">
            <stop offset="0" stopColor="var(--arena-ground)" stopOpacity="0.55" />
            <stop offset="0.65" stopColor="var(--arena-ground)" stopOpacity="0.22" />
            <stop offset="1" stopColor="var(--arena-ground)" stopOpacity="0" />
          </radialGradient>

          {/* The only filter on the page. Blur is expensive; one glow is enough. */}
          <filter id="arena-glow" x="-60%" y="-120%" width="220%" height="340%">
            <feGaussianBlur stdDeviation="14" />
          </filter>
        </defs>

        {/* ── Sky ───────────────────────────────────────────────────────
            Skipped in backdrop mode: the page's own sky is already behind
            this, and a second filled rect would show as a box edge. */}
        {!backdrop && <rect width={W} height={H} fill="url(#arena-sky)" />}
        <g fill="var(--arena-dust)" className={backdrop ? 'hidden' : undefined}>
          {DUST.map((d, i) => (
            <circle
              key={i}
              cx={d.x}
              cy={d.y}
              r={d.r}
              opacity={d.o}
              className={i % 2 ? 'hidden sm:inline' : undefined}
            />
          ))}
        </g>
        <ellipse cx={CX} cy={CY} rx={420} ry={260} fill="url(#arena-key)" />

        {/* Ground contact, under the base of the outer wall. Drawn before the
            orbits so the rings still cross it. */}
        <ellipse
          cx={CX}
          cy={CY + RIM.dy + RIM.wall}
          rx={GROUND.rx}
          ry={GROUND.ry}
          fill="url(#arena-ground)"
        />

        {/* ── Orbits ──────────────────────────────────────────────────── */}
        <g fill="none" stroke="var(--arena-ring)">
          {orbits.map((rx, i) => (
            <ellipse
              key={rx}
              cx={CX}
              cy={CY}
              rx={rx}
              ry={rx * K}
              strokeWidth={i === 0 ? 1.1 : 0.8}
              strokeOpacity={1 - i * 0.14}
            />
          ))}
        </g>

        {/* ── Stadium ─────────────────────────────────────────────────── */}
        <g>
          {/* Outer wall, then the rim's top surface. */}
          <path
            d={drumPath(CX, CY + RIM.dy, RIM.rx, RIM.rx * K, RIM.wall)}
            fill="url(#arena-wall)"
            stroke="var(--color-brand)"
            strokeOpacity={backdrop ? 0.55 : 0.35}
            strokeWidth={1}
          />
          <ellipse
            cx={CX}
            cy={CY + RIM.dy}
            rx={RIM.rx}
            ry={RIM.rx * K}
            fill="var(--arena-tier)"
            stroke="var(--color-brand)"
            strokeOpacity={backdrop ? 0.85 : 0.6}
            strokeWidth={backdrop ? 1.6 : 1.2}
          />
          <SeatRow cx={CX} cy={CY + RIM.dy} rx={RIM.rx - 8} strong={backdrop} />

          {/* Each row inward: its riser (the same ellipse lifted by RISER, in
              the dark tone) and then the seat surface on top. The dark crescent
              left showing on the far side is the vertical step face. */}
          {ROWS.map((row, i) => (
            <g key={i}>
              <ellipse
                cx={CX}
                cy={CY + row.dy - RISER}
                rx={row.rx}
                ry={row.rx * K}
                fill="var(--arena-tier-deep)"
              />
              <ellipse
                cx={CX}
                cy={CY + row.dy}
                rx={row.rx}
                ry={row.rx * K}
                fill={i % 2 ? 'var(--arena-tier-deep)' : 'var(--arena-tier)'}
                stroke="var(--color-brand)"
                strokeOpacity={backdrop ? 0.7 : 0.45}
                strokeWidth={backdrop ? 1.3 : 1}
              />
              <SeatRow cx={CX} cy={CY + row.dy} rx={row.rx - 8} strong={backdrop} />
            </g>
          ))}

          {/* The last riser down to the floor. */}
          <ellipse
            cx={CX}
            cy={CY + FLOOR.dy - RISER}
            rx={FLOOR.rx}
            ry={FLOOR.rx * K}
            fill="var(--arena-tier-deep)"
          />

          {/* Light column, painted over the tiers so it lands on the floor
              rather than vanishing behind the far stands. */}
          <rect x={CX - 22} y={0} width={44} height={CY + FLOOR.dy} fill="url(#arena-beam)" opacity={0.14} />
          <rect x={CX - 1} y={0} width={2} height={CY + FLOOR.dy} fill="url(#arena-beam)" />

          {/* Floor glow, then the floor. */}
          <ellipse
            cx={CX}
            cy={CY + FLOOR.dy}
            rx={FLOOR.rx + 18}
            ry={(FLOOR.rx + 18) * K}
            fill="var(--color-brand)"
            opacity={0.55}
            filter="url(#arena-glow)"
          />
          <ellipse
            cx={CX}
            cy={CY + FLOOR.dy}
            rx={FLOOR.rx}
            ry={FLOOR.rx * K}
            fill="url(#arena-floor)"
            stroke="var(--color-brand-bright)"
            strokeOpacity={0.8}
            strokeWidth={1.2}
          />

          {/* The single accent: something is happening here, now. */}
          <LivePulse cx={CX} cy={CY + FLOOR.dy} reduce={reduceMotion} />
        </g>

        {/* ── Teams ───────────────────────────────────────────────────── */}
        <g>
          {teams.map((team, rank) => (
            <TeamNode
              key={team.id}
              team={team}
              rank={rank}
              angle={angleFor(team.id)}
              orbits={orbits}
              flares={flares.filter((p) => p.teamId === team.id)}
              reduce={reduceMotion}
              hideLabel={backdrop}
            />
          ))}
        </g>

        {/* Round clock, bottom-left, in the same register as the console strip. */}
        <g fontFamily="var(--font-mono)" fontSize="12" letterSpacing="0.14em" className={backdrop ? 'hidden' : undefined}>
          <text x={28} y={H - 26} fill="var(--color-live)" fontWeight="600">
            {label}
          </text>
          {/* Omitted on a live board: every participant runs their own clock,
              so there is no shared number to put here. */}
          {clock && (
            <text x={W - 28} y={H - 26} fill="var(--color-ink-dim)" textAnchor="end">
              {clock}
            </text>
          )}
        </g>
      </svg>

      {/* The same information, for readers who do not get the picture. */}
      <ol className={backdrop ? 'hidden' : 'sr-only'} aria-live="off">
        {teams.map((team, i) => (
          <li key={team.id}>
            {i + 1}. {team.name}, {team.score} points
          </li>
        ))}
      </ol>
    </div>
  );
}

/// A dashed ring just inside a tier's edge: rows of seats, at this scale.
function SeatRow({ cx, cy, rx, strong }: { cx: number; cy: number; rx: number; strong?: boolean }) {
  return (
    <ellipse
      cx={cx}
      cy={cy}
      rx={rx}
      ry={rx * K}
      fill="none"
      stroke="var(--color-brand-bright)"
      strokeOpacity={strong ? 0.45 : 0.28}
      strokeWidth={2.4}
      strokeDasharray="2.5 5.5"
    />
  );
}

function LivePulse({ cx, cy, reduce }: { cx: number; cy: number; reduce: boolean | null }) {
  return (
    <g>
      {!reduce && (
        <motion.ellipse
          cx={cx}
          cy={cy}
          rx={6}
          ry={6 * K}
          fill="none"
          stroke="var(--color-live)"
          strokeWidth={1.5}
          initial={{ scale: 1, opacity: 0.8 }}
          animate={{ scale: 4.5, opacity: 0 }}
          transition={{ duration: 2.4, repeat: Infinity, ease: 'easeOut' }}
          style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
        />
      )}
      <circle cx={cx} cy={cy} r={4} fill="var(--color-live)" />
      <circle cx={cx} cy={cy} r={8} fill="var(--color-live)" opacity={0.25} />
    </g>
  );
}

function TeamNode({
  team,
  rank,
  angle: base,
  orbits,
  flares,
  reduce,
  hideLabel,
}: {
  team: MockTeam;
  rank: number;
  angle: number;
  orbits: number[];
  flares: ArenaPulse[];
  reduce: boolean | null;
  hideLabel?: boolean;
}) {
  const targetRx = orbits[Math.min(rank, orbits.length - 1)];

  // The radius eases between rings when a team overtakes; the angle keeps
  // drifting underneath, so the move reads as a glide inward, not a jump.
  const rx = useSpring(targetRx, { stiffness: 60, damping: 18, mass: 1.2 });

  const x = useMotionValue(CX + targetRx * Math.cos(base));
  const y = useMotionValue(CY + targetRx * K * Math.sin(base));

  useEffect(() => {
    if (reduce) {
      // No spring, no drift: the node simply sits on its new ring.
      rx.jump(targetRx);
      x.set(CX + targetRx * Math.cos(base));
      y.set(CY + targetRx * K * Math.sin(base));
      return;
    }
    rx.set(targetRx);
  }, [targetRx, reduce, rx, x, y, base]);

  useAnimationFrame((t) => {
    if (reduce) return;
    const θ = base + (t / 1000) * DRIFT;
    const r = rx.get();
    x.set(CX + r * Math.cos(θ));
    y.set(CY + r * K * Math.sin(θ));
  });

  const leader = rank === 0;
  const label = useMemo(() => team.name.replace(/^Team /, ''), [team.name]);

  return (
    <motion.g style={{ x, y }}>
      {/* Far side of the ring passes behind the stadium; a halo keeps the node
          legible against tier edges without needing a second colour. */}
      <circle
        r={leader ? 9 : 7}
        fill="var(--arena-sky-bottom)"
        opacity={hideLabel ? 0 : 0.85}
      />
      <circle
        r={hideLabel ? 2.4 : leader ? 5 : 3.6}
        fill={leader ? 'var(--color-brand-bright)' : 'var(--color-ink-dim)'}
        opacity={hideLabel ? 0.55 : 1}
      />
      {leader && (
        <circle r={5} fill="none" stroke="var(--color-brand-bright)" strokeOpacity={0.5} strokeWidth={3} />
      )}
      <text
        x={leader ? 12 : 10}
        y={4}
        className={hideLabel ? 'hidden' : 'hidden sm:inline'}
        fontFamily="var(--font-mono)"
        fontSize="11"
        letterSpacing="0.08em"
        fill={leader ? 'var(--color-ink)' : 'var(--color-ink-faint)'}
      >
        {label.toUpperCase()}
      </text>
      {flares.map((p) => (
        <Flare key={p.id} pulse={p} reduce={reduce} />
      ))}
    </motion.g>
  );
}

/// A one-off burst on a node: a ring and the label rising off it. Only
/// theme tokens, so it reads in both themes.
function Flare({ pulse, reduce }: { pulse: ArenaPulse; reduce: boolean | null }) {
  const colour = pulse.tone === 'score' ? 'var(--color-live)' : 'var(--color-brand-bright)';
  const seconds = FLARE_MS / 1000;
  return (
    <g pointerEvents="none">
      <motion.ellipse
        rx={8}
        ry={8 * K}
        fill="none"
        stroke={colour}
        strokeWidth={1.8}
        initial={{ scale: reduce ? 2 : 1, opacity: 0.9 }}
        animate={{ scale: reduce ? 2 : 3.6, opacity: 0 }}
        transition={{ duration: seconds, ease: 'easeOut' }}
        style={{ transformBox: 'fill-box', transformOrigin: 'center' }}
      />
      {!reduce && (
        <motion.text
          x={0}
          textAnchor="middle"
          fontFamily="var(--font-mono)"
          fontSize="12"
          fontWeight="600"
          fill={colour}
          initial={{ y: -10, opacity: 1 }}
          animate={{ y: -34, opacity: 0 }}
          transition={{ duration: seconds, ease: 'easeOut' }}
        >
          {pulse.label}
        </motion.text>
      )}
    </g>
  );
}
