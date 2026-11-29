import { getAppConfig } from "../../config";
import {
  buildCanonicalDocument,
  RawBlockInput,
  RawPageInput,
  textToRawBlocks,
} from "../../canonical/builder";
import { CanonicalDocument } from "../../canonical/types";
import { renderPdfPageToPng, SafeNodeCanvasFactory } from "../../ocr/pdfRasterizer";
import { runOcrOnImageBuffer } from "../../ocr/tesseractEngine";
import { DocumentAdapter, DocumentExtractionError, DocumentInput } from "../types";

interface PositionedTextItem {
  str: string;
  x: number;
  y: number;
  height: number;
  hasEOL: boolean;
}

function median(values: number[]): number {
  if (values.length === 0) return 12;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[mid - 1] + sorted[mid]) / 2 : sorted[mid];
}

function reconstructBlocksFromPdfItems(items: PositionedTextItem[]): RawBlockInput[] {
  const nonEmpty = items.filter((i) => i.str && i.str.trim().length > 0);
  if (nonEmpty.length === 0) return [];

  const bodyFontSize = median(nonEmpty.map((i) => i.height || 12));

  // Group items into visual lines by Y coordinate (within tolerance)
  const sorted = [...items].sort((a, b) => {
    const dy = b.y - a.y;
    if (Math.abs(dy) > 3.5) return dy;
    return a.x - b.x;
  });

  interface VisualLine {
    y: number;
    maxHeight: number;
    text: string;
  }

  const lines: VisualLine[] = [];
  let curLineTokens: PositionedTextItem[] = [];
  let curY: number | null = null;

  const flushLine = () => {
    if (curLineTokens.length === 0) return;
    curLineTokens.sort((a, b) => a.x - b.x);
    let lineStr = "";
    let prevEnd = -Infinity;
    let maxH = 0;
    for (const tok of curLineTokens) {
      maxH = Math.max(maxH, tok.height || bodyFontSize);
      if (lineStr && tok.x - prevEnd > 2 && !lineStr.endsWith(" ") && !tok.str.startsWith(" ")) {
        lineStr += " ";
      }
      lineStr += tok.str;
      prevEnd = tok.x + tok.str.length * (tok.height * 0.45);
    }
    const trimmed = lineStr.replace(/\s+/g, " ").trim();
    if (trimmed) {
      lines.push({ y: curY ?? 0, maxHeight: maxH, text: trimmed });
    }
    curLineTokens = [];
    curY = null;
  };

  for (const item of sorted) {
    if (!item.str) continue;
    if (curY === null || Math.abs(curY - item.y) <= 3.5) {
      curLineTokens.push(item);
      if (curY === null && item.str.trim()) {
        curY = item.y;
      }
      if (item.hasEOL) {
        flushLine();
      }
    } else {
      flushLine();
      curLineTokens.push(item);
      curY = item.y;
      if (item.hasEOL) {
        flushLine();
      }
    }
  }
  flushLine();

  if (lines.length === 0) return [];

  const blocks: RawBlockInput[] = [];
  let paraLines: string[] = [];
  let prevLineY: number | null = null;

  const flushPara = () => {
    if (paraLines.length === 0) return;
    const joined = paraLines
      .join(" ")
      .replace(/(\w)-\s+(\w)/g, "$1$2")
      .replace(/\s+/g, " ")
      .trim();
    if (joined) {
      blocks.push({ type: "paragraph", text: joined });
    }
    paraLines = [];
  };

  for (const line of lines) {
    const isHeadingByFont =
      line.maxHeight >= bodyFontSize * 1.24 &&
      line.text.length <= 120 &&
      !/[.!?]$/.test(line.text);

    const isBullet = /^(?:[-*•▪◦]|\d+[.)])\s+/.test(line.text);
    const verticalGap = prevLineY !== null ? Math.abs(prevLineY - line.y) : 0;

    if (isHeadingByFont) {
      flushPara();
      const level = line.maxHeight >= bodyFontSize * 1.55 ? 1 : 2;
      blocks.push({ type: "heading", headingLevel: level, text: line.text });
      prevLineY = line.y;
      continue;
    }

    if (isBullet) {
      flushPara();
      blocks.push({ type: "list_item", text: line.text });
      prevLineY = line.y;
      continue;
    }

    if (prevLineY !== null && verticalGap > bodyFontSize * 1.85) {
      flushPara();
    }

    paraLines.push(line.text);
    prevLineY = line.y;
  }

  flushPara();
  return blocks;
}

export class PdfDocumentAdapter implements DocumentAdapter {
  readonly id = "pdf";
  readonly supportedExtensions = [".pdf"];
  readonly supportedMimeTypes = ["application/pdf"];

  canHandle(filename: string, mimeType: string, buffer: Buffer): boolean {
    const lower = filename.toLowerCase();
    const hasPdfMagic = buffer.length >= 5 && buffer.subarray(0, 5).toString("ascii") === "%PDF-";
    return hasPdfMagic || lower.endsWith(".pdf") || mimeType === "application/pdf";
  }

