import { NextRequest, NextResponse } from "next/server";
import { getProject, startAudioGenerationJob } from "@/lib/jobs/projectStore";
import { UsageLimitError } from "@/lib/limits/rateLimiter";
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

    // Verify Kokoro speech synthesis service is configured and online before queueing
    const health = await defaultTTSClient.checkHealth();
    if (!health.online) {
      return NextResponse.json(
        {
          error:
            health.error ||
            "Kokoro TTS service is offline or unconfigured. Set TTS_SERVICE_URL and start the FastAPI speech service.",
          code: "MISSING_TTS_CONFIGURATION",
        },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const mode = body?.mode === "verbatim" ? "verbatim" : "podcast";

    const job = await startAudioGenerationJob({
      projectId: project.id,
      mode,
      voiceId: typeof body?.voiceId === "string" ? body.voiceId : "af_heart",
      speed: typeof body?.speed === "number" ? body.speed : 1.0,
      customTitle: typeof body?.customTitle === "string" ? body.customTitle : undefined,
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
