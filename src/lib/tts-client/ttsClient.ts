import { getAppConfig } from "../config";

export class TTSConfigurationError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, code = "TTS_UNAVAILABLE", statusCode = 503) {
    super(message);
    this.name = "TTSConfigurationError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

export interface TTSVoiceCatalogItem {
  id: string;
  name: string;
  language: string;
  lang_code: string;
  accent: string;
  gender: string;
  grade: string;
  description: string;
  provider: string;
}

export interface TTSHealthResponse {
  online: boolean;
  serviceUrl: string;
  model?: string;
  license?: string;
  device?: string;
  availableVoices?: number;
  error?: string;
}

export interface TTSSynthesizeParams {
  text: string;
  voice: string;
  speed?: number;
  langCode?: string;
  pauseMs?: number;
  style?: "expressive" | "natural" | "calm";
  outputFormat?: "wav" | "mp3";
}

export interface TTSSynthesizeOutput {
  audioBuffer: Buffer;
  durationSec: number;
  sampleRate: number;
  chunkCount: number;
  voiceId: string;
}

export interface TTSClient {
  checkHealth(): Promise<TTSHealthResponse>;
  listVoices(): Promise<{ online: boolean; voices: TTSVoiceCatalogItem[]; error?: string }>;
  synthesize(params: TTSSynthesizeParams): Promise<TTSSynthesizeOutput>;
}

// Verified metadata catalog for UI inspection when TTS service is offline (marked online: false)
export const FALLBACK_VOICE_METADATA: TTSVoiceCatalogItem[] = [
  { id: "edge:en-US-AvaMultilingualNeural", name: "Ava — Human Conversational", language: "English", lang_code: "a", accent: "American (Ultra-Natural)", gender: "female", grade: "A+", description: "Warm, expressive human-like conversational host", provider: "edge_neural" },
  { id: "edge:en-US-AndrewMultilingualNeural", name: "Andrew — Human Conversational", language: "English", lang_code: "a", accent: "American (Ultra-Natural)", gender: "male", grade: "A+", description: "Natural, engaging human-sounding podcast host and reader", provider: "edge_neural" },
  { id: "edge:en-US-EmmaMultilingualNeural", name: "Emma — Expressive Studio", language: "English", lang_code: "a", accent: "American (Ultra-Natural)", gender: "female", grade: "A+", description: "Lively storyteller with dynamic human intonation", provider: "edge_neural" },
  { id: "edge:en-US-BrianMultilingualNeural", name: "Brian — Casual Co-Host", language: "English", lang_code: "a", accent: "American (Ultra-Natural)", gender: "male", grade: "A+", description: "Relaxed, grounded human co-host tone", provider: "edge_neural" },
  { id: "af_heart", name: "Heart", language: "English", lang_code: "a", accent: "American", gender: "female", grade: "A", description: "Warm, natural flagship narrator and host voice", provider: "kokoro" },
  { id: "af_bella", name: "Bella", language: "English", lang_code: "a", accent: "American", gender: "female", grade: "A-", description: "Expressive, articulate studio host voice", provider: "kokoro" },
  { id: "af_nicole", name: "Nicole", language: "English", lang_code: "a", accent: "American", gender: "female", grade: "B-", description: "Calm, intimate late-night reading tone", provider: "kokoro" },
  { id: "af_sarah", name: "Sarah", language: "English", lang_code: "a", accent: "American", gender: "female", grade: "C+", description: "Clear, brisk non-fiction and briefing voice", provider: "kokoro" },
  { id: "af_nova", name: "Nova", language: "English", lang_code: "a", accent: "American", gender: "female", grade: "C", description: "Bright, conversational podcast co-host", provider: "kokoro" },
  { id: "am_fenrir", name: "Fenrir", language: "English", lang_code: "a", accent: "American", gender: "male", grade: "C+", description: "Deep, resonant analytical podcast host", provider: "kokoro" },
  { id: "am_michael", name: "Michael", language: "English", lang_code: "a", accent: "American", gender: "male", grade: "C+", description: "Grounded, authoritative documentary and host voice", provider: "kokoro" },
  { id: "am_puck", name: "Puck", language: "English", lang_code: "a", accent: "American", gender: "male", grade: "C+", description: "Energetic, inquisitive podcast co-host", provider: "kokoro" },
  { id: "am_adam", name: "Adam", language: "English", lang_code: "a", accent: "American", gender: "male", grade: "F+", description: "Classic deep audiobook narrator", provider: "kokoro" },
  { id: "bf_emma", name: "Emma", language: "English", lang_code: "b", accent: "British", gender: "female", grade: "B-", description: "Polished British broadcast and academic host", provider: "kokoro" },
  { id: "bf_isabella", name: "Isabella", language: "English", lang_code: "b", accent: "British", gender: "female", grade: "C", description: "Refined British literary narrator", provider: "kokoro" },
  { id: "bm_george", name: "George", language: "English", lang_code: "b", accent: "British", gender: "male", grade: "C", description: "Distinguished British presenter and narrator", provider: "kokoro" },
  { id: "bm_fable", name: "Fable", language: "English", lang_code: "b", accent: "British", gender: "male", grade: "C", description: "Expressive British storytelling host", provider: "kokoro" },
  { id: "ef_dora", name: "Dora", language: "Spanish", lang_code: "e", accent: "Spanish", gender: "female", grade: "C", description: "Clear Spanish female narrator", provider: "kokoro" },
  { id: "em_alex", name: "Alex", language: "Spanish", lang_code: "e", accent: "Spanish", gender: "male", grade: "C", description: "Natural Spanish male host", provider: "kokoro" },
  { id: "ff_siwis", name: "Siwis", language: "French", lang_code: "f", accent: "French", gender: "female", grade: "B-", description: "Studio French female narrator", provider: "kokoro" },
];

export class KokoroFastAPIClient implements TTSClient {
  private getValidatedBaseUrl(): string {
    const rawEnv = process.env.TTS_SERVICE_URL;
    if (rawEnv !== undefined && rawEnv.trim() === "") {
      throw new TTSConfigurationError(
        "TTS_SERVICE_URL is empty. Configure TTS_SERVICE_URL (e.g. http://127.0.0.1:8001) and start the Python FastAPI Kokoro speech service.",
        "MISSING_TTS_CONFIGURATION",
        503
      );
    }
    const cfg = getAppConfig();
    if (!cfg.ttsServiceUrl || !/^https?:\/\//i.test(cfg.ttsServiceUrl)) {
      throw new TTSConfigurationError(
        `Invalid TTS_SERVICE_URL "${cfg.ttsServiceUrl}". Expected an HTTP(S) URL pointing to the FastAPI Kokoro service.`,
        "MISSING_TTS_CONFIGURATION",
        503
      );
    }
    return cfg.ttsServiceUrl;
  }