  async extract(input: DocumentInput): Promise<CanonicalDocument> {
    if (input.buffer.length < 8 || input.buffer.subarray(0, 5).toString("ascii") !== "%PDF-") {
      throw new DocumentExtractionError(
        `Malformed PDF file "${input.filename}": missing valid %PDF- header.`,
        "MALFORMED_PDF",
        422
      );
    }

    const cfg = getAppConfig();
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const pdfjsLib = require("pdfjs-dist/legacy/build/pdf.js");

    const canvasFactory = new SafeNodeCanvasFactory();
    let pdfDoc;
    try {
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(input.buffer),
        canvasFactory,
        disableWorker: true,
        isEvalSupported: false,
        useSystemFonts: true,
        verbosity: 0,
      });
      pdfDoc = await loadingTask.promise;
    } catch (err) {
      throw new DocumentExtractionError(
        `Unable to parse PDF "${input.filename}": ${err instanceof Error ? err.message : "corrupted PDF structure"}.`,
        "MALFORMED_PDF",
        422
      );
    }

    const numPages: number = pdfDoc.numPages;
    if (numPages > cfg.limits.maxDocumentPages) {
      throw new DocumentExtractionError(
        `Document "${input.filename}" has ${numPages} pages, exceeding the configured limit of ${cfg.limits.maxDocumentPages} pages.`,
        "LIMIT_EXCEEDED_PAGES",
        413
      );
    }

    const rawPages: RawPageInput[] = [];
    const warnings: string[] = [];
    let ocrPageCount = 0;

    for (let pageNum = 1; pageNum <= numPages; pageNum += 1) {
      try {
        const page = await pdfDoc.getPage(pageNum);
        const textContent = await page.getTextContent();

        const positionedItems: PositionedTextItem[] = (textContent.items ?? []).map(
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          (item: any) => ({
            str: String(item.str ?? ""),
            x: Number(item.transform?.[4] ?? 0),
            y: Number(item.transform?.[5] ?? 0),
            height: Math.abs(Number(item.height || item.transform?.[3] || 12)),
            hasEOL: Boolean(item.hasEOL),
          })
        );

        const nativeBlocks = reconstructBlocksFromPdfItems(positionedItems);
        const nativeChars = nativeBlocks.reduce((acc, b) => acc + b.text.replace(/\s+/g, "").length, 0);

        if (nativeChars >= 25) {
          rawPages.push({
            pageNumber: pageNum,
            status: "complete",
            extractionMethod: "native_text",
            blocks: nativeBlocks,
          });
          continue;
        }

        // Sparse or zero native text -> render page and run OCR (scanned PDF handling)
        try {
          const pngBuffer = await renderPdfPageToPng(page, 2.0, canvasFactory);
          const ocr = await runOcrOnImageBuffer(pngBuffer, "png");
          const ocrBlocks = textToRawBlocks(ocr.text, false);
          const ocrChars = ocrBlocks.reduce((acc, b) => acc + b.text.length, 0);

          if (ocrChars > 0) {
            ocrPageCount += 1;
            rawPages.push({
              pageNumber: pageNum,
              status: "ocr",
              extractionMethod: nativeChars > 0 ? "hybrid" : "ocr",
              blocks: ocrBlocks,
            });
          } else if (nativeBlocks.length > 0) {
            rawPages.push({
              pageNumber: pageNum,
              status: "complete",
              extractionMethod: "native_text",
              blocks: nativeBlocks,
            });
          } else {
            rawPages.push({
              pageNumber: pageNum,
              status: "partial",
              extractionMethod: "ocr",
              errorMessage: `Page ${pageNum} yielded no readable text or OCR characters.`,
              blocks: [],
            });
          }
        } catch (ocrErr) {
          if (nativeBlocks.length > 0) {
            rawPages.push({
              pageNumber: pageNum,
              status: "partial",
              extractionMethod: "native_text",
              errorMessage: `OCR fallback failed on page ${pageNum}: ${ocrErr instanceof Error ? ocrErr.message : String(ocrErr)}`,
              blocks: nativeBlocks,
            });
          } else {
            rawPages.push({
              pageNumber: pageNum,
              status: "failed",
              extractionMethod: "failed",
              errorMessage: `Failed to extract or OCR page ${pageNum}: ${ocrErr instanceof Error ? ocrErr.message : String(ocrErr)}`,
              blocks: [],
            });
          }
        }
      } catch (pageErr) {
        rawPages.push({
          pageNumber: pageNum,
          status: "failed",
          extractionMethod: "failed",
          errorMessage: `Page ${pageNum} extraction failed: ${pageErr instanceof Error ? pageErr.message : String(pageErr)}`,
          blocks: [],
        });
      }
    }

    const isPrimarilyScanned = ocrPageCount > 0 && ocrPageCount >= Math.ceil(numPages / 2);
    if (ocrPageCount > 0) {
      warnings.push(
        `OCR was applied on ${ocrPageCount} of ${numPages} page(s). You can review and edit extracted text below.`
      );
    }

    return buildCanonicalDocument({
      filename: input.filename,
      mimeType: input.mimeType || "application/pdf",
      format: isPrimarilyScanned ? "scanned_pdf" : "pdf",
      fileSizeBytes: input.buffer.length,
      orderInProject: input.orderInProject,
      rawPages,
      warnings,
    });
  }
}
