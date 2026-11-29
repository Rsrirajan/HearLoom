import mammoth from "mammoth";
import { buildCanonicalDocument, textToRawBlocks } from "../../canonical/builder";
import { CanonicalDocument } from "../../canonical/types";
import { htmlToRawBlocks } from "../domHelper";
import { DocumentAdapter, DocumentExtractionError, DocumentInput } from "../types";

export class DocxDocumentAdapter implements DocumentAdapter {
  readonly id = "docx";
  readonly supportedExtensions = [".docx"];
  readonly supportedMimeTypes = [
    "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  ];

  canHandle(filename: string, mimeType: string): boolean {
    const lower = filename.toLowerCase();
    return lower.endsWith(".docx") || this.supportedMimeTypes.includes(mimeType);
  }

  async extract(input: DocumentInput): Promise<CanonicalDocument> {
    // DOCX is a ZIP container starting with PK\x03\x04
    if (input.buffer.length < 4 || input.buffer[0] !== 0x50 || input.buffer[1] !== 0x4b) {
      throw new DocumentExtractionError(
        `Malformed DOCX file "${input.filename}": invalid Office Open XML ZIP signature.`,
        "MALFORMED_DOCX",
        422
      );
    }

    try {
      const htmlResult = await mammoth.convertToHtml({ buffer: input.buffer });
      let blocks = htmlToRawBlocks(htmlResult.value, false);

      if (blocks.length === 0) {
        const rawResult = await mammoth.extractRawText({ buffer: input.buffer });
        blocks = textToRawBlocks(rawResult.value, false);
      }

      const warnings = (htmlResult.messages ?? [])
        .filter((m) => m.type === "warning")
        .slice(0, 5)
        .map((m) => m.message);

      return buildCanonicalDocument({
        filename: input.filename,
        mimeType:
          input.mimeType ||
          "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
        format: "docx",
        fileSizeBytes: input.buffer.length,
        orderInProject: input.orderInProject,
        rawPages: [
          {
            pageNumber: 1,
            status: "complete",
            extractionMethod: "native_text",
            blocks,
          },
        ],
        warnings,
      });
    } catch (err) {
      throw new DocumentExtractionError(
        `Failed to parse DOCX "${input.filename}": ${err instanceof Error ? err.message : String(err)}`,
        "MALFORMED_DOCX",
        422
      );
    }
  }
}
