import crypto from "crypto";
import { CanonicalDocument } from "../canonical/types";
import { getAppConfig } from "../config";
import { defaultLLMProvider, LLMProvider } from "../llm/provider";
import { tryRepairJsonToObject } from "../podcast/scriptEngine";
import {
  BRIEFING_DURATION_TARGETS,
  BRIEFING_SECTION_ORDER,
  BriefingClaimCitation,
  BriefingSection,
  BriefingSectionType,
  BriefingSettings,
  BriefingSourceItem,
  ResearchBriefingScript,
} from "./types";

function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

export function buildSourceInventory(documents: CanonicalDocument[]): BriefingSourceItem[] {
  return [...documents]
    .sort((a, b) => a.orderInProject - b.orderInProject)
    .map((doc) => ({
      documentId: doc.id,
      filename: doc.filename,
      totalPages: Math.max(1, doc.stats.totalPages),
      wordCount: doc.stats.wordCount,
      charCount: doc.stats.totalCharCount,
      failedPages: [...doc.stats.failedPageNumbers],
    }));
}

/**
 * Formats multi-document canonical blocks with explicit [Document | p. X] anchors
 * and enforces a proportional character budget across all uploaded sources so no
 * document is silently dropped.
 */
export function buildGroundedBriefingContext(
  documents: CanonicalDocument[],
  maxTotalChars: number
): {
  contextText: string;
  sourceInventory: BriefingSourceItem[];
  extractionGapNotes: string[];
} {
  const sorted = [...documents].sort((a, b) => a.orderInProject - b.orderInProject);
  const sourceInventory = buildSourceInventory(sorted);
  const extractionGapNotes: string[] = [];

  for (const doc of sorted) {
    if (doc.stats.failedPageNumbers.length > 0) {
      extractionGapNotes.push(
        `Incomplete extraction in "${doc.filename}": page(s) ${doc.stats.failedPageNumbers.join(", ")} could not be extracted cleanly.`
      );
    }
    if (doc.stats.totalCharCount === 0) {
      extractionGapNotes.push(
        `No readable text extracted from "${doc.filename}".`
      );
    }
  }

  const perDocBudget = Math.max(
    900,
    Math.floor((maxTotalChars - sorted.length * 160) / Math.max(1, sorted.length))
  );

  const docChunks = sorted.map((doc, idx) => {
    const header = `=== SOURCE ${idx + 1}: "${doc.filename}" (${doc.stats.totalPages} page(s), ${doc.stats.wordCount} words) ===\n`;
    const formattedBlocks = doc.blocks
      .map((blk) => {
        const tag = `[${doc.filename} | p. ${blk.pageNumber}]`;
        return blk.type === "heading"
          ? `${tag} ## ${blk.text.trim()}`
          : `${tag} ${blk.text.trim()}`;
      })
      .join("\n\n");

    if (formattedBlocks.length <= perDocBudget) {
      return `${header}${formattedBlocks}`;
    }

    // Sample head, middle, and tail of long sources so conclusions and caveats stay intact
    const third = Math.floor((perDocBudget - 40) / 3);
    const midStart = Math.max(third, Math.floor(formattedBlocks.length / 2) - Math.floor(third / 2));
    const sampled = [
      formattedBlocks.slice(0, third),
      formattedBlocks.slice(midStart, midStart + third),
      formattedBlocks.slice(-third),
    ].join("\n\n[...]\n\n");

    return `${header}${sampled}`;
  });

  return {
    contextText: docChunks.join("\n\n").slice(0, maxTotalChars),
    sourceInventory,
    extractionGapNotes,
  };
}

