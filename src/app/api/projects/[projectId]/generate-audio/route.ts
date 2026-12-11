import { NextRequest, NextResponse } from "next/server";
import { getProject, startAudioGenerationJob } from "@/lib/jobs/projectStore";
import { UsageLimitError } from "@/lib/limits/rateLimiter";
import { defaultLLMProvider } from "@/lib/llm/provider";
import { defaultTTSClient, TTSConfigurationError } from "@/lib/tts-client/ttsClient";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const project = await getProject(params.projectId);
    if (!project) {
      return NextResponse.json({ error: "Project session not found." }, { status: 404 });
    }

    const health = await defaultTTSClient.checkHealth();
    if (!health.online) {
      return NextResponse.json(
        {
          error:
            health.error ||
            "Speech synthesis service is offline. Start the FastAPI TTS server via 'npm run tts:dev'.",
          code: "MISSING_TTS_CONFIGURATION",
        },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const mode =
      body?.mode === "verbatim"
        ? "verbatim"
        : body?.mode === "briefing"
          ? "briefing"
          : "podcast";
    const useExistingScript = Boolean(body?.useExistingScript);

    const needsLlmForPodcast = mode === "podcast" && (!useExistingScript || !project.podcastScript);
    const needsLlmForBriefing =
      mode === "briefing" && (!useExistingScript || !project.briefingScript);

    if (needsLlmForPodcast || needsLlmForBriefing) {
      const llmStatus = defaultLLMProvider.getStatusSummary();
      if (!llmStatus.configured) {
        return NextResponse.json(
          {
            error: `LLM provider is not configured for ${
              mode === "briefing" ? "Research Briefing Mode" : "Podcast Mode"
            }. Missing: ${llmStatus.missingVars.join(", ")}.`,
            code: "MISSING_LLM_CREDENTIALS",
          },
          { status: 503 }
        );
      }
    }

    const job = await startAudioGenerationJob({
      projectId: project.id,
      mode,
      voiceId: typeof body?.voiceId === "string" ? body.voiceId : "edge:en-US-AndrewMultilingualNeural",
      speed: typeof body?.speed === "number" ? body.speed : 1.0,
      customTitle: typeof body?.customTitle === "string" ? body.customTitle : undefined,
      podcastSettings: body?.podcastSettings,
      briefingSettings: body?.briefingSettings,
      useExistingScript,
      awaitCompletion: Boolean(body?.awaitCompletion),
    });

    return NextResponse.json({ job });
  } catch (err) {
    if (err instanceof UsageLimitError || err instanceof TTSConfigurationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to start audio generation." },
      { status: 400 }
    );
  }
}
