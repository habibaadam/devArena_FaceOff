'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { Avatar } from '@/components/ui/avatar';
import type { Spotlight } from '@/lib/public-api';

const LABELS = {
  fastest: 'FASTEST SOLVE',
  streak: 'ON A STREAK',
  hot: 'HOT HAND',
  pace: 'QUICK ON THE KEYS',
} as const;

export function SpotlightCard({ spotlight }: { spotlight: Spotlight }) {
  const reduceMotion = useReducedMotion();

  return (
    <motion.div
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 32 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduceMotion ? 0.3 : 0.5, ease: 'easeOut' }}
      className="stage-chamfer-lg relative w-full max-w-3xl bg-surface-1 xl:max-w-5xl"
    >
      <span aria-hidden className="absolute inset-y-0 left-0 w-1.5 bg-[var(--stage-signal)] xl:w-2" />
      <div className="flex flex-col items-start px-8 py-10 sm:px-14 sm:py-14 xl:px-20 xl:py-20">
        <p className="font-sans text-sm font-bold uppercase tracking-[0.16em] text-[var(--stage-signal-ink)] xl:text-2xl">
          {LABELS[spotlight.kind]}
        </p>

        <h2 className="mt-4 break-words font-display text-5xl font-black uppercase leading-[0.85] text-ink sm:text-7xl xl:mt-6 xl:text-9xl">
          {spotlight.headline}
        </h2>

        <div className="mt-8 flex items-center gap-4 border-t border-line pt-6 xl:mt-12 xl:gap-6 xl:pt-10">
          <Avatar name={spotlight.who} size={72} />
          <div className="min-w-0">
            <p className="font-sans text-2xl font-semibold text-ink xl:text-5xl">{spotlight.who}</p>
            <p className="mt-1 font-sans text-lg text-ink-dim xl:text-3xl">{spotlight.team}</p>
          </div>
        </div>
        <p className="mt-5 font-sans text-sm font-semibold tabular-nums text-ink-faint xl:text-2xl">
          {spotlight.detail}
        </p>
      </div>
    </motion.div>
  );
}
