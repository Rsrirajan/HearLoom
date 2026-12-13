import fs from "fs/promises";
import os from "os";
import path from "path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { probeAudioDurationSec } from "@/lib/audio/assembler";
import {
  buildGroundedBriefingContext,
  generateResearchBriefingScript,
  validateSourceAttribution,
} from "@/lib/briefing/briefingEngine";
import { DEFAULT_BRIEFING_SETTINGS } from "@/lib/briefing/types";
import { buildCanonicalDocument } from "@/lib/canonical/builder";
import { defaultIngestionRegistry } from "@/lib/extraction/registry";
import {
  createOrLoadProject,
  deleteProjectWorkspace,
  mutateProject,
  startAudioGenerationJob,
} from "@/lib/jobs/projectStore";
import { resetUsageLimitsForTesting } from "@/lib/limits/rateLimiter";
import type { LLMProvider } from "@/lib/llm/provider";
import type { TTSClient } from "@/lib/tts-client/ttsClient";
import { POST as uploadDocumentsRoute } from "@/app/api/projects/[projectId]/documents/route";
import { PUT as saveBriefingRoute } from "@/app/api/projects/[projectId]/briefing/route";
import { GET as getPilotRoute, POST as postPilotRoute } from "@/app/api/pilot/route";

function createTestSineWavBuffer(durationSec = 0.35, sampleRate = 24000): Buffer {
  const numSamples = Math.floor(sampleRate * durationSec);
  const dataSize = numSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // PCM
  buffer.writeUInt16LE(1, 20); // linear PCM
  buffer.writeUInt16LE(1, 22); // mono
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);

  for (let i = 0; i < numSamples; i += 1) {
    const sample = Math.round(Math.sin((2 * Math.PI * 220 * i) / sampleRate) * 6000);
    buffer.writeInt16LE(sample, 44 + i * 2);
  }
  return buffer;
}

function createFakeBriefingTtsClient(): TTSClient {
  const wav = createTestSineWavBuffer(0.35);
  return {
    async checkHealth() {
      return { online: true, serviceUrl: "mock://tts", availableVoices: 2 };
    },
    async listVoices() {
      return { online: true, voices: [] };
    },
    async synthesize(params) {
      return {
        audioBuffer: wav,
        durationSec: 0.35,
        sampleRate: 24000,
        chunkCount: 1,
        voiceId: params.voice,
      };
    },
  };
}

