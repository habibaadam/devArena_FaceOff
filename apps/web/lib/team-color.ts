export const TEAM_PALETTE = [
  'var(--color-brand-bright)',
  'var(--color-live)',
  'var(--color-medal-gold)',
  'var(--color-success)',
  'var(--color-medal-silver)',
  'var(--color-live-soft)',
  'var(--color-medal-bronze)',
  'var(--color-brand)',
] as const;

function teamIndex(name: string): number {
  let h = 0;
  for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
  return h % TEAM_PALETTE.length;
}

/// A team's stable colour, a design-token variable picked by hashing its name.
export function teamColor(name: string): string {
  return TEAM_PALETTE[teamIndex(name)];
}

/// The text colour for a team's fill: `--team-ink-<i>` is set per theme in the
/// stage theme to inkOn() of that palette entry's resolved colour.
export function teamInk(name: string): string {
  return `var(--team-ink-${teamIndex(name)})`;
}

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) throw new Error(`not a #rrggbb colour: ${hex}`);
  const [r, g, b] = [0, 2, 4].map((i) => {
    const c = parseInt(m[1].slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/// WCAG contrast ratio of two #rrggbb colours.
export function contrast(a: string, b: string): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/// Black or white, whichever reads better on `fill` (#rrggbb).
export function inkOn(fill: string): '#000000' | '#ffffff' {
  return contrast(fill, '#000000') >= contrast(fill, '#ffffff') ? '#000000' : '#ffffff';
}
