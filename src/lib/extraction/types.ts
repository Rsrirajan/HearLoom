import { CanonicalDocument, SupportedDocumentFormat } from "../canonical/types";

export class DocumentExtractionError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, code = "EXTRACTION_FAILED", statusCode = 422) {
    super(message);
    this.name = "DocumentExtractionError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface DocumentInput {
  filename: string;
  mimeType: string;
  buffer: Buffer;
  orderInProject?: number;
}

export interface DocumentAdapter {
  readonly id: string;
  readonly supportedExtensions: string[];
  readonly supportedMimeTypes: string[];
  canHandle(filename: string, mimeType: string, buffer: Buffer): boolean;
  extract(input: DocumentInput): Promise<CanonicalDocument>;
}

export interface FormatCapability {
  format: SupportedDocumentFormat;
  label: string;
  extensions: string[];
  engine: string;
  supportsOcr: boolean;
}
