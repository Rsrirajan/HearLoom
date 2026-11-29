import { NextRequest, NextResponse } from "next/server";
import { defaultTTSClient, TTSConfigurationError } from "@/lib/tts-client/ttsClient";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const voice = typeof body?.voice === "string" ? body.voice : "af_heart";
    const sampleText =
      typeof body?.text === "string" && body.text.trim()
        ? body.text.trim().slice(0, 220)
        : "Hello from Hearloom. Ready to turn your reading backlog into clear, natural audio.";

    const out = await defaultTTSClient.synthesize({
      text: sampleText,
      voice,
      speed: 1.0,
      style: "expressive",
      outputFormat: "mp3",
    });

    return new NextResponse(new Uint8Array(out.audioBuffer), {
      status: 200,
      headers: {
        "Content-Type": "audio/mpeg",
        "Cache-Control": "no-store",
      },
    });
  } catch (err) {
    if (err instanceof TTSConfigurationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Voice preview failed." },
      { status: 500 }
    );
  }
}
