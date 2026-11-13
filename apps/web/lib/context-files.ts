/// Validating a context file's name on the review screen, before the batch.
///
/// Two problems this closes. First, "Add a file" called the same setter an edit
/// calls, so adding a name that already existed replaced its contents with an
/// empty string -- and every question in the debugging bank carries exactly one
/// file called RULES.md, which is also the name the field's own placeholder
/// suggests. There is no undo, and no edit-after-create in the challenges API.
///
/// Second, the only check was that the trimmed name was non-empty, while the
/// server requires a pattern, a count cap and a size cap
/// (api/src/common/validators/context-files.validator.ts). A name the server
/// refuses surfaced as a failed create at the end of the batch, in a toast that
/// prints only the first three failures.

/// Both mirror the server's validator. Kept here rather than imported because
/// the web app does not share types with the API.
export const MAX_CONTEXT_FILES = 20;
export const MAX_CONTEXT_FILE_CHARS = 20_000;
const ACCEPTED = /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/;

/// The reason this name cannot be added, or null if it can.
export function contextFileNameError(
  name: string,
  existing: Readonly<Record<string, string>>,
): string | null {
  const trimmed = name.trim();
  if (!trimmed) return 'Give the file a name.';

  if (Object.prototype.hasOwnProperty.call(existing, trimmed)) {
    return `${trimmed} is already here. Edit it below, or choose another name.`;
  }

  if (!ACCEPTED.test(trimmed)) {
    return 'Start with a letter or digit, then letters, digits, dots, dashes or underscores. No spaces or slashes, and at most 100 characters.';
  }

  if (Object.keys(existing).length >= MAX_CONTEXT_FILES) {
    return `A question takes at most ${MAX_CONTEXT_FILES} context files.`;
  }

  return null;
}