  async checkHealth(): Promise<TTSHealthResponse> {
    let baseUrl: string;
    try {
      baseUrl = this.getValidatedBaseUrl();
    } catch (err) {
      return {
        online: false,
        serviceUrl: "",
        error: err instanceof Error ? err.message : String(err),
      };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(`${baseUrl}/health`, {
        signal: controller.signal,
        cache: "no-store",
      });
      clearTimeout(timer);

      if (!res.ok) {
        return {
          online: false,
          serviceUrl: baseUrl,
          error: `TTS health check returned HTTP ${res.status}`,
        };
      }

      const data = await res.json();
      return {
        online: true,
        serviceUrl: baseUrl,
        model: data?.engine?.model ?? "hexgrad/Kokoro-82M",
        license: data?.engine?.license ?? "Apache-2.0",
        device: data?.engine?.device ?? "cpu",
        availableVoices: data?.engine?.available_voices ?? 0,
      };
    } catch (err) {
      return {
        online: false,
        serviceUrl: baseUrl,
        error: `Speech service at ${baseUrl} is unreachable (${err instanceof Error ? err.message : String(err)}). Start it via 'npm run tts:dev' or Docker Compose.`,
      };
    }
  }

  async listVoices(): Promise<{
    online: boolean;
    voices: TTSVoiceCatalogItem[];
    error?: string;
  }> {
    let baseUrl: string;
    try {
      baseUrl = this.getValidatedBaseUrl();
    } catch (err) {
      return {
        online: false,
        voices: FALLBACK_VOICE_METADATA,
        error: err instanceof Error ? err.message : String(err),
      };
    }

    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 15000);
      const res = await fetch(`${baseUrl}/voices`, {
        signal: controller.signal,
        cache: "no-store",
      });
      clearTimeout(timer);

