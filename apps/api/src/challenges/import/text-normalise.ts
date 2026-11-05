/// Repairs the damage a word processor and a PDF extractor do to plain text.
///
/// Shared by both question parsers. The MCQ parser had it inline first; the
/// coding parser needs exactly the same repairs, and two copies of a rule like
/// "a curly quote is a quote" would eventually disagree.
///
/// This is the only defence against the single most common import failure: an
/// author types a straight quote, Word silently converts it, the PDF carries the
/// curly one, and a pattern that looked right stops matching.

/// Curly quotes, dashes and non-breaking spaces become their plain equivalents,
/// and line endings are normalised.
///
/// The dash rule is deliberately lossy: an em dash in prose becomes a hyphen.
/// That is correct for this use. These strings are matched against patterns and
/// compared to enum names, and a dash that varies by which editor typed it is a
/// bug rather than typography.
export function normaliseText(raw: string): string {
  return raw
    .replace(/\r\n?/g, '\n')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/\u00a0/g, ' ');
}

/// A page number or a running header sitting on its own line.
///
/// Matches "7", "Page 7", "7 of 12" and the decorated forms a template adds,
/// such as "-- 12 of 12 --". These appear between questions in any paginated
/// document and are noise to every parser here.
///
/// The decoration matters: an undecorated footer was dropped but a dashed one
/// survived, and the line after a field label is read as that field's wrapped
/// value — so "Category: Databases" followed by "-- 12 of 12 --" imported a
/// category of "Databases -- 12 of 12 --". Dashes are already plain hyphens by
/// this point, because normaliseText folds them.
const PAGE_FURNITURE = /^[-\s]*(?:page\s+)?\d{1,3}\s*(?:of\s+\d{1,3})?[-\s]*$/i;

export const isPageFurniture = (line: string): boolean => PAGE_FURNITURE.test(line);

/// Normalised lines with page furniture removed.
export function normaliseLines(raw: string): string[] {
  return normaliseText(raw)
    .split('\n')
    .filter((line) => !isPageFurniture(line));
}