function parsePageNumbersFromRef(ref: string): number[] {
  const pages: number[] = [];
  // Matches "p. 4", "pp. 4-6", "pages 12–15", "page 3"
  const rangeRe = /(?:pp?\.|pages?)\s*(\d+)(?:\s*[-–—]\s*(\d+))?/gi;
  let match: RegExpExecArray | null;
  while ((match = rangeRe.exec(ref)) !== null) {
    const start = Number.parseInt(match[1], 10);
    const end = match[2] ? Number.parseInt(match[2], 10) : start;
    if (Number.isFinite(start) && start > 0) {
      const boundedEnd = Math.min(start + 50, Math.max(start, end));
      for (let p = start; p <= boundedEnd; p += 1) {
        pages.push(p);
      }
    }
  }
  return Array.from(new Set(pages));
}

function matchDocumentForReference(
  ref: string,
  documents: CanonicalDocument[]
): CanonicalDocument | null {
  const lowerRef = ref.toLowerCase();
  // Exact or stem filename match
  for (const doc of documents) {
    const full = doc.filename.toLowerCase();
    const stem = full.replace(/\.[^.]+$/, "");
    if (lowerRef.includes(full) || (stem.length >= 3 && lowerRef.includes(stem))) {
      return doc;
    }
  }
  // Handle "Source 1" / "Document 1" / "Report 1" index references
  const idxMatch = /\b(?:source|document|doc|report)\s*#?\s*(\d+)\b/i.exec(ref);
  if (idxMatch) {
    const idx = Number.parseInt(idxMatch[1], 10) - 1;
    if (idx >= 0 && idx < documents.length) {
      return documents[idx];
    }
  }
  // If only 1 document exists, the ref does not name another file, and gives page number(s), attribute to that document
  const namesExplicitFile = /\.[a-z0-9]{2,5}\b/i.test(ref);
  if (documents.length === 1 && !namesExplicitFile && parsePageNumbersFromRef(ref).length > 0) {
    return documents[0];
  }
  return null;
}

/**
 * Validates every citation emitted by the LLM against the actual uploaded documents
 * and page counts. Any citation referencing an unknown document or out-of-range page
 * is explicitly flagged as unverified rather than presented as authoritative.
 */
export function validateSourceAttribution(
  sections: BriefingSection[],
  documents: CanonicalDocument[]
): {
  verifiedCitations: BriefingClaimCitation[];
  unverifiedNotes: string[];
  sanitizedSections: BriefingSection[];
} {
  const sortedDocs = [...documents].sort((a, b) => a.orderInProject - b.orderInProject);
  const verifiedCitations: BriefingClaimCitation[] = [];
  const unverifiedNotes: string[] = [];

  const sanitizedSections = sections.map((sec) => {
    const keptRefs: string[] = [];
    const secMissingNotes = [...sec.missingEvidenceNotes];

    for (const rawRef of sec.sourceReferences) {
      const ref = rawRef.trim();
      if (!ref) continue;

      const matchedDoc = matchDocumentForReference(ref, sortedDocs);
      const pages = parsePageNumbersFromRef(ref);

      if (!matchedDoc) {
        verifiedCitations.push({
          citationText: ref,
          documentName: null,
          pageNumbers: pages,
          verifiedInSource: false,
          reason: "Referenced source does not match any uploaded document.",
        });
        unverifiedNotes.push(
          `Excluded unverified citation in "${sec.title}": "${ref}" (does not match any uploaded document).`
        );
        continue;
      }

      const maxPages = Math.max(1, matchedDoc.stats.totalPages);
      const invalidPages = pages.filter((p) => p < 1 || p > maxPages);
      if (invalidPages.length > 0) {
        verifiedCitations.push({
          citationText: ref,
          documentName: matchedDoc.filename,
          pageNumbers: pages,
          verifiedInSource: false,
          reason: `Page(s) ${invalidPages.join(", ")} exceed "${matchedDoc.filename}" (${maxPages} page(s)).`,
        });
        unverifiedNotes.push(
          `Excluded out-of-range page citation in "${sec.title}": "${ref}" ("${matchedDoc.filename}" has ${maxPages} page(s)).`
        );
        continue;
      }

      verifiedCitations.push({
        citationText: ref,
        documentName: matchedDoc.filename,
        pageNumbers: pages.length > 0 ? pages : [1],
        verifiedInSource: true,
      });
      keptRefs.push(ref);
    }

    return {
      ...sec,
      sourceReferences: keptRefs,
      missingEvidenceNotes: secMissingNotes,
    };
  });

  return {
    verifiedCitations,
    unverifiedNotes: Array.from(new Set(unverifiedNotes)),
    sanitizedSections,
  };
}

