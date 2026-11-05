import { Injectable, Logger } from '@nestjs/common';
import { extractText } from './document-text';
import { parseQuestions, type DraftQuestion } from './question-parser';
import { parseCodingQuestions } from './coding-parser';
import { parseSidecar } from './coding-sidecar';
import { joinCodingImport, type CodingImportPreview } from './coding-import';

export interface ImportPreview {
  kind: 'pdf' | 'docx';
  questions: DraftQuestion[];
  /// Counts the review UI uses to summarise the import at a glance.
  summary: {
    found: number;
    withAnswerKey: number;
    needingAttention: number;
    skippedLines: number;
  };
}

@Injectable()
export class ImportService {
  private readonly logger = new Logger(ImportService.name);

  /// Reads a document and returns drafts for review.
  ///
  /// Deliberately creates nothing. The organizer confirms each question, and the
  /// existing POST /challenges/mcq does the writing — so an imported question is
  /// validated exactly like a hand-authored one, and a bad parse can never reach
  /// the library on its own.
  async preview(buffer: Buffer): Promise<ImportPreview> {
    const { text, kind } = await extractText(buffer);
    const { questions, skippedLineCount } = parseQuestions(text);

    this.logger.log(
      `Parsed ${questions.length} question(s) from a ${kind} (${skippedLineCount} lines unattributed)`,
    );

    return {
      kind,
      questions,
      summary: {
        found: questions.length,
        withAnswerKey: questions.filter((q) => q.correctIndex !== null).length,
        needingAttention: questions.filter((q) => q.warnings.length > 0).length,
        skippedLines: skippedLineCount,
      },
    };
  }

  /// Reads a coding-question batch: the PDF of prose, and the JSON sidecar that
  /// carries the code.
  ///
  /// Writes nothing, like `preview` above. The organizer reviews and confirms,
  /// and the existing POST /challenges/coding does the creating, so an imported
  /// question is validated exactly as a hand-authored one is.
  ///
  /// Two files rather than one because PDF extraction destroys code. Prose
  /// survives curly quotes and reflowed lines; indentation does not.
  async previewCoding(
    pdf: Buffer,
    sidecarFile: Buffer,
  ): Promise<CodingImportPreview | { error: string }> {
    const sidecar = parseSidecar(sidecarFile);
    if (!sidecar.ok) {
      // Returned rather than thrown: a malformed sidecar is an ordinary thing
      // for an author to send, and the organizer needs a sentence to forward.
      this.logger.warn(`Rejected a coding sidecar: ${sidecar.reason}`);
      return { error: sidecar.reason };
    }

    const { text, kind } = await extractText(pdf);
    const { questions: drafts, skippedLines } = parseCodingQuestions(text);

    const preview = joinCodingImport(drafts, sidecar.sidecar.questions, skippedLines);

    this.logger.log(
      `Parsed ${preview.summary.found} coding question(s) from a ${kind}, ` +
        `${preview.summary.needingAttention} needing attention`,
    );

    return preview;
  }
}
