import { BadRequestException } from '@nestjs/common';

/// Extracts plain text from an uploaded question paper.
///
/// Kept separate from parsing so the two concerns stay independent: this module
/// knows about file formats and nothing about questions, and question-parser.ts
/// knows about questions and nothing about files.

export type DocumentKind = 'pdf' | 'docx';

// Magic bytes, checked instead of trusting the declared content type or the
// filename — both are supplied by the client and neither is evidence.
const SIGNATURES: Record<DocumentKind, number[]> = {
  pdf: [0x25, 0x50, 0x44, 0x46], // %PDF
  docx: [0x50, 0x4b, 0x03, 0x04], // PK.. — docx is a zip container
};

export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;

/// What a .docx may expand to once unzipped, and how many entries it may hold.
///
/// MAX_DOCUMENT_BYTES bounds the COMPRESSED upload. A zip can expand by orders
/// of magnitude: a 1.6 MB document whose `document.xml` inflates to ~400 MB
/// exhausted the heap and aborted the API process, taking every participant's
/// requests down with it. Nothing in the upload path knew the expanded size,
/// because nothing read the archive before handing it to mammoth.
export const MAX_UNCOMPRESSED_BYTES = 20 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 512;

/// Total uncompressed size a zip's central directory declares.
///
/// Reads the declared sizes rather than inflating anything, so a hostile file
/// costs a scan instead of a heap. Returns null when the structure cannot be
/// read, which the caller treats as "refuse" — a .docx that has no readable
/// central directory is not a .docx we should be feeding to a parser.
///
/// The declared size is a claim and a hostile archive can under-report it. This
/// is a cheap first gate, not a guarantee; the guarantee is parsing somewhere
/// that can die on its own.
export function declaredZipSize(buffer: Buffer): { bytes: number; entries: number } | null {
  const EOCD_SIGNATURE = 0x06054b50;
  const CENTRAL_HEADER = 0x02014b50;
  const EOCD_MIN_LENGTH = 22;
  const MAX_COMMENT = 0xffff;

  // The end-of-central-directory record sits at the back, after a comment of up
  // to 64 KB, so it is found by scanning backwards rather than seeking.
  let eocd = -1;
  const floor = Math.max(0, buffer.length - EOCD_MIN_LENGTH - MAX_COMMENT);
  for (let i = buffer.length - EOCD_MIN_LENGTH; i >= floor; i -= 1) {
    if (buffer.readUInt32LE(i) === EOCD_SIGNATURE) {
      eocd = i;
      break;
    }
  }

  if (eocd < 0) return null;

  const entries = buffer.readUInt16LE(eocd + 10);
  if (entries > MAX_ZIP_ENTRIES) return { bytes: Number.POSITIVE_INFINITY, entries };

  let offset = buffer.readUInt32LE(eocd + 16);
  let bytes = 0;

  for (let i = 0; i < entries; i += 1) {
    if (offset + 46 > buffer.length) return null;
    if (buffer.readUInt32LE(offset) !== CENTRAL_HEADER) return null;

    // Zip64 stores 0xFFFFFFFF here and the real size in an extra field. That
    // sentinel is far above the cap, so such a file is refused — the right
    // outcome, reached without parsing zip64 extras.
    bytes += buffer.readUInt32LE(offset + 24);

    const nameLength = buffer.readUInt16LE(offset + 28);
    const extraLength = buffer.readUInt16LE(offset + 30);
    const commentLength = buffer.readUInt16LE(offset + 32);
    offset += 46 + nameLength + extraLength + commentLength;
  }

  return { bytes, entries };
}

export function detectKind(buffer: Buffer): DocumentKind {
  for (const [kind, signature] of Object.entries(SIGNATURES) as [DocumentKind, number[]][]) {
    if (signature.every((byte, i) => buffer[i] === byte)) return kind;
  }

  throw new BadRequestException(
    'That file is not a PDF or a .docx. Legacy .doc files are not supported — re-save as .docx or PDF.',
  );
}

export async function extractText(buffer: Buffer): Promise<{ text: string; kind: DocumentKind }> {
  if (buffer.length === 0) {
    throw new BadRequestException('That file is empty.');
  }

  if (buffer.length > MAX_DOCUMENT_BYTES) {
    throw new BadRequestException('That file is larger than 10 MB.');
  }

  const kind = detectKind(buffer);

  try {
    const text = kind === 'pdf' ? await fromPdf(buffer) : await fromDocx(buffer);

    // A PDF of scanned pages parses successfully and yields nothing, which is
    // indistinguishable from a broken file unless we say so explicitly.
    if (text.trim().length === 0) {
      throw new BadRequestException(
        kind === 'pdf'
          ? 'No text found. If this is a scan, the page is an image and contains no text to read.'
          : 'No text found in that document.',
      );
    }

    return { text, kind };
  } catch (error) {
    if (error instanceof BadRequestException) throw error;

    // A corrupt or password-protected file throws from deep inside the library;
    // the organizer needs an explanation, not a stack trace.
    throw new BadRequestException(
      'That file could not be read. It may be corrupt or password-protected.',
    );
  }
}

async function fromPdf(buffer: Buffer): Promise<string> {
  // pdf-parse v2 is a class, not the single default function v1 exported. The
  // parser holds a worker open, so destroy() must run even when getText throws.
  const { PDFParse } = await import('pdf-parse');

  const parser = new PDFParse({ data: new Uint8Array(buffer) });
  try {
    const result = await parser.getText();
    return result.text;
  } finally {
    await parser.destroy();
  }
}

async function fromDocx(buffer: Buffer): Promise<string> {
  // Judged before anything is inflated. mammoth reads the whole archive into
  // memory, so by the time it has the buffer it is already too late to refuse.
  const declared = declaredZipSize(buffer);

  if (!declared) {
    throw new BadRequestException('That file could not be read as a .docx.');
  }

  if (declared.bytes > MAX_UNCOMPRESSED_BYTES || declared.entries > MAX_ZIP_ENTRIES) {
    throw new BadRequestException(
      'That document expands to more than this importer accepts. ' +
        'Split it into smaller files and import them one at a time.',
    );
  }

  const mammoth = await import('mammoth');

  // extractRawText, never convertToHtml: this text is untrusted and is only ever
  // parsed and rendered as text. Taking HTML from an uploaded file would hand an
  // organizer's browser markup written by whoever produced the document.
  const result = await mammoth.extractRawText({ buffer });
  return result.value;
}
