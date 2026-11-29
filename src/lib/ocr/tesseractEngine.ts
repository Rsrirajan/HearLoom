import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getAppConfig } from "../config";
import { logger } from "../logger";

const execFileAsync = promisify(execFile);

export interface OcrResult {
  text: string;
  engine: "tesseract_cli" | "tesseract_js";
}

/**
 * Runs deterministic OCR on a PNG or JPEG image buffer.
 * Prefers native Tesseract CLI when installed for speed and accuracy,
 * with automatic fallback to Tesseract.js.
 */
export async function runOcrOnImageBuffer(
  imageBuffer: Buffer,
  extension: "png" | "jpg" = "png",
  lang = "eng"
): Promise<OcrResult> {
  const cfg = getAppConfig();
  await fs.mkdir(cfg.tempStorageDir, { recursive: true });

  const tmpFile = path.join(
    cfg.tempStorageDir,
    `ocr-${crypto.randomUUID()}.${extension}`
  );

  try {
    await fs.writeFile(tmpFile, imageBuffer);

    try {
      const { stdout } = await execFileAsync(
        cfg.tesseractPath,
        [tmpFile, "stdout", "-l", lang, "--psm", "3"],
        { timeout: 60_000, maxBuffer: 16 * 1024 * 1024 }
      );
      return {
        text: stdout.replace(/\f/g, "\n").trim(),
        engine: "tesseract_cli",
      };
    } catch (cliErr: unknown) {
      const code = (cliErr as NodeJS.ErrnoException)?.code;
      if (code !== "ENOENT") {
        logger.warn("Tesseract CLI returned an error; attempting Tesseract.js fallback", {
          error: cliErr instanceof Error ? cliErr.message : String(cliErr),
        });
      }
    }

    // Fallback to Tesseract.js
    const Tesseract = await import("tesseract.js");
    const result = await Tesseract.recognize(imageBuffer, lang);
    return {
      text: (result.data?.text ?? "").trim(),
      engine: "tesseract_js",
    };
  } finally {
    await fs.unlink(tmpFile).catch(() => undefined);
  }
}
