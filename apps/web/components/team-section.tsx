import type { ReactNode } from 'react';
import { cn } from '@/lib/cn';

/// The two letters a person's name is shortened to when there is no picture.
export function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase() ?? '')
    .join('');
}

/// A round initials disc. The captain's is tinted, so the one person with
/// authority over the team reads before anyone's name does.
export function MemberDisc({
  name,
  captain = false,
}: Readonly<{ name: string; captain?: boolean }>) {
  return (
    <span
      aria-hidden
      className={cn(
        'grid size-9 shrink-0 place-items-center rounded-full border text-[13px] font-semibold',
        captain
          ? 'border-brand-bright bg-brand/15 text-brand-bright'
          : 'border-line-bright bg-surface-2 text-ink',
      )}
    >
      {initials(name) || '?'}
    </span>
  );
}

/// One block of the team page: a small label, an optional line saying what it
/// is for, then the content. The page is read as a series of questions a team
/// asks, so each block states its question instead of sitting in a box.
export function TeamSection({
  id,
  title,
  subtitle,
  live = false,
  children,
}: Readonly<{
  id: string;
  title: string;
  subtitle?: ReactNode;
  live?: boolean;
  children: ReactNode;
}>) {
  return (
    <section aria-labelledby={id}>
      <h2
        id={id}
        className="flex items-center gap-2.5 font-mono text-[11px] font-medium tracking-[0.18em] text-ink-faint uppercase"
      >
        {live && <span aria-hidden className="size-1.5 animate-pulse rounded-full bg-brand-bright" />}
        {title}
      </h2>
      {subtitle && <p className="mt-1.5 text-[14px] text-ink-dim">{subtitle}</p>}
      {children}
    </section>
  );
}

/// The list inside a section: a rule above, a hairline between rows, no boxes.
export function TeamList({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <ul className="mt-4 border-t border-line-bright [&>li]:border-b [&>li]:border-line">
      {children}
    </ul>
  );
}
