import { buildCanonicalDocument, textToRawBlocks } from "../../canonical/builder";
import { CanonicalDocument } from "../../canonical/types";
import { runOcrOnImageBuffer } from "../../ocr/tesseractEngine";
import { DocumentAdapter, DocumentExtractionError, DocumentInput } from "../types";

function isPng(buf: Buffer): boolean {
  return (
    buf.length >= 8 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47
  );
}

function isJpeg(buf: Buffer): boolean {
  return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
}

export class ImageOcrDocumentAdapter implements DocumentAdapter {
  readonly id = "image_ocr";
  readonly supportedExtensions = [".png", ".jpg", ".jpeg"];
  readonly supportedMimeTypes = ["image/png", "image/jpeg", "image/jpg"];

  canHandle(filename: string, mimeType: string, buffer: Buffer): boolean {
    const lower = filename.toLowerCase();
    return (
      isPng(buffer) ||
      isJpeg(buffer) ||
      this.supportedExtensions.some((ext) => lower.endsWith(ext)) ||
      this.supportedMimeTypes.includes(mimeType)
    );
  }

  async extract(input: DocumentInput): Promise<CanonicalDocument> {
    const png = isPng(input.buffer);
    const jpeg = isJpeg(input.buffer);

    if (!png && !jpeg) {
      throw new DocumentExtractionError(
        `Malformed image file "${input.filename}": invalid PNG/JPEG signature.`,
        "MALFORMED_IMAGE",
        422
      );
    }

    const ext = png ? "png" : "jpg";
    const ocr = await runOcrOnImageBuffer(input.buffer, ext);
    const blocks = textToRawBlocks(ocr.text, false);

    const warnings: string[] = [];
    if (blocks.length === 0) {
      warnings.push(
        `OCR completed on "${input.filename}" (${ocr.engine}) but found no legible text.`
      );
    }

    return buildCanonicalDocument({
      filename: input.filename,
      mimeType: png ? "image/png" : "image/jpeg",
      format: png ? "png" : "jpg",
      fileSizeBytes: input.buffer.length,
      orderInProject: input.orderInProject,
      rawPages: [
        {
          pageNumber: 1,
          status: blocks.length > 0 ? "ocr" : "partial",
          extractionMethod: "ocr",
          errorMessage: blocks.length === 0 ? "No text detected in image." : undefined,
          blocks,
        },
      ],
      warnings,
    });
  }
}
