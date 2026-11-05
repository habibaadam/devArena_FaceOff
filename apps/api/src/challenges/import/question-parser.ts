/// Turns the text of a question paper into reviewable drafts.
///
/// Deliberately a pure function — text in, drafts out. That keeps it testable
/// against fixture strings with no file upload, and means an AI-backed parser
/// could replace it later behind the same signature without touching the upload
/// endpoint or the review UI.
///
/// It never decides anything final. Every draft goes to an organizer for review,
/// which is why the parser prefers to emit a flagged draft over silently dropping
/// something it half-understood.

import { normaliseLines } from './text-normalise';

export type DraftWarning =
  | 'WRONG_OPTION_COUNT'
  | 'NO_ANSWER_KEY'
  | 'SHORT_PROMPT'
  | 'DUPLICATE_PROMPT'
  | 'ANSWER_OUT_OF_RANGE'
  | 'DUPLICATE_OPTION_LABEL';

export interface DraftOption {
  label: string;
  text: string;
}

export interface DraftQuestion {
  /// Position in the document, so review can show them in the author's order.
  index: number;
  prompt: string;
  options: DraftOption[];
  /// Index into `options`, or null when the document did not supply a key.
  correctIndex: number | null;
  /// True when the answer came from the document rather than the organizer, so
  /// review can label it and invite a second look.
  answerFromDocument: boolean;
  explanation: string | null;
  category: string | null;
  difficulty: string | null;
  points: number | null;
  warnings: DraftWarning[];
}

export interface ParseResult {
  questions: DraftQuestion[];
  /// Lines the parser could not attribute to any question. Surfaced so a failed
  /// import can be diagnosed — usually it means the numbering was lost.
  skippedLineCount: number;
}

const LABELS = ['A', 'B', 'C', 'D'] as const;

// `1.` `1)` `Q1.` `Question 1:` — the numeral is what actually anchors a question,
// which is why the format doc insists it be typed rather than auto-numbered.
const QUESTION_START = /^\s*(?:Q(?:uestion)?\s*)?(\d{1,3})\s*[.)\]:-]\s*(.*)$/i;

// `A.` `A)` `(A)` `a.` — captures the label and whatever follows it.
const OPTION_START = /^\s*\(?([A-Da-d])\)?\s*[.)\]:-]\s+(.*)$/;

// Options run together on one line: "A. foo  B. bar  C. baz  D. qux"
const INLINE_OPTIONS = /\(?([A-Da-d])\)?\s*[.)\]:-]\s+/g;

const META = {
  answer: /^\s*(?:answer|ans|correct(?:\s*answer)?)\s*[:.-]\s*\(?([A-Da-d])\)?\s*$/i,
  explanation: /^\s*(?:explanation|rationale|why)\s*[:.-]\s*(.+)$/i,
  category: /^\s*(?:category|topic|subject)\s*[:.-]\s*(.+)$/i,
  difficulty: /^\s*(?:difficulty|level)\s*[:.-]\s*(.+)$/i,
  points: /^\s*(?:points?|marks?|score)\s*[:.-]\s*(\d{1,4})\s*$/i,
};

const MIN_PROMPT_LENGTH = 12;

/// The field names the format accepts, for the re-flow below.
const META_KEYWORDS =
  'answer|ans|correct\\s*answer|correct|explanation|rationale|why|category|topic|subject|difficulty|level|points?|marks?|score';

/// A field label welded to the end of the previous line.
const EMBEDDED_META = new RegExp(`(?<=\\S)((?:${META_KEYWORDS})\\s*[:.-]\\s*)`, 'i');

/// A field label with nothing after it, because the value wrapped.
const EMPTY_META = new RegExp(`^\\s*(?:${META_KEYWORDS})\\s*[:.-]\\s*$`, 'i');

/// Undoes PDF line wrapping around field labels.
///
/// A PDF breaks lines where the text box ends, not where the author pressed
/// return, so a label arrives stuck to whatever preceded it and its value can
/// land on the next line:
///   "D. ...diverge from other developers' copiesAnswer:"
///   "D"
/// Every field pattern is anchored to the start of a line, so that key was
/// invisible and the question imported with no answer at all.
///
/// Two passes: split a label off the end of a line, then give a label with no
/// value the line that follows. Keywords are specific words followed by a
/// colon, so a stem containing one mid-sentence is the only false positive, and
/// it is visible on the review screen rather than silent.
/// Whether a label found mid-line is really a welded label, or just a word that
/// happens to end with one.
///
/// EMBEDDED_META asserts only a non-space before the keyword, so every word
/// ending in "ans" before a period, colon or hyphen matched it -- scans, means,
/// cleans, plans, spans, humans:
///
///   "The tool scans. It then reports"  ->  "The tool sc" + "ans. It then reports"
///
/// The fragments then rejoin with a space, so a stem imported as "The tool sc
/// ans. It then reports". Worse, if the text after the split began with a bare
/// A-D, the answer pattern matched it and fabricated a key.
///
/// The fix cannot be "require a non-letter before the keyword", because the
/// weld this whole re-flow exists for is "copiesAnswer:" -- where the preceding
/// character IS a letter. What separates them is case: a real welded label
/// keeps its capital, and a word split through its middle does not. So a letter
/// before is only accepted when the label itself starts with a capital.
function isWeldedLabel(before: string, label: string): boolean {
  if (!/[A-Za-z]/.test(before)) return true;
  return /[A-Z]/.test(label[0]);
}

