'use client';

import { AnimatePresence, LayoutGroup, motion, useReducedMotion } from 'framer-motion';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SolvingPayload } from '@/lib/public-api';
import {
  calloutFor,
  elapsedSeconds,
  formatClock,
  lastRunLabel,
  leaderRow,
  problemIndex,
  rankTeams,
  statementParagraphs,
  sampleExcerpt,
  type Callout,
  type SolvingRow,
} from '@/lib/solving-model';
import { cn } from '@/lib/cn';
import styles from './solving-scene.module.css';

/// How long each problem stays on screen before the next one, when a part holds
/// several. Long enough to read a whole statement from across a room.
const PROBLEM_MS = 45000;
const CALLOUT_MS = 3200;
const MAX_GATES = 16;

const PART_TAG = { CODING: 'Coding', DEBUGGING: 'Bug hunt' } as const;
const PROBLEM_NOUN = { CODING: 'Problem', DEBUGGING: 'Bug' } as const;

/// A statement is read from across a room, so a long one gets smaller type
/// rather than being cut off.
function statementSize(length: number): string {
  if (length < 420) return '1.38cqw';
  if (length < 800) return '1.16cqw';
  if (length < 1400) return '1cqw';
  return '0.86cqw';
}

const MIN_FIT = 0.55;
const SAMPLE_LINES = 6;

function SampleText({ value }: { value: string }) {
  const { text, more } = sampleExcerpt(value, SAMPLE_LINES);
  return (
    <>
      <pre>{text}</pre>
      {more > 0 && <p className={styles.moreLines}>+ {more} more lines</p>}
    </>
  );
}

