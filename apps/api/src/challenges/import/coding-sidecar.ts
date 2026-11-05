import { Language } from '@prisma/client';
import { z } from 'zod';

/// Reads the JSON half of a coding-question batch: starter code, reference
/// solutions and test cases.
///
/// Separate from the PDF because PDF extraction destroys code. Quotes go curly,
/// indentation shifts, long lines reflow. Prose survives all of that and code
/// does not, so each half travels in the container it suits.
///
/// Limits mirror the API's own DTOs. A sidecar that validated more loosely would
/// let a batch verify green here and then be refused at create time, which is
/// the worst place to find out.

/// 10 MB, matching MAX_DOCUMENT_BYTES for the PDF side. A sidecar is text, so
/// this is generous; the point is a bound, not a budget.
export const MAX_SIDECAR_BYTES = 10 * 1024 * 1024;

const CODE = z.string().min(1).max(20_000);

/// Keys must be Prisma Language members. `ValidateLanguageMap` rejects a typo
/// like PYTHN at create time; catching it here means the organizer sees it on
/// the review screen instead of as a failed create.
const languageMap = z.record(z.nativeEnum(Language), CODE);

const testCase = z.object({
  stdin: z.string().max(20_000),
  expectedOutput: z.string().max(20_000),
  isHidden: z.boolean(),
  weight: z.number().int().min(1).max(100).optional(),
});

const question = z.object({
  id: z.string().min(1).max(40),
  starterCode: languageMap,
  referenceSolution: languageMap,
  limits: z
    .object({
      cpuTimeLimit: z.number().min(0.5).max(15).optional(),
      memoryLimitKb: z.number().int().min(16_000).max(512_000).optional(),
      maxFileSizeKb: z.number().int().min(256).max(1024).optional(),
    })
    .optional(),
  // 1..50 matches @ArrayMaxSize(50) on CreateCodingChallengeDto. The visible and
  // hidden requirements are checked in the join, where they can be reported as
  // a per-question warning rather than as a parse failure.
  testCases: z.array(testCase).min(1).max(50),

  // Debugging questions carry these two instead of relying on the PDF statement.
  bugReport: z.string().min(10).max(4000).optional(),
  failingTestOutput: z.string().min(1).max(20_000).optional(),
  contextFiles: z.record(z.string(), z.string().max(20_000)).optional(),
});

const sidecar = z.object({
  formatVersion: z.literal(1),
  questions: z.array(question).min(1).max(100),
});

export type SidecarQuestion = z.infer<typeof question>;
export type Sidecar = z.infer<typeof sidecar>;

export type SidecarResult =
  | { ok: true; sidecar: Sidecar }
  | { ok: false; reason: string };

/// Never throws. A malformed sidecar is an ordinary thing for an author to send,
/// and the organizer needs a sentence they can forward, not a stack trace.
export function parseSidecar(buffer: Buffer): SidecarResult {
  if (buffer.byteLength > MAX_SIDECAR_BYTES) {
    return { ok: false, reason: 'The JSON file is larger than 10 MB.' };
  }

  let raw: unknown;
  try {
    // Strips a byte-order mark, which a Windows editor adds silently and
    // JSON.parse refuses with an unhelpful message about position 0.
    raw = JSON.parse(buffer.toString('utf8').replace(/^\ufeff/, ''));
  } catch (error) {
    return { ok: false, reason: `The JSON file does not parse: ${(error as Error).message}` };
  }

  const parsed = sidecar.safeParse(raw);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const where = issue.path.length > 0 ? ` at ${issue.path.join('.')}` : '';
    return { ok: false, reason: `${issue.message}${where}.` };
  }

  return { ok: true, sidecar: parsed.data };
}
