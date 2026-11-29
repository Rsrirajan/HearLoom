import crypto from "crypto";
import {
  CanonicalBlock,
  CanonicalBlockType,
  CanonicalDocument,
  CanonicalPage,
  CanonicalSection,
  ExtractionStats,
  PageExtractionStatus,
  SupportedDocumentFormat,
} from "./types";

export interface RawBlockInput {
  type: CanonicalBlockType;
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
}

export interface RawPageInput {
  pageNumber: number;
  status: PageExtractionStatus;
  extractionMethod: CanonicalPage["extractionMethod"];
  errorMessage?: string;
  blocks: RawBlockInput[];
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Splits plain text into structural blocks (headings, list items, paragraphs)
 * while preserving exact wording, punctuation, and ordering.
 */
export function textToRawBlocks(rawText: string, detectMarkdownHeadings = false): RawBlockInput[] {
  const normalized = rawText.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  const lines = normalized.split("\n");
  const blocks: RawBlockInput[] = [];
  let paragraphLines: string[] = [];

  const flushParagraph = () => {
    if (paragraphLines.length === 0) return;
    const joined = paragraphLines.join("\n").trim();
    if (joined) {
      // Heuristic heading check for standalone short ALL-CAPS or numbered section lines when not markdown
      if (
        paragraphLines.length === 1 &&
        joined.length <= 90 &&
        !/[.!?]$/.test(joined) &&
        (/^(?:CHAPTER|SECTION|PART|APPENDIX)\s+[A-Z0-9IVX]+/i.test(joined) ||
          (/^[A-Z0-9\s:—-]{4,70}$/.test(joined) && /[A-Z]{3,}/.test(joined)))
      ) {
        blocks.push({ type: "heading", headingLevel: 2, text: joined });
      } else {
        blocks.push({ type: "paragraph", text: joined });
      }
    }
    paragraphLines = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();
    if (!trimmed) {
      flushParagraph();
      continue;
    }

    if (detectMarkdownHeadings) {
      const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
      if (headingMatch) {
        flushParagraph();
        const level = Math.min(6, Math.max(1, headingMatch[1].length)) as 1 | 2 | 3 | 4 | 5 | 6;
        blocks.push({
          type: "heading",
          headingLevel: level,
          text: headingMatch[2].trim(),
        });
        continue;
      }
    }

    if (/^(?:[-*•]|\d+[.)])\s+/.test(trimmed)) {
      flushParagraph();
      blocks.push({
        type: "list_item",
        text: trimmed,
      });
      continue;
    }

    paragraphLines.push(rawLine.trimEnd());
  }

  flushParagraph();
  return blocks;
}