/// Shrinks a panel's type, through --fit, until all of it is on screen. A
/// projector cannot be scrolled, so anything past the edge is simply lost: the
/// end of a bug report, or the last teams. `content` re-runs it when what the
/// panel holds changes.
function useFitToBox(content: string | number) {
  return useCallback(
    (box: HTMLDivElement | null) => {
      if (!box) return;
      const fit = () => {
        let scale = 1;
        box.style.setProperty('--fit', '1');
        while (box.scrollHeight > box.clientHeight + 1 && scale > MIN_FIT) {
          scale -= 0.03;
          box.style.setProperty('--fit', scale.toFixed(2));
        }
      };
      fit();
      const observer = new ResizeObserver(fit);
      observer.observe(box);
      // The display face is wider or narrower than its fallback.
      void document.fonts?.ready.then(fit);
      return () => observer.disconnect();
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [content],
  );
}

const attemptsLabel = (n: number) => `${n} ${n === 1 ? 'attempt' : 'attempts'}`;

function Gates({ passed, total, solved, active }: { passed: number; total: number; solved: boolean; active: boolean }) {
  const gates = Math.max(1, Math.min(total, MAX_GATES));
  const filled = total > 0 ? Math.round((passed / total) * gates) : 0;
  return (
    <div className={styles.gates} aria-hidden>
      {Array.from({ length: gates }, (_, i) => (
        <i key={i} className={i < filled ? styles.p : i === filled && active && !solved ? styles.next : undefined} />
      ))}
    </div>
  );
}

function Lead({ row, total, flash }: { row: SolvingRow; total: number; flash: boolean }) {
  return (
    <div className={cn(styles.lead, row.solved && styles.done, flash && styles.flash)}>
      <div className={styles.leadTop}>
        <div>
          <small>{row.solved ? 'Solved · leading' : 'Leading now'}</small>
          <div className={styles.leadName}>{row.name}</div>
        </div>
        <div className={styles.big}>
          {row.passed}
          <sup>/ {total}</sup>
        </div>
      </div>
      <Gates passed={row.passed} total={total} solved={row.solved} active />
      <div className={styles.leadMeta}>
        <span>{attemptsLabel(row.attempts)}</span>
        <span>{row.minutesUsed === null ? '-' : `${row.minutesUsed} min used`}</span>
        <span>{lastRunLabel(row.lastRunSecondsAgo, row.solved)}</span>
      </div>
    </div>
  );
}

function Lane({ row, total, flash, reduceMotion }: { row: SolvingRow; total: number; flash: boolean; reduceMotion: boolean | null }) {
  return (
    <motion.div
      layout={reduceMotion ? false : 'position'}
      transition={{ type: 'spring', stiffness: 140, damping: 22 }}
      className={cn(styles.lane, !row.started && styles.quiet, row.solved && styles.done, flash && styles.flash)}
    >
      <span className={styles.rank}>{row.rank ?? '-'}</span>
      <span className={styles.who}>
        <span className={styles.laneName}>{row.name}</span>
        {row.started && (
          <span className={styles.laneMeta}>
            {attemptsLabel(row.attempts)} · {lastRunLabel(row.lastRunSecondsAgo, row.solved)}
          </span>
        )}
      </span>
      {row.started ? (
        <span className={styles.count}>
          {row.passed}
          <sup>/{total}</sup>
        </span>
      ) : (
        <span className={cn(styles.count, styles.idle)}>Not started</span>
      )}
      <Gates passed={row.passed} total={total} solved={row.solved} active={row.started} />
    </motion.div>
  );
}

/// The "Now open" scene: the open coding or debugging problem in full, and a
/// race of the teams working on it.
///
/// Counts only. The payload it reads carries no source code, no output, no
/// hidden test and no person, so there is nothing on this screen a team could
/// copy or learn from.
export function SolvingScene({
  data,
  receivedAt,
}: {
  data: SolvingPayload;
  /// When this payload arrived, from the query. The clock is measured from it, so
  /// a payload that landed while another scene was showing is not treated as new.
  receivedAt?: number;
}) {
  const reduceMotion = useReducedMotion();
  const problems = data.problems;

  // The server's clock, carried forward by the screen's own ticks.
  const fallbackReceivedAt = useMemo(() => Date.now(), []);
  const arrivedAt = receivedAt ?? fallbackReceivedAt;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  // From the clock, so the rotation carries across the scene's visits.
  const index = problemIndex(now, problems.length, PROBLEM_MS);
  const problem = problems[index];

  const rows = useMemo(() => (problem ? rankTeams(data, problem.id) : []), [data, problem]);

  // A banner for the most notable change since the last poll, on the same
  // problem. Changing problem resets the comparison rather than announcing it.
  const previous = useRef<{ problemId: string; rows: SolvingRow[] } | null>(null);
  const [callout, setCallout] = useState<{ value: Callout; at: number } | null>(null);
  const [flashIds, setFlashIds] = useState<Set<string>>(new Set());
  const calloutTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => {
    if (!problem) return;
    const before = previous.current?.problemId === problem.id ? previous.current.rows : [];
    previous.current = { problemId: problem.id, rows };
    const next = calloutFor(before, rows);
    if (!next) return;
    const was = new Map(before.map((r) => [r.teamId, r.passed]));
    setFlashIds(new Set(rows.filter((r) => r.passed > (was.get(r.teamId) ?? r.passed)).map((r) => r.teamId)));
    setCallout({ value: next, at: Date.now() });
    // Held in a ref, not cleared by this effect's cleanup: new data that brings
    // no callout of its own must not cancel the timer that takes this one down.
    if (calloutTimer.current) clearTimeout(calloutTimer.current);
    calloutTimer.current = setTimeout(() => {
      setCallout(null);
      setFlashIds(new Set());
    }, CALLOUT_MS);
  }, [rows, problem]);
  useEffect(() => () => {
    if (calloutTimer.current) clearTimeout(calloutTimer.current);
  }, []);

  const fitProblem = useFitToBox(problem?.id ?? '');
  const fitRace = useFitToBox(`${problem?.id ?? ''}:${rows.length}:${rows.filter((r) => r.started).length}`);

  if (!problem) return null;

  const elapsed = elapsedSeconds(data, arrivedAt, now);
  const duration = data.durationSeconds;
  const lead = leaderRow(rows);
  const rest = lead ? rows.filter((r) => r.teamId !== lead.teamId) : rows;
  const paragraphs = statementParagraphs(problem.statement);
  const noun = PROBLEM_NOUN[data.part ?? 'CODING'];

  return (
    <div className={styles.root} role="region" aria-label="The open problem and each team's progress">
      <div className={styles.band}>
        <div className={styles.slab}>{PART_TAG[data.part ?? 'CODING']}</div>
        <span className={styles.context}>Now open</span>
        <div className={styles.timer}>
          <em>Open for</em>
          <b>{elapsed === null ? '--:--' : formatClock(elapsed)}</b>
          {duration ? (
            <>
              <div className={styles.bar}>
                <i style={{ transform: `scaleX(${Math.min(1, (elapsed ?? 0) / duration)})` }} />
              </div>
              <em>of {formatClock(duration)}</em>
            </>
          ) : null}
        </div>
      </div>

      <div className={styles.body}>
        <div className={styles.problem}>
          <p className={styles.kicker}>
            {noun} {index + 1} of {problems.length}
            {problem.totalTests > 0 ? ` · ${problem.totalTests} tests` : ''}
          </p>
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={problem.id}
              initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: reduceMotion ? 0.1 : 0.3 }}
              ref={fitProblem}
              className={styles.fitted}
            >
              <h2 className={styles.title}>{problem.title}</h2>
              <div className={styles.statement} style={{ fontSize: `calc(${statementSize(problem.statement.length)} * var(--fit, 1))` }}>
                {paragraphs.map((p, i) => (
                  <p key={i}>{p}</p>
                ))}
              </div>
              <div className={styles.chips}>
                {problem.inputFormat && (
                  <div className={styles.chip}>
                    <span>In</span>
                    <b>{problem.inputFormat}</b>
                  </div>
                )}
                {problem.outputFormat && (
                  <div className={styles.chip}>
                    <span>Out</span>
                    <b>{problem.outputFormat}</b>
                  </div>
                )}
                {problem.constraints && (
                  <div className={styles.chip}>
                    <span>Limits</span>
                    <b>{problem.constraints}</b>
                  </div>
                )}
              </div>
              {problem.sample && (
                <div className={styles.sample}>
                  <div className={styles.pane}>
                    <h3>Sample input</h3>
                    <SampleText value={problem.sample.input} />
                  </div>
                  <div className={styles.pane}>
                    <h3>
                      Sample output
                      {problem.totalTests > 0 && <em>1 of {problem.totalTests} tests</em>}
                    </h3>
                    <SampleText value={problem.sample.output} />
                  </div>
                </div>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        <div className={styles.race} ref={fitRace}>
          {lead && <Lead row={lead} total={problem.totalTests} flash={flashIds.has(lead.teamId)} />}
          <LayoutGroup>
            <div className={styles.lanes}>
              {rest.map((row) => (
                <Lane
                  key={row.teamId}
                  row={row}
                  total={problem.totalTests}
                  flash={flashIds.has(row.teamId)}
                  reduceMotion={reduceMotion}
                />
              ))}
            </div>
          </LayoutGroup>

          <AnimatePresence>
            {callout && (
              <motion.div
                key={callout.at}
                className={styles.call}
                role="status"
                initial={reduceMotion ? { opacity: 0 } : { x: '-110%' }}
                animate={reduceMotion ? { opacity: 1 } : { x: 0 }}
                exit={reduceMotion ? { opacity: 0 } : { x: '-110%' }}
                transition={{ type: 'spring', stiffness: 120, damping: 20 }}
              >
                <b>{callout.value.kind}</b>
                <span>{callout.value.who}</span>
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </div>
    </div>
  );
}
