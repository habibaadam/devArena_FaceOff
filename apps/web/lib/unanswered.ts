/// The warning put in front of "I am done with the questions" when some are
/// still unanswered, ending in a space so it can lead the usual description.
export function unansweredNote(count: number | undefined): string {
  if (!count || count <= 0) return '';
  return count === 1
    ? 'You still have 1 unanswered question. It will score nothing. '
    : `You still have ${count} unanswered questions. They will score nothing. `;
}
