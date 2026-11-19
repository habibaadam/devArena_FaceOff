import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import { cn } from '@/lib/cn';

export interface NextStepProps {
  title: string;
  description: string;
  href: string;
  label: string;
  /// A second way forward, shown beside the main one when there is one.
  secondary?: { href: string; label: string } | null;
  /// How far through the live round the participant is. Absent when there is no
  /// round to be through, so the panel never shows a progress bar for nothing.
  progress?: { attempted: number; total: number } | null;
  /// True when the step is about a round happening now.
  live?: boolean;
}

/// More ticks than this and they stop reading as a count and start reading as a
/// texture, so a large round falls back to one continuous bar.
const MAX_TICKS = 24;

function Progress({ attempted, total }: Readonly<{ attempted: number; total: number }>) {
  const label = `${attempted} of ${total} challenges completed`;

  if (total > MAX_TICKS) {
    const fraction = Math.min(1, attempted / total);
    return (
      <div role="img" aria-label={label} className="mt-5 h-1.5 overflow-hidden rounded-full bg-line-bright">
        <div
          className="h-full origin-left rounded-full bg-brand-bright"
          style={{ transform: `scaleX(${fraction})` }}
        />
      </div>
    );
  }

  return (
    <div role="img" aria-label={label} className="mt-5 flex gap-1">
      {Array.from({ length: total }, (_, i) => (
        <span
          key={i}
          className={cn(
            'h-1.5 max-w-[26px] flex-1 rounded-full transition-colors duration-500 motion-reduce:transition-none',
            i < attempted ? 'bg-brand-bright' : 'bg-line-bright',
          )}
        />
      ))}
    </div>
  );
}

/// The one thing to do next, set apart from everything else on the dashboard.
///
/// It is the only raised panel on the page: elevation is the reason for it,
/// because this is the single element meant to be acted on. The rest of the
/// dashboard is separated by rules and space.
export function NextStep({
  title,
  description,
  href,
  label,
  secondary,
  progress,
  live,
}: Readonly<NextStepProps>) {
  return (
    <section aria-labelledby="next-step-title" className="glass-panel mb-10">
      <p className="inline-flex items-center gap-2 font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
        {live && <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-brand-bright" />}
        Your next step
      </p>

      <h2
        id="next-step-title"
        className="mt-3 font-display text-[clamp(1.6rem,3vw,2.3rem)] leading-[1.04] font-extrabold tracking-[-0.035em]"
      >
        {title}
      </h2>
      <p className="mt-3 max-w-[52ch] text-[15px] leading-relaxed text-ink-dim">{description}</p>

      {progress && progress.total > 0 && (
        <Progress attempted={progress.attempted} total={progress.total} />
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        <Link
          href={href}
          className="inline-flex h-12 items-center gap-2.5 rounded-full border border-brand bg-brand px-6 text-[15px] font-semibold text-white transition-[transform,background-color,border-color] duration-300 hover:border-brand-bright hover:bg-brand-bright active:translate-y-px active:scale-[0.98]"
        >
          {label}
          <ArrowRight aria-hidden size={16} strokeWidth={2} />
        </Link>
        {secondary && (
          <Link
            href={secondary.href}
            className="inline-flex h-12 items-center rounded-full border border-line-bright px-6 text-[15px] font-semibold text-ink transition-[transform,border-color] duration-300 hover:border-brand-bright active:translate-y-px active:scale-[0.98]"
          >
            {secondary.label}
          </Link>
        )}
      </div>
    </section>
  );
}
