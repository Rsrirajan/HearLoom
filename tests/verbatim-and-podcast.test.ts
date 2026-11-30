import fs from "fs/promises";
import path from "path";
import os from "os";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { defaultIngestionRegistry } from "@/lib/extraction/registry";
import { buildVerbatimReadingPlan } from "@/lib/verbatim/verbatimPipeline";
import {
  defaultLLMProvider,
  LLMConfigurationError,
  LLMProvider,
} from "@/lib/llm/provider";
import {
  budgetWindowsProportionally,
  buildSourceWindows,
  generatePodcastScript,
  parseResilientScriptOutput,
  regeneratePodcastChapter,
  syncScriptVoicesAndMetadata,
} from "@/lib/podcast/scriptEngine";
import { DEFAULT_PODCAST_SETTINGS } from "@/lib/podcast/types";
import {
  defaultTTSClient,
  TTSConfigurationError,
} from "@/lib/tts-client/ttsClient";
import {
  createOrLoadProject,
  deleteProjectWorkspace,
  getProject,
  mutateProject,
} from "@/lib/jobs/projectStore";
import { getProjectDir, sweepExpiredTempFiles } from "@/lib/cleanup/tempCleanup";

describe("Hearloom Verbatim Non-LLM Guarantee, Podcast Engine, Error Handling & Cleanup", () => {
  const originalEnv = { ...process.env };
  let testTempDir: string;

  beforeEach(async () => {
    testTempDir = await fs.mkdtemp(path.join(os.tmpdir(), "hearloom-vitest-"));
    process.env.TEMP_STORAGE_DIR = testTempDir;
  });

  afterEach(async () => {
    process.env = { ...originalEnv };
    await fs.rm(testTempDir, { recursive: true, force: true }).catch(() => undefined);
  });

  it("8. Enforces zero LLM imports and zero character omission in Verbatim Mode across long uncensored text", async () => {
    // Architectural static check: verbatimPipeline.ts must NEVER import from llm/
    const verbatimSourceCode = await fs.readFile(
      path.resolve(process.cwd(), "src/lib/verbatim/verbatimPipeline.ts"),
      "utf-8"
    );
    expect(verbatimSourceCode).not.toMatch(/from\s+["']\.\.\/llm/);

    // Long multi-section document with sensitive legal/medical/forensic terminology
    const paragraphs = Array.from({ length: 45 }, (_, idx) =>
      `Paragraph ${idx + 1}: Forensic toxicology report #${1000 + idx} recorded blood concentration of 0.14 mg/L, contested statutory interpretation under Section ${idx + 4}(b), and unredacted testimony verbatim.`
    ).join("\n\n");

    const doc1 = defaultIngestionRegistry.ingestPastedText({
      title: "Part 1 Legal Filing",
      text: `# Filing Introduction\n\n${paragraphs}`,
      orderInProject: 0,
    });
    const doc2 = defaultIngestionRegistry.ingestPastedText({
      title: "Part 2 Addendum",
      text: `# Supplemental Exhibit\n\nFinal concluding sentence number 9999 without alteration.`,
      orderInProject: 1,
    });

    // Even with LLM credentials completely unset, Verbatim Mode works deterministically
    delete process.env.LLM_BASE_URL;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_MODEL;

    const plan = buildVerbatimReadingPlan({
      documents: [doc2, doc1], // supply out-of-order to verify orderInProject sorting
      voiceId: "af_heart",
      maxChunkChars: 420,
    });

    expect(plan.verification.llmUsed).toBe(false);
    expect(plan.verification.editorialFilteringApplied).toBe(false);
    expect(plan.verification.omittedChars).toBe(0);
    expect(plan.verification.plannedNonWhitespaceChars).toBe(
      plan.verification.sourceNonWhitespaceChars
    );

    // Verify orderInProject was respected: doc1 chapters appear before doc2 chapters
    expect(plan.chapters[0].sourceDocumentName).toBe("Part 1 Legal Filing");
    expect(plan.chapters[plan.chapters.length - 1].sourceDocumentName).toBe(
      "Part 2 Addendum"
    );
    expect(plan.segments[plan.segments.length - 1].text).toContain(
      "Final concluding sentence number 9999 without alteration."
    );
  });

  it("9 & 10. Generates a multi-document podcast script, supports inline editing & section regeneration, and preserves distinct speaker voices", async () => {
    const docA = defaultIngestionRegistry.ingestPastedText({
      title: "Solar Grid Study 2025",
      text: "# Grid Storage\n\nUtility-scale battery costs fell 19% in 2025 to $115/kWh.",
      orderInProject: 0,
    });
    const docB = defaultIngestionRegistry.ingestPastedText({
      title: "Wind Transmission Report",
      text: "# Interconnect Queue\n\nTransmission permitting averaged 46 months across 12 regions.",
      orderInProject: 1,
    });

    const mockLLM: LLMProvider = {
      providerId: "mock_openai",
      isConfigured: () => true,
      getStatusSummary: () => ({
        configured: true,
        baseUrlConfigured: true,
        apiKeyConfigured: true,
        model: "mock-model",
        missingVars: [],
      }),
      completeChat: async (messages) => {
        const userMsg = messages[messages.length - 1]?.content ?? "";
        if (userMsg.includes("Regenerate ONLY chapter")) {
          return JSON.stringify({
            title: "Chapter 1: Updated Battery Economics",
            summary: "Focused breakdown of the $115/kWh milestone.",
            sourceReferences: ["Solar Grid Study 2025 p. 1"],
            lines: [
              {
                speakerId: "host_a",
                text: "Let's zero in on that 19 percent battery drop to 115 dollars per kilowatt-hour.",
              },
              {
                speakerId: "host_b",
                text: "And contrast that speed with the 46-month transmission queue.",
              },
            ],
          });
        }

        return JSON.stringify({
          title: "Clean Grid Bottlenecks & Storage Economics",
          subtitle: "Comparing falling battery costs with transmission delays.",
          chapters: [
            {
              title: "Chapter 1: Storage Cost Curve",
              summary: "Examining the 19% battery cost reduction.",
              sourceReferences: ["Solar Grid Study 2025 p. 1"],
              lines: [
                {
                  speakerId: "host_a",
                  text: "Welcome in. In 2025, utility-scale battery storage fell 19 percent to 115 dollars per kilowatt-hour.",
                },
                {
                  speakerId: "host_b",
                  text: "That's a striking number, especially when we compare it against the second report on transmission.",
                },
              ],
            },
            {
              title: "Chapter 2: The 46-Month Queue",
              summary: "Interconnect bottlenecks across 12 regions.",
              sourceReferences: ["Wind Transmission Report p. 1"],
              lines: [
                {
                  speakerId: "host_a",
                  text: "Across 12 regions, transmission permitting averaged 46 months.",
                },
                {
                  speakerId: "host_b",
                  text: "So hardware is getting cheaper fast, while grid hookup timelines remain the primary constraint.",
                },
              ],
            },
          ],
        });
      },
    };

    const script = await generatePodcastScript({
      documents: [docA, docB],
      settings: DEFAULT_PODCAST_SETTINGS,
      llmProvider: mockLLM,
    });

    expect(script.mode).toBe("podcast");
    expect(script.chapters.length).toBe(2);
    expect(script.compression.isAdaptation).toBe(true);
    expect(script.chapters[0].lines[0].voiceId).toBe("af_heart");
    expect(script.chapters[0].lines[1].voiceId).toBe("am_fenrir");

    // Edit dialogue + switch speaker on line 0, then verify syncScriptVoicesAndMetadata
    const editedRaw = structuredClone(script);
    editedRaw.chapters[1].lines[0].text =
      "Edited by user: Across twelve regional grids, permitting took forty-six months.";
    editedRaw.chapters[1].lines[0].speakerId = "host_b";

    const synced = syncScriptVoicesAndMetadata(editedRaw, [docA, docB]);
    expect(synced.chapters[1].lines[0].voiceId).toBe("am_fenrir");
    expect(synced.chapters[1].lines[0].speakerName).toBe("Liam");
    expect(synced.chapters[1].lines[0].text).toContain("Edited by user:");

    // Regenerate Chapter 1 individually while keeping Chapter 2 user edit intact
    const afterRegen = await regeneratePodcastChapter({
      documents: [docA, docB],
      script: synced,
      chapterId: synced.chapters[0].id,
      userInstruction: "Emphasize $115/kWh",
      llmProvider: mockLLM,
    });

    expect(afterRegen.chapters[0].title).toContain("Updated Battery Economics");
    expect(afterRegen.chapters[1].lines[0].text).toContain("Edited by user:");
  });

  it("17. Fails clearly when LLM credentials are missing instead of fabricating responses", async () => {
    delete process.env.LLM_BASE_URL;
    delete process.env.LLM_API_KEY;
    delete process.env.LLM_MODEL;

    const doc = defaultIngestionRegistry.ingestPastedText({
      title: "Test Note",
      text: "Sample content requiring LLM credentials in Podcast Mode.",
    });

    await expect(
      generatePodcastScript({
        documents: [doc],
        settings: DEFAULT_PODCAST_SETTINGS,
        llmProvider: defaultLLMProvider,
      })
    ).rejects.toThrow(LLMConfigurationError);
  });

  it("18. Fails clearly when TTS configuration is missing or unreachable", async () => {
    process.env.TTS_SERVICE_URL = "";
    const healthMissing = await defaultTTSClient.checkHealth();
    expect(healthMissing.online).toBe(false);
    expect(healthMissing.error).toContain("TTS_SERVICE_URL");

    await expect(
      defaultTTSClient.synthesize({ text: "Hello", voice: "af_heart" })
    ).rejects.toThrow(TTSConfigurationError);

    process.env.TTS_SERVICE_URL = "http://127.0.0.1:59999";
    await expect(
      defaultTTSClient.synthesize({ text: "Hello", voice: "af_heart" })
    ).rejects.toThrow(TTSConfigurationError);
  });

  it("19. Creates ephemeral project files and deletes them both immediately and via TTL sweep", async () => {
    const proj = await createOrLoadProject();
    const doc = defaultIngestionRegistry.ingestPastedText({
      title: "Ephemeral Secret Memo",
      text: "Temporary personal reading item.",
    });
    await mutateProject(proj.id, (p) => {
      p.documents.push(doc);
    });

    const loaded = await getProject(proj.id);
    expect(loaded?.documents.length).toBe(1);

    // Explicit user deletion
    const deleted = await deleteProjectWorkspace(proj.id);
    expect(deleted).toBe(true);
    expect(await getProject(proj.id)).toBeNull();

    // Automatic TTL expiration sweep
    const expiredProj = await createOrLoadProject();
    const expiredDir = getProjectDir(expiredProj.id);
    const metaFile = path.join(expiredDir, "project.json");
    const pastDate = new Date(Date.now() - 2 * 60 * 60 * 1000);
    await fs.utimes(metaFile, pastDate, pastDate);

    const sweepResult = await sweepExpiredTempFiles(60 * 1000);
    expect(sweepResult.deletedProjectIds).toContain(expiredProj.id);
    expect(await getProject(expiredProj.id)).toBeNull();
  });

  it("20. Resiliently handles malformed/truncated LLM JSON, plain dialogue lines, and explicit model refusals", () => {
    // 1. Truncated JSON from max_tokens cutoff
    const truncatedJson = `{"title":"Subculture Analysis","chapters":[{"title":"Part 1","lines":[{"speakerId":"host_a","text":"Analyzing looksmaxxing terminology objectively."`;
    const repaired = parseResilientScriptOutput(
      truncatedJson,
      DEFAULT_PODCAST_SETTINGS.hosts,
      "llama3.2:latest"
    );
    // 1b. Truncated MID-KEY cutoff from max_tokens (rewinds cleanly to last valid turn)
    const midKeyCutoff = `{"title":"Subculture Dive","chapters":[{"title":"Ch 1","lines":[{"speakerId":"host_a","text":"First complete turn."},{"speakerId":"host_b","te`;
    const rewound = parseResilientScriptOutput(
      midKeyCutoff,
      DEFAULT_PODCAST_SETTINGS.hosts,
      "llama3.2:latest"
    );
    expect(rewound.chapters?.[0]?.lines?.length).toBe(1);
    expect(rewound.chapters?.[0]?.lines?.[0]?.text).toBe("First complete turn.");

    // 1c. 170-heading 48k-char document packs into macro-windows and strictly honors char cap
    const manyHeadingsText = Array.from(
      { length: 170 },
      (_, idx) => `# Heading ${idx + 1}\n\n${"Detailed body sentence on page. ".repeat(8)}`
    ).join("\n\n");
    const denseDoc = defaultIngestionRegistry.ingestPastedText({
      title: "Dense 170-Section Guide",
      text: manyHeadingsText,
    });
    expect(denseDoc.sections.length).toBe(170);
    const macroWindows = buildSourceWindows([denseDoc], 10_000);
    expect(macroWindows.length).toBeLessThanOrEqual(8);
    const budgeted = budgetWindowsProportionally(macroWindows, 5_800);
    expect(budgeted.length).toBeLessThanOrEqual(5_800);

    // 2. Plain markdown script fallback when a small local model skips JSON
    const plainMarkdown = `Here is the script:\n\n**Maya**: Let's examine what the document says about softmaxxing versus hardmaxxing.\n**Liam**: And notice the clinical caveats around body dysmorphia.`;
    const fromMarkdown = parseResilientScriptOutput(
      plainMarkdown,
      DEFAULT_PODCAST_SETTINGS.hosts,
      "llama3.2:latest"
    );
    expect(fromMarkdown.chapters?.[0]?.lines?.length).toBe(2);

    // 3. Explicit model-weight safety refusal surfaces a clear actionable message
    expect(() =>
      parseResilientScriptOutput(
        "I cannot fulfill this request. I am unable to generate content about that topic.",
        DEFAULT_PODCAST_SETTINGS.hosts,
        "llama3.2:latest"
      )
    ).toThrow(/Mode 1: Verbatim Document Reading/);
  });
});
