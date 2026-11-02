import { normaliseLines } from './text-normalise';

/// Reads the prose half of a coding-question batch out of extracted PDF text.
///
/// Pure function, text in and drafts out, the same shape as `parseQuestions`
/// for MCQ. That keeps it testable against fixture strings with no upload, and
/// lets a different parser replace it later without touching the endpoint or the
/// review screen.
///
/// Code is deliberately NOT read from here. PDF extraction mangles indentation,
/// turns straight quotes curly and reflows long lines, all of which are fatal to
/// source code and harmless to prose. Code arrives in the JSON sidecar instead,
/// and `CODE_BLOCK_IN_PDF` warns when an author put some here anyway.
///
/// The format is documented for authors in docs/coding-question-import-format.md.

export type CodingWarning =
  | 'MISSING_FIELD'
  | 'UNKNOWN_CATEGORY'
  | 'UNKNOWN_DIFFICULTY'
  | 'UNKNOWN_LANGUAGE'
  | 'BAD_POINTS'
  | 'DUPLICATE_QUESTION_ID'
  | 'UNCLOSED_QUESTION'
  | 'MISMATCHED_END_ID'
  | 'SHORT_STATEMENT'
  | 'CODE_BLOCK_IN_PDF';

export interface CodingDraft {
  /// Position in the document, for "question 3 of 8" in the review screen.
  index: number;
  /// The id that joins this block to its sidecar entry.
  id: string;
  title: string | null;
  category: string | null;
  difficulty: string | null;
  points: number | null;
  /// Language names exactly as written, validated later against the Prisma enum.
  languages: string[];
  statement: string | null;
  inputFormat: string | null;
  outputFormat: string | null;
  constraints: string | null;
  warnings: CodingWarning[];
}

export interface CodingParseResult {
  questions: CodingDraft[];
  /// Lines outside any question block. A large number usually means the markers
  /// did not survive extraction, which is worth saying rather than silently
  /// returning nothing.
  skippedLines: number;
}

const BLOCK_START = /^\s*=+\s*QUESTION\s+([A-Za-z0-9-]{1,40})\s*=+\s*$/i;
const BLOCK_END = /^\s*=+\s*END\s+QUESTION\s+([A-Za-z0-9-]{1,40})\s*=+\s*$/i;