      if (!res.ok) {
        return {
          online: false,
          voices: FALLBACK_VOICE_METADATA,
          error: `GET /voices returned HTTP ${res.status}`,
        };
      }

      const payload = await res.json();
      return {
        online: true,
        voices: Array.isArray(payload?.voices) ? payload.voices : FALLBACK_VOICE_METADATA,
      };
    } catch (err) {
      return {
        online: false,
        voices: FALLBACK_VOICE_METADATA,
        error: `Speech service at ${baseUrl} is offline (${err instanceof Error ? err.message : String(err)}).`,
      };
    }
  }

  async synthesize(params: TTSSynthesizeParams): Promise<TTSSynthesizeOutput> {
    const baseUrl = this.getValidatedBaseUrl();
    const cfg = getAppConfig();

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), cfg.ttsRequestTimeoutMs);

    let res: Response;
    try {
      res = await fetch(`${baseUrl}/synthesize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: params.text,
          voice: params.voice,
          speed: params.speed ?? 1.0,
          lang_code: params.langCode ?? null,
          pause_ms: params.pauseMs ?? 180,
          style: params.style ?? "expressive",
          output_format: params.outputFormat ?? "wav",
        }),
        signal: controller.signal,
      });
    } catch (err) {
      clearTimeout(timer);
      throw new TTSConfigurationError(
        `Unable to reach Kokoro speech synthesis service at ${baseUrl}: ${err instanceof Error ? err.message : String(err)}. Ensure the FastAPI TTS server is running.`,
        "TTS_SERVICE_UNREACHABLE",
        503
      );
    } finally {
      clearTimeout(timer);
    }

    if (!res.ok) {
      const errBody = (await res.text().catch(() => "")).slice(0, 400);
      throw new TTSConfigurationError(
        `Kokoro TTS synthesis failed (HTTP ${res.status}): ${errBody || res.statusText}`,
        res.status === 400 ? "TTS_BAD_REQUEST" : "TTS_SYNTHESIS_ERROR",
        res.status === 400 ? 400 : 502
      );
    }

    const arrayBuffer = await res.arrayBuffer();
    const audioBuffer = Buffer.from(arrayBuffer);
    if (audioBuffer.length < 44) {
      throw new TTSConfigurationError(
        "TTS service returned an empty or truncated audio buffer.",
        "TTS_EMPTY_AUDIO",
        502
      );
    }

    const headerDuration = Number.parseFloat(res.headers.get("X-Audio-Duration-Sec") ?? "0");
    const sampleRate = Number.parseInt(res.headers.get("X-Sample-Rate") ?? "24000", 10);
    const chunkCount = Number.parseInt(res.headers.get("X-Chunk-Count") ?? "1", 10);
    const voiceId = res.headers.get("X-Voice-Id") ?? params.voice;

    return {
      audioBuffer,
      durationSec: Number.isFinite(headerDuration) && headerDuration > 0 ? headerDuration : 0,
      sampleRate: Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 24000,
      chunkCount: Number.isFinite(chunkCount) && chunkCount > 0 ? chunkCount : 1,
      voiceId,
    };
  }
}

export const defaultTTSClient: TTSClient = new KokoroFastAPIClient();