interface RawBriefingSectionInput {
  sectionType?: string;
  type?: string;
  title?: string;
  keyPoints?: string[];
  bullets?: string[];
  spokenText?: string;
  text?: string;
  narrative?: string;
  sourceReferences?: string[];
  citations?: string[];
  missingEvidenceNotes?: string[];
  gaps?: string[];
}

interface RawBriefingPayload {
  title?: string;
  subtitle?: string;
  sections?: RawBriefingSectionInput[];
  unverifiedOrMissingNotes?: string[];
  missingEvidenceNotes?: string[];
}

function normalizeSectionType(rawType: string | undefined, title: string, fallbackIdx: number): BriefingSectionType {
  const candidate = `${rawType ?? ""} ${title}`.toLowerCase();
  if (candidate.includes("executive") || candidate.includes("summary") || candidate.includes("overview")) {
    return "executive_summary";
  }
  if (candidate.includes("finding") || candidate.includes("evidence") && !candidate.includes("missing") && !candidate.includes("conflict")) {
    return "key_findings";
  }
  if (candidate.includes("implication") || candidate.includes("takeaway") || candidate.includes("recommendation")) {
    return "implications";
  }
  if (candidate.includes("counterargument") || candidate.includes("conflict") || candidate.includes("opposing") || candidate.includes("debate")) {
    return "counterarguments";
  }
  if (candidate.includes("uncertaint") || candidate.includes("missing") || candidate.includes("gap") || candidate.includes("limitation")) {
    return "uncertainties";
  }
  if (candidate.includes("reference") || candidate.includes("citation") || candidate.includes("bibliography") || candidate.includes("sources")) {
    return "source_references";
  }
  return BRIEFING_SECTION_ORDER[Math.min(fallbackIdx, BRIEFING_SECTION_ORDER.length - 1)].type;
}

export function parseBriefingModelOutput(raw: string): RawBriefingPayload {
  const trimmed = raw.trim();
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
      const sections = Array.isArray(parsedObj.sections)
        ? (parsedObj.sections as RawBriefingSectionInput[])
        : Array.isArray(parsedObj.chapters)
          ? (parsedObj.chapters as RawBriefingSectionInput[])
          : undefined;

      if (sections && sections.length > 0) {
        return {
          title: typeof parsedObj.title === "string" ? parsedObj.title : undefined,
          subtitle: typeof parsedObj.subtitle === "string" ? parsedObj.subtitle : undefined,
          sections,
          unverifiedOrMissingNotes: Array.isArray(parsedObj.unverifiedOrMissingNotes)
            ? parsedObj.unverifiedOrMissingNotes.map(String)
            : Array.isArray(parsedObj.missingEvidenceNotes)
              ? parsedObj.missingEvidenceNotes.map(String)
              : undefined,
        };
      }
    }
  }

  throw new Error(
    "The LLM returned an invalid research briefing structure. Try regenerating the briefing or verify your configured LLM model."
  );
}

