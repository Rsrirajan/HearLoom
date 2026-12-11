export type BriefingSectionType =
  | "executive_summary"
  | "key_findings"
  | "implications"
  | "counterarguments"
  | "uncertainties"
  | "source_references";

export type BriefingDurationPreset = "focused" | "standard";

export interface BriefingSettings {
  durationPreset: BriefingDurationPreset;
  narratorName: string;
  voiceId: string;
  speed: number;
  focusPrompt?: string;
}

export interface BriefingSourceItem {
  documentId: string;
  filename: string;
  totalPages: number;
  wordCount: number;
  charCount: number;
  failedPages: number[];
}

export interface BriefingClaimCitation {
  citationText: string;
  documentName: string | null;
  pageNumbers: number[];
  verifiedInSource: boolean;
  reason?: string;
}

export interface BriefingSection {
  id: string;
  sectionType: BriefingSectionType;
  orderIndex: number;
  title: string;
  keyPoints: string[];
  spokenText: string;
  sourceReferences: string[];
  missingEvidenceNotes: string[];
}

export interface ResearchBriefingScript {
  id: string;
  mode: "briefing";
  title: string;
  subtitle: string;
  createdAt: string;
  updatedAt: string;
  settings: BriefingSettings;
  sourceInventory: BriefingSourceItem[];
  sections: BriefingSection[];
  verifiedCitations: BriefingClaimCitation[];
  unverifiedOrMissingNotes: string[];
  wordCount: number;
  estimatedDurationMinutes: number;
}

export const BRIEFING_SECTION_ORDER: Array<{
  type: BriefingSectionType;
  defaultTitle: string;
  purpose: string;
}> = [
  {
    type: "executive_summary",
    defaultTitle: "Executive Summary",
    purpose: "What matters most across the sources, bottom-line thesis, and scope of evidence.",
  },
  {
    type: "key_findings",
    defaultTitle: "Key Findings",
    purpose: "Concrete findings with exact numbers, dates, percentages, qualifications, and source citations.",
  },
  {
    type: "implications",
    defaultTitle: "Strategic Implications",
    purpose: "Why these findings matter for client decisions, operations, or strategy.",
  },
  {
    type: "counterarguments",
    defaultTitle: "Counterarguments & Conflicting Evidence",
    purpose: "Disagreements across sources, limitations, methodological caveats, and opposing data.",
  },
  {
    type: "uncertainties",
    defaultTitle: "Uncertainties & Missing Evidence",
    purpose: "Explicitly state where the uploaded documents lack data, omit evidence, or leave open questions.",
  },
  {
    type: "source_references",
    defaultTitle: "Source References",
    purpose: "Traceable summary of every source document and page range cited in this briefing.",
  },
];

export const BRIEFING_DURATION_TARGETS: Record<
  BriefingDurationPreset,
  { label: string; approxMinutes: number; targetWords: number }
> = {
  standard: {
    label: "Standard Research Briefing (10–15 min)",
    approxMinutes: 12,
    targetWords: 1750,
  },
  focused: {
    label: "Focused Executive Brief (5–8 min)",
    approxMinutes: 6,
    targetWords: 900,
  },
};

export const DEFAULT_BRIEFING_SETTINGS: BriefingSettings = {
  durationPreset: "standard",
  narratorName: "Senior Briefing Narrator",
  voiceId: "edge:en-US-AndrewMultilingualNeural",
  speed: 1.0,
};
