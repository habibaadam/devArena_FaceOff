'use client';

import { motion, useAnimationFrame } from 'framer-motion';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { newPulses, seedPulses, type ArenaPulse } from '@/lib/arena-pulses';
import {
  along,
  detectPass,
  lanesFor,
  lapFraction,
  stadiumPath,
  towerLayout,
  trackGeometry,
} from '@/lib/race-track';
import { formatGain, formatScore } from '@/lib/score-format';
import { teamColor } from '@/lib/team-color';
import type { MockTeam } from '@/lib/use-mock-standings';

/// The race track: every team has its own lane round a stadium and runs as far
/// round as its share of the leader's points. A timing tower in the infield
/// carries the names, so the markers stay clean and cannot collide.

const W = 1000;
const H = 600;
/// Tunables. Times are milliseconds unless noted.
const HERE_FLARE_MS = 2000;
const GAIN_FLARE_MS = 2000;
const BANNER_MS = 5000;
/// Markers and tower rows close this fraction of the gap per second (exponential easing).
const EASE = 1.2;
/// Smallest standings rise worth a flare, as a score fraction (0.05 percentage points).
const GAIN_MIN = 0.0005;
/// Headline while nobody leads clearly (no points yet, or a tie for first).
const IDLE_HEADLINE = 'WAITING FOR POINTS';
/// Height the gain label rises over its life, in SVG units.
const GAIN_RISE = 20;
const GAIN_FONT = 24;
/// Vertical offset per stacked gain label: a full label height plus its rise, so a new one
/// starts clear of the one above. At most GAIN_STACK_MAX offsets are used.
const GAIN_STACK_STEP = GAIN_FONT + GAIN_RISE;
const GAIN_STACK_MAX = 2;
/// Duration of the ring pulse on a marker, in seconds.
const GAIN_RING_S = 0.8;
const COL_W = 256;
const COL_GAP = 16;
const DISPLAY = 'var(--font-display)';
const SANS = 'var(--font-sans)';
const HEADLINE_FONT = 44;
const SUBLINE_FONT = 22;
const BANNER_FONT = 30;
/// Padding round the banner text inside its field plate, in SVG units.
const BANNER_PAD_X = 16;
const BANNER_PAD_TOP = 2;
const BANNER_PAD_BOTTOM = 5;
const TABULAR = { fontVariantNumeric: 'tabular-nums' } as const;
// Tower name: 7 capitals at about 0.55em (Big Shoulders is condensed) = 73 units at 19, ending near
// x=129; the score (about 54 units at 18) starts near x=148, so the name stays in its column.
const NAME_FONT = 19;
const NAME_CUT = 7;
const SCORE_X = 202;

const shortName = (name: string) => name.replace(/^Team /, '');

interface GainFlare {
  id: string;
  teamId: string;
  text: string;
  slot: number;
}

/// The lowest stack slot no live label on the team uses; the top slot is reused when all are taken.
function freeSlot(taken: number[]): number {
  for (let slot = 0; slot < GAIN_STACK_MAX; slot++) if (!taken.includes(slot)) return slot;
  return GAIN_STACK_MAX;
}

interface Run {
  order: MockTeam[];
  lanes: Map<string, number>;
}

