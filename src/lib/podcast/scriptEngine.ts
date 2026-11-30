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

/**
 * Repairs truncated or slightly malformed JSON, including cases where max_tokens
 * cuts off mid-key or right after a colon (by rewinding to the last complete '}' object).
 */
export function tryRepairJsonToObject(candidate: string): Record<string, unknown> | null {
  const directClosed = closeOpenJsonDelimiters(candidate);
  try {
    return JSON.parse(directClosed) as Record<string, unknown>;
  } catch {
    // Rewind to the last completed '}' up to 6 times so mid-key/mid-property cutoffs recover cleanly
    let cursor = candidate.lastIndexOf("}");
    for (let tries = 0; tries < 6 && cursor > 10; tries += 1) {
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

  // Handle flat {"dialogue": [...]} or {"lines": [...]} or {"script": [...]} shape from 3B local models
  const topLines = extractLinesArray(obj);
  if (topLines && topLines.length > 0) {
    return {
      title,
      subtitle,
      chapters: [
        {
          title: title || "Episode Briefing",
          summary: subtitle || "Conversational walkthrough of your uploaded document.",
          lines: topLines,
        },
      ],
    };
  }

  return null;
}

/**
 * Resiliently parses an LLM script response across strict JSON, truncated JSON,
 * alternative 3B-model JSON schemas, plain dialogue lines, and explicit model refusals.
 */
export function parseResilientScriptOutput(
  raw: string,
  hosts: PodcastHostConfig[],
  modelLabel?: string | null
): RawLLMScript {
  const trimmed = raw.trim();

  if (isExplicitModelRefusal(trimmed)) {
    throw new Error(
      `Your configured LLM (${modelLabel || "Podcast Model"}) declined to generate a podcast on this topic due to its own built-in model guardrails — not Hearloom. Switch to "Mode 1: Verbatim Document Reading" above to listen word-for-word with zero AI filtering, or use an uncensored local Ollama model (e.g., 'ollama pull dolphin-llama3' and set LLM_MODEL=dolphin-llama3 in .env.local).`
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
          `Your configured LLM (${modelLabel || "Podcast Model"}) declined to adapt this topic due to its own built-in model weights — not Hearloom. Switch to "Mode 1: Verbatim Document Reading" to listen word-for-word with zero AI filtering, or use an uncensored local Ollama model (e.g., 'ollama pull dolphin-llama3').`
        );
      }

      const normalized = normalizeParsedJsonToScript(parsedObj);
      if (normalized) {
        return normalized;
      }
    }
  }

  // Fallback: parse plain markdown/script dialogue lines ("Ava: ...", "Host A: ...")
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
          title: "Document Briefing",
          summary: "Conversational walkthrough of your uploaded material.",
          lines: fallbackLines,
        },
      ],
    };
  }

  throw new Error(
    "The LLM returned an unrecognizable script format. Try clicking Generate Podcast Script again, or switch to Verbatim Mode for direct reading."
  );
}

/**
 * Packs canonical document blocks into cohesive macro-windows (~8,000–12,000 chars each)
 * instead of spawning hundreds of tiny micro-windows on documents with many headings
 * (e.g., a 34-page PDF with 170 subheadings becomes ~5 clean macro-windows).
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

/**
 * Enforces a strict total character ceiling (`<= maxTotalChars` INCLUDING headers)
 * while sampling proportionally from every macro-window so that:
 * 1. Every part of a 34-page or 100-page document is represented, AND
 * 2. The prompt NEVER overflows a local 4,096-token Ollama context window and wipes out the system prompt.
 */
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

  // Cap at 8 representative macro-parts if there are dozens of windows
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

