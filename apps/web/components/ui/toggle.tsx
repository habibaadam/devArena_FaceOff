'use client';

import { useId } from 'react';
import { cn } from '@/lib/cn';

/// An on/off setting, with its consequence spelled out next to it.
///
/// A real `<button role="switch">` rather than a styled checkbox: it carries
/// `aria-checked` natively, is reachable by keyboard without extra work, and
/// screen readers announce it as a switch rather than as a tick box, which is
/// what it is.
export function ToggleField({
  label,
  hint,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
  disabled?: boolean;
}) {
  const id = useId();

  return (
    <div className="flex items-start gap-3">
      <button
        type="button"
        role="switch"
        id={id}
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={cn(
          'relative mt-0.5 h-6 w-11 shrink-0 rounded-full border transition-colors disabled:opacity-50',
          checked ? 'border-brand/50 bg-brand/30' : 'border-line bg-surface-2',
        )}
      >
        <span
          aria-hidden
          className={cn(
            'absolute top-0.5 size-4 rounded-full transition-all',
            checked ? 'left-[1.4rem] bg-brand' : 'left-0.5 bg-ink-faint',
          )}
        />
      </button>

      <label htmlFor={id} className="min-w-0 cursor-pointer">
        <span className="block text-[13px] font-medium text-ink-dim">{label}</span>
        {hint && <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-faint">{hint}</span>}
      </label>
    </div>
  );
}
