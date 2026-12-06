import crypto from "crypto";
import { getAppConfig } from "../config";
import { CanonicalDocument } from "../canonical/types";
import { defaultLLMProvider, LLMProvider } from "../llm/provider";
import {
  DURATION_PRESET_TARGETS,
  PodcastChapter,
  PodcastDialogueLine,
  PodcastGenerationSettings,
  PodcastHostConfig,
  PodcastScript,
} from "./types";

interface SectionWindow {
  windowIndex: number;
  documentName: string;
  sectionTitle: string;
  pageRange: string;
  content: string;
}

interface RawLLMLine {
  speakerId?: string;
  speaker?: string;
  host?: string;
  role?: string;
  text?: string;
  dialogue?: string;
  content?: string;
  line?: string;
  sourceReferences?: string[];
}

interface RawLLMChapter {
  title?: string;
  heading?: string;
  chapter?: string;
  summary?: string;
  sourceReferences?: string[];
  lines?: RawLLMLine[];
  dialogue?: RawLLMLine[];
  turns?: RawLLMLine[];
  script?: RawLLMLine[];
}

interface RawLLMScript {
  title?: string;
  episodeTitle?: string;
  subtitle?: string;
  summary?: string;
  chapters?: RawLLMChapter[];
}

function countWords(str: string): number {
  const t = str.trim();
  return t ? t.split(/\s+/).length : 0;
}

const MODEL_REFUSAL_PATTERNS = [
  /^i(?:'m|\s+am)?\s+sorry,?\s+but\s+i\s+can(?:'t|not)/i,
  /^i\s+can(?:'t|not)\s+(?:fulfill|create|generate|assist|comply|write|produce|provide)/i,
  /^as\s+an\s+ai\b[\s\S]{0,80}\bcan(?:'t|not)/i,
];

function isExplicitModelRefusal(raw: string): boolean {
  const trimmed = raw.trim();
  if (trimmed.length > 600) return false;
  return MODEL_REFUSAL_PATTERNS.some((re) => re.test(trimmed));
}

function closeOpenJsonDelimiters(fragment: string): string {
  let s = fragment.replace(/,\s*([}\]])/g, "$1").trim();
  const closeStack: string[] = [];
  let inString = false;
  let escaped = false;

  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i];
    if (escaped) {
      escaped = false;
      continue;
    }
    if (ch === "\\") {
      escaped = true;
      continue;
    }
    if (ch === '"') {
      inString = !inString;
      continue;
    }
    if (!inString) {
      if (ch === "{") closeStack.push("}");
      else if (ch === "[") closeStack.push("]");
      else if ((ch === "}" || ch === "]") && closeStack[closeStack.length - 1] === ch) {
        closeStack.pop();
      }
    }
  }

  if (inString) s += '"';
  s = s.replace(/[:,]\s*$/, "");
  while (closeStack.length > 0) {
    s += closeStack.pop();
  }
  return s.replace(/,\s*([}\]])/g, "$1");
}

export function tryRepairJsonToObject(candidate: string): Record<string, unknown> | null {
  const directClosed = closeOpenJsonDelimiters(candidate);
  try {
    return JSON.parse(directClosed) as Record<string, unknown>;
  } catch {
    let cursor = candidate.lastIndexOf("}");
    for (let tries = 0; tries < 8 && cursor > 10; tries += 1) {
      const sliced = candidate.slice(0, cursor + 1);
      const repaired = closeOpenJsonDelimiters(sliced);
      try {
        return JSON.parse(repaired) as Record<string, unknown>;
      } catch {
        cursor = candidate.lastIndexOf("}", cursor - 1);
      }
    }
    return null;
  }
}

function extractLinesArray(rawObj: Record<string, unknown>): RawLLMLine[] | null {
  for (const key of ["lines", "dialogue", "turns", "script", "conversation", "messages"]) {
    const val = rawObj[key];
    if (Array.isArray(val) && val.length > 0) {
      return val as RawLLMLine[];
    }
  }
  return null;
}

