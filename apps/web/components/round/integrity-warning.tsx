'use client';

import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
import { warningText } from '@/lib/integrity-rules';
import type { IntegrityWarningState } from '@/lib/use-integrity-guard';

/// Blocks the round until the participant has read that leaving was noticed.
/// It says plainly what it cost, because a penalty nobody was told about is a
/// grievance rather than a rule.
export function IntegrityWarning({
  warning,
  freeWarnings,
  penaltyPercent,
  onAcknowledge,
}: {
  warning: IntegrityWarningState | null;
  freeWarnings: number;
  penaltyPercent: number;
  onAcknowledge: () => void;
}) {
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!warning) return;
    button.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onAcknowledge();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [warning, onAcknowledge]);

  if (!warning) return null;

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="integrity-title"
      aria-describedby="integrity-body"
      className="fixed inset-0 z-50 grid place-items-center bg-black/70 p-4"
    >
      <div className="panel w-full max-w-md border-2 border-warn p-6">
        <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-warn">
          {warning.status.strikes > 0 ? 'Penalty applied' : 'Warning'}
        </p>
        <h2 id="integrity-title" className="mt-1 font-display text-2xl font-bold">
          You left the round
        </h2>
        <p className="mt-4 font-display text-5xl font-bold tabular-nums text-warn" aria-hidden>
          {warning.status.strikes > 0 ? `-${warning.status.penaltyPercent}%` : `-${penaltyPercent}% next time`}
        </p>
        <p id="integrity-body" className="mt-3 text-[14px] font-medium leading-relaxed text-ink">
          {warningText(warning.status, freeWarnings, penaltyPercent)}
        </p>
        <p className="mt-3 font-mono text-[12px] text-ink-faint">
          Times counted so far: {warning.status.counted}
        </p>
        <div className="mt-5">
          <Button ref={button} className="w-full" onClick={onAcknowledge}>
            I understand, continue
          </Button>
        </div>
      </div>
    </div>
  );
}
