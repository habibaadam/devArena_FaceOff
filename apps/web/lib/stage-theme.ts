/// Which score the stage plays.
export type StageTheme = 'arena' | 'load';

const THEMES: readonly StageTheme[] = ['arena', 'load'];

/// A round called "Under Load" plays the Under Load score; everything else keeps
/// the stage's usual music. The address can force either one (`?mood=load`), so the
/// person running the display is never at the mercy of how a round was named.
export function pickTheme(
  forced: string | null | undefined,
  roundName: string | null | undefined,
): StageTheme {
  const asked = THEMES.find((theme) => theme === forced);
  if (asked) return asked;
  return roundName && /under\s*load/i.test(roundName) ? 'load' : 'arena';
}
