interface Side {
  score: number;
  solved: number;
}

/// How a fixture stands from this team's side, for the team page.
///
/// "Started" means anything has been scored or solved on either side: before
/// that, showing a level result would be a fabricated draw. Once started, a
/// live round reads Leading or Behind and a finished one Won or Lost, with Level
/// and Drawn for an exact tie. Only a lead counts as winning, so a tie is never
/// given the winner's tint.
export function fixtureStanding(
  mine: Side,
  theirs: Side,
  live: boolean,
): { label: string; winning: boolean } {
  const started = mine.score > 0 || theirs.score > 0 || mine.solved > 0 || theirs.solved > 0;
  if (!started) return { label: 'Up next', winning: false };

  if (mine.score > theirs.score) return { label: live ? 'Leading' : 'Won', winning: true };
  if (mine.score < theirs.score) return { label: live ? 'Behind' : 'Lost', winning: false };
  return { label: live ? 'Level' : 'Drawn', winning: false };
}