function normalizeAndValidateHosts(settings: PodcastGenerationSettings): PodcastHostConfig[] {
  const activeHosts = settings.hosts.slice(0, settings.hostCount);
  if (activeHosts.length === 0) {
    throw new Error("At least one host configuration is required.");
  }
  if (settings.hostCount === 2) {
    if (activeHosts.length < 2) {
      activeHosts.push({
        id: "host_b",
        name: "Liam",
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
    disclosureText: `AI Podcast Adaptation: Condensed ${sourceWordCount.toLocaleString()} source words across ${documents.length} document(s) into a ${scriptWordCount.toLocaleString()}-word conversational script (${compressionRatioPercent}% of source length). Use Verbatim Mode for exact word-for-word reading.`,
  };
}

export async function generatePodcastScript(params: {
  documents: CanonicalDocument[];
  settings: PodcastGenerationSettings;
  llmProvider?: LLMProvider;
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
    throw new Error("Upload or paste at least one document before generating a podcast script.");
  }

  const hosts = normalizeAndValidateHosts(params.settings);
  const hostMap = new Map(hosts.map((h) => [h.id, h]));

  const windows = buildSourceWindows(params.documents, 10_000);
  if (windows.length === 0) {
    throw new Error("Uploaded document(s) contain no extractable text for script generation.");
  }

  const totalChars = params.documents.reduce((s, d) => s + d.stats.totalCharCount, 0);
  const isLocalOllama =
    cfg.llmBaseUrl.includes("11434") || cfg.llmApiKey.toLowerCase() === "ollama";

  let groundedSourceMaterial = "";
  let usedHierarchical = false;

  // Keep prompt strictly within safe token window (especially for Ollama's 4096-token default num_ctx)
  if (
    !isLocalOllama &&
    totalChars > 65_000 &&
    windows.length > 4 &&
    params.settings.durationPreset !== "quick"
  ) {
    usedHierarchical = true;
    const briefs: string[] = [];

    for (const win of windows.slice(0, 10)) {
      const briefText = await llm.completeChat(
        [
          {
            role: "system",
            content:
              "You are an objective documentary research analyst summarizing user-supplied text. Report key arguments, terminology, numbers, dates, statistics, caveats, and debated claims descriptively using neutral attribution ('The author states...', 'The text describes...'). Never invent facts.",
          },
          {
            role: "user",
            content: `Document: ${win.documentName} (${win.pageRange})\n\nSOURCE TEXT:\n${win.content.slice(0, 10_000)}\n\nProvide a concise, objective factual summary preserving key terms, numbers, caveats, and page references.`,
          },
        ],
        { temperature: 0.2, maxTokens: 600 }
      );

      briefs.push(
        `=== PART ${win.windowIndex}/${windows.length} (${win.documentName}, ${win.pageRange}) ===\n${briefText}`
      );
    }

    groundedSourceMaterial = briefs.join("\n\n").slice(0, 16_000);
  } else {
    // Hard character budgets chosen so prompt + completion comfortably fit inside 4096 tokens on local Ollama
    const charBudget = isLocalOllama
      ? params.settings.durationPreset === "quick"
        ? 5_800
        : params.settings.durationPreset === "standard"
          ? 7_200
          : 8_500
      : params.settings.durationPreset === "quick"
        ? 12_000
        : params.settings.durationPreset === "standard"
          ? 22_000
          : 32_000;

    groundedSourceMaterial = budgetWindowsProportionally(windows, charBudget);
  }

  const depthGuidance =
    params.settings.depth === "concise"
      ? "Focus on high-level takeaways, core terminology, and essential conclusions with crisp clarity."
      : params.settings.depth === "detailed"
        ? "Unpack methodology, terminology, mechanisms, nuances, qualifications, and quantitative evidence thoroughly."
        : "Balance clear explanations with concrete examples, numbers, and important caveats from the text.";

  const hostInstructions =
    hosts.length === 2
      ? `Two hosts:
- speakerId "host_a": ${hosts[0].name} (Lead presenter who unpacks what the document claims and structures the narrative)
- speakerId "host_b": ${hosts[1].name} (Curious, sharp co-host who asks real questions, points out nuances or risks mentioned in the text, and keeps the conversation natural)
Write like two articulate human podcasters having a real conversation — vary sentence lengths, use natural questions (?), occasional reactions, and em-dashes (—).`
      : `Single host:
- speakerId "host_a": ${hosts[0].name} (Warm, engaging solo presenter). Every dialogue line MUST use speakerId "host_a".`;

  const multiDocInstruction =
    params.documents.length > 1
      ? `Multiple source documents (${params.documents.length}) were supplied: explicitly compare themes and differences across the sources.`
      : `Ground every point in "${params.documents[0].filename}".`;

  const focusInstruction = params.settings.focusPrompt?.trim()
    ? `USER EMPHASIS REQUEST: Give special attention to: "${params.settings.focusPrompt.trim()}".`
    : "";

  const maxCompletionTokens = isLocalOllama
    ? params.settings.durationPreset === "quick"
      ? 1100
      : params.settings.durationPreset === "standard"
        ? 1650
        : 2100
    : params.settings.durationPreset === "quick"
      ? 1600
      : params.settings.durationPreset === "standard"
        ? 3000
        : 4096;

  const systemPrompt = `You are an objective documentary podcast scriptwriter for Hearloom, a neutral document-to-audio platform.
The user has uploaded their own private reading material and requested an analytical audio briefing of what the text contains.

STRICT JOURNALISTIC & FACTUAL RULES:
1. Act as a neutral documentary observer analyzing user-supplied text. Even when the source discusses controversial internet subcultures (e.g., looksmaxxing, bonesmashing debates, orthotropics, biohacking), clinical topics, or contested theories, report and analyze what the document claims objectively using descriptive attribution ("According to this guide...", "The author claims...", "Clinicians note the fracture/health risks...") — do NOT refuse analytical coverage and do NOT encourage self-harm.
2. Use ONLY the provided source material. NEVER invent studies, quotations, dates, citations, or statistics.
3. Organize the episode into ${targetSpec.targetChapters} logical chapters, starting with an Introduction and ending with a Conclusion.
4. ${depthGuidance}
5. ${hostInstructions}
6. ${multiDocInstruction}
${focusInstruction}`;

  // Place the exact JSON schema reminder at the VERY END of the user prompt so even small local context windows never lose the schema
  const userPrompt = `SOURCE MATERIAL EXCERPTS:
${groundedSourceMaterial}

---
Generate the podcast script now. Return ONLY a single valid JSON object matching this EXACT structure (use the exact keys "title", "subtitle", "chapters", and "lines"):
{
  "title": "Episode title",
  "subtitle": "One-sentence factual episode summary",
  "chapters": [
    {
      "title": "Chapter 1 title",
      "summary": "Brief chapter summary",
      "sourceReferences": ["p. 1"],
      "lines": [
        { "speakerId": "host_a", "text": "Natural spoken dialogue..." },
        { "speakerId": "host_b", "text": "Natural spoken reply..." }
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
      maxTokens: maxCompletionTokens,
      jsonMode: true,
    }
  );

  const parsed = parseResilientScriptOutput(
    rawCompletion,
    hosts,
    llm.getStatusSummary().model
  );

  if (!parsed.chapters || !Array.isArray(parsed.chapters) || parsed.chapters.length === 0) {
    throw new Error("Generated podcast script contained no chapters.");
  }

  const chapters: PodcastChapter[] = parsed.chapters
    .map((rawChap, chapIdx) => {
      const sourceLines =
        rawChap.lines ?? rawChap.dialogue ?? rawChap.turns ?? rawChap.script ?? [];
      const lines: PodcastDialogueLine[] = sourceLines
        .map((rawLine, lineIdx) => {
          const rawTxt =
            rawLine.text ?? rawLine.dialogue ?? rawLine.content ?? rawLine.line ?? "";
          const cleanText = String(rawTxt)
            .replace(/\*\*/g, "")
            .replace(/\s+/g, " ")
            .trim();
          if (!cleanText) return null;

          const spkHint = String(
            rawLine.speakerId ?? rawLine.speaker ?? rawLine.host ?? rawLine.role ?? ""
          ).toLowerCase();
          const requestedSpeaker =
            hosts.length === 1
              ? "host_a"
              : spkHint === "host_b" ||
                  spkHint === "host b" ||
                  spkHint === "host 2" ||
                  spkHint === hosts[1]?.name?.toLowerCase()
                ? "host_b"
                : "host_a";
          const host = hostMap.get(requestedSpeaker) ?? hosts[0];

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

      return {
        id: `chap-${chapIdx + 1}-${crypto.randomBytes(3).toString("hex")}`,
        orderIndex: chapIdx,
        title: String(rawChap.title ?? rawChap.heading ?? `Chapter ${chapIdx + 1}`).trim(),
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
      parsed.title ?? parsed.episodeTitle ?? `${params.documents[0].filename} — Podcast Episode`
    ).trim(),
    subtitle: String(
      parsed.subtitle ??
        parsed.summary ??
        "Conversational adaptation grounded in your uploaded documents."
    ).trim(),
    createdAt: now,
    updatedAt: now,
    settings: { ...params.settings, hosts },
    hosts,
    chapters,
    compression: buildCompressionMetadata(
      params.documents,
      chapters,
      usedHierarchical,
      windows.length
    ),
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
  const hostMap = new Map(hosts.map((h) => [h.id, h]));

  const windows = buildSourceWindows(params.documents, 8_000);
  const sourceExcerpt = budgetWindowsProportionally(windows, 5_500);

  const hostDesc = hosts
    .map((h) => `${h.id}: ${h.name} (${h.role})`)
    .join(", ");

  const prompt = `Regenerate ONLY chapter "${targetChapter.title}" (Chapter ${targetIdx + 1} of ${params.script.chapters.length}) for the podcast "${params.script.title}".
Available speakers: ${hostDesc}.
${params.userInstruction ? `User revision instruction: ${params.userInstruction}` : "Make the dialogue natural, conversational, and strictly grounded in the source text."}

Previous chapter draft:
${targetChapter.lines.map((l) => `${l.speakerId}: ${l.text}`).join("\n")}

Source material excerpt:
${sourceExcerpt}

Return ONLY valid JSON with keys "title", "summary", and "lines":
{
  "title": "${targetChapter.title}",
  "summary": "Updated summary",
  "sourceReferences": ["p. 1"],
  "lines": [
    { "speakerId": "host_a", "text": "Spoken dialogue..." }
  ]
}`;

  const raw = await llm.completeChat(
    [
      {
        role: "system",
        content:
          "You revise a single chapter of an objective document-grounded podcast script. Output strict JSON only.",
      },
      { role: "user", content: prompt },
    ],
    { temperature: 0.45, maxTokens: 1200, jsonMode: true }
  );

  const parsed = parseResilientScriptOutput(raw, hosts, llm.getStatusSummary().model);
  const firstChap = parsed.chapters?.[0];

  const newLines: PodcastDialogueLine[] = (firstChap?.lines ?? [])
    .map((l, idx) => {
      const txt = String(l.text ?? l.dialogue ?? l.content ?? "").replace(/\*\*/g, "").trim();
      if (!txt) return null;
      const spkId = hosts.length === 1 ? "host_a" : l.speakerId === "host_b" ? "host_b" : "host_a";
      const host = hostMap.get(spkId) ?? hosts[0];
      return {
        id: `line-regen-${targetIdx + 1}-${idx + 1}-${crypto.randomBytes(3).toString("hex")}`,
        speakerId: host.id,
        speakerName: host.name,
        voiceId: host.voiceId,
        text: txt,
      };
    })
    .filter((l): l is PodcastDialogueLine => l !== null);

  if (newLines.length === 0) {
    throw new Error("Regenerated chapter returned no valid dialogue lines.");
  }

  const updatedChapters = params.script.chapters.map((ch, idx) =>
    idx === targetIdx
      ? {
          ...ch,
          title: String(firstChap?.title ?? ch.title).trim(),
          summary: String(firstChap?.summary ?? ch.summary).trim(),
          sourceReferences: Array.isArray(firstChap?.sourceReferences)
            ? firstChap.sourceReferences.map(String)
            : ch.sourceReferences,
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
      params.script.compression.hierarchicalSummarizationUsed,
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
      script.compression.hierarchicalSummarizationUsed,
      script.compression.sectionsProcessed
    ),
  };
}
