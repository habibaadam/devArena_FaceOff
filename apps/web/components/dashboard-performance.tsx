export interface PerformanceItem {
  label: string;
  /// A figure, or text such as "2nd of 14". Absent until the stats load.
  value: string | number | undefined;
  detail?: string;
}

/// The participant's record across competitions, as one divided row.
///
/// Four figures that belong together are a table, not four objects, so they
/// share a top rule and are cut by hairlines instead of being boxed one by one.
/// Numbers are mono and tabular so they line up from one visit to the next.
export function PerformanceStats({
  items,
  loading,
}: Readonly<{ items: PerformanceItem[]; loading: boolean }>) {
  return (
    <section aria-labelledby="performance-title" className="mb-10">
      <p className="font-mono text-[11px] tracking-[0.16em] text-ink-faint uppercase">
        Your performance
      </p>
      <h2 id="performance-title" className="mt-1 text-lg font-semibold">
        Your achievements across all competitions
      </h2>

      <dl className="mt-5 grid grid-cols-2 border-t border-line-bright lg:grid-cols-4">
        {items.map((item, i) => (
          <div
            key={item.label}
            className={
              // Two columns on a phone, four from `lg`. The second row of the
              // phone grid gets its own top rule, and the left rule is dropped
              // where a figure starts a row.
              [
                'min-w-0 py-5 pr-4',
                i % 2 === 1 ? 'border-l border-line pl-4' : '',
                i >= 2 ? 'border-t border-line lg:border-t-0' : '',
                i > 0 ? 'lg:border-l lg:border-line lg:pl-4' : '',
              ].join(' ')
            }
          >
            <dt className="text-[12.5px] text-ink-dim">{item.label}</dt>
            <dd className="mt-2 font-mono text-[clamp(1.6rem,3vw,2.3rem)] leading-[1.1] font-medium tracking-[-0.05em] tabular-nums">
              {loading ? '-' : (item.value ?? 0)}
            </dd>
            {item.detail && (
              <dd className="mt-1.5 truncate text-[12px] text-ink-faint">{item.detail}</dd>
            )}
          </div>
        ))}
      </dl>
    </section>
  );
}
