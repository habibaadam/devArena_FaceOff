'use client';

import { AnimatePresence, motion, useAnimationFrame } from 'framer-motion';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from 'react';
import { newPulses, seedPulses, type ArenaPulse } from '@/lib/arena-pulses';
import { cn } from '@/lib/cn';
import { along, detectPass, lanesFor, lapPosition, stadiumPath, trackGeometry } from '@/lib/race-track';
import { formatGain, formatScore } from '@/lib/score-format';
import { teamColor, teamInk } from '@/lib/team-color';
import type { MockTeam } from '@/lib/use-mock-standings';

/// The arena: the headline over the race track on the left, the overtake banner
/// under it, and the timing board on the right. Every team has its own lane round
/// a stadium and runs as far round as its share of the points available so far
/// (see lapScoreFor), so a marker only ever moves forward. Without round weights
/// it falls back to its share of the leader's points.
///
/// Sizes come from `--u`, one 96th of the scene's width, so the composition keeps
/// the broadcast layout's proportions on any screen; `max()` floors keep a phone legible.

/// Tunables. Times are milliseconds unless noted.
const HERE_FLARE_MS = 2000;
const GAIN_FLARE_MS = 2000;
const BANNER_MS = 5000;
/// Markers close this fraction of the gap per second (exponential easing).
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
/// Board re-sort spring, the momentum board's.
const SORT_STIFFNESS = 150;
const SORT_DAMPING = 27;
/// Names longer than this drop to the smaller board size and may wrap to two lines.
const NAME_FULL_SIZE_MAX = 11;
/// Room round the stadium inside the viewBox (marker, leader ring) and below it (caption).
const TRACK_PAD = 10;
/// Marker size: half a lane less a unit, so neighbours at the same spot never touch.
const MARKER_R_MAX = 16;
/// Team letter size as a multiple of the marker radius, and the smallest worth drawing.
const LETTER_SCALE = 1.8;
const LETTER_MIN = 12;
const CAPTION_ROOM = 36;
const DISPLAY = 'var(--font-display)';
const SANS = 'var(--font-sans)';
const TABULAR = { fontVariantNumeric: 'tabular-nums' } as const;
const WIPE_EASE = [0.22, 0.61, 0.36, 1] as const;

/// One grid for the board's header and rows: position, lane chip, team, score, gap.
const BOARD_COLS =
  'grid grid-cols-[max(22px,calc(var(--u)*3.2))_max(18px,calc(var(--u)*2.8))_minmax(0,1fr)_max(50px,calc(var(--u)*7))_max(56px,calc(var(--u)*6.6))] items-center gap-x-[max(6px,calc(var(--u)*0.6))]';

const shortName = (name: string) => name.replace(/^Team /, '');
const chamfer = (u: number, floor: number) =>
  ({ '--stage-ch': `max(${floor}px, calc(var(--u) * ${u}))` }) as CSSProperties;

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
  lapScore: number;
}

