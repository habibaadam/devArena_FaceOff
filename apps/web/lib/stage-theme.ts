/// Which score the stage plays.
export type StageTheme = 'arena' | 'load' | 'finale';

const THEMES: readonly StageTheme[] = ['arena', 'load', 'finale'];

/// A round called "Under Load" plays the Under Load score; everything else plays
/// the finale's, to match the stage's header. The address can force any of them (`?mood=finale`), so the
/// person running the display is never at the mercy of how a round was named.
export function pickTheme(
  forced: string | null | undefined,
  roundName: string | null | undefined,
): StageTheme {
  const asked = THEMES.find((theme) => theme === forced);
  if (asked) return asked;
  return roundName && /under\s*load/i.test(roundName) ? 'load' : 'finale';
}
