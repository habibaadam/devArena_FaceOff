const LIST_ITEM = /^\s*(?:[-*•]\s+|\d+[.)]\s+)/;
const INDENTED = /^(?:\t|\s{2,})\S/;

const startsWithListItem = (block: string) => LIST_ITEM.test(block.split('\n', 1)[0]);

/// Cleans up prose that was written, or imported, with the wrong line breaks.
///
/// Two things produce them, and the page honours every newline it is given:
///   - Authors write in an editor that wraps every ~80 characters. A paragraph
///     then shows as a ragged column of short lines, and on a phone each of those
///     wraps again and strands single words.
///   - The PDF importer's text comes out doubled: three blank lines between
///     paragraphs and a blank line after every numbered item, which breaks a list
///     into separate islands.
///
/// This joins the line breaks that are only wrapping, collapses runs of blank
/// lines to one, and tightens a list back together (an item that follows a list
/// item, or a lead-in line ending in a colon). It keeps what carries meaning:
///   - one blank line between paragraphs,
///   - each numbered or bulleted item on its own line,
///   - indented lines, which are code or an example and are shown as written.
export function reflowProse(text: string): string {
  const blocks = text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .split(/\n{2,}/)
    .map(reflowBlock)
    .filter((block) => block.length > 0);

  let out = blocks[0] ?? '';
  for (let i = 1; i < blocks.length; i++) {
    const previous = blocks[i - 1];
    const current = blocks[i];
    const tight =
      startsWithListItem(current) && (startsWithListItem(previous) || previous.endsWith(':'));
    out += (tight ? '\n' : '\n\n') + current;
  }
  return out;
}

function reflowBlock(block: string): string {
  const out: string[] = [];
  let lastWasPreformatted = false;

  for (const raw of block.split('\n')) {
    const preformatted = INDENTED.test(raw);
    const startsLine =
      out.length === 0 || preformatted || lastWasPreformatted || LIST_ITEM.test(raw);

    if (startsLine) {
      out.push(preformatted ? raw.trimEnd() : raw.trim());
    } else {
      out[out.length - 1] += ` ${raw.trim()}`;
    }
    lastWasPreformatted = preformatted;
  }

  return out.join('\n').trim();
}

/// The same problem in a literal grammar (the Input and Output format boxes),
/// where every line matters and none may be joined. The importer doubled each
/// line break there, so a run of n breaks becomes about half as many: two become
/// one, four become two.
export function tidyGrammar(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]+$/gm, '')
    .replace(/\n{2,}/g, (run) => '\n'.repeat(Math.ceil(run.length / 2)))
    .trim();
}