describe("Hearloom Research Briefing Mode, Attribution Validation, Failure Paths & Pilot Signup", () => {
  const originalEnv = { ...process.env };
  let testTempDir: string;

  beforeAll(async () => {
    testTempDir = await fs.mkdtemp(path.join(os.tmpdir(), "hearloom-briefing-test-"));
    process.env.TEMP_STORAGE_DIR = testTempDir;
    resetUsageLimitsForTesting();
  });

  afterAll(async () => {
    process.env = { ...originalEnv };
    await fs.rm(testTempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it("1. Validates source attribution and catches fabricated filenames and out-of-range pages", () => {
    const docA = buildCanonicalDocument({
      id: "doc-a",
      filename: "Q3-Energy-Brief.pdf",
      format: "pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 2048,
      orderInProject: 0,
      rawPages: [
        {
          pageNumber: 1,
          status: "complete",
          extractionMethod: "native_text",
          blocks: [{ type: "paragraph", text: "Battery costs dropped 89 percent to $115/kWh." }],
        },
        {
          pageNumber: 2,
          status: "complete",
          extractionMethod: "native_text",
          blocks: [{ type: "paragraph", text: "Permitting queues now average 46 months." }],
        },
      ],
    });

    const result = validateSourceAttribution(
      [
        {
          id: "sec-1",
          sectionType: "key_findings",
          orderIndex: 0,
          title: "Key Findings",
          keyPoints: ["Battery costs dropped 89%"],
          spokenText: "Costs fell 89 percent on page 1.",
          sourceReferences: [
            "Q3-Energy-Brief.pdf | p. 1",
            "Q3-Energy-Brief.pdf | p. 99",
            "NonExistent-Study.pdf | p. 4",
          ],
          missingEvidenceNotes: [],
        },
      ],
      [docA]
    );

    expect(result.verifiedCitations.some((c) => c.documentName === "Q3-Energy-Brief.pdf" && c.verifiedInSource)).toBe(true);
    expect(
      result.verifiedCitations.some(
        (c) =>
          c.citationText.includes("NonExistent-Study.pdf") &&
          c.documentName === null &&
          !c.verifiedInSource
      )
    ).toBe(true);
    expect(result.verifiedCitations.some((c) => c.pageNumbers.includes(99) && !c.verifiedInSource)).toBe(true);

    // Unverified refs must not survive into sanitized section citations
    expect(result.sanitizedSections[0].sourceReferences).toEqual(["Q3-Energy-Brief.pdf | p. 1"]);
    expect(result.unverifiedNotes.some((n) => n.includes("NonExistent-Study.pdf"))).toBe(true);
    expect(result.unverifiedNotes.some((n) => n.includes("out-of-range page"))).toBe(true);
  });

  it("2. Surfaces missing evidence and failed PDF pages explicitly in briefing output", async () => {
    const partialDoc = buildCanonicalDocument({
      id: "doc-partial",
      filename: "Grid-Audit-Scan.pdf",
      format: "scanned_pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 4096,
      orderInProject: 0,
      rawPages: [
        {
          pageNumber: 1,
          status: "complete",
          extractionMethod: "ocr",
          blocks: [
            {
              type: "paragraph",
              text: "Regional substation uptime was 99.4% across Q1 2026 audits.",
            },
          ],
        },
        {
          pageNumber: 2,
          status: "failed",
          extractionMethod: "ocr",
          errorMessage: "Unreadable scan",
          blocks: [],
        },
      ],
    });

    const ctx = buildGroundedBriefingContext([partialDoc], 20_000);
    expect(ctx.extractionGapNotes.length).toBeGreaterThan(0);
    expect(ctx.extractionGapNotes[0]).toContain("Grid-Audit-Scan.pdf");
    expect(ctx.extractionGapNotes[0]).toContain("2");

    const mockLlm: LLMProvider = {
      providerId: "mock_llm",
      isConfigured: () => true,
      getStatusSummary: () => ({
        configured: true,
        baseUrlConfigured: true,
        apiKeyConfigured: true,
        model: "mock-model",
        missingVars: [],
      }),
      async completeChat() {
        return JSON.stringify({
          title: "Substation Audit Briefing",
          subtitle: "Q1 Grid Reliability Review",
          sections: [
            {
              sectionType: "executive_summary",
              title: "Executive Summary",
              keyPoints: ["Q1 uptime measured at 99.4%."],
              spokenText: "Across the readable Q1 audit page, substation uptime stood at 99.4 percent.",
              sourceReferences: ["Grid-Audit-Scan.pdf | p. 1"],
              missingEvidenceNotes: [],
            },
            {
              sectionType: "uncertainties",
              title: "Uncertainties & Missing Evidence",
              keyPoints: ["Municipal inspection cost data is absent from the uploaded pages."],
              spokenText:
                "Evidence is incomplete: page 2 of Grid-Audit-Scan.pdf failed OCR extraction, and municipal fee data is missing.",
              sourceReferences: ["Grid-Audit-Scan.pdf | p. 1"],
              missingEvidenceNotes: ["Municipal fee schedule missing in source packet."],
            },
          ],
        });
      },
    };

    const briefing = await generateResearchBriefingScript({
      documents: [partialDoc],
      settings: DEFAULT_BRIEFING_SETTINGS,
      llmProvider: mockLlm,
    });

    expect(briefing.sections).toHaveLength(6);
    expect(briefing.settings.voiceId).toBe("edge:en-US-AndrewMultilingualNeural");
    expect(briefing.unverifiedOrMissingNotes.some((n) => n.includes("Incomplete extraction"))).toBe(true);
    const uncertaintiesSec = briefing.sections.find((s) => s.sectionType === "uncertainties");
    expect(uncertaintiesSec).toBeDefined();
    expect(uncertaintiesSec!.missingEvidenceNotes.length).toBeGreaterThan(0);
  });

  it("3. Handles document-processing failures cleanly (corrupt PDF, empty upload, empty briefing source)", async () => {
    const project = await createOrLoadProject();

    // Corrupt PDF upload via API route
    const formData = new FormData();
    formData.append(
      "files",
      new Blob([Buffer.from("%PDF-1.4-corrupt-binary-garbage")], { type: "application/pdf" }),
      "broken-report.pdf"
    );
    const req = new NextRequest(`http://localhost:3000/api/projects/${project.id}/documents`, {
      method: "POST",
      body: formData as unknown as BodyInit,
    });
    const res = await uploadDocumentsRoute(req, { params: { projectId: project.id } });
    expect(res.status).toBe(422);
    const body = await res.json();
    expect(body.error).toBeTruthy();

    // Empty briefing source throws explicit error rather than fabricating content
    const emptyDoc = buildCanonicalDocument({
      id: "doc-empty",
      filename: "Empty.pdf",
      format: "pdf",
      mimeType: "application/pdf",
      fileSizeBytes: 512,
      orderInProject: 0,
      rawPages: [
        {
          pageNumber: 1,
          status: "failed",
          extractionMethod: "native_text",
          errorMessage: "Blank page",
          blocks: [],
        },
      ],
    });

    const dummyLlm: LLMProvider = {
      providerId: "mock_llm",
      isConfigured: () => true,
      getStatusSummary: () => ({
        configured: true,
        baseUrlConfigured: true,
        apiKeyConfigured: true,
        model: "mock",
        missingVars: [],
      }),
      async completeChat() {
        return "{}";
      },
    };

    await expect(
      generateResearchBriefingScript({
        documents: [emptyDoc],
        settings: DEFAULT_BRIEFING_SETTINGS,
        llmProvider: dummyLlm,
      })
    ).rejects.toThrow(/No readable text/i);

    await deleteProjectWorkspace(project.id);
  });

  it("4. Generates multi-doc briefing script, allows script editing, and assembles single-narrator MP3", async () => {
    const doc1 = defaultIngestionRegistry.ingestPastedText({
      title: "Advisory-Report-A.txt",
      text: "Industrial heat pump adoption reached 18.5% in 2025, saving $42,000 per facility annually.",
      orderInProject: 0,
    });
    const doc2 = defaultIngestionRegistry.ingestPastedText({
      title: "Counter-Memo-B.txt",
      text: "However, winter peak tariff surcharges offset 11% of projected savings across Midwest plants.",
      orderInProject: 1,
    });

    const mockLlm: LLMProvider = {
      providerId: "mock_llm",
      isConfigured: () => true,
      getStatusSummary: () => ({
        configured: true,
        baseUrlConfigured: true,
        apiKeyConfigured: true,
        model: "mock-model",
        missingVars: [],
      }),
      async completeChat() {
        return JSON.stringify({
          title: "Industrial Heat Pump Economics Brief",
          subtitle: "2-Source Advisory Synthesis",
          sections: [
            {
              sectionType: "executive_summary",
              title: "Executive Summary",
              keyPoints: ["18.5% adoption, $42,000 annual savings offset by 11% tariff drag."],
              spokenText:
                "Industrial heat pump adoption reached 18.5 percent in 2025 with 42,000 dollars in annual facility savings.",
              sourceReferences: ["Advisory-Report-A.txt | p. 1"],
              missingEvidenceNotes: [],
            },
            {
              sectionType: "counterarguments",
              title: "Counterarguments & Conflicting Evidence",
              keyPoints: ["Winter peak tariffs erode 11% of savings in the Midwest."],
              spokenText:
                "Counter-Memo-B shows winter peak surcharges claw back 11 percent of savings in Midwest facilities.",
              sourceReferences: ["Counter-Memo-B.txt | p. 1"],
              missingEvidenceNotes: [],
            },
          ],
        });
      },
    };

    const project = await createOrLoadProject();
    const script = await generateResearchBriefingScript({
      documents: [doc1, doc2],
      settings: DEFAULT_BRIEFING_SETTINGS,
      llmProvider: mockLlm,
    });

    await mutateProject(project.id, (p) => {
      p.documents.push(doc1, doc2);
      p.briefingScript = script;
    });

    // Edit script via PUT /api/projects/[projectId]/briefing before synthesis
    const edited = {
      ...script,
      title: "Edited Heat Pump Advisory Brief",
      sections: script.sections.map((sec) =>
        sec.sectionType === "executive_summary"
          ? {
              ...sec,
              spokenText: `${sec.spokenText} Verified directly by lead consultant before audio rendering.`,
            }
          : sec
      ),
    };

    const saveReq = new NextRequest(`http://localhost:3000/api/projects/${project.id}/briefing`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ briefingScript: edited }),
    });
    const saveRes = await saveBriefingRoute(saveReq, { params: { projectId: project.id } });
    expect(saveRes.status).toBe(200);

    const job = await startAudioGenerationJob({
      projectId: project.id,
      mode: "briefing",
      useExistingScript: true,
      awaitCompletion: true,
      ttsClient: createFakeBriefingTtsClient(),
    });

    expect(job.status).toBe("completed");
    expect(job.mode).toBe("briefing");
    expect(job.episode).toBeDefined();
    expect(job.episode!.title).toBe("Edited Heat Pump Advisory Brief");
    expect(job.episode!.speakers).toHaveLength(1);
    expect(job.episode!.speakers[0].voiceId).toBe("edge:en-US-AndrewMultilingualNeural");
    expect(job.episode!.chapters).toHaveLength(6);
    expect(
      job.episode!.transcriptSegments.some((seg) =>
        seg.sourceReferences?.includes("Advisory-Report-A.txt | p. 1")
      )
    ).toBe(true);

    const mp3Path = path.join(testTempDir, "projects", project.id, job.episode!.mp3Filename);
    const probed = await probeAudioDurationSec(mp3Path);
    expect(probed).toBeGreaterThan(1);

    await deleteProjectWorkspace(project.id);
  });

  it("5. Validates and persists $49 consultant pilot signups via /api/pilot", async () => {
    const badReq = new NextRequest("http://localhost:3000/api/pilot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "A",
        email: "not-an-email",
        roleOrFirm: "Advisory",
        researchFocus: "Grid",
        acknowledgedThirdPartyProcessing: false,
      }),
    });
    const badRes = await postPilotRoute(badReq);
    expect(badRes.status).toBe(400);

    const goodReq = new NextRequest("http://localhost:3000/api/pilot", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: "Jordan Patel",
        email: "jordan@pateladvisory.com",
        roleOrFirm: "Patel Strategy Advisory",
        researchFocus: "Weekly utility interconnection filings and grid equipment lead-time PDFs",
        sampleTopicPreference: "US Transmission Queues",
        acknowledgedThirdPartyProcessing: true,
      }),
    });
    const goodRes = await postPilotRoute(goodReq);
    expect(goodRes.status).toBe(201);
    const goodJson = await goodRes.json();
    expect(goodJson.offer.priceUsd).toBe(49);
    expect(goodJson.signup.name).toBe("Jordan Patel");

    const listRes = await getPilotRoute();
    expect(listRes.status).toBe(200);
    const listJson = await listRes.json();
    expect(listJson.signupCount).toBeGreaterThanOrEqual(1);
  });

  it("keeps the hosted pilot form closed until durable lead delivery is configured", async () => {
    const priorVercel = process.env.VERCEL;
    const priorWebhook = process.env.PILOT_SIGNUP_WEBHOOK_URL;
    const priorPayment = process.env.PILOT_STRIPE_PAYMENT_URL;
    try {
      process.env.VERCEL = "1";
      delete process.env.PILOT_SIGNUP_WEBHOOK_URL;
      process.env.PILOT_STRIPE_PAYMENT_URL = "https://example.com/test-checkout";
      const status = await (await getPilotRoute()).json();
      expect(status.signupAvailable).toBe(false);
      expect(status.paymentUrl).toBeNull();
      const req = new NextRequest("http://localhost:3000/api/pilot", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      expect((await postPilotRoute(req)).status).toBe(503);
    } finally {
      if (priorVercel === undefined) delete process.env.VERCEL;
      else process.env.VERCEL = priorVercel;
      if (priorWebhook === undefined) delete process.env.PILOT_SIGNUP_WEBHOOK_URL;
      else process.env.PILOT_SIGNUP_WEBHOOK_URL = priorWebhook;
      if (priorPayment === undefined) delete process.env.PILOT_STRIPE_PAYMENT_URL;
      else process.env.PILOT_STRIPE_PAYMENT_URL = priorPayment;
    }
  });
});
