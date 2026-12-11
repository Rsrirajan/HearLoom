import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import {
  AssembledChapterTimestamp,
  AssembledSpeakerInfo,
  AssembledTranscriptSegment,
  assembleBriefingAudio,
  assemblePodcastAudio,
  assembleVerbatimAudio,
} from "../audio/assembler";
import { generateResearchBriefingScript } from "../briefing/briefingEngine";
import {
  BriefingClaimCitation,
  BriefingSettings,
  BriefingSourceItem,
  DEFAULT_BRIEFING_SETTINGS,
  ResearchBriefingScript,
} from "../briefing/types";
import { CanonicalDocument } from "../canonical/types";
import {
  deleteProjectFiles,
  ensureProjectDir,
  getProjectDir,
  getProjectsRootDir,
  sanitizeIdSegment,
  sweepExpiredTempFiles,
} from "../cleanup/tempCleanup";
import { getAppConfig } from "../config";
import { acquireGenerationJobSlot, releaseGenerationJobSlot } from "../limits/rateLimiter";
import { logger } from "../logger";
import { generatePodcastScript } from "../podcast/scriptEngine";
import {
  DEFAULT_PODCAST_SETTINGS,
  PodcastCompressionInfo,
  PodcastGenerationSettings,
  PodcastScript,
} from "../podcast/types";
import { TTSClient } from "../tts-client/ttsClient";
import { buildVerbatimReadingPlan } from "../verbatim/verbatimPipeline";

export type AudioJobStatus =
  | "queued"
  | "scripting"
  | "synthesizing"
  | "assembling"
  | "completed"
  | "failed";

export interface CompletedEpisodePayload {
  jobId: string;
  projectId: string;
  mode: "verbatim" | "podcast" | "briefing";
  title: string;
  subtitle: string;
  createdAt: string;
  mp3Filename: string;
  fileSizeBytes: number;
  durationSec: number;
  chapters: AssembledChapterTimestamp[];
  transcriptSegments: AssembledTranscriptSegment[];
  speakers: AssembledSpeakerInfo[];
  compression?: PodcastCompressionInfo;
  briefingMetadata?: {
    sourceInventory: BriefingSourceItem[];
    verifiedCitations: BriefingClaimCitation[];
    unverifiedOrMissingNotes: string[];
    wordCount: number;
    estimatedDurationMinutes: number;
  };
  verbatimVerification?: {
    documentCount: number;
    totalPages: number;
    sourceNonWhitespaceChars: number;
    plannedNonWhitespaceChars: number;
    omittedChars: number;
    llmUsed: false;
  };
}

export interface AudioGenerationJob {
  id: string;
  projectId: string;
  mode: "verbatim" | "podcast" | "briefing";
  status: AudioJobStatus;
  progressPercent: number;
  completedSegments: number;
  totalSegments: number;
  message: string;
  error?: string;
  createdAt: string;
  updatedAt: string;
  episode?: CompletedEpisodePayload;
}

export interface EphemeralProject {
  id: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: string;
  documents: CanonicalDocument[];
  podcastScript?: PodcastScript;
  briefingScript?: ResearchBriefingScript;
  jobs: Record<string, AudioGenerationJob>;
}

const writeLocks = new Map<string, Promise<void>>();

async function withProjectLock<T>(projectId: string, fn: () => Promise<T>): Promise<T> {
  const prev = writeLocks.get(projectId) ?? Promise.resolve();
  let release!: () => void;
  const current = new Promise<void>((res) => {
    release = res;
  });
  writeLocks.set(projectId, prev.then(() => current));
  await prev;
  try {
    return await fn();
  } finally {
    release();
  }
}

function computeExpiresAt(): string {
  const ttlMs = getAppConfig().tempFileTtlMinutes * 60 * 1000;
  return new Date(Date.now() + ttlMs).toISOString();
}

async function readProjectUnlocked(projectId: string): Promise<EphemeralProject | null> {
  try {
    const file = path.join(getProjectDir(projectId), "project.json");
    const raw = await fs.readFile(file, "utf-8");
    return JSON.parse(raw) as EphemeralProject;
  } catch {
    return null;
  }
}

async function writeProjectUnlocked(project: EphemeralProject): Promise<void> {
  const dir = await ensureProjectDir(project.id);
  project.updatedAt = new Date().toISOString();
  project.expiresAt = computeExpiresAt();
  const tmpFile = path.join(dir, `project.${crypto.randomBytes(4).toString("hex")}.tmp`);
  const targetFile = path.join(dir, "project.json");
  await fs.writeFile(tmpFile, JSON.stringify(project, null, 2), "utf-8");
  await fs.rename(tmpFile, targetFile);
}

