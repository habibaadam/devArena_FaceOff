'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import type { Moment } from '@/lib/stage-model';

const KICKERS: Record<Moment['kind'], string> = {
  'lead-change': 'LEAD CHANGE',
  overtake: 'OVERTAKE',
  'big-jump': 'BIG JUMP',
  'first-solve': 'ON THE BOARD',
};

const DOT_COUNT = 18;
const DOT_COLOURS = ['bg-live', 'bg-medal-gold', 'bg-brand-bright'];

// Fixed angles and distances, so the burst is the same on every render.
const DOTS = Array.from({ length: DOT_COUNT }, (_, i) => {
  const angle = (i / DOT_COUNT) * Math.PI * 2;
  const distance = 180 + (i % 3) * 70;
  return {
    x: Math.cos(angle) * distance,
    y: Math.sin(angle) * distance,
    colour: DOT_COLOURS[i % DOT_COLOURS.length],
  };
});

export function Celebration({ moment }: { moment: Moment | null }) {
  const reduceMotion = useReducedMotion();

  return (
    <AnimatePresence>
      {moment && (
        <motion.div
          key={`${moment.kind}-${moment.teamId}-${moment.text}`}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.3 }}
          className="absolute inset-0 z-20 grid place-items-center overflow-hidden bg-surface-0/90 px-6 text-center"
        >
          {!reduceMotion && (
            <div aria-hidden className="pointer-events-none absolute left-1/2 top-1/2">
              {DOTS.map((d, i) => (
                <motion.span
                  key={i}
                  className={`absolute -left-1.5 -top-1.5 size-3 rounded-full ${d.colour}`}
                  initial={{ x: 0, y: 0, opacity: 1, scale: 1 }}
                  animate={{ x: d.x, y: d.y, opacity: 0, scale: 0.4 }}
                  transition={{ duration: 1.4, ease: 'easeOut' }}
                />
              ))}
            </div>
          )}

          <div className="relative">
            <p className="font-display text-sm font-extrabold uppercase tracking-[0.2em] text-live xl:text-2xl">
              {KICKERS[moment.kind]}
            </p>
            <h2 className="mt-4 break-words font-display text-5xl font-bold uppercase leading-none tracking-tight text-ink sm:text-7xl xl:text-9xl">
              {moment.text}
            </h2>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