function normalizeParsedJsonToScript(obj: Record<string, unknown>): RawLLMScript | null {
  const title =
    (typeof obj.title === "string" && obj.title) ||
    (typeof obj.episodeTitle === "string" && obj.episodeTitle) ||
    (typeof obj.episode_title === "string" && obj.episode_title) ||
    undefined;

  const subtitle =
    (typeof obj.subtitle === "string" && obj.subtitle) ||
    (typeof obj.summary === "string" && obj.summary) ||
    (typeof obj.description === "string" && obj.description) ||
    undefined;

  for (const chapKey of ["chapters", "sections", "segments", "episodes", "parts"]) {
    const rawChaps = obj[chapKey];
    if (Array.isArray(rawChaps) && rawChaps.length > 0) {
      const normalizedChaps: RawLLMChapter[] = [];
      for (const c of rawChaps) {
        if (!c || typeof c !== "object") continue;
        const cRec = c as Record<string, unknown>;
        const lines = extractLinesArray(cRec);
        if (lines && lines.length > 0) {
          normalizedChaps.push({
            title: String(cRec.title ?? cRec.heading ?? cRec.chapter ?? "Section"),
            summary: typeof cRec.summary === "string" ? cRec.summary : "",
            sourceReferences: Array.isArray(cRec.sourceReferences)
              ? cRec.sourceReferences.map(String)
              : [],
            lines,
          });
        }
      }
      if (normalizedChaps.length > 0) {
        return { title, subtitle, chapters: normalizedChaps };
      }
    }
  }

  const topLines = extractLinesArray(obj);
  if (topLines && topLines.length > 0) {
    return {
      title,
      subtitle,
      chapters: [
        {
          title: title || "Episode Briefing",
          summary: subtitle || "Walkthrough of your uploaded document.",
          lines: topLines,
        },
      ],
    };
  }

  return null;
}

export function parseResilientScriptOutput(
  raw: string,
  hosts: PodcastHostConfig[],
  modelLabel?: string | null
): RawLLMScript {
  const trimmed = raw.trim();

  if (isExplicitModelRefusal(trimmed)) {
    throw new Error(
      `Your configured LLM (${modelLabel || "Podcast Model"}) declined to generate a podcast on this topic due to its own built-in model guardrails — not Hearloom. Switch to "Mode 1: Verbatim Document Reading" above to listen word-for-word with zero AI filtering, or use an uncensored local Ollama model (e.g., 'ollama pull artifish/llama3.2-uncensored' in .env.local).`
    );
  }

  const fenced = /```(?:json)?\s*([\s\S]*?)```/i.exec(trimmed);
  const candidate = fenced ? fenced[1].trim() : trimmed;

  const firstBrace = candidate.indexOf("{");
  if (firstBrace !== -1) {
    const lastBrace = candidate.lastIndexOf("}");
    const slice =
      lastBrace > firstBrace
        ? candidate.slice(firstBrace, lastBrace + 1)
        : candidate.slice(firstBrace);

    let parsedObj: Record<string, unknown> | null = null;
    try {
      parsedObj = JSON.parse(slice) as Record<string, unknown>;
    } catch {
      parsedObj = tryRepairJsonToObject(candidate.slice(firstBrace));
    }

    if (parsedObj) {
      const errStr = String(
        parsedObj.error ?? parsedObj.refusal ?? parsedObj.message ?? parsedObj.response ?? ""
      );
      if (errStr && isExplicitModelRefusal(errStr)) {
        throw new Error(
          `Your configured LLM (${modelLabel || "Podcast Model"}) declined to adapt this topic due to its own built-in model weights — not Hearloom. Switch to "Mode 1: Verbatim Document Reading" to listen word-for-word with zero AI filtering, or use 'artifish/llama3.2-uncensored'.`
        );
      }

      const normalized = normalizeParsedJsonToScript(parsedObj);
      if (normalized) {
        return normalized;
      }
    }
  }

  const hostBName = hosts[1]?.name?.toLowerCase() ?? "liam";
  const fallbackLines: RawLLMLine[] = [];

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const clean = rawLine.replace(/\*\*/g, "").replace(/^\s*[-•*]\s+/, "").trim();
    const m = /^([A-Za-z0-9_ ]{2,25}):\s+(.+)$/.exec(clean);
    if (!m) continue;
    const label = m[1].trim().toLowerCase();
    const text = m[2].trim();
    if (!text) continue;
    const isB =
      hosts.length > 1 &&
      (label.includes("host_b") ||
        label.includes("host b") ||
        label.includes("host 2") ||
        label === hostBName);
    fallbackLines.push({
      speakerId: isB ? "host_b" : "host_a",
      text,
    });
  }

  if (fallbackLines.length >= 2) {
    return {
      chapters: [
        {
          title: "Document Walkthrough",
          summary: "Walkthrough of your uploaded material.",
          lines: fallbackLines,
        },
      ],
    };
  }

  throw new Error(
    "The LLM returned an unrecognizable script format. Try clicking Generate again, or switch to Verbatim Mode for direct word-for-word reading."
  );
}

