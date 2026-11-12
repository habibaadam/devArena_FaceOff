'use client';

import { motion, useReducedMotion } from 'framer-motion';
import { Avatar } from '@/components/ui/avatar';
import { cn } from '@/lib/cn';
import type { Spotlight } from '@/lib/public-api';

const KINDS = {
  fastest: {
    label: 'FASTEST SOLVE',
    text: 'text-medal-gold',
    card: 'border-medal-gold/50 shadow-[0_0_80px_-20px] shadow-medal-gold/40',
  },
  streak: {
    label: 'ON A STREAK',
    text: 'text-live',
    card: 'border-live/50 shadow-[0_0_80px_-20px] shadow-live/40',
  },
  hot: {
    label: 'HOT HAND',
    text: 'text-brand-bright',
    card: 'border-brand-bright/50 shadow-[0_0_80px_-20px] shadow-brand-bright/40',
  },
} as const;

export function SpotlightCard({ spotlight }: { spotlight: Spotlight }) {
  const reduceMotion = useReducedMotion();
  const kind = KINDS[spotlight.kind];

  return (
    <motion.div
      initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 32 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0 }}
      transition={{ duration: reduceMotion ? 0.3 : 0.5, ease: 'easeOut' }}
      className={cn(
        'flex w-full max-w-3xl flex-col items-center rounded-2xl border bg-surface-1 px-6 py-10 text-center sm:px-12 sm:py-14',
        kind.card,
      )}
    >
      <p className={cn('font-mono text-sm uppercase tracking-[0.22em] xl:text-lg', kind.text)}>
        {kind.label}
      </p>

      <Avatar name={spotlight.who} size={96} className="mt-6 xl:mt-8" />

      <h2 className="mt-6 break-words font-display text-5xl font-bold uppercase leading-none tracking-tight text-ink sm:text-7xl xl:text-8xl">
        {spotlight.headline}
      </h2>

      <p className="mt-6 text-2xl text-ink xl:text-4xl">{spotlight.who}</p>
      <p className="mt-1 text-lg text-ink-dim xl:text-2xl">{spotlight.team}</p>
      <p className="mt-5 font-mono text-sm tabular-nums text-ink-faint xl:text-xl">
        {spotlight.detail}
      </p>
    </motion.div>
  );
}
