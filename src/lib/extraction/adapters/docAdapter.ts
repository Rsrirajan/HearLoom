import { buildCanonicalDocument, textToRawBlocks } from "../../canonical/builder";
import { CanonicalDocument } from "../../canonical/types";
import { DocumentAdapter, DocumentExtractionError, DocumentInput } from "../types";
import { extractViaTikaServer } from "./tikaAdapter";
import { getAppConfig } from "../../config";

export class DocLegacyDocumentAdapter implements DocumentAdapter {
  readonly id = "doc";
  readonly supportedExtensions = [".doc"];
  readonly supportedMimeTypes = ["application/msword"];

  canHandle(filename: string, mimeType: string): boolean {
    const lower = filename.toLowerCase();
    return lower.endsWith(".doc") || mimeType === "application/msword";
  }

  async extract(input: DocumentInput): Promise<CanonicalDocument> {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      const WordExtractor = require("word-extractor");
      const extractor = new WordExtractor();
      const extracted = await extractor.extract(input.buffer);
      const parts = [
        extracted.getHeaders({ includeFooters: false }),
        extracted.getBody(),
        extracted.getFootnotes(),
        extracted.getEndnotes(),
      ]
        .map((s: string) => (s ?? "").trim())
        .filter(Boolean);

      const fullText = parts.join("\n\n");
      const blocks = textToRawBlocks(fullText, false);

      return buildCanonicalDocument({
        filename: input.filename,
        mimeType: input.mimeType || "application/msword",
        format: "doc",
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
      });
    } catch (primaryErr) {
      const cfg = getAppConfig();
      if (cfg.tikaServerUrl) {
        return extractViaTikaServer(input, "doc");
      }
      throw new DocumentExtractionError(
        `Unable to extract legacy .doc file "${input.filename}": ${primaryErr instanceof Error ? primaryErr.message : String(primaryErr)}`,
        "MALFORMED_DOC",
        422
      );
    }
  }
}
