'use client';

import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { Play, UserPlus } from 'lucide-react';
import { toastActive, toastLabel, type ToastState } from '@/lib/stage-glue';

export function PresenceToast({ toast, now }: { toast: ToastState | null; now: number }) {
  const reduceMotion = useReducedMotion();
  const active = toast !== null && toastActive(toast, now);
  const Icon = toast?.kind === 'join' ? UserPlus : Play;

  return (
    <AnimatePresence>
      {active && toast && (
        <motion.div
          key={toast.shownAt}
          initial={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0 }}
          transition={{ duration: reduceMotion ? 0.15 : 0.3, ease: 'easeOut' }}
          className="stage-chamfer pointer-events-none absolute bottom-4 left-4 z-30 flex max-w-[calc(100%-2rem)] items-center gap-4 bg-surface-3 py-4 pl-6 pr-6 font-display text-2xl font-bold uppercase tracking-wide text-ink xl:bottom-8 xl:left-10 xl:max-w-[calc(100%-5rem)] xl:text-[34px] xl:leading-tight"
        >
          <span aria-hidden className="absolute inset-y-0 left-0 w-2 bg-[var(--stage-signal)]" />
          <Icon aria-hidden className="size-7 shrink-0 text-[var(--stage-signal-ink)] xl:size-9" strokeWidth={2} />
          <span className="min-w-0 truncate">{toastLabel(toast)}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
