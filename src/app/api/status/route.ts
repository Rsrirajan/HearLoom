import { NextResponse } from "next/server";
import { defaultIngestionRegistry } from "@/lib/extraction/registry";
import { getUsageSnapshot } from "@/lib/limits/rateLimiter";
import { defaultLLMProvider } from "@/lib/llm/provider";
import { defaultTTSClient } from "@/lib/tts-client/ttsClient";
import { getAppConfig } from "@/lib/config";

export const dynamic = "force-dynamic";

export async function GET() {
  const [ttsHealth, voiceCatalog] = await Promise.all([
    defaultTTSClient.checkHealth(),
    defaultTTSClient.listVoices(),
  ]);

  const llmStatus = defaultLLMProvider.getStatusSummary();
  const cfg = getAppConfig();

  return NextResponse.json({
    tts: ttsHealth,
    voices: voiceCatalog.voices,
    llm: {
      configured: llmStatus.configured,
      model: llmStatus.model,
      missingVars: llmStatus.missingVars,
    },
    tikaConfigured: Boolean(cfg.tikaServerUrl),
    privacy: {
      tempFileTtlMinutes: cfg.tempFileTtlMinutes,
      permanentStorage: false,
      registrationRequired: false,
    },
    usage: getUsageSnapshot(),
    formats: defaultIngestionRegistry.listSupportedCapabilities(),
  });
}
