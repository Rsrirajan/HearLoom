import fs from "fs/promises";
import path from "path";
import os from "os";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { probeAudioDurationSec } from "@/lib/audio/assembler";
import { defaultIngestionRegistry } from "@/lib/extraction/registry";
import {
  createOrLoadProject,
  deleteProjectWorkspace,
  mutateProject,
  startAudioGenerationJob,
} from "@/lib/jobs/projectStore";
import { resetUsageLimitsForTesting } from "@/lib/limits/rateLimiter";
import { DEFAULT_PODCAST_SETTINGS, PodcastScript } from "@/lib/podcast/types";
import { defaultTTSClient } from "@/lib/tts-client/ttsClient";
import { GET as getJobAudioRoute } from "@/app/api/jobs/[jobId]/audio/route";
import { createSampleTextPdf } from "./helpers/fixtureGenerators";

describe("Hearloom End-to-End Kokoro-82M Synthesis, Multi-Voice Assembly, Chapters & MP3 Download", () => {
  const originalEnv = { ...process.env };
  let testTempDir: string;

  beforeAll(async () => {
    testTempDir = await fs.mkdtemp(path.join(os.tmpdir(), "hearloom-audio-e2e-"));
    process.env.TEMP_STORAGE_DIR = testTempDir;
    process.env.TTS_SERVICE_URL =
      process.env.TTS_SERVICE_URL || "http://127.0.0.1:8001";
    resetUsageLimitsForTesting();
  });

  afterAll(async () => {
    process.env = { ...originalEnv };
    await fs.rm(testTempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it("8 & 14. Synthesizes a real Verbatim recording from a PDF using Kokoro-82M and streams/downloads MP3", async () => {
    const health = await defaultTTSClient.checkHealth();
    expect(health.online).toBe(true);

    const voiceCatalog = await defaultTTSClient.listVoices();
    expect(voiceCatalog.online).toBe(true);
    expect(voiceCatalog.voices.some((v) => v.id === "af_heart")).toBe(true);
    expect(voiceCatalog.voices.some((v) => v.id === "am_fenrir")).toBe(true);

    const pdfBuf = await createSampleTextPdf();
    const doc = await defaultIngestionRegistry.ingestBuffer({
      filename: "verbatim-check.pdf",
      mimeType: "application/pdf",
      buffer: pdfBuf,
    });

    const project = await createOrLoadProject();
    await mutateProject(project.id, (p) => {
      p.documents.push(doc);
    });

    const job = await startAudioGenerationJob({
      projectId: project.id,
      mode: "verbatim",
      voiceId: "af_heart",
      awaitCompletion: true,
    });

    expect(job.status).toBe("completed");
    expect(job.episode).toBeDefined();
    expect(job.episode!.verbatimVerification?.llmUsed).toBe(false);
    expect(job.episode!.verbatimVerification?.omittedChars).toBe(0);
    expect(job.episode!.fileSizeBytes).toBeGreaterThan(5_000);
    expect(job.episode!.durationSec).toBeGreaterThan(2);
    expect(job.episode!.chapters.length).toBeGreaterThanOrEqual(2);

    // Test full MP3 download route (?download=1) and Range streaming (206 Partial Content)
    const downloadReq = new NextRequest(
      `http://localhost:3000/api/jobs/${job.id}/audio?download=1`
    );
    const downloadRes = await getJobAudioRoute(downloadReq, {
      params: { jobId: job.id },
    });
    expect(downloadRes.status).toBe(200);
    expect(downloadRes.headers.get("content-type")).toBe("audio/mpeg");
    expect(downloadRes.headers.get("content-disposition")).toContain("attachment;");
    const mp3Bytes = Buffer.from(await downloadRes.arrayBuffer());
    expect(mp3Bytes.length).toBe(job.episode!.fileSizeBytes);

    const rangeReq = new NextRequest(
      `http://localhost:3000/api/jobs/${job.id}/audio`,
      { headers: { range: "bytes=0-1023" } }
    );
    const rangeRes = await getJobAudioRoute(rangeReq, {
      params: { jobId: job.id },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers.get("content-range")).toContain("bytes 0-1023/");

    await deleteProjectWorkspace(project.id);
  });

  it("11, 12 & 13. Synthesizes two distinct Kokoro voices, merges Podcast MP3 via FFmpeg, and verifies chapter timestamps", async () => {
    const project = await createOrLoadProject();
    const doc = defaultIngestionRegistry.ingestPastedText({
      title: "Quantum Sensing Brief",
      text: "# Overview\n\nDiamond magnetometer sensors reached 12 picotesla sensitivity at room temperature.",
    });

    const twoVoiceScript: PodcastScript = {
      id: "test-podcast-script",
      mode: "podcast",
      title: "Room-Temperature Quantum Magnetometry",
      subtitle: "Two-host audio synthesis verification",
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      settings: DEFAULT_PODCAST_SETTINGS,
      hosts: DEFAULT_PODCAST_SETTINGS.hosts,
      compression: {
        isAdaptation: true,
        sourceDocumentCount: 1,
        sourceTotalPages: 1,
        sourceCharCount: 92,
        sourceWordCount: 13,
        scriptWordCount: 42,
        estimatedDurationMinutes: 1,
        compressionRatioPercent: 100,
        hierarchicalSummarizationUsed: false,
        sectionsProcessed: 1,
        disclosureText: "AI Podcast Adaptation",
      },
      chapters: [
        {
          id: "ch-intro",
          orderIndex: 0,
          title: "Chapter 1: The Room-Temperature Breakthrough",
          summary: "Introducing 12 picotesla diamond sensors.",
          sourceReferences: ["p. 1"],
          lines: [
            {
              id: "l-1",
              speakerId: "host_a",
              speakerName: "Maya",
              voiceId: "af_heart",
              text: "Today we are looking at diamond magnetometer sensors achieving twelve picotesla sensitivity at room temperature.",
            },
            {
              id: "l-2",
              speakerId: "host_b",
              speakerName: "Liam",
              voiceId: "am_fenrir",
              text: "Operating without cryogenic cooling makes field deployment far more practical.",
            },
          ],
        },
        {
          id: "ch-takeaway",
          orderIndex: 1,
          title: "Chapter 2: Practical Takeaways",
          summary: "Wrapping up key implications.",
          sourceReferences: ["p. 1"],
          lines: [
            {
              id: "l-3",
              speakerId: "host_a",
              speakerName: "Maya",
              voiceId: "af_heart",
              text: "That concludes our quick briefing on quantum magnetometry.",
            },
          ],
        },
      ],
    };

    await mutateProject(project.id, (p) => {
      p.documents.push(doc);
      p.podcastScript = twoVoiceScript;
    });

    const job = await startAudioGenerationJob({
      projectId: project.id,
      mode: "podcast",
      awaitCompletion: true,
    });

    expect(job.status).toBe("completed");
    const ep = job.episode!;
    expect(ep.speakers.map((s) => s.voiceId)).toEqual(["af_heart", "am_fenrir"]);
    expect(ep.chapters.length).toBe(2);
    expect(ep.chapters[0].startTimeSec).toBe(0);
    expect(ep.chapters[1].startTimeSec).toBeGreaterThan(ep.chapters[0].startTimeSec + 2);
    expect(ep.durationSec).toBeGreaterThan(ep.chapters[1].startTimeSec);

    // Confirm FFprobe validates the merged MP3 on disk
    const mp3Path = path.join(testTempDir, "projects", project.id, ep.mp3Filename);
    const probed = await probeAudioDurationSec(mp3Path);
    expect(probed).toBeGreaterThan(5);

    // Clean up and confirm deletion (#19)
    await deleteProjectWorkspace(project.id);
    await expect(fs.stat(mp3Path)).rejects.toThrow();
  });
});