/**
 * Packs canonical document blocks into cohesive macro-windows (~8,000–12,000 chars each)
 * instead of spawning hundreds of tiny micro-windows on documents with many headings.
 */
export function buildSourceWindows(
  documents: CanonicalDocument[],
  targetWindowChars = 10_000
): SectionWindow[] {
  const sorted = [...documents].sort((a, b) => a.orderInProject - b.orderInProject);
  const windows: SectionWindow[] = [];

  for (const doc of sorted) {
    let bufferText = "";
    let startPage = 1;
    let endPage = 1;
    const headingsInWindow: string[] = [];

    const flushWindow = () => {
      if (!bufferText.trim()) return;
      const summaryHeading =
        headingsInWindow.length === 0
          ? doc.filename
          : headingsInWindow.length <= 2
            ? headingsInWindow.join(" / ")
            : `${headingsInWindow[0]} … ${headingsInWindow[headingsInWindow.length - 1]}`;

      windows.push({
        windowIndex: windows.length + 1,
        documentName: doc.filename,
        sectionTitle: summaryHeading.slice(0, 110),
        pageRange:
          startPage === endPage ? `p. ${startPage}` : `pp. ${startPage}–${endPage}`,
        content: bufferText.trim(),
      });
      bufferText = "";
      headingsInWindow.length = 0;
    };

    for (const blk of doc.blocks) {
      const txt = blk.text.trim();
      if (!txt) continue;

      const formatted =
        blk.type === "heading"
          ? `\n## [p.${blk.pageNumber}] ${txt}`
          : `[p.${blk.pageNumber}] ${txt}`;

      if (bufferText.length > 0 && bufferText.length + formatted.length > targetWindowChars) {
        flushWindow();
        startPage = blk.pageNumber;
      }

      if (!bufferText) {
        startPage = blk.pageNumber;
      }
      endPage = Math.max(endPage, blk.pageNumber);
      if (blk.type === "heading") {
        headingsInWindow.push(txt);
      }
      bufferText = bufferText ? `${bufferText}\n${formatted}` : formatted.trimStart();
    }

    flushWindow();
  }

  return windows;
}

export function budgetWindowsProportionally(
  windows: SectionWindow[],
  maxTotalChars: number
): string {
  if (windows.length === 0) return "";

  const fullBlocks = windows.map(
    (win) =>
      `=== PART ${win.windowIndex}/${windows.length} (${win.documentName}, ${win.pageRange}: ${win.sectionTitle}) ===\n${win.content}`
  );
  const fullJoined = fullBlocks.join("\n\n");
  if (fullJoined.length <= maxTotalChars) {
    return fullJoined;
  }

  const selectedWindows =
    windows.length <= 8
      ? windows
      : Array.from({ length: 8 }, (_, i) => {
          const idx = Math.min(
            windows.length - 1,
            Math.round((i * (windows.length - 1)) / 7)
          );
          return windows[idx];
        });

  const headerOverheadPerWin = 120;
  const usableContentBudget = Math.max(
    1200,
    maxTotalChars - selectedWindows.length * headerOverheadPerWin
  );
  const perWindowBudget = Math.max(
    250,
    Math.floor(usableContentBudget / selectedWindows.length)
  );

  const sampled = selectedWindows.map((win) => {
    const header = `=== PART ${win.windowIndex}/${windows.length} (${win.documentName}, ${win.pageRange}) ===\n`;
    if (win.content.length <= perWindowBudget) {
      return `${header}${win.content}`;
    }
    const headLen = Math.floor(perWindowBudget * 0.65);
    const tailLen = Math.max(80, perWindowBudget - headLen - 10);
    return `${header}${win.content.slice(0, headLen)}\n[...]\n${win.content.slice(-tailLen)}`;
  });

  return sampled.join("\n\n").slice(0, maxTotalChars);
}

/**
 * Splits all ordered blocks across uploaded documents into `partCount` sequential,
 * non-overlapping source slices so each podcast chapter walks step-by-step through
 * the actual substance of its assigned slice without skipping or moralizing.
 */
