import {
  BadRequestException,
  Controller,
  Post,
  UploadedFile,
  UploadedFiles,
  UseInterceptors,
} from '@nestjs/common';
import { FileFieldsInterceptor, FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { Role } from '@prisma/client';
import { Roles } from '../../common/decorators';
import { ImportService } from './import.service';
import { MAX_DOCUMENT_BYTES } from './document-text';
import { MAX_SIDECAR_BYTES } from './coding-sidecar';

@Controller('challenges/import')
@Roles(Role.ORGANIZER)
export class ImportController {
  constructor(private readonly imports: ImportService) {}

  /// Returns drafts for review. Writes nothing — creation happens through the
  /// existing POST /challenges/mcq once the organizer confirms.
  @Post('document')
  // Parsing a large document costs real CPU, so this is rate limited well below
  // the default even though it is organizer-only.
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(
    FileInterceptor('file', {
      // Held in memory rather than written to disk: nothing here needs to
      // outlive the request, and not writing untrusted uploads to the filesystem
      // removes a whole category of problem.
      limits: { fileSize: MAX_DOCUMENT_BYTES, files: 1 },
    }),
  )
  async upload(@UploadedFile() file?: Express.Multer.File) {
    if (!file?.buffer) {
      throw new BadRequestException('No file was uploaded.');
    }

    return this.imports.preview(file.buffer);
  }

  /// Coding and debugging questions: prose in a PDF, code in a JSON sidecar.
  ///
  /// Two files because PDF extraction mangles code. Both are held in memory and
  /// never written to disk, like the MCQ path above.
  ///
  /// Returns `{ error }` rather than a 4xx when the sidecar is malformed: the
  /// organizer has to forward that sentence to the author, and an exception
  /// message is the wrong shape for that.
  @Post('coding-document')
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  @UseInterceptors(
    FileFieldsInterceptor(
      [
        { name: 'pdf', maxCount: 1 },
        { name: 'sidecar', maxCount: 1 },
      ],
      { limits: { fileSize: Math.max(MAX_DOCUMENT_BYTES, MAX_SIDECAR_BYTES), files: 2 } },
    ),
  )
  async uploadCoding(
    @UploadedFiles() files?: { pdf?: Express.Multer.File[]; sidecar?: Express.Multer.File[] },
  ) {
    const pdf = files?.pdf?.[0];
    const sidecar = files?.sidecar?.[0];

    if (!pdf?.buffer || !sidecar?.buffer) {
      throw new BadRequestException(
        'Both files are needed: the PDF of questions, and the JSON sidecar with the code.',
      );
    }

    return this.imports.previewCoding(pdf.buffer, sidecar.buffer);
  }
}