/// A fenced code block, which must not appear in the PDF.
const FENCE = /^\s*```/;

/// Single-line fields: the value sits on the same line as the marker.
const INLINE_FIELDS = {
  TITLE: 'title',
  CATEGORY: 'category',
  DIFFICULTY: 'difficulty',
  POINTS: 'points',
  LANGUAGES: 'languages',
} as const;

/// Block fields: the value starts on the next line and runs to the next marker.
const BLOCK_FIELDS = {
  STATEMENT: 'statement',
  'INPUT FORMAT': 'inputFormat',
  'OUTPUT FORMAT': 'outputFormat',
  CONSTRAINTS: 'constraints',
} as const;

type InlineField = (typeof INLINE_FIELDS)[keyof typeof INLINE_FIELDS];
type BlockField = (typeof BLOCK_FIELDS)[keyof typeof BLOCK_FIELDS];

/// Matches any field marker at the start of a line: ALL CAPS, colon-terminated.
/// Used both to read a field and to know a block field has ended.
const MARKER = /^\s*([A-Z][A-Z ]{1,20}):\s?(.*)$/;

const MIN_STATEMENT_LENGTH = 10;

export function parseCodingQuestions(raw: string): CodingParseResult {
  const lines = normaliseLines(raw);

  const questions: CodingDraft[] = [];
  let skippedLines = 0;

  let open: Partial<CodingDraft> & { warnings: CodingWarning[] } = { warnings: [] };
  let openId: string | null = null;
  let blockField: BlockField | null = null;
  let blockLines: string[] = [];

  const flushBlock = () => {
    if (!blockField) return;
    const value = blockLines.join('\n').trim();
    if (value) open[blockField] = value;
    blockField = null;
    blockLines = [];
  };

  for (const line of lines) {
    const start = BLOCK_START.exec(line);
    if (start) {
      // An unclosed block is still worth returning: the organizer can see what
      // was parsed and fix the document, which is more use than nothing.
      if (openId !== null) {
        flushBlock();
        open.warnings.push('UNCLOSED_QUESTION');
        questions.push(finalise(open, openId, questions.length));
      }
      openId = start[1];
      open = { warnings: [] };
      blockField = null;
      blockLines = [];
      continue;
    }

    if (openId === null) {
      if (line.trim()) skippedLines += 1;
      continue;
    }

    const end = BLOCK_END.exec(line);
    if (end) {
      flushBlock();
      if (end[1].toLowerCase() !== openId.toLowerCase()) {
        open.warnings.push('MISMATCHED_END_ID');
      }
      questions.push(finalise(open, openId, questions.length));
      openId = null;
      open = { warnings: [] };
      continue;
    }

    if (FENCE.test(line) && !open.warnings.includes('CODE_BLOCK_IN_PDF')) {
      open.warnings.push('CODE_BLOCK_IN_PDF');
    }

    const marker = MARKER.exec(line);
    if (marker) {
      const name = marker[1].trim();
      const rest = marker[2] ?? '';

      if (name in INLINE_FIELDS) {
        flushBlock();
        readInline(open, INLINE_FIELDS[name as keyof typeof INLINE_FIELDS], rest);
        continue;
      }

      if (name in BLOCK_FIELDS) {
        flushBlock();
        blockField = BLOCK_FIELDS[name as keyof typeof BLOCK_FIELDS];
        // A block field may still carry text on its own line, which is a
        // reasonable thing for an author to type.
        blockLines = rest.trim() ? [rest] : [];
        continue;
      }

      // An ALL-CAPS line that is not a known marker. It belongs to whatever
      // block is open: a statement can legitimately contain "REJECTED <key>
      // BAD_ISBN:" and swallowing it would corrupt the text.
    }

    if (blockField) {
      blockLines.push(line);
      continue;
    }

    if (line.trim()) skippedLines += 1;
  }

  if (openId !== null) {
    flushBlock();
    open.warnings.push('UNCLOSED_QUESTION');
    questions.push(finalise(open, openId, questions.length));
  }

  return { questions, skippedLines: skippedLines + flagDuplicates(questions) };
}

function readInline(
  draft: Partial<CodingDraft> & { warnings: CodingWarning[] },
  field: InlineField,
  rawValue: string,
): void {
  const value = rawValue.trim();
  if (!value) return;

  if (field === 'points') {
    const points = Number.parseInt(value, 10);
    if (Number.isNaN(points) || points < 1 || points > 1000) {
      draft.warnings.push('BAD_POINTS');
      return;
    }
    draft.points = points;
    return;
  }

  if (field === 'languages') {
    draft.languages = value
      .split(',')
      .map((entry) => entry.trim().toUpperCase())
      .filter(Boolean);
    return;
  }

  draft[field] = value;
}

function finalise(
  draft: Partial<CodingDraft> & { warnings: CodingWarning[] },
  id: string,
  index: number,
): CodingDraft {
  const warnings = [...draft.warnings];

  // Which fields are required depends on whether this is a debugging question,
  // and that is decided by the sidecar, which this parser never sees. The check
  // therefore lives in the join. See coding-import.ts.

  if (draft.statement && draft.statement.length < MIN_STATEMENT_LENGTH) {
    warnings.push('SHORT_STATEMENT');
  }

  return {
    index,
    id,
    title: draft.title ?? null,
    category: draft.category ?? null,
    difficulty: draft.difficulty ?? null,
    points: draft.points ?? null,
    languages: draft.languages ?? [],
    statement: draft.statement ?? null,
    inputFormat: draft.inputFormat ?? null,
    outputFormat: draft.outputFormat ?? null,
    constraints: draft.constraints ?? null,
    warnings,
  };
}

/// Flags every block sharing an id, not just the later ones: the author has to
/// look at both to decide which is which. Returns nothing useful, mutating in
/// place, because the count it would return is not skipped lines.
function flagDuplicates(questions: CodingDraft[]): number {
  const seen = new Map<string, CodingDraft[]>();
  for (const question of questions) {
    const key = question.id.toLowerCase();
    seen.set(key, [...(seen.get(key) ?? []), question]);
  }

  for (const group of seen.values()) {
    if (group.length < 2) continue;
    for (const question of group) question.warnings.push('DUPLICATE_QUESTION_ID');
  }

  return 0;
}