function reflowFieldLabels(lines: string[]): string[] {
  const split: string[] = [];

  for (const line of lines) {
    let rest = line;
    let from = 0;

    for (;;) {
      const match = EMBEDDED_META.exec(rest.slice(from));
      if (!match) break;

      const at = from + match.index;
      if (at === 0) break;

      if (!isWeldedLabel(rest[at - 1], match[1])) {
        // Not a label: step past this keyword and keep looking along the same
        // line, rather than giving up on it.
        from = at + 1;
        continue;
      }

      split.push(rest.slice(0, at).trim());
      rest = rest.slice(at);
      from = 0;
    }

    split.push(rest);
  }

  const joined: string[] = [];

  for (let i = 0; i < split.length; i += 1) {
    const line = split[i];

    if (EMPTY_META.test(line) && i + 1 < split.length) {
      joined.push(`${line.trim()} ${split[i + 1].trim()}`);
      i += 1;
      continue;
    }

    joined.push(line);
  }

  return joined.filter((line) => line.trim().length > 0);
}

/// A question under construction. `answerLabel` rather than an index, because
/// the index can only be resolved once every option has been seen.
type Draft = Partial<DraftQuestion> & {
  options: DraftOption[];
  answerLabel?: string;
};

export function parseQuestions(raw: string): ParseResult {
  const lines = reflowFieldLabels(normaliseLines(raw));

  const questions: DraftQuestion[] = [];
  let current: Draft = { options: [] };
  let started = false;
  let skippedLineCount = 0;

  // What a wrapped line continues. Without this, every continuation after the
  // first option was appended to the LAST OPTION — so a two-line explanation
  // put its second line inside option D, and a category of "Version Control"
  // that wrapped was read as "Version" with "Control" inside an option.
  //
  // Only the free-text fields are continued. A wrapped number or difficulty
  // tier is a malformed document, and guessing at one would be worse than
  // leaving it for the review screen.
  let target: 'prompt' | 'option' | 'explanation' | 'category' = 'prompt';

  const commit = () => {
    if (!started) return;
    questions.push(finalize(current, questions.length));
    current = { options: [] };
    started = false;
    target = 'prompt';
  };

  for (const line of lines) {
    const question = QUESTION_START.exec(line);

    // A numeral only starts a new question if it is not really an option line —
    // otherwise a stem like "2010. Which year…" would swallow the next question.
    if (question && !OPTION_START.test(line)) {
      commit();
      started = true;
      current = { prompt: question[2].trim(), options: [] };
      target = 'prompt';
      continue;
    }

    if (!started) {
      if (line.trim()) skippedLineCount += 1;
      continue;
    }

    const meta = readMeta(line);
    if (meta) {
      Object.assign(current, meta);
      target =
        'explanation' in meta ? 'explanation' : 'category' in meta ? 'category' : target;
      continue;
    }

    const inline = readInlineOptions(line);
    if (inline.length > 1) {
      current.options.push(...inline);
      target = 'option';
      continue;
    }

    const option = OPTION_START.exec(line);
    if (option) {
      current.options.push({ label: option[1].toUpperCase(), text: option[2].trim() });
      target = 'option';
      continue;
    }

    // Anything else continues whatever we were last writing.
    const text = line.trim();
    if (target === 'explanation') {
      current.explanation = `${current.explanation ?? ''} ${text}`.trim();
    } else if (target === 'category') {
      current.category = `${current.category ?? ''} ${text}`.trim();
    } else if (target === 'option' && current.options.length > 0) {
      const last = current.options[current.options.length - 1];
      last.text = `${last.text} ${text}`.trim();
    } else {
      current.prompt = `${current.prompt ?? ''} ${text}`.trim();
    }
  }

  commit();

  return { questions: flagDuplicates(questions), skippedLineCount };
}



function readMeta(line: string): (Partial<DraftQuestion> & { answerLabel?: string }) | null {
  const answer = META.answer.exec(line);
  if (answer) {
    // The LABEL, not a position. It used to be `LABELS.indexOf(letter)` — the
    // position of the letter in A,B,C,D — which is only the right index when
    // all four options parsed in order. Where option A had been swallowed into
    // the prompt the options were [B,C,D], so "Answer: B" resolved to index 1
    // and silently keyed the question to C. A misaligned key grades everybody
    // wrongly and looks like a working import, which is worse than refusing it.
    return { answerLabel: answer[1].toUpperCase(), answerFromDocument: true };
  }

  const explanation = META.explanation.exec(line);
  if (explanation) return { explanation: explanation[1].trim() };

  const category = META.category.exec(line);
  if (category) return { category: category[1].trim() };

  const difficulty = META.difficulty.exec(line);
  if (difficulty) return { difficulty: difficulty[1].trim() };

  const points = META.points.exec(line);
  if (points) return { points: Number(points[1]) };

  return null;
}

