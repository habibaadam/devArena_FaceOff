'use client';

import { AnimatePresence, motion } from 'framer-motion';
import { Play, UserPlus } from 'lucide-react';
import { toastActive, toastLabel, type ToastState } from '@/lib/stage-glue';

export function PresenceToast({ toast, now }: { toast: ToastState | null; now: number }) {
  const active = toast !== null && toastActive(toast, now);
  const Icon = toast?.text.endsWith(' joined') ? UserPlus : Play;

  return (
    <AnimatePresence>
      {active && toast && (
        <motion.div
          key={toast.shownAt}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.25 }}
          className="absolute bottom-4 left-4 z-30 flex max-w-[calc(100%-2rem)] items-center gap-3 rounded-lg border border-line border-l-4 border-l-brand-bright bg-surface-2 px-4 py-3 text-base text-ink xl:bottom-8 xl:left-8 xl:text-xl"
        >
          <Icon aria-hidden size={18} strokeWidth={2} className="shrink-0 text-brand-bright" />
          <span className="min-w-0 truncate">{toastLabel(toast)}</span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