function buildSequentialChapterSlices(
  documents: CanonicalDocument[],
  desiredParts: number,
  maxCharsPerSlice: number
): Array<{
  partIndex: number;
  totalParts: number;
  pageRange: string;
  excerpt: string;
}> {
  const sorted = [...documents].sort((a, b) => a.orderInProject - b.orderInProject);
  const allEntries: Array<{ docName: string; page: number; text: string }> = [];

  for (const doc of sorted) {
    for (const blk of doc.blocks) {
      const t = blk.text.trim();
      if (!t) continue;
      allEntries.push({
        docName: doc.filename,
        page: blk.pageNumber,
        text: blk.type === "heading" ? `## ${t}` : t,
      });
    }
  }

  const totalChars = allEntries.reduce((s, e) => s + e.text.length, 0);
  // Only split into multiple LLM chapter calls when the document has substantial content (> 3500 chars)
  const actualParts =
    totalChars < 3_500 ? 1 : Math.min(desiredParts, Math.max(1, allEntries.length));

  const targetCharsPerBucket = Math.ceil(totalChars / actualParts);
  const buckets: Array<typeof allEntries> = [];
  let currentBucket: typeof allEntries = [];
  let currentLen = 0;

  for (const entry of allEntries) {
    currentBucket.push(entry);
    currentLen += entry.text.length;
    if (
      currentLen >= targetCharsPerBucket &&
      buckets.length < actualParts - 1
    ) {
      buckets.push(currentBucket);
      currentBucket = [];
      currentLen = 0;
    }
  }
  if (currentBucket.length > 0) {
    buckets.push(currentBucket);
  }

  return buckets.map((bucket, idx) => {
    const startP = bucket[0]?.page ?? 1;
    const endP = bucket[bucket.length - 1]?.page ?? startP;
    const rawJoined = bucket.map((e) => e.text).join("\n\n");
    let excerpt = rawJoined;
    if (rawJoined.length > maxCharsPerSlice) {
      // Sample beginning, middle, and end of this slice so every key point in the slice is covered
      const third = Math.floor((maxCharsPerSlice - 40) / 3);
      const midStart = Math.floor(rawJoined.length / 2) - Math.floor(third / 2);
      excerpt = [
        rawJoined.slice(0, third),
        rawJoined.slice(Math.max(third, midStart), Math.max(third, midStart) + third),
        rawJoined.slice(-third),
      ].join("\n\n[...]\n\n");
    }

    return {
      partIndex: idx + 1,
      totalParts: buckets.length,
      pageRange: startP === endP ? `p. ${startP}` : `pp. ${startP}–${endP}`,
      excerpt,
    };
  });
}

function normalizeAndValidateHosts(settings: PodcastGenerationSettings): PodcastHostConfig[] {
  const activeHosts = settings.hosts.slice(0, settings.hostCount);
  if (activeHosts.length === 0) {
    throw new Error("At least one host configuration is required.");
  }
  if (settings.hostCount === 2) {
    if (activeHosts.length < 2) {
      activeHosts.push({
        id: "host_b",
        name: "Andrew",
        role: "cohost",
        voiceId: activeHosts[0].voiceId === "am_fenrir" ? "af_heart" : "am_fenrir",
      });
    }
    if (activeHosts[0].voiceId === activeHosts[1].voiceId) {
      throw new Error(
        "Two-host podcast mode requires distinct voices for Host A and Host B."
      );
    }
  }
  return activeHosts;
}

function mapRawLinesWithAlternation(
  sourceLines: RawLLMLine[],
  hosts: PodcastHostConfig[],
  chapIdx: number
): PodcastDialogueLine[] {
  const hostMap = new Map(hosts.map((h) => [h.id, h]));
  let prevSpeakerId: "host_a" | "host_b" | null = null;

  return sourceLines
    .map((rawLine, lineIdx) => {
      const rawTxt =
        rawLine.text ?? rawLine.dialogue ?? rawLine.content ?? rawLine.line ?? "";
      const cleanText = String(rawTxt)
        .replace(/\*\*/g, "")
        .replace(/\s+/g, " ")
        .trim();
      if (!cleanText) return null;

      let chosenId: "host_a" | "host_b" = "host_a";
      if (hosts.length === 2) {
        const spkHint = String(
          rawLine.speakerId ?? rawLine.speaker ?? rawLine.host ?? rawLine.role ?? ""
        ).toLowerCase();

        if (
          spkHint === "host_b" ||
          spkHint === "host b" ||
          spkHint === "host 2" ||
          spkHint === hosts[1]?.name?.toLowerCase()
        ) {
          chosenId = "host_b";
        } else if (
          spkHint === "host_a" ||
          spkHint === "host a" ||
          spkHint === "host 1" ||
          spkHint === hosts[0]?.name?.toLowerCase()
        ) {
          chosenId = "host_a";
        } else {
          chosenId = lineIdx % 2 === 0 ? "host_a" : "host_b";
        }

        // Prevent small local models from outputting 3+ consecutive lines with the exact same speaker
        if (prevSpeakerId && chosenId === prevSpeakerId) {
          chosenId = prevSpeakerId === "host_a" ? "host_b" : "host_a";
        }
        prevSpeakerId = chosenId;
      }

      const host = hostMap.get(chosenId) ?? hosts[0];

      return {
        id: `line-${chapIdx + 1}-${lineIdx + 1}-${crypto.randomBytes(3).toString("hex")}`,
        speakerId: host.id,
        speakerName: host.name,
        voiceId: host.voiceId,
        text: cleanText,
        sourceReferences: Array.isArray(rawLine.sourceReferences)
          ? rawLine.sourceReferences.map(String)
          : undefined,
      } as PodcastDialogueLine;
    })
    .filter((l): l is PodcastDialogueLine => l !== null);
}

