/// Turning an organizer's view of one challenge into renderable sections.
///
/// The library listed a title, a type and a points value, and offered Publish
/// and Delete. Both are consequential — Publish is what lets participants see
/// a question, and there is no edit-after-create anywhere in the challenges
/// API, so Delete plus re-import is the only correction — and neither could be
/// made on the strength of anything the organizer could actually read. The one
/// way to see a question's content was to attach it to a round and preview the
/// round.
///
/// `GET /challenges/:id` has served this the whole time; nothing asked for it.
///
/// The ordering is deliberate: a bug hunt leads with the evidence, in the order
/// a participant meets it, because that is what the organizer is judging.

export interface OrganizerCase {
  id: string;
  stdin: string;
  expectedOutput: string;
  isHidden: boolean;
  weight: number;
}

export interface OrganizerChallenge {
  id: string;
  type: 'MCQ' | 'CODING' | 'DEBUGGING';
  title: string;
  mcqQuestion?: {
    prompt: string;
    codeSnippet: string | null;
    explanation: string | null;
    options: { id: string; label: string; text: string; isCorrect: boolean }[];
  } | null;
  codingChallenge?: {
    statement: string;
    constraints: string | null;
    inputFormat: string | null;
    outputFormat: string | null;
    starterCode: Record<string, string> | null;
    cpuTimeLimit: number | string;
    memoryLimitKb: number;
    testCases: OrganizerCase[];
  } | null;
  debuggingChallenge?: {
    bugReport: string;
    failingTestOutput: string;
    brokenCode: Record<string, string> | null;
    contextFiles: Record<string, string> | null;
    cpuTimeLimit: number | string;
    memoryLimitKb: number;
    testCases: OrganizerCase[];
  } | null;
}

export interface DetailSection {
  label: string;
  /// Rendered in a monospace block. Code and judge output are bytes that must
  /// match exactly; prose is not.
  mono?: boolean;
  body?: string;
  /// Named parts, for the things a question has several of: languages,
  /// exhibits, options, test cases.
  parts?: { name: string; body: string }[];
}

const named = (map: Record<string, string> | null | undefined) =>
  // Sorted, so the same question always reads the same way rather than in
  // whatever order the JSON column happened to serialise.
  Object.entries(map ?? {})
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, body]) => ({ name, body }));

const caseParts = (cases: OrganizerCase[]) =>
  cases.map((c, i) => ({
    // The hidden half of a question is not visible anywhere else, and it is
    // what the participant is actually scored on.
    name: [`${i + 1}`, c.isHidden ? 'hidden' : 'visible', c.weight !== 1 ? `weight ${c.weight}` : null]
      .filter(Boolean)
      .join(' · '),
    body: `stdin\n${c.stdin}\nexpected\n${c.expectedOutput}`,
  }));

/// A section with no parts is left out entirely. `[]` is truthy, so rendering
/// it gave a heading with nothing beneath, which reads as the import having
/// lost the content rather than as there being none to show.
const withParts = (label: string, parts: { name: string; body: string }[]): DetailSection[] =>
  parts.length > 0 ? [{ label, mono: true, parts }] : [];

const limits = (cpu: number | string, memoryKb: number): DetailSection => ({
  label: 'Limits',
  body: `${cpu}s CPU · ${memoryKb.toLocaleString()} KB memory`,
});

export function detailSections(challenge: OrganizerChallenge): DetailSection[] {
  if (challenge.type === 'DEBUGGING') {
    const bug = challenge.debuggingChallenge;
    if (!bug) return [missing('bug hunt')];
    const exhibits = named(bug.contextFiles);
    return [
      { label: 'Bug report', body: bug.bugReport },
      { label: 'Failing output', mono: true, body: bug.failingTestOutput },
      ...withParts('Exhibits', exhibits),
      ...withParts('Broken code', named(bug.brokenCode)),
      ...withParts('Test cases', caseParts(bug.testCases)),
      limits(bug.cpuTimeLimit, bug.memoryLimitKb),
    ];
  }

  if (challenge.type === 'CODING') {
    const code = challenge.codingChallenge;
    if (!code) return [missing('coding problem')];
    return [
      { label: 'Statement', body: code.statement },
      ...(code.inputFormat ? [{ label: 'Input format', mono: true, body: code.inputFormat }] : []),
      ...(code.outputFormat ? [{ label: 'Output format', mono: true, body: code.outputFormat }] : []),
      ...(code.constraints ? [{ label: 'Constraints', body: code.constraints }] : []),
      ...withParts('Starter code', named(code.starterCode)),
      ...withParts('Test cases', caseParts(code.testCases)),
      limits(code.cpuTimeLimit, code.memoryLimitKb),
    ];
  }

  const mcq = challenge.mcqQuestion;
  if (!mcq) return [missing('question')];
  return [
    { label: 'Prompt', body: mcq.prompt },
    ...(mcq.codeSnippet ? [{ label: 'Code', mono: true, body: mcq.codeSnippet }] : []),
    {
      label: 'Options',
      // A wrong answer key is the one import failure that looks like success,
      // and the library never showed the key at all.
      parts: mcq.options.map((o) => ({
        name: o.isCorrect ? `${o.label} · correct` : o.label,
        body: o.text,
      })),
    },
    ...(mcq.explanation ? [{ label: 'Explanation', body: mcq.explanation }] : []),
  ];
}

/// `Challenge.type` is a plain column: nothing in the database forces a CODING
/// row to own a codingChallenge, and that invariant lives only in the service.
/// Throwing here would take the whole library down for one bad row.
function missing(kind: string): DetailSection {
  return {
    label: 'Nothing to show',
    body: `This is filed as a ${kind}, but its detail has not been stored. It cannot be used in a round; delete it and import or create it again.`,
  };
}
