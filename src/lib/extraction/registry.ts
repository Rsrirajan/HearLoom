import { getAppConfig } from "../config";
import { buildCanonicalDocument, textToRawBlocks } from "../canonical/builder";
import { CanonicalDocument } from "../canonical/types";
import { DocLegacyDocumentAdapter } from "./adapters/docAdapter";
import { DocxDocumentAdapter } from "./adapters/docxAdapter";
import { EpubDocumentAdapter } from "./adapters/epubAdapter";
import { ImageOcrDocumentAdapter } from "./adapters/imageAdapter";
import { MarkupAndTextAdapter } from "./adapters/markupTextAdapter";
import { OpenDocumentAdapter } from "./adapters/openDocAdapter";
import { PdfDocumentAdapter } from "./adapters/pdfAdapter";
import { SpreadsheetDocumentAdapter } from "./adapters/spreadsheetAdapter";
import { extractViaTikaServer } from "./adapters/tikaAdapter";
import {
  DocumentAdapter,
  DocumentExtractionError,
  DocumentInput,
  FormatCapability,
} from "./types";

export class DocumentIngestionRegistry {
  private adapters: DocumentAdapter[] = [];

  constructor() {
    // Register specialized high-fidelity parsers in priority order
    this.registerAdapter(new PdfDocumentAdapter());
    this.registerAdapter(new DocxDocumentAdapter());
    this.registerAdapter(new DocLegacyDocumentAdapter());
    this.registerAdapter(new EpubDocumentAdapter());
    this.registerAdapter(new OpenDocumentAdapter());
    this.registerAdapter(new SpreadsheetDocumentAdapter());
    this.registerAdapter(new ImageOcrDocumentAdapter());
    this.registerAdapter(new MarkupAndTextAdapter());
  }

  /**
   * Plug in future file format adapters without modifying core ingestion logic.
   */
  registerAdapter(adapter: DocumentAdapter): void {
    this.adapters.push(adapter);
  }

  listSupportedCapabilities(): FormatCapability[] {
    return [
      { format: "pdf", label: "PDF Documents", extensions: [".pdf"], engine: "PDF.js Coordinate Parser", supportsOcr: true },
      { format: "scanned_pdf", label: "Scanned PDFs", extensions: [".pdf"], engine: "PDF Rasterizer + Tesseract OCR", supportsOcr: true },
      { format: "docx", label: "Word (DOCX)", extensions: [".docx"], engine: "Mammoth Structural Parser", supportsOcr: false },
      { format: "doc", label: "Legacy Word (DOC)", extensions: [".doc"], engine: "OLE2 Word Extractor + Tika Fallback", supportsOcr: false },
      { format: "epub", label: "EPUB eBooks", extensions: [".epub"], engine: "OPF Spine XHTML Parser", supportsOcr: false },
      { format: "odt", label: "OpenDocument Text", extensions: [".odt"], engine: "ODF XML Parser", supportsOcr: false },
      { format: "pptx", label: "PowerPoint Slides", extensions: [".pptx"], engine: "OpenXML Slide Parser", supportsOcr: false },
      { format: "xlsx", label: "Excel Spreadsheets", extensions: [".xlsx"], engine: "SheetJS Structured Reader", supportsOcr: false },
      { format: "csv", label: "CSV Tables", extensions: [".csv"], engine: "SheetJS CSV Reader", supportsOcr: false },
      { format: "html", label: "HTML Pages", extensions: [".html", ".htm"], engine: "DOM Semantic Extractor", supportsOcr: false },
      { format: "rtf", label: "Rich Text Format", extensions: [".rtf"], engine: "Deterministic RTF Parser", supportsOcr: false },
      { format: "md", label: "Markdown", extensions: [".md", ".markdown"], engine: "Markdown Heading & Block Parser", supportsOcr: false },
      { format: "txt", label: "Plain Text", extensions: [".txt"], engine: "UTF-8 Paragraph Parser", supportsOcr: false },
      { format: "png", label: "PNG Images", extensions: [".png"], engine: "Tesseract OCR", supportsOcr: true },
      { format: "jpg", label: "JPEG Images", extensions: [".jpg", ".jpeg"], engine: "Tesseract OCR", supportsOcr: true },
      { format: "pasted", label: "Pasted Text", extensions: [], engine: "Direct Canonical Builder", supportsOcr: false },
    ];
  }

  async ingestBuffer(input: DocumentInput): Promise<CanonicalDocument> {
    const cfg = getAppConfig();

    if (!input.buffer || input.buffer.length === 0) {
      throw new DocumentExtractionError(
        `Uploaded file "${input.filename}" is empty (0 bytes).`,
        "EMPTY_FILE",
        400
      );
    }

    if (input.buffer.length > cfg.limits.maxUploadFileBytes) {
      throw new DocumentExtractionError(
        `File "${input.filename}" (${input.buffer.length} bytes) exceeds the configured upload size limit of ${cfg.limits.maxUploadFileBytes} bytes.`,
        "LIMIT_EXCEEDED_FILE_SIZE",
        413
      );
    }

    const matchingAdapter = this.adapters.find((a) =>
      a.canHandle(input.filename, input.mimeType, input.buffer)
    );

    let doc: CanonicalDocument;
    if (matchingAdapter) {
      doc = await matchingAdapter.extract(input);
    } else if (cfg.tikaServerUrl) {
      doc = await extractViaTikaServer(input, "tika_fallback");
    } else {
      throw new DocumentExtractionError(
        `Unsupported file format for "${input.filename}". Supported formats: PDF, DOCX, DOC, EPUB, ODT, PPTX, XLSX, CSV, HTML, RTF, Markdown, TXT, PNG, JPG, or configure TIKA_SERVER_URL for fallback formats.`,
        "UNSUPPORTED_FORMAT",
        415
      );
    }

    if (doc.stats.totalCharCount > cfg.limits.maxExtractedChars) {
      throw new DocumentExtractionError(
        `Extracted character count (${doc.stats.totalCharCount.toLocaleString()}) exceeds the configured limit of ${cfg.limits.maxExtractedChars.toLocaleString()} characters.`,
        "LIMIT_EXCEEDED_CHARS",
        413
      );
    }

    return doc;
  }

  ingestPastedText(params: {
    title?: string;
    text: string;
    orderInProject?: number;
  }): CanonicalDocument {
    const cfg = getAppConfig();
    const cleaned = params.text.replace(/\u0000/g, "").trim();
    if (!cleaned) {
      throw new DocumentExtractionError(
        "Pasted text cannot be empty.",
        "EMPTY_TEXT",
        400
      );
    }

    if (cleaned.length > cfg.limits.maxExtractedChars) {
      throw new DocumentExtractionError(
        `Pasted text (${cleaned.length.toLocaleString()} characters) exceeds the configured limit of ${cfg.limits.maxExtractedChars.toLocaleString()} characters.`,
        "LIMIT_EXCEEDED_CHARS",
        413
      );
    }

    const blocks = textToRawBlocks(cleaned, true);
    const title = (params.title ?? "").trim() || "Pasted Text";

    return buildCanonicalDocument({
      filename: title,
      mimeType: "text/plain",
      format: "pasted",
      fileSizeBytes: Buffer.byteLength(cleaned, "utf-8"),
      orderInProject: params.orderInProject ?? 0,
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

export const defaultIngestionRegistry = new DocumentIngestionRegistry();