function buildAuthoritativeSourceReferenceSection(
  documents: CanonicalDocument[],
  existingSection?: BriefingSection
): BriefingSection {
  const sorted = [...documents].sort((a, b) => a.orderInProject - b.orderInProject);
  const docRefs = sorted.map((doc) =>
    doc.stats.totalPages > 1
      ? `${doc.filename} (pp. 1–${doc.stats.totalPages})`
      : `${doc.filename} (p. 1)`
  );

  const spokenList = sorted
    .map((doc, idx) => {
      const pageLabel =
        doc.stats.totalPages === 1 ? "1 page" : `${doc.stats.totalPages} pages`;
      return `Source ${idx + 1}: ${doc.filename}, covering ${pageLabel} and ${doc.stats.wordCount.toLocaleString()} words.`;
    })
    .join(" ");

  const mergedSpoken =
    existingSection?.spokenText?.trim() ||
    `This briefing was synthesized strictly from ${sorted.length} uploaded source document(s). ${spokenList} Review the written source references in this workspace to inspect exact pages for any claim.`;

  return {
    id: existingSection?.id ?? `bsec-source_references-${crypto.randomBytes(3).toString("hex")}`,
    sectionType: "source_references",
    orderIndex: 5,
    title: existingSection?.title || "Source References",
    keyPoints: existingSection?.keyPoints?.length ? existingSection.keyPoints : docRefs,
    spokenText: mergedSpoken,
    sourceReferences:
      existingSection?.sourceReferences?.length ? existingSection.sourceReferences : docRefs,
    missingEvidenceNotes: existingSection?.missingEvidenceNotes ?? [],
  };
}