export async function createOrLoadProject(projectId?: string): Promise<EphemeralProject> {
  void sweepExpiredTempFiles().catch(() => undefined);

  if (projectId) {
    const existing = await readProjectUnlocked(projectId);
    if (existing) return existing;
  }

  const id = projectId ? sanitizeIdSegment(projectId) : crypto.randomUUID();
  const now = new Date().toISOString();
  const fresh: EphemeralProject = {
    id,
    createdAt: now,
    updatedAt: now,
    expiresAt: computeExpiresAt(),
    documents: [],
    jobs: {},
  };
  await writeProjectUnlocked(fresh);
  return fresh;
}

export async function getProject(projectId: string): Promise<EphemeralProject | null> {
  return readProjectUnlocked(projectId);
}

export async function mutateProject(
  projectId: string,
  mutator: (project: EphemeralProject) => Promise<void> | void
): Promise<EphemeralProject> {
  return withProjectLock(projectId, async () => {
    const project = (await readProjectUnlocked(projectId)) ?? (await createOrLoadProject(projectId));
    await mutator(project);
    await writeProjectUnlocked(project);
    return project;
  });
}

export async function findJobAcrossProjects(jobId: string): Promise<{
  project: EphemeralProject;
  job: AudioGenerationJob;
  mp3FilePath?: string;
} | null> {
  const safeJobId = sanitizeIdSegment(jobId);
  const root = getProjectsRootDir();
  let dirs: string[] = [];
  try {
    dirs = await fs.readdir(root);
  } catch {
    return null;
  }

  for (const dirName of dirs) {
    const project = await readProjectUnlocked(dirName);
    if (project && project.jobs[safeJobId]) {
      const job = project.jobs[safeJobId];
      const mp3FilePath = job.episode
        ? path.join(getProjectDir(project.id), job.episode.mp3Filename)
        : undefined;
      return { project, job, mp3FilePath };
    }
  }
  return null;
}

export async function deleteProjectWorkspace(projectId: string): Promise<boolean> {
  return deleteProjectFiles(projectId);
}

/**
 * Starts a direct Document-to-MP3 job for either Verbatim Mode or Podcast Mode.
 * In Podcast Mode, if `podcastSettings` is provided (or no script exists yet),
 * automatically runs faithful per-section dialogue adaptation first and flows
 * straight into multi-speaker synthesis + FFmpeg MP3 mastering in one seamless job.
 */
