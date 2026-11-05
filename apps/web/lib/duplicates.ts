/// Deciding whether two challenges are the same one.
///
/// Shared by the library and both importers so the three cannot drift. They
/// drifting is not hypothetical: an importer that derives a key one way and a
/// library that derives it another will show a duplicate badge on rows the
/// importer happily created, or skip rows the library says are unique.
///
/// The key is type plus title because that is what an import duplicates. The
/// MCQ importer takes a title from the prompt, so two identical questions
/// collide here even though their ids differ.

/// What the MCQ importer sends as the title. Must stay in step with the create
/// call in `admin/challenges/import/page.tsx`, or a question the importer filed
/// under one title will be looked up under another.
export const MCQ_TITLE_LENGTH = 120;

export const mcqTitleFrom = (prompt: string) => prompt.slice(0, MCQ_TITLE_LENGTH);

/// Whitespace is collapsed, not just trimmed: PDF extraction leaves double
/// spaces and the odd non-breaking space behind, so two imports of the same
/// document can differ by nothing a reader would see.
export function libraryKey(type: string, title: string): string {
  return `${type}:${title.replace(/\s+/g, ' ').trim().toLowerCase()}`;
}

/// How many times each key appears. Used for the library's duplicate badge and
/// for the importers' "already here" check.
export function countByKey(rows: readonly { type: string; title: string }[]) {
  const counts = new Map<string, number>();
  for (const row of rows) {
    const key = libraryKey(row.type, row.title);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}