export async function generateResearchBriefingScript(params: {
  documents: CanonicalDocument[];
  settings: BriefingSettings;
  llmProvider?: LLMProvider;
  onProgress?: (info: { message: string; percent: number }) => Promise<void> | void;
}): Promise<ResearchBriefingScript> {
  if (params.documents.length === 0) {
    throw new Error("Upload or paste at least one document before generating a research briefing.");
  }

  const totalChars = params.documents.reduce((sum, d) => sum + d.stats.totalCharCount, 0);
  if (totalChars === 0) {
    throw new Error("Uploaded document(s) contain no readable text for briefing generation.");
  }

  const cfg = getAppConfig();
  const llm = params.llmProvider ?? defaultLLMProvider;
  const targetSpec = BRIEFING_DURATION_TARGETS[params.settings.durationPreset];
  const isLocalOllama =
    cfg.llmBaseUrl.includes("11434") || cfg.llmApiKey.toLowerCase() === "ollama";

  const charBudget = isLocalOllama
    ? params.settings.durationPreset === "focused"
      ? 6_500
      : 8_200
    : params.settings.durationPreset === "focused"
      ? 14_000
      : 26_000;

  await params.onProgress?.({
    message: `Preparing grounded source index across ${params.documents.length} document(s)…`,
    percent: 12,
  });

  const { contextText, sourceInventory, extractionGapNotes } =
    buildGroundedBriefingContext(params.documents, charBudget);

  const focusInstruction = params.settings.focusPrompt?.trim()
    ? `CLIENT / ANALYST FOCUS REQUEST: "${params.settings.focusPrompt.trim()}". If the uploaded sources do NOT contain evidence addressing part of this focus request, explicitly state that the evidence is missing in the Uncertainties & Missing Evidence section.`
    : "";

  const systemPrompt = `You are a senior research analyst producing a private, source-backed executive audio briefing for an independent consultant or boutique advisory firm.

STRICT ANALYTICAL & ANTI-HALLUCINATION RULES:
1. USE ONLY THE UPLOADED SOURCE MATERIAL BELOW. NEVER invent studies, numbers, dates, percentages, company names, citations, or facts.
2. IF EVIDENCE IS MISSING, INCOMPLETE, OR NOT IN THE SOURCES: explicitly say "The uploaded sources do not provide evidence on [topic]" or "Evidence is missing for...". Never guess or extrapolate.
3. PRESERVE EXACT NUMBERS, QUALIFICATIONS, AND CONFLICTING EVIDENCE: retain sample sizes, timeframes, percentages, conditions, and disagreements between sources accurately.
4. TRACEABILITY: Every section MUST include a "sourceReferences" array citing the exact uploaded filename and page number(s) (e.g., "Report_A.pdf p. 4" or "Report_B.pdf pp. 12-15") matching the [Filename | p. X] tags in the source text.
5. SINGLE PROFESSIONAL NARRATOR VOICE: Write "spokenText" as crisp, authoritative, natural spoken prose suitable for a single senior briefing narrator (~${targetSpec.targetWords} total words across all sections for a ${targetSpec.approxMinutes}-minute briefing). Avoid markdown formatting inside "spokenText".
6. INCLUDE ALL 6 REQUIRED SECTIONS in exact order:
   - "executive_summary" (Executive Summary)
   - "key_findings" (Key Findings)
   - "implications" (Strategic Implications)
   - "counterarguments" (Counterarguments & Conflicting Evidence)
   - "uncertainties" (Uncertainties & Missing Evidence)
   - "source_references" (Source References)
${focusInstruction}`;

  const userPrompt = `UPLOADED SOURCES:
${contextText}

---
Return ONLY a single valid JSON object matching this EXACT schema:
{
  "title": "Concise, professional research briefing title",
  "subtitle": "One-sentence scope summary naming the number of sources analyzed",
  "unverifiedOrMissingNotes": ["Any explicit evidence gaps or missing data noticed across the sources"],
  "sections": [
    {
      "sectionType": "executive_summary",
      "title": "Executive Summary",
      "keyPoints": ["Concise bullet point 1", "Concise bullet point 2"],
      "spokenText": "Full single-narrator spoken paragraphs for this section citing sources naturally by name and page...",
      "sourceReferences": ["exact_filename.pdf p. 1"],
      "missingEvidenceNotes": []
    },
    { "sectionType": "key_findings", "title": "Key Findings", "keyPoints": [], "spokenText": "...", "sourceReferences": [], "missingEvidenceNotes": [] },
    { "sectionType": "implications", "title": "Strategic Implications", "keyPoints": [], "spokenText": "...", "sourceReferences": [], "missingEvidenceNotes": [] },
    { "sectionType": "counterarguments", "title": "Counterarguments & Conflicting Evidence", "keyPoints": [], "spokenText": "...", "sourceReferences": [], "missingEvidenceNotes": [] },
    { "sectionType": "uncertainties", "title": "Uncertainties & Missing Evidence", "keyPoints": [], "spokenText": "...", "sourceReferences": [], "missingEvidenceNotes": ["State explicitly if evidence is missing."] },
    { "sectionType": "source_references", "title": "Source References", "keyPoints": [], "spokenText": "...", "sourceReferences": [], "missingEvidenceNotes": [] }
  ]
}`;

  await params.onProgress?.({
    message: "Synthesizing structured findings, counterarguments & citations…",
    percent: 28,
  });

  const rawCompletion = await llm.completeChat(
    [
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ],
    {
      temperature: 0.25,
      maxTokens: isLocalOllama ? 2200 : 4096,
      jsonMode: true,
    }
  );

  const parsed = parseBriefingModelOutput(rawCompletion);
  const rawSections = parsed.sections ?? [];

  // Map returned sections by type and ensure all 6 required sections are always present in canonical order
  const byType = new Map<BriefingSectionType, BriefingSection>();

  rawSections.forEach((rawSec, idx) => {
    const title = String(rawSec.title ?? "").trim();
    const secType = normalizeSectionType(rawSec.sectionType ?? rawSec.type, title, idx);
    const spokenText = String(rawSec.spokenText ?? rawSec.text ?? rawSec.narrative ?? "")
      .replace(/\*\*/g, "")
      .replace(/\s+/g, " ")
      .trim();

    if (!spokenText && (!rawSec.keyPoints || rawSec.keyPoints.length === 0)) {
      return;
    }

    const keyPoints = Array.isArray(rawSec.keyPoints)
      ? rawSec.keyPoints.map((k) => String(k).trim()).filter(Boolean)
      : Array.isArray(rawSec.bullets)
        ? rawSec.bullets.map((k) => String(k).trim()).filter(Boolean)
        : [];

    const refs = Array.isArray(rawSec.sourceReferences)
      ? rawSec.sourceReferences.map(String)
      : Array.isArray(rawSec.citations)
        ? rawSec.citations.map(String)
        : [];

    const gaps = Array.isArray(rawSec.missingEvidenceNotes)
      ? rawSec.missingEvidenceNotes.map(String)
      : Array.isArray(rawSec.gaps)
        ? rawSec.gaps.map(String)
        : [];

    if (!byType.has(secType)) {
      byType.set(secType, {
        id: `bsec-${secType}-${crypto.randomBytes(3).toString("hex")}`,
        sectionType: secType,
        orderIndex: idx,
        title:
          title ||
          BRIEFING_SECTION_ORDER.find((s) => s.type === secType)?.defaultTitle ||
          "Section",
        keyPoints,
        spokenText: spokenText || keyPoints.join(" "),
        sourceReferences: refs,
        missingEvidenceNotes: gaps,
      });
    }
  });

  const orderedSections: BriefingSection[] = BRIEFING_SECTION_ORDER.map((spec, idx) => {
    if (spec.type === "source_references") {
      return buildAuthoritativeSourceReferenceSection(
        params.documents,
        byType.get("source_references")
      );
    }

    const existing = byType.get(spec.type);
    if (existing) {
      return { ...existing, orderIndex: idx };
    }

    const fallbackText =
      spec.type === "counterarguments"
        ? "The uploaded source documents did not present explicit counterarguments or conflicting datasets on this topic."
        : spec.type === "uncertainties"
          ? "The uploaded sources do not provide sufficient evidence to resolve all open questions; additional primary data is required."
          : `No additional source-backed details were returned for ${spec.defaultTitle}.`;

    return {
      id: `bsec-${spec.type}-${crypto.randomBytes(3).toString("hex")}`,
      sectionType: spec.type,
      orderIndex: idx,
      title: spec.defaultTitle,
      keyPoints: [fallbackText],
      spokenText: fallbackText,
      sourceReferences: [],
      missingEvidenceNotes:
        spec.type === "uncertainties" || spec.type === "counterarguments"
          ? [fallbackText]
          : [],
    };
  });

  const validation = validateSourceAttribution(orderedSections, params.documents);

  const combinedNotes = Array.from(
    new Set([
      ...extractionGapNotes,
      ...(parsed.unverifiedOrMissingNotes ?? []),
      ...validation.unverifiedNotes,
      ...validation.sanitizedSections.flatMap((s) => s.missingEvidenceNotes),
    ])
  ).filter(Boolean);

  const wordCount = validation.sanitizedSections.reduce(
    (sum, s) => sum + countWords(s.spokenText),
    0
  );
  const estimatedDurationMinutes = Math.max(1, Math.round((wordCount / 145) * 10) / 10);
  const now = new Date().toISOString();

  return {
    id: crypto.randomUUID(),
    mode: "briefing",
    title:
      String(parsed.title ?? "").trim() ||
      `${params.documents[0].filename.replace(/\.[^.]+$/, "")} — Research Briefing`,
    subtitle:
      String(parsed.subtitle ?? "").trim() ||
      `Source-backed executive briefing synthesized across ${params.documents.length} uploaded document(s).`,
    createdAt: now,
    updatedAt: now,
    settings: params.settings,
    sourceInventory,
    sections: validation.sanitizedSections,
    verifiedCitations: validation.verifiedCitations,
    unverifiedOrMissingNotes: combinedNotes,
    wordCount,
    estimatedDurationMinutes,
  };
}