export function buildCanonicalDocument(params: {
  id?: string;
  filename: string;
  mimeType: string;
  format: SupportedDocumentFormat;
  fileSizeBytes: number;
  orderInProject?: number;
  rawPages: RawPageInput[];
  warnings?: string[];
  userEdited?: boolean;
}): CanonicalDocument {
  const docId = params.id ?? crypto.randomUUID();
  const warnings = [...(params.warnings ?? [])];

  const sortedRawPages = [...params.rawPages].sort((a, b) => a.pageNumber - b.pageNumber);

  const allBlocks: CanonicalBlock[] = [];
  const sections: CanonicalSection[] = [];
  const pages: CanonicalPage[] = [];

  let currentSection: CanonicalSection | null = null;
  let globalBlockIndex = 0;

  const ensureSection = (title: string, pageNumber: number): CanonicalSection => {
    const sec: CanonicalSection = {
      id: `${docId}-sec-${sections.length + 1}`,
      title,
      orderIndex: sections.length,
      startPage: pageNumber,
      endPage: pageNumber,
      blockIds: [],
      charCount: 0,
    };
    sections.push(sec);
    currentSection = sec;
    return sec;
  };

  for (const rawPage of sortedRawPages) {
    const pageBlocks: CanonicalBlock[] = [];
    for (const rb of rawPage.blocks) {
      const cleanedText = rb.text.replace(/\u0000/g, "").trim();
      if (!cleanedText) continue;

      if (rb.type === "heading" && (!rb.headingLevel || rb.headingLevel <= 3)) {
        ensureSection(cleanedText, rawPage.pageNumber);
      } else if (!currentSection) {
        const baseName = params.filename.replace(/\.[^.]+$/, "") || "Document";
        ensureSection(
          sortedRawPages.length > 1 ? `${baseName} — Opening` : baseName,
          rawPage.pageNumber
        );
      }

      const activeSec = currentSection!;
      activeSec.endPage = Math.max(activeSec.endPage, rawPage.pageNumber);

      const block: CanonicalBlock = {
        id: `${docId}-blk-${globalBlockIndex + 1}`,
        orderIndex: globalBlockIndex,
        pageNumber: rawPage.pageNumber,
        sectionId: activeSec.id,
        type: rb.type,
        headingLevel: rb.headingLevel,
        text: cleanedText,
      };
      globalBlockIndex += 1;

      activeSec.blockIds.push(block.id);
      activeSec.charCount += cleanedText.length;

      pageBlocks.push(block);
      allBlocks.push(block);
    }

    const pageCharCount = pageBlocks.reduce((acc, b) => acc + b.text.length, 0);
    pages.push({
      pageNumber: rawPage.pageNumber,
      status: rawPage.status,
      extractionMethod: rawPage.extractionMethod,
      charCount: pageCharCount,
      errorMessage: rawPage.errorMessage,
      blocks: pageBlocks,
    });
  }

  const totalPages = pages.length;
  const failedPageNumbers = pages
    .filter((p) => p.status === "failed" || p.status === "partial")
    .map((p) => p.pageNumber);
  const failedPages = pages.filter((p) => p.status === "failed").length;
  const ocrPages = pages.filter((p) => p.status === "ocr" || p.extractionMethod === "ocr" || p.extractionMethod === "hybrid").length;
  const processedPages = pages.filter((p) => p.status !== "failed").length;
  const totalCharCount = allBlocks.reduce((acc, b) => acc + b.text.length, 0);
  const wordCount = allBlocks.reduce((acc, b) => acc + countWords(b.text), 0);

  if (failedPageNumbers.length > 0) {
    warnings.push(
      `Incomplete extraction detected on page(s): ${failedPageNumbers.join(", ")}. Please review before generating audio.`
    );
  }
  if (totalCharCount === 0 && failedPages === 0) {
    warnings.push("No readable text was extracted from this document.");
  }

  const stats: ExtractionStats = {
    totalPages,
    processedPages,
    ocrPages,
    failedPages,
    failedPageNumbers,
    totalCharCount,
    wordCount,
    isComplete: failedPages === 0 && failedPageNumbers.length === 0 && totalCharCount > 0,
    warnings,
  };

  return {
    id: docId,
    filename: params.filename,
    mimeType: params.mimeType,
    format: params.format,
    fileSizeBytes: params.fileSizeBytes,
    orderInProject: params.orderInProject ?? 0,
    extractedAt: new Date().toISOString(),
    userEdited: params.userEdited ?? false,
    pages,
    sections,
    blocks: allBlocks,
    stats,
  };
}

/**
 * Renders a CanonicalDocument's pages as editable text per page or full document,
 * and allows updating a specific page or the entire document while keeping the
 * canonical structure synchronized and authoritative.
 */
export function getDocumentPlainText(doc: CanonicalDocument): string {
  return doc.pages
    .map((page) => page.blocks.map((b) => b.text).join("\n\n"))
    .filter((t) => t.length > 0)
    .join("\n\n");
}

export function updateDocumentPageText(
  doc: CanonicalDocument,
  pageNumber: number,
  updatedText: string
): CanonicalDocument {
  const rawPages: RawPageInput[] = doc.pages.map((p) => {
    if (p.pageNumber !== pageNumber) {
      return {
        pageNumber: p.pageNumber,
        status: p.status,
        extractionMethod: p.extractionMethod,
        errorMessage: p.errorMessage,
        blocks: p.blocks.map((b) => ({
          type: b.type,
          headingLevel: b.headingLevel,
          text: b.text,
        })),
      };
    }
    return {
      pageNumber: p.pageNumber,
      status: "complete",
      extractionMethod: p.extractionMethod === "failed" ? "native_text" : p.extractionMethod,
      errorMessage: undefined,
      blocks: textToRawBlocks(updatedText, doc.format === "md"),
    };
  });

  return buildCanonicalDocument({
    id: doc.id,
    filename: doc.filename,
    mimeType: doc.mimeType,
    format: doc.format,
    fileSizeBytes: doc.fileSizeBytes,
    orderInProject: doc.orderInProject,
    rawPages,
    userEdited: true,
  });
}

export function updateFullDocumentText(
  doc: CanonicalDocument,
  updatedText: string
): CanonicalDocument {
  const rawPages: RawPageInput[] = [
    {
      pageNumber: 1,
      status: "complete",
      extractionMethod: "native_text",
      blocks: textToRawBlocks(updatedText, doc.format === "md"),
    },
  ];

  return buildCanonicalDocument({
    id: doc.id,
    filename: doc.filename,
    mimeType: doc.mimeType,
    format: doc.format,
    fileSizeBytes: doc.fileSizeBytes,
    orderInProject: doc.orderInProject,
    rawPages,
    userEdited: true,
  });
}