export function RaceTrack({
  teams,
  lapScore = 0,
  pulses,
  reduceMotion,
  ticker,
}: {
  teams: MockTeam[];
  /// Score worth a full lap; 0 draws each team against the leader instead.
  lapScore?: number;
  pulses?: readonly ArenaPulse[];
  reduceMotion: boolean | null;
  /// Bottom-right of the track column, in the row the presence toast covers on the left.
  ticker?: ReactNode;
}) {
  const reduce = !!reduceMotion;
  const laneCount = Math.max(1, teams.length);
  const g = useMemo(() => trackGeometry(laneCount), [laneCount]);
  const markerR = Math.min(MARKER_R_MAX, g.laneWidth / 2 - 1);
  const letterSize = markerR * LETTER_SCALE;
  const lead = teams[0]?.score ?? 0;
  const second = teams[1];
  // Signal marks and "LEADER" only for a leader who is strictly ahead; a tie or all zeros is neutral.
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
  const [banner, setBanner] = useState<{ id: number; text: string } | null>(null);
  const prevScores = useRef<Map<string, number> | null>(null);
  const gainSeq = useRef(0);
  const bannerSeq = useRef(0);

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
      setBanner(null);
    };
  }, []);

  // The one frame loop writes every marker position straight to the DOM.
  const run = useRef<Run | null>(null);
  const markerEls = useRef(new Map<string, SVGGElement>());
  const anim = useRef(new Map<string, number>());
  const prevOrder = useRef<MockTeam[] | null>(null);

  const step = (dt: number) => {
    const cur = run.current;
    if (!cur) return;
    const k = reduce ? 1 : 1 - Math.exp(-dt * EASE);
    const leadScore = cur.order[0]?.score ?? 0;
    const live = new Set<string>();
    for (const team of cur.order) {
      live.add(team.id);
      const target = lapPosition(team.score, leadScore, cur.lapScore);
      const lane = cur.lanes.get(team.id) ?? 0;
      const was = anim.current.get(team.id);
      const f = was === undefined ? target : was + (target - was) * k;
      anim.current.set(team.id, f);
      const p = along(g, g.innerR + (lane + 0.5) * g.laneWidth, f);
      markerEls.current.get(team.id)?.setAttribute('transform', `translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})`);
    }
    for (const id of anim.current.keys()) if (!live.has(id)) anim.current.delete(id);
  };

  useAnimationFrame((_, delta) => step(Math.min(delta, 100) / 1000));

  // Publish the new standings to the loop before paint; new teams snap into place.
  useLayoutEffect(() => {
    run.current = { order: teams, lanes, lapScore };
    step(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [teams, laneCount, reduce, lapScore]);

  // Banner on a change between consecutive renders; the first render is not news.
  // One at a time: a newer pass replaces the one showing and restarts its clock.
  useEffect(() => {
    const prev = prevOrder.current;
    prevOrder.current = teams;
    if (!prev) return;
    const found = detectPass(prev, teams);
    if (!found) return;
    const who = shortName(found.who).toUpperCase();
    const text =
      found.kind === 'lead' ? `${who} TAKES THE LEAD` : `${who} PASSES ${shortName(found.passed ?? '').toUpperCase()}`;
    const id = ++bannerSeq.current;
    setBanner({ id, text });
    expireLater(BANNER_MS, () => setBanner((cur) => (cur?.id === id ? null : cur)));
  }, [teams]);

  const leaderName = teams[0] ? shortName(teams[0].name).toUpperCase() : '';
  const headline = clearLead ? `${leaderName} LEADS` : IDLE_HEADLINE;
  const subline =
    clearLead && second ? `by ${formatGain(lead - second.score)} over ${shortName(second.name).toUpperCase()}` : '';

  // The viewBox hugs the stadium and its caption, so the oval fills its column.
  const startY = g.cy + g.outerR;
  const vbX = g.cx - g.width / 2 - TRACK_PAD;
  const vbY = g.cy - g.outerR - TRACK_PAD;
  const vbW = g.width + 2 * TRACK_PAD;
  const vbH = g.height + TRACK_PAD + CAPTION_ROOM;

  return (
    // `--u` resolves where it is used, against this container, so the grid is the child, not this.
    <div className="@container h-full w-full" style={{ '--u': 'calc(100cqw / 96)' } as CSSProperties}>
      <div className="relative pb-[4.5rem] lg:grid lg:h-full lg:grid-cols-[minmax(0,57fr)_minmax(0,34fr)] lg:grid-rows-[minmax(0,1fr)] lg:gap-x-[calc(var(--u)*3)] lg:pb-0">
        {/* Track column: headline, oval, banner, then the ticker in the toast's row. */}
        <div className="flex min-h-0 flex-col">
          <div className="shrink-0 text-center">
            <p
              className={`break-words font-display font-black uppercase leading-[0.9] text-ink ${
                clearLead
                  ? 'text-[length:max(24px,calc(var(--u)*4.6))]'
                  : 'text-[length:max(20px,calc(var(--u)*2.8))]'
              }`}
            >
              {headline}
            </p>
            {subline && (
              <p
                className="stage-chamfer relative mt-[max(4px,calc(var(--u)*0.7))] inline-block max-w-full bg-surface-1 py-[0.2em] pl-[1em] pr-[0.8em] text-[length:max(13px,calc(var(--u)*1.8))] font-bold text-ink"
                style={{ ...chamfer(0.9, 5), ...TABULAR }}
              >
                <span aria-hidden className="absolute inset-y-0 left-0 w-[max(3px,calc(var(--u)*0.4))] bg-[var(--stage-signal)]" />
                {subline}
              </p>
            )}
          </div>

          <div
            className="relative mt-[max(8px,calc(var(--u)*1))] aspect-(--track-ar) w-full lg:aspect-auto lg:min-h-0 lg:flex-1"
            style={{ '--track-ar': `${vbW} / ${vbH}` } as CSSProperties}
          >
            <svg
              viewBox={`${vbX} ${vbY} ${vbW} ${vbH}`}
              className="absolute inset-0 block size-full select-none overflow-visible"
              preserveAspectRatio="xMidYMid meet"
              aria-hidden
              focusable="false"
              fontFamily={SANS}
            >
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
                      {leader && <circle r={markerR + 3} fill="none" stroke="var(--stage-signal)" strokeWidth={1.5} />}
                      {letterSize >= LETTER_MIN && (
                        <text
                          y={letterSize * 0.35}
                          textAnchor="middle"
                          fontFamily={DISPLAY}
                          fontSize={letterSize}
                          fontWeight={900}
                          fill={teamInk(team.name)}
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
          </div>

          {/* The overtake banner keeps its slot, so the track does not jump when it shows. */}
          <div role="status" className="mt-[max(6px,calc(var(--u)*0.9))] min-h-[max(28px,calc(var(--u)*3.8))] shrink-0">
            <AnimatePresence>
              {banner && (
                <motion.div
                  key={banner.id}
                  className="flex max-w-full items-stretch lg:max-w-[calc(var(--u)*56)]"
                  initial={reduce ? { opacity: 0 } : { clipPath: 'polygon(0 0, 0 0, 0 100%, 0 100%)', x: -16 }}
                  animate={reduce ? { opacity: 1 } : { clipPath: 'polygon(0 0, 100% 0, 100% 100%, 0 100%)', x: 0 }}
                  exit={{ opacity: 0 }}
                  transition={{ duration: reduce ? 0.15 : 0.3, ease: WIPE_EASE }}
                >
                  <span className="relative hidden shrink-0 items-center bg-surface-2 pl-[calc(var(--u)*1.1)] pr-[calc(var(--u)*0.9)] font-display text-[length:max(11px,calc(var(--u)*1.5))] font-extrabold uppercase leading-none tracking-[0.06em] text-ink sm:flex">
                    <span aria-hidden className="absolute inset-y-0 left-0 w-[max(3px,calc(var(--u)*0.35))] bg-[var(--stage-signal)]" />
                    Overtake
                  </span>
                  <span
                    className="stage-chamfer min-w-0 break-words bg-[var(--stage-field)] py-[max(4px,calc(var(--u)*0.7))] pl-[max(8px,calc(var(--u)*1))] pr-[max(12px,calc(var(--u)*1.6))] font-display text-[length:max(14px,calc(var(--u)*2.4))] font-extrabold uppercase leading-none text-[var(--stage-on-field)]"
                    style={chamfer(0.9, 5)}
                  >
                    {banner.text}
                  </span>
                </motion.div>
              )}
            </AnimatePresence>
          </div>

          <div className="flex shrink-0 items-end justify-end lg:min-h-[4.5rem] xl:min-h-[5.25rem]">{ticker}</div>
        </div>

        <TimingBoard teams={teams} lanes={lanes} clearLead={clearLead} reduce={reduce} />
      </div>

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

/// The timing board: the ranked field on muted alternating rows, the leader marked
/// by a thin signal bar. Rows re-sort by transform. The sr-only list carries it for
/// screen readers.
function TimingBoard({
  teams,
  lanes,
  clearLead,
  reduce,
}: {
  teams: MockTeam[];
  lanes: Map<string, number>;
  clearLead: boolean;
  reduce: boolean;
}) {
  const lead = teams[0]?.score ?? 0;
  return (
    <div aria-hidden className="mt-6 flex min-h-0 flex-col lg:mt-0 lg:pb-[4.5rem] xl:pb-[5.25rem]">
      <div
        className={cn(
          BOARD_COLS,
          'hidden h-[calc(var(--u)*3)] shrink-0 text-[length:max(11px,calc(var(--u)*1.1))] font-bold uppercase tracking-[0.05em] text-ink-dim sm:grid',
        )}
      >
        <span className="text-center">Pos</span>
        <span />
        <span>Team</span>
        <span className="text-right">Score %</span>
        <span className="pr-[max(4px,calc(var(--u)*0.6))] text-right">Gap</span>
      </div>
      <ol className="flex min-h-0 flex-col lg:flex-1">
        {teams.map((team, rank) => {
          const leader = rank === 0 && clearLead;
          const name = shortName(team.name);
          const color = teamColor(team.name);
          return (
            <motion.li
              key={team.id}
              layout={reduce ? false : 'position'}
              transition={{ type: 'spring', stiffness: SORT_STIFFNESS, damping: SORT_DAMPING }}
              className="h-[max(30px,calc(var(--u)*4.2))] shrink-0 pb-[max(1px,calc(var(--u)*0.3))] lg:h-auto lg:max-h-[calc(var(--u)*4.2)] lg:min-h-8 lg:flex-1 lg:shrink lg:basis-0"
            >
              <div
                className={cn(
                  BOARD_COLS,
                  'relative h-full',
                  leader || rank % 2 === 1 ? 'bg-surface-2' : 'bg-surface-1',
                )}
              >
                {leader && (
                  <span aria-hidden className="absolute inset-y-0 left-0 w-[max(3px,calc(var(--u)*0.45))] bg-[var(--stage-signal)]" />
                )}
                <span
                  className={cn(
                    'text-center font-display text-[length:max(13px,calc(var(--u)*2.4))] font-black leading-none',
                    leader ? 'text-[var(--stage-signal-ink)]' : 'text-ink',
                  )}
                  style={TABULAR}
                >
                  {rank + 1}
                </span>
                <span
                  className={cn(
                    'stage-chamfer flex size-[max(16px,calc(var(--u)*2.2))] items-center justify-center font-display text-[length:max(12px,calc(var(--u)*1.55))] font-black leading-none',
                  )}
                  style={{ ...chamfer(0.6, 4), background: color, color: teamInk(team.name) }}
                >
                  {(lanes.get(team.id) ?? 0) + 1}
                </span>
                <span
                  className={cn(
                    'line-clamp-2 break-words font-display font-extrabold uppercase leading-[0.95] tracking-[0.02em] text-ink',
                    name.length > NAME_FULL_SIZE_MAX
                      ? 'text-[length:max(12px,calc(var(--u)*1.6))]'
                      : 'text-[length:max(13px,calc(var(--u)*2.2))]',
                  )}
                >
                  {name}
                </span>
                <span
                  className="text-right font-display text-[length:max(13px,calc(var(--u)*2.4))] font-black leading-none text-ink"
                  style={TABULAR}
                >
                  {formatScore(team.score)}
                </span>
                <span
                  className={cn(
                    'pr-[max(4px,calc(var(--u)*0.6))] text-right text-[length:max(11px,calc(var(--u)*1.4))] font-bold uppercase',
                    leader ? 'text-[var(--stage-signal-ink)]' : 'text-ink-dim',
                  )}
                  style={TABULAR}
                >
                  {leader ? 'Leader' : formatGain(lead - team.score)}
                </span>
              </div>
            </motion.li>
          );
        })}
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
