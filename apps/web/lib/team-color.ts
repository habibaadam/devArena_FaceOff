const PALETTE = [
  'var(--color-brand-bright)',
  'var(--color-live)',
  'var(--color-medal-gold)',
  'var(--color-success)',
  'var(--color-medal-silver)',
  'var(--color-live-soft)',
  'var(--color-medal-bronze)',
  'var(--color-brand)',
] as const;

/// A team's stable colour, a design-token variable picked by hashing its name.
export function teamColor(name: string): string {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return PALETTE[h % PALETTE.length];
}
