'use client';

import { Volume2, VolumeX } from 'lucide-react';
import { cn } from '@/lib/cn';
import { releaseAfterPointer } from './pointer';

export interface SoundControlProps {
  enabled: boolean;
  muted: boolean;
  master: number;
  onEnable: () => void;
  onToggleMute: () => void;
  onMaster: (v: number) => void;
}

const FOCUS =
  'rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-bright';

/// `buttonClassName` lets the Scorebug draw the toggle in its own chamfered button shape.
export function SoundControl({
  enabled,
  muted,
  master,
  onEnable,
  onToggleMute,
  onMaster,
  buttonClassName,
}: SoundControlProps & { buttonClassName?: string }) {
  const off = !enabled || muted;
  const Icon = off ? VolumeX : Volume2;
  const label = !enabled ? 'Enable sound' : 'Mute';
  const title = !enabled ? label : muted ? 'Unmute' : 'Mute';

  return (
    <>
      <button
        type="button"
        onClick={(e) => {
          releaseAfterPointer(e);
          if (enabled) onToggleMute();
          else onEnable();
        }}
        aria-label={label}
        aria-pressed={enabled ? muted : undefined}
        title={title}
        className={
          buttonClassName ??
          cn('grid size-8 place-items-center text-ink-dim hover:bg-surface-3 hover:text-ink xl:size-10', FOCUS)
        }
      >
        <Icon aria-hidden className="size-4 xl:size-5" />
      </button>
      {enabled && !muted && (
        <input
          type="range"
          min={0}
          max={100}
          step={1}
          value={Math.round(master * 100)}
          onChange={(e) => onMaster(Number(e.currentTarget.value) / 100)}
          onPointerUp={(e) => e.currentTarget.blur()}
          onKeyDown={(e) => e.stopPropagation()}
          aria-label="Volume"
          className={cn('h-6 w-16 min-w-6 cursor-pointer accent-brand-bright xl:w-24', FOCUS)}
        />
      )}
    </>
  );
}
