/**
 * ============================================================================
 * CRITICAL ARCHITECTURAL INVARIANT — VERBATIM DOCUMENT READING PIPELINE
 * ============================================================================
 * 1. DO NOT import or call any LLM provider in this module.
 * 2. DO NOT impose subject-matter editorial content filtering, censoring,
 *    sanitization, summarization, rewriting, or passage omission.
 * 3. Preserve original document text, punctuation, headings, page order,
 *    and section boundaries faithfully across arbitrarily long documents.
 * ============================================================================
 */

import { CanonicalDocument } from "../canonical/types";

export interface VerbatimChapterPlan {
  id: string;
  title: string;
  orderIndex: number;
  sourceDocumentId: string;
  sourceDocumentName: string;
  startPage: number;
  endPage: number;
  segmentIds: string[];
}

export interface VerbatimSpeechSegment {
  id: string;
  orderIndex: number;
  chapterId: string;
  speakerId: "narrator";
  speakerName: string;
  voiceId: string;
  sourceDocumentId: string;
  pageNumber: number;
  blockType: string;
  text: string;
  pauseAfterMs: number;
}

export interface VerbatimReadingPlan {
  mode: "verbatim";
  title: string;
  voiceId: string;
  speed: number;
  chapters: VerbatimChapterPlan[];
  segments: VerbatimSpeechSegment[];
  verification: {
    documentCount: number;
    totalPages: number;
    sourceNonWhitespaceChars: number;
    plannedNonWhitespaceChars: number;
    omittedChars: number;
    llmUsed: false;
    editorialFilteringApplied: false;
  };
}

function countNonWhitespace(str: string): number {
  return str.replace(/\s+/g, "").length;
}

/**
 * Deterministically splits a long paragraph/block into TTS-sized chunks on sentence
 * or clause boundaries while preserving 100% of original characters and wording.
 */
export function splitBlockDeterministically(text: string, maxChunkChars = 520): string[] {
  const trimmed = text.trim();
  if (!trimmed) return [];
  if (trimmed.length <= maxChunkChars) return [trimmed];

  // Split after sentence-ending punctuation while keeping punctuation attached
  const tokens = trimmed.match(/[^.!?…]+[.!?…]+["')\]]*\s*|[^.!?…]+$/g) ?? [trimmed];
  const chunks: string[] = [];
  let current = "";

  const flush = () => {
    if (current.trim()) {
      chunks.push(current.trim());
    }
    current = "";
  };

  for (const rawSentence of tokens) {
    const sentence = rawSentence.trim();
    if (!sentence) continue;

    if (sentence.length <= maxChunkChars) {
      const candidate = current ? `${current} ${sentence}` : sentence;
      if (candidate.length <= maxChunkChars) {
        current = candidate;
      } else {
        flush();
        current = sentence;
      }
    } else {
      flush();
      // Split long unpunctuated passage on whitespace words; slice unbroken strings if > maxChunkChars
      const words = sentence.split(/\s+/);
      for (const word of words) {
        if (!word) continue;
        if (word.length > maxChunkChars) {
          flush();
          for (let i = 0; i < word.length; i += maxChunkChars) {
            chunks.push(word.slice(i, i + maxChunkChars));
          }
        } else {
          const candidate = current ? `${current} ${word}` : word;
          if (candidate.length <= maxChunkChars) {
            current = candidate;
          } else {
            flush();
            current = word;
          }
        }
      }
      flush();
    }
  }

  flush();
  return chunks;
}

export function buildVerbatimReadingPlan(params: {
  documents: CanonicalDocument[];
  voiceId: string;
  narratorName?: string;
  speed?: number;
  customTitle?: string;
  maxChunkChars?: number;
}): VerbatimReadingPlan {
  const sortedDocs = [...params.documents].sort(
    (a, b) => a.orderInProject - b.orderInProject
  );

  if (sortedDocs.length === 0) {
    throw new Error("At least one document is required to build a verbatim reading plan.");
  }

  const voiceId = params.voiceId || "af_heart";
  const narratorName = params.narratorName || "Verbatim Reader";
  const speed = params.speed ?? 1.0;
  const maxChunkChars = params.maxChunkChars ?? 520;

  const chapters: VerbatimChapterPlan[] = [];
  const segments: VerbatimSpeechSegment[] = [];

  let sourceNonWhitespaceChars = 0;
  let totalPages = 0;

  for (const doc of sortedDocs) {
    totalPages += doc.stats.totalPages;
    const blockById = new Map(doc.blocks.map((b) => [b.id, b]));

    const docSections =
      doc.sections.length > 0
        ? doc.sections
        : [
            {
              id: `${doc.id}-default-sec`,
              title: doc.filename,
              orderIndex: 0,
              startPage: 1,
              endPage: Math.max(1, doc.stats.totalPages),
              blockIds: doc.blocks.map((b) => b.id),
              charCount: doc.stats.totalCharCount,
            },
          ];

    for (const sec of docSections) {
      const chapterTitle =
        sortedDocs.length > 1
          ? `${doc.filename.replace(/\.[^.]+$/, "")} — ${sec.title}`
          : sec.title;

      const chapter: VerbatimChapterPlan = {
        id: `vchap-${chapters.length + 1}`,
        title: chapterTitle,
        orderIndex: chapters.length,
        sourceDocumentId: doc.id,
        sourceDocumentName: doc.filename,
        startPage: sec.startPage,
        endPage: sec.endPage,
        segmentIds: [],
      };

      for (const blockId of sec.blockIds) {
        const block = blockById.get(blockId);
        if (!block || !block.text.trim()) continue;

        sourceNonWhitespaceChars += countNonWhitespace(block.text);
        const subChunks = splitBlockDeterministically(block.text, maxChunkChars);

        subChunks.forEach((chunkText, subIdx) => {
          const isLastInBlock = subIdx === subChunks.length - 1;
          const pauseAfterMs =
            block.type === "heading"
              ? 480
              : isLastInBlock
                ? 280
                : 140;

          const seg: VerbatimSpeechSegment = {
            id: `vseg-${segments.length + 1}`,
            orderIndex: segments.length,
            chapterId: chapter.id,
            speakerId: "narrator",
            speakerName: narratorName,
            voiceId,
            sourceDocumentId: doc.id,
            pageNumber: block.pageNumber,
            blockType: block.type,
            text: chunkText,
            pauseAfterMs,
          };

          chapter.segmentIds.push(seg.id);
          segments.push(seg);
        });
      }

      if (chapter.segmentIds.length > 0) {
        chapters.push(chapter);
      }
    }
  }

  if (segments.length === 0) {
    throw new Error("The supplied document(s) contain no readable text to synthesize.");
  }

  const plannedNonWhitespaceChars = segments.reduce(
    (acc, seg) => acc + countNonWhitespace(seg.text),
    0
  );

  const defaultTitle =
    sortedDocs.length === 1
      ? `${sortedDocs[0].filename.replace(/\.[^.]+$/, "")} (Verbatim Reading)`
      : `${sortedDocs[0].filename.replace(/\.[^.]+$/, "")} + ${sortedDocs.length - 1} more (Verbatim Reading)`;

  return {
    mode: "verbatim",
    title: (params.customTitle ?? "").trim() || defaultTitle,
    voiceId,
    speed,
    chapters,
    segments,
    verification: {
      documentCount: sortedDocs.length,
      totalPages,
      sourceNonWhitespaceChars,
      plannedNonWhitespaceChars,
      omittedChars: Math.max(0, sourceNonWhitespaceChars - plannedNonWhitespaceChars),
      llmUsed: false,
      editorialFilteringApplied: false,
    },
  };
}
