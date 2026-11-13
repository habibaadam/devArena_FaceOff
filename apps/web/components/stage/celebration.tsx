'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { CSSProperties } from 'react';
import { cn } from '@/lib/cn';
import type { Cutaway } from '@/lib/director';
import { isRoundCue } from '@/lib/round-cue';
import type { Moment } from '@/lib/stage-model';

const KICKERS: Record<Moment['kind'], string> = {
  'lead-change': 'LEAD CHANGE',
  overtake: 'OVERTAKE',
  'big-jump': 'BIG JUMP',
  'first-solve': 'ON THE BOARD',
};

/// The moment text is one sentence built in stage-model. The slab wants the team
/// name huge and the rest as a second line, so split it on the verb it was built with.
export function splitMoment(m: Moment): { who: string; take: string } {
  const text = m.text;
  if (m.kind === 'lead-change' && text.endsWith(' takes first')) {
    return { who: text.slice(0, -' takes first'.length), take: 'Takes first' };
  }
  if (m.kind === 'overtake') {
    const at = text.indexOf(' passes ');
    if (at > 0) return { who: text.slice(0, at), take: `Passes ${text.slice(at + ' passes '.length)}` };
  }
  if (m.kind === 'big-jump') {
    const at = text.lastIndexOf(' +');
    if (at > 0) return { who: text.slice(0, at), take: text.slice(at + 1) };
  }
  if (m.kind === 'first-solve') {
    const at = text.indexOf(' puts ');
    if (at > 0 && text.endsWith(' on the board')) {
      return {
        who: text.slice(at + ' puts '.length, -' on the board'.length),
        take: `${text.slice(0, at)} puts them on the board`,
      };
    }
  }
  return { who: text, take: '' };
}

const delay = (ms: number): CSSProperties => ({ ['--stage-cel-delay' as string]: `${ms}ms` });

interface Slab {
  key: string;
  kicker: string;
  who: string;
  take: string;
  ghost: string | null;
  /// A round going live is the one card that speaks in the live colour.
  live: boolean;
}

function slabFor(cue: Cutaway): Slab {
  if (isRoundCue(cue)) {
    return {
      key: cue.key,
      kicker: cue.kicker,
      who: cue.title,
      take: cue.line,
      ghost: cue.mark,
      live: cue.kind === 'round-start',
    };
  }
  const parts = splitMoment(cue);
  return {
    key: `${cue.kind}-${cue.teamId}-${cue.text}`,
    kicker: KICKERS[cue.kind],
    ...parts,
    ghost: cue.kind === 'lead-change' ? 'P1' : null,
    live: false,
  };
}

export function Celebration({ cue }: { cue: Cutaway | null }) {
  const reduceMotion = useReducedMotion();
  const slab = cue ? slabFor(cue) : null;

  return (
    <AnimatePresence>
      {slab && (
        <motion.div
          key={slab.key}
          initial={{ opacity: 1 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0 : 0.25 }}
          className="absolute inset-0 z-20 bg-surface-0"
        >
          <div className="stage-slab stage-chamfer-lg stage-cel-wipe absolute inset-x-3 bottom-3 top-3 overflow-hidden bg-[var(--stage-cel-bg)] xl:inset-x-6 xl:bottom-6 xl:top-6">
            {slab.ghost && (
              <span
                aria-hidden
                className="stage-cel-fade absolute bottom-2 right-6 font-display text-[9rem] font-black leading-[0.8] text-[var(--stage-cel-ghost)] sm:text-[14rem] xl:bottom-4 xl:right-12 xl:text-[26rem]"
              >
                {slab.ghost}
              </span>
            )}

            <div className="relative flex h-full flex-col justify-center px-6 sm:px-10 xl:px-20">
              <p
                style={delay(140)}
                className={cn(
                  'stage-cel-text font-sans text-sm font-bold uppercase tracking-[0.16em] xl:text-3xl',
                  slab.live ? 'text-live' : 'text-brand-bright',
                )}
              >
                {slab.kicker}
              </p>
              <h2
                style={delay(200)}
                className="stage-cel-text mt-3 break-words font-display text-5xl font-black uppercase leading-[0.85] text-ink sm:text-7xl xl:mt-5 xl:text-[11rem]"
              >
                {slab.who}
              </h2>
              {slab.take && (
                <p
                  style={delay(270)}
                  className="stage-cel-text mt-4 break-words font-display text-2xl font-extrabold uppercase tracking-[0.02em] text-ink sm:text-4xl xl:mt-8 xl:text-7xl"
                >
                  {slab.take}
                </p>
              )}
              <div
                aria-hidden
                className={cn(
                  'stage-cel-draw mt-5 h-[3px] w-32 sm:w-48 xl:mt-8 xl:h-1 xl:w-96',
                  slab.live ? 'bg-[var(--stage-cel-live)]' : 'bg-[var(--stage-cel-accent)]',
                )}
              />
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