export async function regenerateBriefingSection(params: {
  documents: CanonicalDocument[];
  briefing: ResearchBriefingScript;
  sectionId: string;
  userInstruction?: string;
  llmProvider?: LLMProvider;
}): Promise<ResearchBriefingScript> {
  const llm = params.llmProvider ?? defaultLLMProvider;
  const targetIdx = params.briefing.sections.findIndex((s) => s.id === params.sectionId);
  if (targetIdx === -1) {
    throw new Error(`Briefing section "${params.sectionId}" not found.`);
  }

  const target = params.briefing.sections[targetIdx];
  const { contextText } = buildGroundedBriefingContext(params.documents, 7_000);

  const prompt = `Revise ONLY the "${target.title}" (${target.sectionType}) section of the research briefing "${params.briefing.title}".
${params.userInstruction ? `Analyst revision instruction: ${params.userInstruction}` : "Strengthen factual clarity, preserve exact numbers/qualifications, and cite uploaded sources accurately."}

Previous spoken draft:
${target.spokenText}

Uploaded Sources:
${contextText}

Return ONLY valid JSON:
{
  "sections": [
    {
      "sectionType": "${target.sectionType}",
      "title": "${target.title}",
      "keyPoints": ["Updated point 1"],
      "spokenText": "Revised crisp single-narrator spoken prose citing real sources...",
      "sourceReferences": ["filename.pdf p. 1"],
      "missingEvidenceNotes": []
    }
  ]
}`;

  const raw = await llm.completeChat(
    [
      {
        role: "system",
        content:
          "You revise a single section of a source-backed research briefing. Never invent citations or facts; if evidence is missing, state so explicitly. Output strict JSON only.",
      },
      { role: "user", content: prompt },
    ],
    { temperature: 0.25, maxTokens: 1400, jsonMode: true }
  );

  const parsed = parseBriefingModelOutput(raw);
  const first = parsed.sections?.[0];
  const revisedText = String(first?.spokenText ?? first?.text ?? "")
    .replace(/\*\*/g, "")
    .trim();

  if (!revisedText) {
    throw new Error("Regenerated briefing section contained no spoken text.");
  }

  const updatedSections = params.briefing.sections.map((sec, idx) =>
    idx === targetIdx
      ? {
          ...sec,
          title: String(first?.title ?? sec.title).trim(),
          keyPoints: Array.isArray(first?.keyPoints)
            ? first.keyPoints.map(String).filter(Boolean)
            : sec.keyPoints,
          spokenText: revisedText,
          sourceReferences: Array.isArray(first?.sourceReferences)
            ? first.sourceReferences.map(String)
            : sec.sourceReferences,
          missingEvidenceNotes: Array.isArray(first?.missingEvidenceNotes)
            ? first.missingEvidenceNotes.map(String)
            : sec.missingEvidenceNotes,
        }
      : sec
  );

  return syncBriefingMetadata(
    { ...params.briefing, sections: updatedSections },
    params.documents
  );
}

