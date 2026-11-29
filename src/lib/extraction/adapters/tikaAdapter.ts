import { getAppConfig } from "../../config";
import { buildCanonicalDocument, textToRawBlocks } from "../../canonical/builder";
import { CanonicalDocument, SupportedDocumentFormat } from "../../canonical/types";
import { logger } from "../../logger";
import { DocumentExtractionError, DocumentInput } from "../types";

/**
 * Broad-format extraction fallback powered by Apache Tika REST Server.
 * Uses PUT /rmeta/text as primary structured endpoint with retry/backoff on 429/503,
 * falling back to PUT /tika (text/plain) if /rmeta/text fails.
 */
export async function extractViaTikaServer(
  input: DocumentInput,
  resolvedFormat: SupportedDocumentFormat = "tika_fallback"
): Promise<CanonicalDocument> {
  const cfg = getAppConfig();
  if (!cfg.tikaServerUrl) {
    throw new DocumentExtractionError(
      `Unsupported or unrecognized file format for "${input.filename}", and Apache Tika fallback (TIKA_SERVER_URL) is not configured.`,
      "UNSUPPORTED_FORMAT",
      415
    );
  }

  let extractedText = "";
  const maxRetries = 2;

  for (let attempt = 0; attempt <= maxRetries; attempt += 1) {
    try {
      const rmetaRes = await fetch(`${cfg.tikaServerUrl}/rmeta/text`, {
        method: "PUT",
        headers: {
          "Content-Type": input.mimeType || "application/octet-stream",
          Accept: "application/json",
        },
        body: new Uint8Array(input.buffer),
      });

      if (rmetaRes.status === 429 || rmetaRes.status === 503) {
        const retryHeader = Number(rmetaRes.headers.get("Retry-After") ?? 1);
        await new Promise((r) => setTimeout(r, Math.min(3000, retryHeader * 1000)));
        continue;
      }

      if (rmetaRes.ok) {
        const payload = (await rmetaRes.json()) as Array<Record<string, unknown>>;
        extractedText = String(payload?.[0]?.["X-TIKA:content"] ?? "").trim();
        break;
      }
    } catch (err) {
      logger.warn("Apache Tika /rmeta/text attempt failed", {
        attempt,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (!extractedText) {
    // Fallback to plain /tika endpoint
    try {
      const tikaRes = await fetch(`${cfg.tikaServerUrl}/tika`, {
        method: "PUT",
        headers: {
          "Content-Type": input.mimeType || "application/octet-stream",
          Accept: "text/plain",
        },
        body: new Uint8Array(input.buffer),
      });

      if (!tikaRes.ok) {
        throw new Error(`Tika /tika returned HTTP ${tikaRes.status}`);
      }
      extractedText = (await tikaRes.text()).trim();
    } catch (fallbackErr) {
      throw new DocumentExtractionError(
        `Apache Tika fallback extraction failed for "${input.filename}": ${fallbackErr instanceof Error ? fallbackErr.message : String(fallbackErr)}`,
        "TIKA_EXTRACTION_FAILED",
        422
      );
    }
  }

  const blocks = textToRawBlocks(extractedText, false);
  return buildCanonicalDocument({
    filename: input.filename,
    mimeType: input.mimeType || "application/octet-stream",
    format: resolvedFormat,
    fileSizeBytes: input.buffer.length,
    orderInProject: input.orderInProject,
    rawPages: [
      {
        pageNumber: 1,
        status: blocks.length > 0 ? "complete" : "partial",
        extractionMethod: "tika",
        blocks,
      },
    ],
    warnings: ["Extracted using Apache Tika broad-format fallback adapter."],
  });
}
