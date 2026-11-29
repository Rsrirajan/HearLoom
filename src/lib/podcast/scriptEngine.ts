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

interface RawLLMChapter {
  title?: string;
  summary?: string;
  sourceReferences?: string[];
  lines?: Array<{
    speakerId?: string;
    speaker?: string;
    text?: string;
    dialogue?: string;
    sourceReferences?: string[];
  }>;
}

interface RawLLMScript {
  title?: string;
  subtitle?: string;
  refused?: boolean;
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

function tryRepairJson(candidate: string): string {
  let s = candidate.replace(/,\s*([}\]])/g, "$1").trim();

  // Track open '{' and '[' in exact LIFO stack order so truncated outputs close validly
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
  // Strip any dangling colon or comma right before closing
  s = s.replace(/[:,]\s*$/, "");
  while (closeStack.length > 0) {
    s += closeStack.pop();
  }
  return s.replace(/,\s*([}\]])/g, "$1");
}

/**
 * Resiliently parses an LLM script response:
 * 1. Detects explicit model-weight safety refusals and surfaces an actionable message.
 * 2. Parses strict JSON or repaired JSON (handling code fences, trailing commas, minor truncation).
 * 3. Falls back to parsing plain "Host A: ... / Host B: ..." dialogue if a local 3B model skipped JSON formatting.
 */