export async function startAudioGenerationJob(params: {
  projectId: string;
  mode: "verbatim" | "podcast" | "briefing";
  voiceId?: string;
  speed?: number;
  customTitle?: string;
  podcastSettings?: PodcastGenerationSettings;
  briefingSettings?: BriefingSettings;
  useExistingScript?: boolean;
  awaitCompletion?: boolean;
  ttsClient?: TTSClient;
}): Promise<AudioGenerationJob> {
  const project = await getProject(params.projectId);
  if (!project) {
    throw new Error("Project session not found or expired.");
  }
  if (project.documents.length === 0) {
    throw new Error("Upload or paste at least one document before generating audio.");
  }

  const shouldGenerateFreshScript =
    params.mode === "podcast" &&
    (!params.useExistingScript || !project.podcastScript) &&
    (Boolean(params.podcastSettings) || !project.podcastScript);

  const shouldGenerateFreshBriefing =
    params.mode === "briefing" &&
    (!params.useExistingScript || !project.briefingScript);

  const jobId = crypto.randomUUID();
  acquireGenerationJobSlot(jobId);

  const now = new Date().toISOString();
  const initialJob: AudioGenerationJob = {
    id: jobId,
    projectId: project.id,
    mode: params.mode,
    status:
      shouldGenerateFreshScript || shouldGenerateFreshBriefing ? "scripting" : "queued",
    progressPercent: 4,
    completedSegments: 0,
    totalSegments: 0,
    message: shouldGenerateFreshBriefing
      ? "Extracting findings, counterarguments, and source references…"
      : shouldGenerateFreshScript
        ? "Analyzing document sections and writing faithful podcast dialogue…"
        : "Preparing speech synthesis segments…",
    createdAt: now,
    updatedAt: now,
  };

  await mutateProject(project.id, (p) => {
    p.jobs[jobId] = initialJob;
  });

  const runner = async () => {
    try {
      const currentProj = await getProject(project.id);
      if (!currentProj) throw new Error("Project was deleted during synthesis.");

      const mp3Filename = `episode-${jobId}.mp3`;
      const outputMp3Path = path.join(getProjectDir(project.id), mp3Filename);

      if (params.mode === "verbatim") {
        const plan = buildVerbatimReadingPlan({
          documents: currentProj.documents,
          voiceId: params.voiceId || "af_heart",
          speed: params.speed ?? 1.0,
          customTitle: params.customTitle,
        });

        const assembled = await assembleVerbatimAudio({
          plan,
          outputMp3Path,
          ttsClient: params.ttsClient,
          onProgress: async (info) => {
            const pct =
              info.stage === "assembling"
                ? 95
                : Math.min(
                    91,
                    Math.max(
                      6,
                      Math.round(
                        (info.completedSegments / Math.max(1, info.totalSegments)) * 86
                      ) + 5
                    )
                  );
            await mutateProject(project.id, (p) => {
              const j = p.jobs[jobId];
              if (!j) return;
              j.status = info.stage;
              j.progressPercent = pct;
              j.completedSegments = info.completedSegments;
              j.totalSegments = info.totalSegments;
              j.message = info.message;
              j.updatedAt = new Date().toISOString();
            });
          },
        });

        const episode: CompletedEpisodePayload = {
          jobId,
          projectId: project.id,
          mode: "verbatim",
          title: plan.title,
          subtitle: `Authoritative word-for-word reading across ${plan.verification.documentCount} document(s), ${plan.verification.totalPages} page(s). Zero LLM processing applied.`,
          createdAt: new Date().toISOString(),
          mp3Filename,
          fileSizeBytes: assembled.fileSizeBytes,
          durationSec: assembled.durationSec,
          chapters: assembled.chapters,
          transcriptSegments: assembled.transcriptSegments,
          speakers: assembled.speakers,
          verbatimVerification: {
            documentCount: plan.verification.documentCount,
            totalPages: plan.verification.totalPages,
            sourceNonWhitespaceChars: plan.verification.sourceNonWhitespaceChars,
            plannedNonWhitespaceChars: plan.verification.plannedNonWhitespaceChars,
            omittedChars: plan.verification.omittedChars,
            llmUsed: false,
          },
        };

        await mutateProject(project.id, (p) => {
          const j = p.jobs[jobId];
          if (!j) return;
          j.status = "completed";
          j.progressPercent = 100;
          j.completedSegments = plan.segments.length;
          j.totalSegments = plan.segments.length;
          j.message = "Verbatim MP3 episode ready.";
          j.episode = episode;
          j.updatedAt = new Date().toISOString();
        });
      } else if (params.mode === "briefing") {
        let activeBriefing = currentProj.briefingScript;

        if (shouldGenerateFreshBriefing) {
          const effectiveSettings: BriefingSettings = {
            ...DEFAULT_BRIEFING_SETTINGS,
            ...(params.briefingSettings ?? {}),
          };

          activeBriefing = await generateResearchBriefingScript({
            documents: currentProj.documents,
            settings: effectiveSettings,
            onProgress: async ({ message, percent }) => {
              await mutateProject(project.id, (p) => {
                const j = p.jobs[jobId];
                if (!j) return;
                j.status = "scripting";
                j.progressPercent = percent;
                j.message = message;
                j.updatedAt = new Date().toISOString();
              });
            },
          });

          await mutateProject(project.id, (p) => {
            p.briefingScript = activeBriefing;
          });
        }

        if (!activeBriefing) {
          throw new Error("Generate and review a research briefing script first.");
        }

        const synthBasePct = shouldGenerateFreshBriefing ? 38 : 6;
        const synthSpanPct = shouldGenerateFreshBriefing ? 55 : 86;

        const assembled = await assembleBriefingAudio({
          briefing: activeBriefing,
          outputMp3Path,
          ttsClient: params.ttsClient,
          onProgress: async (info) => {
            const pct =
              info.stage === "assembling"
                ? 96
                : Math.min(
                    93,
                    synthBasePct +
                      Math.round(
                        (info.completedSegments / Math.max(1, info.totalSegments)) *
                          synthSpanPct
                      )
                  );
            await mutateProject(project.id, (p) => {
              const j = p.jobs[jobId];
              if (!j) return;
              j.status = info.stage;
              j.progressPercent = pct;
              j.completedSegments = info.completedSegments;
              j.totalSegments = info.totalSegments;
              j.message = info.message;
              j.updatedAt = new Date().toISOString();
            });
          },
        });

        const episode: CompletedEpisodePayload = {
          jobId,
          projectId: project.id,
          mode: "briefing",
          title: activeBriefing.title,
          subtitle: activeBriefing.subtitle,
          createdAt: new Date().toISOString(),
          mp3Filename,
          fileSizeBytes: assembled.fileSizeBytes,
          durationSec: assembled.durationSec,
          chapters: assembled.chapters,
          transcriptSegments: assembled.transcriptSegments,
          speakers: assembled.speakers,
          briefingMetadata: {
            sourceInventory: activeBriefing.sourceInventory,
            verifiedCitations: activeBriefing.verifiedCitations,
            unverifiedOrMissingNotes: activeBriefing.unverifiedOrMissingNotes,
            wordCount: activeBriefing.wordCount,
            estimatedDurationMinutes: activeBriefing.estimatedDurationMinutes,
          },
        };

        await mutateProject(project.id, (p) => {
          const j = p.jobs[jobId];
          if (!j) return;
          j.status = "completed";
          j.progressPercent = 100;
          j.completedSegments = assembled.transcriptSegments.length;
          j.totalSegments = assembled.transcriptSegments.length;
          j.message = "Source-backed research briefing MP3 ready.";
          j.episode = episode;
          j.updatedAt = new Date().toISOString();
        });
      } else {
        let activeScript = currentProj.podcastScript;

        if (shouldGenerateFreshScript) {
          const effectiveSettings: PodcastGenerationSettings = {
            ...DEFAULT_PODCAST_SETTINGS,
            ...(params.podcastSettings ?? {}),
          };

          activeScript = await generatePodcastScript({
            documents: currentProj.documents,
            settings: effectiveSettings,
            onChapterProgress: async ({ completedChapters, totalChapters, message }) => {
              const scriptPct = Math.min(
                42,
                8 + Math.round((completedChapters / Math.max(1, totalChapters)) * 34)
              );
              await mutateProject(project.id, (p) => {
                const j = p.jobs[jobId];
                if (!j) return;
                j.status = "scripting";
                j.progressPercent = scriptPct;
                j.completedSegments = completedChapters;
                j.totalSegments = totalChapters;
                j.message = message;
                j.updatedAt = new Date().toISOString();
              });
            },
          });

          await mutateProject(project.id, (p) => {
            p.podcastScript = activeScript;
          });
        }

        if (!activeScript) {
          throw new Error("Unable to prepare podcast dialogue for audio synthesis.");
        }

        const synthBasePct = shouldGenerateFreshScript ? 44 : 6;
        const synthSpanPct = shouldGenerateFreshScript ? 49 : 86;

        const assembled = await assemblePodcastAudio({
          script: activeScript,
          outputMp3Path,
          ttsClient: params.ttsClient,
          onProgress: async (info) => {
            const pct =
              info.stage === "assembling"
                ? 96
                : Math.min(
                    93,
                    synthBasePct +
                      Math.round(
                        (info.completedSegments / Math.max(1, info.totalSegments)) *
                          synthSpanPct
                      )
                  );
            await mutateProject(project.id, (p) => {
              const j = p.jobs[jobId];
              if (!j) return;
              j.status = info.stage;
              j.progressPercent = pct;
              j.completedSegments = info.completedSegments;
              j.totalSegments = info.totalSegments;
              j.message = info.message;
              j.updatedAt = new Date().toISOString();
            });
          },
        });

        const episode: CompletedEpisodePayload = {
          jobId,
          projectId: project.id,
          mode: "podcast",
          title: activeScript.title,
          subtitle: activeScript.subtitle,
          createdAt: new Date().toISOString(),
          mp3Filename,
          fileSizeBytes: assembled.fileSizeBytes,
          durationSec: assembled.durationSec,
          chapters: assembled.chapters,
          transcriptSegments: assembled.transcriptSegments,
          speakers: assembled.speakers,
          compression: activeScript.compression,
        };

        await mutateProject(project.id, (p) => {
          const j = p.jobs[jobId];
          if (!j) return;
          j.status = "completed";
          j.progressPercent = 100;
          j.completedSegments = assembled.transcriptSegments.length;
          j.totalSegments = assembled.transcriptSegments.length;
          j.message = "Podcast MP3 episode assembled and ready!";
          j.episode = episode;
          j.updatedAt = new Date().toISOString();
        });
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : String(err);
      logger.error("Audio generation job failed", { jobId, error: errMsg });
      await mutateProject(project.id, (p) => {
        const j = p.jobs[jobId];
        if (!j) return;
        j.status = "failed";
        j.error = errMsg;
        j.message = errMsg;
        j.updatedAt = new Date().toISOString();
      }).catch(() => undefined);
    } finally {
      releaseGenerationJobSlot(jobId);
    }
  };

  if (params.awaitCompletion) {
    await runner();
    const updated = await getProject(project.id);
    return updated?.jobs[jobId] ?? initialJob;
  }

  void runner();
  return initialJob;
}
