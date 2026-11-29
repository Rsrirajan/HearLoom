import path from "path";
import os from "os";

function parsePositiveInt(val: string | undefined, fallback: number): number {
  if (!val) return fallback;
  const parsed = Number.parseInt(val, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface AppConfig {
  ttsServiceUrl: string;
  ttsRequestTimeoutMs: number;
  llmBaseUrl: string;
  llmApiKey: string;
  llmModel: string;
  tikaServerUrl: string;
  ffmpegPath: string;
  ffprobePath: string;
  tesseractPath: string;
  tempStorageDir: string;
  tempFileTtlMinutes: number;
  limits: {
    maxUploadFileBytes: number;
    maxDocumentPages: number;
    maxExtractedChars: number;
    maxPodcastDurationMinutes: number;
    maxDailyGenerations: number;
    maxConcurrentJobs: number;
  };
}

/**
 * Reads runtime configuration dynamically from process.env so automated tests
 * and server-side overrides take effect immediately without rebuilding.
 */
export function getAppConfig(): AppConfig {
  return {
    ttsServiceUrl: (process.env.TTS_SERVICE_URL ?? "http://127.0.0.1:8001").replace(/\/+$/, ""),
    ttsRequestTimeoutMs: parsePositiveInt(process.env.TTS_REQUEST_TIMEOUT_MS, 180_000),
    llmBaseUrl: (process.env.LLM_BASE_URL ?? "").trim().replace(/\/+$/, ""),
    llmApiKey: (process.env.LLM_API_KEY ?? "").trim(),
    llmModel: (process.env.LLM_MODEL ?? "").trim(),
    tikaServerUrl: (process.env.TIKA_SERVER_URL ?? "").trim().replace(/\/+$/, ""),
    ffmpegPath: (process.env.FFMPEG_PATH ?? "ffmpeg").trim(),
    ffprobePath: (process.env.FFPROBE_PATH ?? "ffprobe").trim(),
    tesseractPath: (process.env.TESSERACT_PATH ?? "tesseract").trim(),
    tempStorageDir:
      (process.env.TEMP_STORAGE_DIR ?? "").trim() ||
      path.join(os.tmpdir(), "hearloom-ephemeral"),
    tempFileTtlMinutes: parsePositiveInt(process.env.TEMP_FILE_TTL_MINUTES, 60),
    limits: {
      maxUploadFileBytes: parsePositiveInt(process.env.MAX_UPLOAD_FILE_BYTES, 50 * 1024 * 1024),
      maxDocumentPages: parsePositiveInt(process.env.MAX_DOCUMENT_PAGES, 300),
      maxExtractedChars: parsePositiveInt(process.env.MAX_EXTRACTED_CHARS, 750_000),
      maxPodcastDurationMinutes: parsePositiveInt(process.env.MAX_PODCAST_DURATION_MINUTES, 35),
      maxDailyGenerations: parsePositiveInt(process.env.MAX_DAILY_GENERATIONS, 50),
      maxConcurrentJobs: parsePositiveInt(process.env.MAX_CONCURRENT_JOBS, 3),
    },
  };
}