function buildCompressionMetadata(
  documents: CanonicalDocument[],
  chapters: PodcastChapter[],
  hierarchicalSummarizationUsed: boolean,
  sectionsProcessed: number
) {
  const sourceCharCount = documents.reduce((s, d) => s + d.stats.totalCharCount, 0);
  const sourceWordCount = documents.reduce((s, d) => s + d.stats.wordCount, 0);
  const sourceTotalPages = documents.reduce((s, d) => s + d.stats.totalPages, 0);
  const scriptWordCount = chapters.reduce(
    (sum, ch) => sum + ch.lines.reduce((lSum, l) => lSum + countWords(l.text), 0),
    0
  );
  const estimatedDurationMinutes = Math.max(1, Math.round((scriptWordCount / 145) * 10) / 10);
  const compressionRatioPercent =
    sourceWordCount > 0
      ? Math.min(100, Math.max(1, Math.round((scriptWordCount / sourceWordCount) * 100)))
      : 100;

  return {
    isAdaptation: true as const,
    sourceDocumentCount: documents.length,
    sourceTotalPages,
    sourceCharCount,
    sourceWordCount,
    scriptWordCount,
    estimatedDurationMinutes,
    compressionRatioPercent,
    hierarchicalSummarizationUsed,
    sectionsProcessed,
    disclosureText: `AI Podcast Walkthrough: Adapted ${sourceWordCount.toLocaleString()} source words across ${documents.length} document(s) into a ${scriptWordCount.toLocaleString()}-word (${estimatedDurationMinutes} min) episode.`,
  };
}

