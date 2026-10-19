'use client';

import { ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from '@/components/ui/button';

/// Moving one question at a time.
///
/// Jumping to a specific question lives on the rail in the HUD, which is
/// visible from anywhere on the page; this is only the step either way, kept at
/// the foot of the question where a reader's eye already is when they finish
/// one.
export function McqPager({
  challengeIds,
  current,
  onJump,
}: {
  challengeIds: string[];
  current: number;
  onJump: (index: number) => void;
}) {
  return (
    <nav
      aria-label="Previous and next question"
      className="mx-auto mt-8 flex max-w-[42rem] flex-wrap items-center justify-between gap-3"
    >
      <Button
        variant="ghost"
        disabled={current === 0}
        onClick={() => onJump(current - 1)}
        aria-label="Previous question"
      >
        <ChevronLeft aria-hidden size={16} strokeWidth={2} />
        Previous
      </Button>

      <p className="order-last w-full text-center text-[12px] text-ink-faint sm:order-none sm:w-auto">
        <kbd className="rounded border border-line bg-surface-2 px-1 font-mono">←</kbd>{' '}
        <kbd className="rounded border border-line bg-surface-2 px-1 font-mono">→</kbd> to move
      </p>

      <Button
        variant="ghost"
        disabled={current >= challengeIds.length - 1}
        onClick={() => onJump(current + 1)}
        aria-label="Next question"
      >
        Next
        <ChevronRight aria-hidden size={16} strokeWidth={2} />
      </Button>
    </nav>
  );
}