export function RaceTrack({
  teams,
  pulses,
  reduceMotion,
}: {
  teams: MockTeam[];
  pulses?: readonly ArenaPulse[];
  reduceMotion: boolean | null;
}) {
  const reduce = !!reduceMotion;
  const laneCount = Math.max(1, teams.length);
  const g = useMemo(() => trackGeometry(laneCount), [laneCount]);
  const markerR = Math.min(14, g.laneWidth * 0.42);
  const tower = towerLayout(teams.length, 2 * g.innerR);
  const lead = teams[0]?.score ?? 0;
  const second = teams[1];
  // Gold and "LEAD" only for a leader who is strictly ahead; a tie or all zeros is neutral.
  const clearLead = lead > 0 && (!second || lead > second.score);

  // A team keeps the lane it first appeared in, so an overtake is a run, not a swap.
  const slots = useRef(new Map<string, number>());
  const lanes = lanesFor(teams.map((t) => t.id), slots.current);

  // Flares: pulses present at mount are history, the stage remounts this on every scene cycle.
  // Score-tone pulses are ignored here: a rise in the standings drives the points flare instead.
  const seen = useRef<Set<string> | null>(null);
  const timers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const [flares, setFlares] = useState<ArenaPulse[]>([]);
  const [gains, setGains] = useState<GainFlare[]>([]);
  const prevScores = useRef<Map<string, number> | null>(null);
  const gainSeq = useRef(0);

  const expireLater = (ms: number, drop: () => void) => {
    const timer = setTimeout(() => {
      timers.current.delete(timer);
      drop();
    }, ms);
    timers.current.add(timer);
  };

  useEffect(() => {
    const here = (pulses ?? []).filter((p) => p.tone === 'here');
    if (seen.current === null) {
      seen.current = seedPulses(here);
      return;
    }
    const fresh = newPulses(seen.current, here);
    if (fresh.length === 0) return;
    setFlares((cur) => [...cur, ...fresh]);
    const done = new Set(fresh.map((p) => p.id));
    expireLater(HERE_FLARE_MS + 100, () => setFlares((cur) => cur.filter((p) => !done.has(p.id))));
  }, [pulses]);

  useEffect(() => {
    const prev = prevScores.current;
    prevScores.current = new Map(teams.map((t) => [t.id, t.score]));
    if (!prev) return;
    const rises: GainFlare[] = [];
    for (const t of teams) {
      const before = prev.get(t.id);
      if (before === undefined || t.score - before < GAIN_MIN - 1e-9) continue;
      rises.push({ id: `${t.id}-${gainSeq.current++}`, teamId: t.id, text: formatGain(t.score - before),
        slot: freeSlot(gains.filter((g) => g.teamId === t.id).map((g) => g.slot)),
      });
    }
    if (rises.length === 0) return;
    setGains((cur) => [...cur, ...rises]);
    const done = new Set(rises.map((r) => r.id));
    expireLater(GAIN_FLARE_MS + 100, () => setGains((cur) => cur.filter((r) => !done.has(r.id))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teams]);

  useEffect(() => {
    const pending = timers.current;
    return () => {
      pending.forEach(clearTimeout);
      pending.clear();
      seen.current = null;
      setFlares([]);
      setGains([]);
    };
  }, []);

  // The one frame loop writes everything that moves straight to the DOM.
  const run = useRef<Run | null>(null);
  const markerEls = useRef(new Map<string, SVGGElement>());
  const rowEls = useRef(new Map<string, SVGGElement>());
  const anim = useRef(new Map<string, { f: number; rx: number; ry: number }>());
  const bannerEl = useRef<SVGTextElement>(null);
  const bannerBg = useRef<SVGRectElement>(null);
  /// Banner text the plate was last measured for, and whether that measure was usable.
  const plateFor = useRef<{ text: string; ok: boolean }>({ text: '', ok: false });
  const subEl = useRef<SVGTextElement>(null);
  const banner = useRef({ until: 0 });
  const prevOrder = useRef<MockTeam[] | null>(null);

  const rowPos = (rank: number) => {
    const col = Math.floor(rank / Math.max(1, tower.rows));
    const row = rank % Math.max(1, tower.rows);
    const x0 = g.cx - (tower.cols * COL_W + (tower.cols - 1) * COL_GAP) / 2;
    return {
      x: x0 + col * (COL_W + COL_GAP),
      y: g.cy - (tower.rows * tower.pitch) / 2 + (row + 0.5) * tower.pitch + 7,
    };
  };

  const step = (dt: number, now: number) => {
    const cur = run.current;
    if (!cur) return;
    const k = reduce ? 1 : 1 - Math.exp(-dt * EASE);
    const leadScore = cur.order[0]?.score ?? 0;
    const live = new Set<string>();
    cur.order.forEach((team, rank) => {
      live.add(team.id);
      const target = lapFraction(team.score, leadScore);
      const lane = cur.lanes.get(team.id) ?? 0;
      const pos = rowPos(rank);
      let m = anim.current.get(team.id);
      if (!m) {
        m = { f: target, rx: pos.x, ry: pos.y };
        anim.current.set(team.id, m);
      } else {
        m.f += (target - m.f) * k;
        const kr = Math.min(1, k * 1.6);
        m.rx += (pos.x - m.rx) * kr;
        m.ry += (pos.y - m.ry) * kr;
      }
      const p = along(g, g.innerR + (lane + 0.5) * g.laneWidth, m.f);
      markerEls.current.get(team.id)?.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
      rowEls.current.get(team.id)?.setAttribute('transform', `translate(${m.rx.toFixed(1)} ${m.ry.toFixed(1)})`);
    });
    for (const id of anim.current.keys()) if (!live.has(id)) anim.current.delete(id);

    const showing = now < banner.current.until;
    bannerEl.current?.setAttribute('opacity', showing ? '1' : '0');
    const plate = bannerBg.current;
    if (plate) {
      plate.setAttribute('opacity', showing ? '1' : '0');
      const text = bannerEl.current?.textContent ?? '';
      if (showing && (plateFor.current.text !== text || !plateFor.current.ok)) {
        const box = bannerEl.current?.getBBox();
        const ok = !!box && box.width > 0;
        plateFor.current = { text, ok };
        if (box && ok) {
          plate.setAttribute('x', (box.x - BANNER_PAD_X).toFixed(1));
          plate.setAttribute('y', (box.y - BANNER_PAD_TOP).toFixed(1));
          plate.setAttribute('width', (box.width + 2 * BANNER_PAD_X).toFixed(1));
          plate.setAttribute('height', (box.height + BANNER_PAD_TOP + BANNER_PAD_BOTTOM).toFixed(1));
        }
      }
    }
    subEl.current?.setAttribute('opacity', showing ? '0' : '1');
  };

  useAnimationFrame((_, delta) => step(Math.min(delta, 100) / 1000, performance.now()));

  // Publish the new standings to the loop before paint; new teams snap into place.
  useLayoutEffect(() => {
    run.current = { order: teams, lanes };
    step(0, performance.now());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teams, laneCount, reduce]);

  // Banner on a change between consecutive renders; the first render is not news.
  useEffect(() => {
    const prev = prevOrder.current;
    prevOrder.current = teams;
    if (!prev) return;
    const found = detectPass(prev, teams);
    if (!found || !bannerEl.current) return;
    const who = shortName(found.who).toUpperCase();
    bannerEl.current.textContent =
      found.kind === 'lead' ? `${who} TAKES THE LEAD` : `${who} PASSES ${shortName(found.passed ?? '').toUpperCase()}`;
    banner.current.until = performance.now() + BANNER_MS;
  }, [teams]);

  const leaderName = teams[0] ? shortName(teams[0].name).toUpperCase() : '';
  const headline = clearLead ? `${leaderName} LEADS` : IDLE_HEADLINE;
  const subline =
    clearLead && second ? `by ${formatGain(lead - second.score)} over ${shortName(second.name).toUpperCase()}` : '';

  const startY = g.cy + g.outerR;

  return (
    <div className="h-full w-full">
      <svg
        viewBox={`0 0 ${W} ${H}`}
        className="h-full w-full select-none"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden
        focusable="false"
        fontFamily={SANS}
      >
        {/* Headline and the overtake banner share one line. */}
        <text
          x={W / 2}
          y={40}
          textAnchor="middle"
          fontFamily={DISPLAY}
          fontSize={HEADLINE_FONT}
          fontWeight={800}
          letterSpacing="0.04em"
          fill={clearLead ? 'var(--stage-signal-ink)' : 'var(--color-ink)'}
        >
          {headline}
        </text>
        <text
          ref={subEl}
          x={W / 2}
          y={72}
          textAnchor="middle"
          fontFamily={SANS}
          fontSize={SUBLINE_FONT}
          fontWeight={600}
          style={TABULAR}
          fill="var(--color-ink-dim)"
        >
          {subline}
        </text>
        <rect ref={bannerBg} x={W / 2} y={72} width={0} height={0} fill="var(--stage-field)" opacity={0} />
        <text
          ref={bannerEl}
          x={W / 2}
          y={72}
          textAnchor="middle"
          fontFamily={DISPLAY}
          fontSize={BANNER_FONT}
          fontWeight={800}
          letterSpacing="0.06em"
          fill="var(--stage-on-field)"
          opacity={0}
        />

        {/* Lanes from the outside in, alternating panel tones; the infield is the ground. */}
        <path d={stadiumPath(g, g.outerR)} fill="none" stroke="var(--color-line-bright)" strokeWidth={3} />
        {Array.from({ length: laneCount }, (_, k) => {
          const i = laneCount - 1 - k;
          return (
            <path
              key={i}
              d={stadiumPath(g, g.innerR + (i + 1) * g.laneWidth)}
              fill={i % 2 === 0 ? 'var(--color-surface-1)' : 'var(--color-surface-2)'}
            />
          );
        })}
        {Array.from({ length: laneCount - 1 }, (_, i) => (
          <path
            key={i}
            d={stadiumPath(g, g.innerR + (i + 1) * g.laneWidth)}
            fill="none"
            stroke="var(--color-line)"
            strokeWidth={1.5}
            strokeDasharray="4 8"
          />
        ))}
        <path d={stadiumPath(g, g.innerR)} fill="var(--color-surface-0)" stroke="var(--color-line-bright)" strokeWidth={3} />

        {/* Start / finish line across every lane. */}
        {[-2.5, 2.5].map((dx, k) => (
          <line
            key={dx}
            x1={g.cx + dx}
            x2={g.cx + dx}
            y1={g.cy + g.innerR}
            y2={startY}
            stroke="var(--stage-signal)"
            strokeWidth={5}
            strokeDasharray="5 5"
            strokeDashoffset={k * 5}
          />
        ))}
        <text x={g.cx} y={startY + 24} textAnchor="middle" fontSize={16} fontWeight={600} letterSpacing="0.08em" fill="var(--color-ink-dim)">
          START / FINISH
        </text>

        {/* Timing tower. */}
        <g>
          {teams.map((team, rank) => (
            <g
              key={team.id}
              ref={(el) => {
                if (el) rowEls.current.set(team.id, el);
                else rowEls.current.delete(team.id);
              }}
            >
              <rect x={30} y={-16} width={18} height={18} rx={4} fill={teamColor(team.name)} />
              <text x={20} y={0} textAnchor="end" fontFamily={DISPLAY} fontSize={20} fontWeight={800} fill="var(--color-ink-dim)">
                {rank + 1}
              </text>
              <text x={56} y={0} fontFamily={DISPLAY} fontSize={NAME_FONT} fontWeight={700} fill="var(--color-ink)">
                {shortName(team.name).slice(0, NAME_CUT)}
              </text>
              <text x={SCORE_X} y={0} textAnchor="end" fontSize={18} fontWeight={600} fill="var(--color-ink)" style={TABULAR}>
                {formatScore(team.score)}
              </text>
              <text
                x={COL_W}
                y={0}
                textAnchor="end"
                fontSize={16}
                fontWeight={600}
                style={TABULAR}
                fill={rank === 0 && clearLead ? 'var(--stage-signal-ink)' : 'var(--color-ink-dim)'}
              >
                {rank === 0 && clearLead ? 'LEAD' : formatGain(lead - team.score)}
              </text>
            </g>
          ))}
        </g>

        {/* Markers, leader on top. */}
        <g>
          {[...teams].reverse().map((team) => {
            const leader = team.id === teams[0].id && clearLead;
            return (
              <g
                key={team.id}
                ref={(el) => {
                  if (el) markerEls.current.set(team.id, el);
                  else markerEls.current.delete(team.id);
                }}
              >
                <circle
                  r={markerR}
                  fill={teamColor(team.name)}
                  stroke={leader ? 'var(--color-ink)' : 'var(--color-surface-1)'}
                  strokeWidth={leader ? 2.5 : 1.5}
                />
                {leader && (
                  <circle r={markerR + 3} fill="none" stroke="var(--stage-signal)" strokeWidth={1.5} />
                )}
                {markerR >= 9 && (
                  <text
                    y={7}
                    textAnchor="middle"
                    fontFamily={DISPLAY}
                    fontSize={20}
                    fontWeight={700}
                    fill="var(--color-surface-0)"
                    pointerEvents="none"
                  >
                    {shortName(team.name).charAt(0).toUpperCase()}
                  </text>
                )}
                {flares
                  .filter((p) => p.teamId === team.id)
                  .map((p) => (
                    <Flare key={p.id} pulse={p} reduce={reduce} r={markerR} />
                  ))}
                {gains
                  .filter((p) => p.teamId === team.id)
                  .map((p) => (
                    <GainLabel key={p.id} text={p.text} slot={p.slot} reduce={reduce} r={markerR} />
                  ))}
              </g>
            );
          })}
        </g>
      </svg>

      <ol className="sr-only" aria-live="off">
        {teams.map((team, i) => (
          <li key={team.id}>
            {i + 1}. {team.name}, {formatScore(team.score)}
          </li>
        ))}
      </ol>
    </div>
  );
}

/// A ring and a short label off a marker. No points: only who showed up.
function Flare({ pulse, reduce, r }: { pulse: ArenaPulse; reduce: boolean; r: number }) {
  const seconds = HERE_FLARE_MS / 1000;
  return (
    <g pointerEvents="none">
      <motion.circle
        r={r + 3}
        fill="none"
        stroke="var(--stage-signal)"
        strokeWidth={3}
        initial={{ scale: reduce ? 2 : 1, opacity: 0.9 }}
        animate={{ scale: reduce ? 2 : 3.2, opacity: 0 }}
        transition={{ duration: seconds, ease: 'easeOut' }}
      />
      {!reduce && (
        <motion.text
          textAnchor="middle"
          fontFamily={DISPLAY}
          fontSize={20}
          fontWeight={700}
          fill="var(--stage-signal-ink)"
          stroke="var(--color-surface-1)"
          strokeWidth={4}
          paintOrder="stroke"
          initial={{ y: -r - 8, opacity: 1 }}
          animate={{ y: -r - 34, opacity: 0 }}
          transition={{ duration: seconds, ease: 'easeOut' }}
        >
          {pulse.label}
        </motion.text>
      )}
    </g>
  );
}

/// "+3.5" floating off a marker when its standings score rises, with a brief pulse ring.
/// Reduced motion keeps the label in place for the same time and drops the movement.
function GainLabel({
  text,
  slot,
  reduce,
  r,
}: {
  text: string;
  slot: number;
  reduce: boolean;
  r: number;
}) {
  const seconds = GAIN_FLARE_MS / 1000;
  const from = -r - 10 - slot * GAIN_STACK_STEP;
  const textProps = {
    textAnchor: 'middle' as const,
    fontFamily: DISPLAY,
    fontSize: GAIN_FONT,
    fontWeight: 800,
    style: TABULAR,
    fill: 'var(--stage-on-field)',
    stroke: 'var(--stage-field)',
    strokeWidth: 9,
    strokeLinejoin: 'round' as const,
    paintOrder: 'stroke',
  };
  if (reduce) {
    return (
      <text {...textProps} y={from} pointerEvents="none">
        {text}
      </text>
    );
  }
  return (
    <g pointerEvents="none">
      <motion.circle
        r={r + 2}
        fill="none"
        stroke="var(--stage-live-mark)"
        strokeWidth={3}
        initial={{ scale: 1, opacity: 0.9 }}
        animate={{ scale: 2, opacity: 0 }}
        transition={{ duration: GAIN_RING_S, ease: 'easeOut' }}
      />
      <motion.text
        {...textProps}
        initial={{ y: from, opacity: 1 }}
        animate={{ y: from - GAIN_RISE, opacity: [1, 1, 0] }}
        transition={{ duration: seconds, ease: 'easeOut', opacity: { duration: seconds, times: [0, 0.6, 1] } }}
      >
        {text}
      </motion.text>
    </g>
  );
}