/// Splits "A. foo  B. bar  C. baz  D. qux" into separate options.
function readInlineOptions(line: string): DraftOption[] {
  const matches = [...line.matchAll(INLINE_OPTIONS)];
  if (matches.length < 2) return [];

  return matches.map((match, i) => {
    const start = match.index! + match[0].length;
    const end = i + 1 < matches.length ? matches[i + 1].index! : line.length;
    return { label: match[1].toUpperCase(), text: line.slice(start, end).trim() };
  });
}

/// Pulls an option off the end of a prompt.
///
/// PDF extraction wraps wherever the line box ends, not where the author
/// pressed return, so a stem and its first option arrive on one line:
///   "1. Which Git command shows the commit history?A. git"
///   "status"
/// The option marker is then not at the start of a line, nothing recognises it,
/// and the whole thing becomes the prompt — leaving three options and, before
/// the key was resolved by label, an answer pointing at the wrong one.
///
/// Only runs when the expected label is genuinely absent from the options
/// found, so a stem that merely contains "A." keeps it.
function recoverGluedOption(prompt: string, missing: string): { prompt: string; option: DraftOption } | null {
  const marker = new RegExp(`\\(?${missing}\\)?\\s*[.)\\]:-]\\s+`, 'g');

  for (const match of prompt.matchAll(marker)) {
    const before = prompt.slice(0, match.index).trim();
    const after = prompt.slice(match.index + match[0].length).trim();

    // A real stem before it and real option text after it. Anything shorter is
    // more likely prose that happens to contain the letter.
    if (before.length < MIN_PROMPT_LENGTH || after.length === 0) continue;

    return { prompt: before, option: { label: missing, text: after } };
  }

  return null;
}

function finalize(draft: Draft, index: number): DraftQuestion {
  let prompt = (draft.prompt ?? '').trim();
  let options = draft.options.map((o) => ({ ...o, text: o.text.trim() }));
  const warnings: DraftWarning[] = [];

  // Recover any leading label the extractor welded to the stem, in order, so a
  // document that glued both A and B is still read correctly.
  for (const label of LABELS) {
    if (options.some((o) => o.label === label)) continue;
    const recovered = recoverGluedOption(prompt, label);
    if (!recovered) break;
    prompt = recovered.prompt;
    options = [recovered.option, ...options];
  }

  if (options.length !== 4) warnings.push('WRONG_OPTION_COUNT');

  // Labels must be a distinct set, or a key resolved by label picks the first
  // match and may take the wrong text.
  //
  // The count check above does not catch it: given [B, C, C, D] -- A
  // unrecoverable plus one spurious "C." line from a wrapped stem -- there are
  // four options, no warning fires, and "Answer: C" silently keys to whichever
  // C came first. At commit the labels are reassigned positionally, so the
  // review screen cannot show the collision either. This is the last path by
  // which a wrong key could look like a clean import.
  if (new Set(options.map((o) => o.label)).size !== options.length) {
    warnings.push('DUPLICATE_OPTION_LABEL');
  }
  if (prompt.length < MIN_PROMPT_LENGTH) warnings.push('SHORT_PROMPT');

  // Resolved against the LABELS WE FOUND, never against A,B,C,D by position.
  // "Answer: B" means the option labelled B, whatever index it ended up at.
  let correctIndex =
    draft.answerLabel !== undefined
      ? options.findIndex((o) => o.label === draft.answerLabel)
      : (draft.correctIndex ?? null);

  if (correctIndex === -1) {
    // The document named an option that is not there. Refused rather than
    // guessed: a key on the wrong option grades everybody wrongly.
    warnings.push('ANSWER_OUT_OF_RANGE');
    correctIndex = null;
  }

  // A key pointing past the options we actually found is worse than no key.
  if (correctIndex !== null && correctIndex >= options.length) {
    warnings.push('ANSWER_OUT_OF_RANGE');
    correctIndex = null;
  }

  if (correctIndex === null) warnings.push('NO_ANSWER_KEY');

  return {
    index,
    prompt,
    options,
    correctIndex,
    answerFromDocument: Boolean(draft.answerFromDocument) && correctIndex !== null,
    explanation: draft.explanation ?? null,
    category: draft.category ?? null,
    difficulty: draft.difficulty ?? null,
    points: draft.points ?? null,
    warnings,
  };
}

/// A paper that repeats a question is nearly always a copy-paste slip during
/// authoring, and it is far easier to catch here than after import.
function flagDuplicates(questions: DraftQuestion[]): DraftQuestion[] {
  const seen = new Map<string, number>();

  return questions.map((question) => {
    const key = question.prompt.toLowerCase().replace(/\s+/g, ' ').trim();
    if (!key) return question;

    if (seen.has(key)) {
      return { ...question, warnings: [...question.warnings, 'DUPLICATE_PROMPT' as const] };
    }

    seen.set(key, question.index);
    return question;
  });
}