export function syncBriefingMetadata(
  briefing: ResearchBriefingScript,
  documents: CanonicalDocument[]
): ResearchBriefingScript {
  const cleanedSections = briefing.sections
    .map((sec, idx) => ({
      ...sec,
      orderIndex: idx,
      title: sec.title.trim() || "Section",
      spokenText: sec.spokenText.trim(),
      keyPoints: sec.keyPoints.map((k) => k.trim()).filter(Boolean),
    }))
    .filter((s) => s.spokenText.length > 0);

  const validation = validateSourceAttribution(cleanedSections, documents);
  const sourceInventory = buildSourceInventory(documents);
  const wordCount = validation.sanitizedSections.reduce(
    (sum, s) => sum + countWords(s.spokenText),
    0
  );
  const estimatedDurationMinutes = Math.max(1, Math.round((wordCount / 145) * 10) / 10);

  const extractionGaps = sourceInventory
    .filter((s) => s.failedPages.length > 0)
    .map(
      (s) =>
        `Incomplete extraction in "${s.filename}": page(s) ${s.failedPages.join(", ")} could not be extracted cleanly.`
    );

  return {
    ...briefing,
    updatedAt: new Date().toISOString(),
    sourceInventory,
    sections: validation.sanitizedSections,
    verifiedCitations: validation.verifiedCitations,
    unverifiedOrMissingNotes: Array.from(
      new Set([
        ...extractionGaps,
        ...validation.unverifiedNotes,
        ...validation.sanitizedSections.flatMap((s) => s.missingEvidenceNotes),
      ])
    ),
    wordCount,
    estimatedDurationMinutes,
  };
}