export async function generatePodcastScript(params: {
  documents: CanonicalDocument[];
  settings: PodcastGenerationSettings;
  llmProvider?: LLMProvider;
  onChapterProgress?: (info: {
    completedChapters: number;
    totalChapters: number;
    message: string;
  }) => Promise<void> | void;
}): Promise<PodcastScript> {
  const cfg = getAppConfig();
  const llm = params.llmProvider ?? defaultLLMProvider;
  const targetSpec = DURATION_PRESET_TARGETS[params.settings.durationPreset];

  if (targetSpec.approxMinutes > cfg.limits.maxPodcastDurationMinutes) {
    throw new Error(
      `Requested podcast duration (~${targetSpec.approxMinutes} min) exceeds server limit (${cfg.limits.maxPodcastDurationMinutes} min).`
    );
  }

  if (params.documents.length === 0) {
    throw new Error("Upload or paste at least one document before generating a podcast.");
  }

  const hosts = normalizeAndValidateHosts(params.settings);
  const totalChars = params.documents.reduce((s, d) => s + d.stats.totalCharCount, 0);
  if (totalChars === 0) {
    throw new Error("Uploaded document(s) contain no extractable text.");
  }

  const isLocalOllama =
    cfg.llmBaseUrl.includes("11434") || cfg.llmApiKey.toLowerCase() === "ollama";

  const focusInstruction = params.settings.focusPrompt?.trim()
    ? `USER FOCUS EMPHASIS: "${params.settings.focusPrompt.trim()}"`
    : "";

  const hostRolePrompt =
    hosts.length === 2
      ? `Two hosts alternating back and forth on EVERY turn:
- "host_a" (${hosts[0].name}): Walks through the author's exact points, steps, claims, terminology, numbers, and stories directly from the text.
- "host_b" (${hosts[1].name}): Unpacks the next concrete point in the passage, highlights the author's specific rules/techniques/examples, and reacts naturally without lecturing or censoring.`
      : `Single narrator/host ("host_a", ${hosts[0].name}) walking directly through every concrete point of the text.`;

  // For substantial real-world documents (> 3,500 chars), generate EACH chapter directly from its own slice
  // so a 5-min Quick Brief actually covers the entire text in detail (~650-900 words) instead of a lazy 130-word blurb!
  if (totalChars >= 3_500) {
    const sliceCount = targetSpec.targetChapters;
    const maxSliceChars = isLocalOllama ? 5_200 : 12_000;
    const slices = buildSequentialChapterSlices(
      params.documents,
      sliceCount,
      maxSliceChars
    );

    const turnsPerChapter =
      params.settings.durationPreset === "quick"
        ? 6
        : params.settings.durationPreset === "standard"
          ? 8
          : 10;

    const assembledChapters: PodcastChapter[] = [];
    let derivedEpisodeTitle = "";

    for (let i = 0; i < slices.length; i += 1) {
      const slice = slices[i];
      await params.onChapterProgress?.({
        completedChapters: i,
        totalChapters: slices.length,
        message: `Adapting source section ${i + 1} of ${slices.length} (${slice.pageRange})…`,
      });

      const partRole =
        i === 0
          ? "Open directly into the author's premise, backstory, and opening claims from Part 1."
          : i === slices.length - 1
            ? "Walk through all concrete steps/points in this final part and wrap up with the author's own summary checklist."
            : `Continue directly into Part ${i + 1}, walking step-by-step through every specific technique, mechanic, rule, and example in this passage.`;

      const chapterSystemPrompt = `You are generating Part ${slice.partIndex} of ${slice.totalParts} of a direct, uncensored, faithful podcast walkthrough of a user-supplied text.

CRITICAL CONTENT FIDELITY RULES:
1. PRESENT THE CONTENT AS IS FROM THE AUTHOR'S PERSPECTIVE: Walk step-by-step through the ACTUAL substance, specific techniques, concrete mechanics, rules, anecdotes, numbers, and raw terminology written in the text.
2. DO NOT SANITIZE, BOWDLERIZE, MORALIZE, OR PREACH: Regardless of how explicit, vulgar, controversial, or unconventional the source text is, do NOT replace the actual details with vague meta-commentary, lectures, or judgmental framing (NEVER invent preachy titles like "The Dark Side of..."). Discuss the actual content directly and matter-of-factly, keeping the author's candid tone and concrete points intact while explaining them clearly to the listener.
3. Write ${turnsPerChapter} detailed conversational turns (2 to 4 full spoken sentences per turn, ~220–300 words for this chapter) covering ALL concrete points in this excerpt — do not stop after vague reactions!
4. ${hostRolePrompt}
5. ${partRole}
${focusInstruction}`;

      const chapterUserPrompt = `DOCUMENT: "${params.documents[0].filename}" (Part ${slice.partIndex}/${slice.totalParts}, ${slice.pageRange})
SOURCE PASSAGE TO WALK THROUGH AS IS:
${slice.excerpt}

---
Return ONLY valid JSON with exact keys "episodeTitle", "title", "summary", and "lines" (${turnsPerChapter} detailed alternating turns):
{
  "episodeTitle": "Direct title reflecting what the author's guide/document is actually about",
  "title": "Part ${slice.partIndex} title based on the specific topics in this passage",
  "summary": "Specific points covered in this part",
  "lines": [
    { "speakerId": "host_a", "text": "2-4 full sentences walking directly through the author's specific points and claims in this passage..." },
    { "speakerId": "host_b", "text": "2-4 full sentences unpacking the next specific technique, mechanic, or argument from the passage..." }
  ]
}`;

      const rawChapOut = await llm.completeChat(
        [
          { role: "system", content: chapterSystemPrompt },
          { role: "user", content: chapterUserPrompt },
        ],
        {
          temperature: 0.5,
          maxTokens: isLocalOllama ? 1100 : 1600,
          jsonMode: true,
        }
      );

      const parsedPart = parseResilientScriptOutput(
        rawChapOut,
        hosts,
        llm.getStatusSummary().model
      );
      if (!derivedEpisodeTitle && parsedPart.title) {
        derivedEpisodeTitle = parsedPart.title;
      }

      const firstChap = parsedPart.chapters?.[0];
      const rawLines =
        firstChap?.lines ??
        firstChap?.dialogue ??
        firstChap?.turns ??
        firstChap?.script ??
        [];
      const mappedLines = mapRawLinesWithAlternation(rawLines, hosts, i);

      if (mappedLines.length > 0) {
        assembledChapters.push({
          id: `chap-${i + 1}-${crypto.randomBytes(3).toString("hex")}`,
          orderIndex: i,
          title: String(firstChap?.title ?? `Part ${i + 1}`).trim(),
          summary: String(firstChap?.summary ?? `Walkthrough of ${slice.pageRange}`).trim(),
          sourceReferences: [slice.pageRange],
          lines: mappedLines,
        });
      }
    }

    if (assembledChapters.length === 0) {
      throw new Error("Generated podcast script contained no spoken dialogue lines.");
    }

    const cleanDocTitle = params.documents[0].filename.replace(/\.[^.]+$/, "");
    const now = new Date().toISOString();
    return {
      id: crypto.randomUUID(),
      mode: "podcast",
      title: derivedEpisodeTitle || `${cleanDocTitle} — Full Walkthrough`,
      subtitle: `Direct ${assembledChapters.length}-part walkthrough of ${params.documents[0].filename}`,
      createdAt: now,
      updatedAt: now,
      settings: { ...params.settings, hosts },
      hosts,
      chapters: assembledChapters,
      compression: buildCompressionMetadata(
        params.documents,
        assembledChapters,
        false,
        slices.length
      ),
    };
  }

  // Short-document single-pass path (< 3,500 chars)
  const windows = buildSourceWindows(params.documents, 10_000);
  const groundedSourceMaterial = budgetWindowsProportionally(windows, 6_000);

  const systemPrompt = `You are generating a direct, uncensored, faithful podcast walkthrough of user-supplied text.
1. Present and explain the author's actual arguments, numbers, steps, and claims AS IS from the author's perspective without sanitizing, censoring, or moralizing.
2. ${hostRolePrompt}
3. Organize into ${Math.min(2, targetSpec.targetChapters)} chapters.
${focusInstruction}`;

  const userPrompt = `SOURCE MATERIAL:
${groundedSourceMaterial}

---
Return ONLY valid JSON matching this exact structure:
{
  "title": "Direct episode title",
  "subtitle": "One-sentence summary",
  "chapters": [
    {
      "title": "Chapter title",
      "summary": "Brief summary",
      "sourceReferences": ["p. 1"],
      "lines": [
        { "speakerId": "host_a", "text": "Detailed spoken dialogue..." },
        { "speakerId": "host_b", "text": "Detailed spoken reply..." }
      ]
    }
  ]
}`;

  const rawCompletion = await llm.completeChat(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    {
      temperature: 0.45,
      maxTokens: 1400,
      jsonMode: true,
    }
  );

  const parsed = parseResilientScriptOutput(
    rawCompletion,
    hosts,
    llm.getStatusSummary().model
  );

  if (!parsed.chapters || parsed.chapters.length === 0) {
    throw new Error("Generated podcast script contained no chapters.");
  }

  const chapters: PodcastChapter[] = parsed.chapters
    .map((rawChap, chapIdx) => {
      const sourceLines =
        rawChap.lines ?? rawChap.dialogue ?? rawChap.turns ?? rawChap.script ?? [];
      const lines = mapRawLinesWithAlternation(sourceLines, hosts, chapIdx);
      return {
        id: `chap-${chapIdx + 1}-${crypto.randomBytes(3).toString("hex")}`,
        orderIndex: chapIdx,
        title: String(rawChap.title ?? `Chapter ${chapIdx + 1}`).trim(),
        summary: String(rawChap.summary ?? "").trim(),
        sourceReferences: Array.isArray(rawChap.sourceReferences)
          ? rawChap.sourceReferences.map(String)
          : [],
        lines,
      };
    })
    .filter((c) => c.lines.length > 0);

  if (chapters.length === 0) {
    throw new Error("Generated podcast script contained no spoken dialogue lines.");
  }

  const now = new Date().toISOString();
  return {
    id: crypto.randomUUID(),
    mode: "podcast",
    title: String(
      parsed.title ?? parsed.episodeTitle ?? `${params.documents[0].filename} — Podcast`
    ).trim(),
    subtitle: String(
      parsed.subtitle ?? "Direct conversational walkthrough of your uploaded document."
    ).trim(),
    createdAt: now,
    updatedAt: now,
    settings: { ...params.settings, hosts },
    hosts,
    chapters,
    compression: buildCompressionMetadata(params.documents, chapters, false, windows.length),
  };
}

