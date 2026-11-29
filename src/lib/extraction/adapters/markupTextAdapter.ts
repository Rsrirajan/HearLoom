import { buildCanonicalDocument, RawBlockInput, textToRawBlocks } from "../../canonical/builder";
import { CanonicalDocument, SupportedDocumentFormat } from "../../canonical/types";
import { htmlToRawBlocks } from "../domHelper";
import { DocumentAdapter, DocumentExtractionError, DocumentInput } from "../types";

/**
 * Deterministic RTF parser that strips font/color/style header groups while
 * preserving paragraphs (\par, \line), hex escapes, and Unicode characters.
 */
export function parseRtfToText(rtf: string): string {
  // Remove ignorable destination groups like {\*\...}, {\fonttbl...}, {\colortbl...}, {\stylesheet...}, {\info...}
  let text = rtf;
  const skipDestinations = /^(?:\\\*\s*\\[a-z]+|\\fonttbl|\\colortbl|\\stylesheet|\\info|\\pict|\\header|\\footer)\b/i;

  let out = "";
  let depth = 0;
  let ignoredDepth: number | null = null;
  let i = 0;

  while (i < text.length) {
    const ch = text[i];
    if (ch === "{") {
      depth += 1;
      if (ignoredDepth === null && skipDestinations.test(text.slice(i + 1, i + 40))) {
        ignoredDepth = depth;
      }
      i += 1;
      continue;
    }
    if (ch === "}") {
      if (ignoredDepth !== null && depth === ignoredDepth) {
        ignoredDepth = null;
      }
      depth = Math.max(0, depth - 1);
      i += 1;
      continue;
    }

    if (ignoredDepth !== null) {
      i += 1;
      continue;
    }

    if (ch === "\\") {
      const next = text[i + 1];
      if (next === "\\" || next === "{" || next === "}") {
        out += next;
        i += 2;
        continue;
      }
      if (next === "~") {
        out += " ";
        i += 2;
        continue;
      }
      if (next === "'") {
        const hex = text.slice(i + 2, i + 4);
        if (/^[0-9a-fA-F]{2}$/.test(hex)) {
          out += String.fromCharCode(Number.parseInt(hex, 16));
          i += 4;
          continue;
        }
      }
      const ctrlMatch = /^\\([a-zA-Z]+)(-?\d+)?[ ]?/.exec(text.slice(i));
      if (ctrlMatch) {
        const word = ctrlMatch[1].toLowerCase();
        const num = ctrlMatch[2];
        if (word === "par" || word === "pard" && out.endsWith("\n") === false && false) {
          // handled below
        }
        if (word === "par" || word === "sect" || word === "page") {
          out += "\n\n";
        } else if (word === "line" || word === "row") {
          out += "\n";
        } else if (word === "tab" || word === "cell") {
          out += " ";
        } else if (word === "u" && num !== undefined) {
          let code = Number.parseInt(num, 10);
          if (code < 0) code += 65536;
          out += String.fromCodePoint(code);
          // Skip RTF Unicode fallback char (commonly '?')
          if (text[i + ctrlMatch[0].length] === "?") {
            i += ctrlMatch[0].length + 1;
            continue;
          }
        }
        i += ctrlMatch[0].length;
        continue;
      }
      i += 1;
      continue;
    }

    if (ch !== "\r" && ch !== "\n") {
      out += ch;
    }
    i += 1;
  }

  return out.replace(/[ \t]+/g, " ").replace(/\n{3,}/g, "\n\n").trim();
}

export class MarkupAndTextAdapter implements DocumentAdapter {
  readonly id = "markup_text";
  readonly supportedExtensions = [".txt", ".md", ".markdown", ".html", ".htm", ".rtf"];
  readonly supportedMimeTypes = [
    "text/plain",
    "text/markdown",
    "text/x-markdown",
    "text/html",
    "application/xhtml+xml",
    "application/rtf",
    "text/rtf",
  ];

  canHandle(filename: string, mimeType: string): boolean {
    const lower = filename.toLowerCase();
    return (
      this.supportedExtensions.some((ext) => lower.endsWith(ext)) ||
      this.supportedMimeTypes.includes(mimeType)
    );
  }

  async extract(input: DocumentInput): Promise<CanonicalDocument> {
    // Reject obvious binary files masquerading as plain text (containing NUL bytes)
    const sample = input.buffer.subarray(0, Math.min(input.buffer.length, 4096));
    let nulCount = 0;
    for (let i = 0; i < sample.length; i += 1) {
      if (sample[i] === 0) nulCount += 1;
    }
    if (nulCount > 4) {
      throw new DocumentExtractionError(
        `Malformed text document "${input.filename}": unexpected binary data detected.`,
        "MALFORMED_TEXT",
        422
      );
    }

    const decoded = input.buffer.toString("utf-8");
    const lower = input.filename.toLowerCase();

    let format: SupportedDocumentFormat = "txt";
    let blocks: RawBlockInput[] = [];

    if (lower.endsWith(".html") || lower.endsWith(".htm") || input.mimeType === "text/html") {
      format = "html";
      blocks = htmlToRawBlocks(decoded, false);
    } else if (
      lower.endsWith(".rtf") ||
      input.mimeType === "application/rtf" ||
      input.mimeType === "text/rtf" ||
      decoded.trimStart().startsWith("{\\rtf")
    ) {
      format = "rtf";
      if (!decoded.trimStart().startsWith("{\\rtf")) {
        throw new DocumentExtractionError(
          `Malformed RTF file "${input.filename}": missing {\\rtf header.`,
          "MALFORMED_RTF",
          422
        );
      }
      const plain = parseRtfToText(decoded);
      blocks = textToRawBlocks(plain, false);
    } else if (
      lower.endsWith(".md") ||
      lower.endsWith(".markdown") ||
      input.mimeType.includes("markdown")
    ) {
      format = "md";
      blocks = textToRawBlocks(decoded, true);
    } else {
      format = "txt";
      blocks = textToRawBlocks(decoded, false);
    }

    return buildCanonicalDocument({
      filename: input.filename,
      mimeType: input.mimeType || "text/plain",
      format,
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
  }
}
