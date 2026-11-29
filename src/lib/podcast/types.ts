export type EpisodeDurationPreset = "quick" | "standard" | "deep_dive";
export type ContentDepthPreset = "concise" | "balanced" | "detailed";

export interface PodcastHostConfig {
  id: "host_a" | "host_b";
  name: string;
  role: "lead" | "cohost";
  voiceId: string;
  language?: string;
  accent?: string;
}

export interface PodcastGenerationSettings {
  durationPreset: EpisodeDurationPreset;
  hostCount: 1 | 2;
  hosts: PodcastHostConfig[];
  depth: ContentDepthPreset;
  focusPrompt?: string;
  speed?: number;
}

export interface PodcastDialogueLine {
  id: string;
  speakerId: "host_a" | "host_b";
  speakerName: string;
  voiceId: string;
  text: string;
  sourceReferences?: string[];
}

export interface PodcastChapter {
  id: string;
  orderIndex: number;
  title: string;
  summary: string;
  sourceReferences: string[];
  lines: PodcastDialogueLine[];
}

export interface PodcastCompressionInfo {
  isAdaptation: true;
  sourceDocumentCount: number;
  sourceTotalPages: number;
  sourceCharCount: number;
  sourceWordCount: number;
  scriptWordCount: number;
  estimatedDurationMinutes: number;
  compressionRatioPercent: number;
  hierarchicalSummarizationUsed: boolean;
  sectionsProcessed: number;
  disclosureText: string;
}

export interface PodcastScript {
  id: string;
  mode: "podcast";
  title: string;
  subtitle: string;
  createdAt: string;
  updatedAt: string;
  settings: PodcastGenerationSettings;
  hosts: PodcastHostConfig[];
  chapters: PodcastChapter[];
  compression: PodcastCompressionInfo;
}

export const DURATION_PRESET_TARGETS: Record<
  EpisodeDurationPreset,
  { label: string; approxMinutes: number; targetWords: number; targetChapters: number }
> = {
  quick: {
    label: "Quick Briefing (~5 min)",
    approxMinutes: 5,
    targetWords: 750,
    targetChapters: 3,
  },
  standard: {
    label: "Standard Episode (~10–15 min)",
    approxMinutes: 12,
    targetWords: 1750,
    targetChapters: 5,
  },
  deep_dive: {
    label: "Deep Dive (~20–30 min)",
    approxMinutes: 24,
    targetWords: 3400,
    targetChapters: 7,
  },
};

export const DEFAULT_PODCAST_SETTINGS: PodcastGenerationSettings = {
  durationPreset: "standard",
  hostCount: 2,
  depth: "balanced",
  speed: 1.0,
  hosts: [
    {
      id: "host_a",
      name: "Maya",
      role: "lead",
      voiceId: "af_heart",
      language: "English",
      accent: "American",
    },
    {
      id: "host_b",
      name: "Liam",
      role: "cohost",
      voiceId: "am_fenrir",
      language: "English",
      accent: "American",
    },
  ],
};