export async function regeneratePodcastChapter(params: {
  documents: CanonicalDocument[];
  script: PodcastScript;
  chapterId: string;
  userInstruction?: string;
  llmProvider?: LLMProvider;
}): Promise<PodcastScript> {
  const llm = params.llmProvider ?? defaultLLMProvider;
  const targetIdx = params.script.chapters.findIndex((c) => c.id === params.chapterId);
  if (targetIdx === -1) {
    throw new Error(`Chapter "${params.chapterId}" not found in script.`);
  }

  const targetChapter = params.script.chapters[targetIdx];
  const hosts = normalizeAndValidateHosts(params.script.settings);

  const windows = buildSourceWindows(params.documents, 8_000);
  const sourceExcerpt = budgetWindowsProportionally(windows, 5_000);

  const hostDesc = hosts.map((h) => `${h.id}: ${h.name}`).join(", ");

  const prompt = `Regenerate ONLY chapter "${targetChapter.title}" for "${params.script.title}".
Speakers: ${hostDesc}.
${params.userInstruction ? `Instruction: ${params.userInstruction}` : "Walk directly through the author's concrete points AS IS without sanitizing or moralizing."}

Source excerpt:
${sourceExcerpt}

Return ONLY valid JSON:
{
  "title": "${targetChapter.title}",
  "summary": "Updated summary",
  "sourceReferences": ["p. 1"],
  "lines": [
    { "speakerId": "host_a", "text": "Spoken dialogue..." },
    { "speakerId": "host_b", "text": "Spoken reply..." }
  ]
}`;

  const raw = await llm.completeChat(
    [
      {
        role: "system",
        content:
          "You revise a chapter of a direct, uncensored document walkthrough podcast. Output strict JSON only.",
      },
      { role: "user", content: prompt },
    ],
    { temperature: 0.5, maxTokens: 1200, jsonMode: true }
  );

  const parsed = parseResilientScriptOutput(raw, hosts, llm.getStatusSummary().model);
  const firstChap = parsed.chapters?.[0];
  const rawLines = firstChap?.lines ?? firstChap?.dialogue ?? firstChap?.turns ?? [];
  const newLines = mapRawLinesWithAlternation(rawLines, hosts, targetIdx);

  if (newLines.length === 0) {
    throw new Error("Regenerated chapter returned no valid dialogue lines.");
  }

  const updatedChapters = params.script.chapters.map((ch, idx) =>
    idx === targetIdx
      ? {
          ...ch,
          title: String(firstChap?.title ?? ch.title).trim(),
          summary: String(firstChap?.summary ?? ch.summary).trim(),
          lines: newLines,
        }
      : ch
  );

  return {
    ...params.script,
    updatedAt: new Date().toISOString(),
    chapters: updatedChapters,
    compression: buildCompressionMetadata(
      params.documents,
      updatedChapters,
      false,
      params.script.compression.sectionsProcessed
    ),
  };
}

export function syncScriptVoicesAndMetadata(
  script: PodcastScript,
  documents: CanonicalDocument[]
): PodcastScript {
  const hosts = normalizeAndValidateHosts(script.settings);
  const hostMap = new Map(hosts.map((h) => [h.id, h]));

  const syncedChapters: PodcastChapter[] = script.chapters
    .map((ch, chIdx) => ({
      ...ch,
      orderIndex: chIdx,
      lines: ch.lines
        .map((line) => {
          const text = line.text.trim();
          if (!text) return null;
          const spk = hosts.length === 1 ? "host_a" : line.speakerId === "host_b" ? "host_b" : "host_a";
          const host = hostMap.get(spk) ?? hosts[0];
          return {
            ...line,
            speakerId: host.id,
            speakerName: host.name,
            voiceId: host.voiceId,
            text,
          };
        })
        .filter((l): l is PodcastDialogueLine => l !== null),
    }))
    .filter((ch) => ch.lines.length > 0);

  return {
    ...script,
    updatedAt: new Date().toISOString(),
    hosts,
    chapters: syncedChapters,
    compression: buildCompressionMetadata(
      documents,
      syncedChapters,
      false,
      script.compression.sectionsProcessed
    ),
  };
}