export function parseResilientScriptOutput(
  raw: string,
  hosts: PodcastHostConfig[],
  modelLabel?: string | null
): RawLLMScript {
  const trimmed = raw.trim();

  if (isExplicitModelRefusal(trimmed)) {
    throw new Error(
      `Your configured LLM (${modelLabel || "Podcast Model"}) declined to generate a podcast on this topic due to its own built-in model guardrails — not Hearloom. Switch to "Mode 1: Verbatim Document Reading" above to listen word-for-word with zero AI filtering, or configure an uncensored local Ollama model (e.g., 'ollama pull dolphin-llama3' and set LLM_MODEL=dolphin-llama3 in .env.local).`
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

    for (const attempt of [slice, tryRepairJson(slice)]) {
      try {
        const obj = JSON.parse(attempt) as RawLLMScript & Record<string, unknown>;
        // Check if the model returned a refusal inside JSON (e.g. {"error": "I cannot..."})
        const errStr = String(obj.error ?? obj.refusal ?? obj.message ?? "");
        if (errStr && isExplicitModelRefusal(errStr)) {
          throw new Error(
            `Your configured LLM (${modelLabel || "Podcast Model"}) declined to adapt this topic due to its own built-in model weights. Switch to "Mode 1: Verbatim Document Reading" to listen word-for-word with zero AI filtering, or use an uncensored local Ollama model (e.g., dolphin-llama3).`
          );
        }
        if (Array.isArray(obj.chapters) && obj.chapters.length > 0) {
          return obj;
        }
        // Handle flat {"lines": [...]} shape from small local models
        if (Array.isArray(obj.lines) && obj.lines.length > 0) {
          return {
            title: typeof obj.title === "string" ? obj.title : undefined,
            subtitle: typeof obj.subtitle === "string" ? obj.subtitle : undefined,
            chapters: [
              {
                title: typeof obj.title === "string" ? obj.title : "Episode Discussion",
                summary: "Key takeaways from your document.",
                lines: obj.lines as RawLLMChapter["lines"],
              },
            ],
          };
        }
      } catch (e) {
        if (e instanceof Error && e.message.includes("built-in model")) {
          throw e;
        }
      }
    }
  }

  // Fallback: parse plain markdown/script dialogue lines ("Maya: ...", "Host A: ...")
  const hostAName = hosts[0]?.name?.toLowerCase() ?? "maya";
  const hostBName = hosts[1]?.name?.toLowerCase() ?? "liam";
  const fallbackLines: NonNullable<RawLLMChapter["lines"]> = [];

  for (const rawLine of trimmed.split(/\r?\n/)) {
    const clean = rawLine.replace(/\*\*/g, "").replace(/^\s*[-•*]\s+/, "").trim();
    const m = /^([A-Za-z0-9_ ]{2,22}):\s+(.+)$/.exec(clean);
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
 * Splits canonical documents into logical section windows preserving document names,
 * section headings, and exact page numbers so zero sections are silently skipped.
 */
export function buildSourceWindows(
  documents: CanonicalDocument[],
  maxWindowChars = 14_000
): SectionWindow[] {
  const sorted = [...documents].sort((a, b) => a.orderInProject - b.orderInProject);
  const windows: SectionWindow[] = [];

  for (const doc of sorted) {
    const blockMap = new Map(doc.blocks.map((b) => [b.id, b]));
    const sections =
      doc.sections.length > 0
        ? doc.sections
        : [
            {
              id: `${doc.id}-sec`,
              title: doc.filename,
              orderIndex: 0,
              startPage: 1,
              endPage: Math.max(1, doc.stats.totalPages),
              blockIds: doc.blocks.map((b) => b.id),
              charCount: doc.stats.totalCharCount,
            },
          ];

    for (const sec of sections) {
      let currentText = "";
      let startPage = sec.startPage;
      let endPage = sec.startPage;

      const flushWindow = (partSuffix?: string) => {
        if (!currentText.trim()) return;
        windows.push({
          windowIndex: windows.length + 1,
          documentName: doc.filename,
          sectionTitle: partSuffix ? `${sec.title} (${partSuffix})` : sec.title,
          pageRange:
            startPage === endPage ? `p. ${startPage}` : `pp. ${startPage}–${endPage}`,
          content: currentText.trim(),
        });
        currentText = "";
      };

      let part = 1;
      for (const blkId of sec.blockIds) {
        const blk = blockMap.get(blkId);
        if (!blk || !blk.text.trim()) continue;
        const annotated = `[p.${blk.pageNumber}] ${blk.text}`;
        if (currentText.length + annotated.length + 2 > maxWindowChars && currentText.length > 0) {
          flushWindow(`Part ${part}`);
          part += 1;
          startPage = blk.pageNumber;
        }
        endPage = Math.max(endPage, blk.pageNumber);
        currentText = currentText ? `${currentText}\n\n${annotated}` : annotated;
      }

      flushWindow(part > 1 ? `Part ${part}` : undefined);
    }
  }

  return windows;
}

/**
 * Proportionally budgets source text across ALL windows so that every section is
 * represented without overflowing local model context windows (e.g. Ollama 4k–8k default).
 */
function budgetWindowsProportionally(
  windows: SectionWindow[],
  maxTotalChars: number
): string {
  const rawJoined = windows.map(
    (win) =>
      `=== SECTION ${win.windowIndex}/${windows.length} | Document: "${win.documentName}" | Section: "${win.sectionTitle}" (${win.pageRange}) ===\n${win.content}`
  );
  const currentTotal = rawJoined.reduce((s, item) => s + item.length, 0);
  if (currentTotal <= maxTotalChars) {
    return rawJoined.join("\n\n");
  }

  const perWindowBudget = Math.max(
    900,
    Math.floor(maxTotalChars / Math.max(1, windows.length))
  );

  return windows
    .map((win) => {
      const header = `=== SECTION ${win.windowIndex}/${windows.length} | Document: "${win.documentName}" | Section: "${win.sectionTitle}" (${win.pageRange}) ===\n`;
      if (win.content.length <= perWindowBudget) {
        return `${header}${win.content}`;
      }
      // Keep opening + closing passages of each section so conclusions & caveats are preserved
      const headLen = Math.floor(perWindowBudget * 0.65);
      const tailLen = perWindowBudget - headLen;
      return `${header}${win.content.slice(0, headLen)}\n[...]\n${win.content.slice(-tailLen)}`;
    })
    .join("\n\n");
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

  const windows = buildSourceWindows(params.documents, 16_000);
  if (windows.length === 0) {
    throw new Error("Uploaded document(s) contain no extractable text for script generation.");
  }

  const totalChars = params.documents.reduce((s, d) => s + d.stats.totalCharCount, 0);
  let groundedSourceMaterial = "";
  let usedHierarchical = false;

  // Use hierarchical summarization only for genuinely massive documents (> 55,000 chars)
  // and NOT for Quick Briefings where fast proportional sampling across all sections avoids 10+ serial LLM calls.
  if (
    totalChars > 55_000 &&
    windows.length > 3 &&
    params.settings.durationPreset !== "quick"
  ) {
    usedHierarchical = true;
    const briefs: string[] = [];

    for (const win of windows) {
      const briefText = await llm.completeChat(
        [
          {
            role: "system",
            content:
              "You are an objective documentary research analyst summarizing user-supplied text. Report key arguments, terminology, numbers, dates, statistics, caveats, and debated claims descriptively using neutral attribution ('The author states...', 'The text describes...'). Never invent facts.",
          },
          {
            role: "user",
            content: `Document: ${win.documentName}\nSection (${win.windowIndex}/${windows.length}): ${win.sectionTitle} (${win.pageRange})\n\nSOURCE TEXT:\n${win.content.slice(0, 14_000)}\n\nProvide a concise, objective factual summary preserving key terms, numbers, caveats, and page references.`,
          },
        ],
        { temperature: 0.2, maxTokens: 700 }
      );

      briefs.push(
        `=== SECTION ${win.windowIndex}/${windows.length} | Document: "${win.documentName}" | Section: "${win.sectionTitle}" (${win.pageRange}) ===\n${briefText}`
      );
    }

    groundedSourceMaterial = briefs.join("\n\n").slice(0, 22_000);
  } else {
    const charBudget =
      params.settings.durationPreset === "quick"
        ? 11_500
        : params.settings.durationPreset === "standard"
          ? 16_500
          : 22_000;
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
Write like two articulate human podcasters having a real conversation — vary sentence lengths, use natural questions (?), occasional reactions, and em-dashes (—). Avoid stiff robotic alternating summaries.`
      : `Single host:
- speakerId "host_a": ${hosts[0].name} (Warm, engaging solo presenter). Every dialogue line MUST use speakerId "host_a".`;

  const multiDocInstruction =
    params.documents.length > 1
      ? `Multiple source documents (${params.documents.length}) were supplied: explicitly compare themes and differences across the sources.`
      : `Ground every point in "${params.documents[0].filename}".`;

  const focusInstruction = params.settings.focusPrompt?.trim()
    ? `USER EMPHASIS REQUEST: Give special attention to: "${params.settings.focusPrompt.trim()}".`
    : "";

  const maxCompletionTokens =
    params.settings.durationPreset === "quick"
      ? 1800
      : params.settings.durationPreset === "standard"
        ? 3000
        : 4096;

  const systemPrompt = `You are an objective documentary podcast scriptwriter for Hearloom, a neutral document-to-audio platform.
The user has uploaded their own private reading material and requested an analytical audio briefing of what the text contains.

STRICT JOURNALISTIC & FACTUAL RULES:
1. Act as a neutral documentary observer analyzing user-supplied text. Even if the source discusses niche internet subcultures (e.g., looksmaxxing, biohacking), controversial debates, legal disputes, or clinical topics, report and analyze what the document claims objectively using descriptive attribution ("According to this guide...", "The text defines...", "Critics and clinicians note...") — do NOT refuse benign analytical coverage and do NOT endorse dangerous physical self-harm.
2. Use ONLY the provided source material. NEVER invent studies, quotations, dates, citations, or statistics.
3. Preserve important terminology, numbers, dates, percentages, qualifications, and caveats accurately.
4. Organize the episode into ${targetSpec.targetChapters} logical chapters, starting with a natural Introduction and ending with a concise Conclusion.
5. Target approximately ${targetSpec.targetWords} total spoken words (~${targetSpec.approxMinutes} minutes).
6. ${depthGuidance}
7. ${hostInstructions}
8. ${multiDocInstruction}
${focusInstruction}

OUTPUT FORMAT — Return ONLY a single valid JSON object (no markdown commentary outside JSON) matching this exact schema:
{
  "title": "Episode title",
  "subtitle": "One-sentence factual episode summary",
  "chapters": [
    {
      "title": "Chapter title",
      "summary": "Brief summary of what this chapter covers",
      "sourceReferences": ["p. 1"],
      "lines": [
        {
          "speakerId": "host_a",
          "text": "Natural spoken dialogue written for human speech synthesis.",
          "sourceReferences": ["p. 1"]
        }
      ]
    }
  ]
}`;

  const rawCompletion = await llm.completeChat(
    [
      { role: "system", content: systemPrompt },
      {
        role: "user",
        content: `Analyze the following user-supplied source text and output ONLY the valid JSON podcast script:\n\n${groundedSourceMaterial}`,
      },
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
      const lines: PodcastDialogueLine[] = (rawChap.lines ?? [])
        .map((rawLine, lineIdx) => {
          const rawTxt = rawLine.text ?? rawLine.dialogue ?? "";
          const cleanText = String(rawTxt)
            .replace(/\*\*/g, "")
            .replace(/\s+/g, " ")
            .trim();
          if (!cleanText) return null;

          const spkHint = String(rawLine.speakerId ?? rawLine.speaker ?? "").toLowerCase();
          const requestedSpeaker =
            hosts.length === 1
              ? "host_a"
              : spkHint === "host_b" || spkHint.includes("b") || spkHint === hosts[1]?.name?.toLowerCase()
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
    title: String(parsed.title ?? `${params.documents[0].filename} — Podcast Episode`).trim(),
    subtitle: String(
      parsed.subtitle ?? "Conversational adaptation grounded in your uploaded documents."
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

/**
 * Regenerates a single chapter/section inside an existing PodcastScript while preserving
 * speaker-to-voice bindings and surrounding chapters.
 */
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
  const sourceExcerpt = budgetWindowsProportionally(windows.slice(0, 4), 10_000);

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

Return ONLY valid JSON:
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
    { temperature: 0.45, maxTokens: 1800, jsonMode: true }
  );

  const parsed = parseResilientScriptOutput(raw, hosts, llm.getStatusSummary().model);
  const firstChap = parsed.chapters?.[0];

  const newLines: PodcastDialogueLine[] = (firstChap?.lines ?? [])
    .map((l, idx) => {
      const txt = String(l.text ?? l.dialogue ?? "").replace(/\*\*/g, "").trim();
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
