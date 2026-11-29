export type SupportedDocumentFormat =
  | "pdf"
  | "scanned_pdf"
  | "docx"
  | "doc"
  | "epub"
  | "txt"
  | "md"
  | "html"
  | "rtf"
  | "odt"
  | "pptx"
  | "csv"
  | "xlsx"
  | "jpg"
  | "png"
  | "pasted"
  | "tika_fallback";

export type PageExtractionStatus = "complete" | "ocr" | "partial" | "failed";

export type CanonicalBlockType =
  | "heading"
  | "paragraph"
  | "list_item"
  | "table_row"
  | "blockquote"
  | "code";

export interface CanonicalBlock {
  id: string;
  orderIndex: number;
  pageNumber: number;
  sectionId: string;
  type: CanonicalBlockType;
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  text: string;
}

export interface CanonicalSection {
  id: string;
  title: string;
  orderIndex: number;
  startPage: number;
  endPage: number;
  blockIds: string[];
  charCount: number;
}

export interface CanonicalPage {
  pageNumber: number;
  status: PageExtractionStatus;
  extractionMethod: "native_text" | "ocr" | "hybrid" | "tika" | "failed";
  charCount: number;
  errorMessage?: string;
  blocks: CanonicalBlock[];
}

export interface ExtractionStats {
  totalPages: number;
  processedPages: number;
  ocrPages: number;
  failedPages: number;
  failedPageNumbers: number[];
  totalCharCount: number;
  wordCount: number;
  isComplete: boolean;
  warnings: string[];
}

export interface CanonicalDocument {
  id: string;
  filename: string;
  mimeType: string;
  format: SupportedDocumentFormat;
  fileSizeBytes: number;
  orderInProject: number;
  extractedAt: string;
  userEdited: boolean;
  pages: CanonicalPage[];
  sections: CanonicalSection[];
  blocks: CanonicalBlock[];
  stats: ExtractionStats;
}
