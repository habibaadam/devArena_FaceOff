'use client';

import { useEffect, useRef, useState } from 'react';
import { cn } from '@/lib/cn';

export interface HowStep {
  step: string;
  title: string;
  copy: string;
}

/// The path from sign-up to standings, as a sequence the reader walks down.
///
/// The order is real information here, so the steps are numbered. A step's dot
/// lights the first time it scrolls into view and stays lit, which reads as
/// progress made rather than as a highlight that jumps around. Observing with
/// IntersectionObserver keeps this off the scroll event. Without it (or before
/// it runs) every step is still fully readable: only the dots are unlit.
export function HowItWorks({ steps }: Readonly<{ steps: HowStep[] }>) {
  const items = useRef<(HTMLLIElement | null)[]>([]);
  const [lit, setLit] = useState<boolean[]>(() => steps.map(() => false));

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') {
      setLit(steps.map(() => true));
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const index = items.current.indexOf(entry.target as HTMLLIElement);
          if (index >= 0) setLit((prev) => (prev[index] ? prev : prev.map((v, i) => v || i === index)));
        }
      },
      { rootMargin: '0px 0px -35% 0px' },
    );
    items.current.forEach((el) => el && observer.observe(el));
    return () => observer.disconnect();
  }, [steps]);

  return (
    <ol className="ml-1.5 border-l border-line-bright">
      {steps.map((item, i) => (
        <li
          key={item.step}
          ref={(el) => {
            items.current[i] = el;
          }}
          className="relative pb-12 pl-7 last:pb-0 sm:pl-10"
        >
          <span
            aria-hidden
            className={cn(
              'absolute top-1.5 -left-[6px] size-[11px] rounded-full border transition-[background-color,border-color,transform] duration-500 motion-reduce:transition-none',
              lit[i]
                ? 'scale-125 border-brand-bright bg-brand-bright'
                : 'border-line-bright bg-surface-0',
            )}
          />
          <span className="block font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
            Step {Number(item.step)}
          </span>
          <h3 className="mt-2 text-[clamp(1.25rem,2.2vw,1.6rem)] leading-tight">{item.title}</h3>
          <p className="mt-2 max-w-[46ch] text-[14.5px] leading-relaxed text-ink-dim">{item.copy}</p>
        </li>
      ))}
    </ol>
  );
}
