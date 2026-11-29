import crypto from "crypto";
import fs from "fs/promises";
import path from "path";
import {
  AssembledChapterTimestamp,
  AssembledSpeakerInfo,
  AssembledTranscriptSegment,
  assemblePodcastAudio,
  assembleVerbatimAudio,
} from "../audio/assembler";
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
import { PodcastCompressionInfo, PodcastScript } from "../podcast/types";
import { TTSClient } from "../tts-client/ttsClient";
import { buildVerbatimReadingPlan } from "../verbatim/verbatimPipeline";

export type AudioJobStatus = "queued" | "synthesizing" | "assembling" | "completed" | "failed";

export interface CompletedEpisodePayload {
  jobId: string;
  projectId: string;
  mode: "verbatim" | "podcast";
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
  mode: "verbatim" | "podcast";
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
  jobs: Record<string, AudioGenerationJob>;
}

// Per-project write serialization lock to prevent race conditions during progress updates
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
  // Opportunistic background TTL sweep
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
 * Starts a Verbatim or Podcast audio generation job.
 * Never sets status to 'completed' until FFmpeg assembly and MP3 verification finish.
 */
export async function startAudioGenerationJob(params: {
  projectId: string;
  mode: "verbatim" | "podcast";
  voiceId?: string;
  speed?: number;
  customTitle?: string;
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
  if (params.mode === "podcast" && !project.podcastScript) {
    throw new Error(
      "Generate and review the podcast script before initiating podcast audio synthesis."
    );
  }

  const jobId = crypto.randomUUID();
  acquireGenerationJobSlot(jobId);

  const now = new Date().toISOString();
  const initialJob: AudioGenerationJob = {
    id: jobId,
    projectId: project.id,
    mode: params.mode,
    status: "queued",
    progressPercent: 2,
    completedSegments: 0,
    totalSegments: 0,
    message: "Preparing audio synthesis pipeline…",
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

      const onProgress = async (info: {
        completedSegments: number;
        totalSegments: number;
        stage: "synthesizing" | "assembling";
        message: string;
      }) => {
        const pct =
          info.stage === "assembling"
            ? 94
            : Math.min(
                90,
                Math.max(5, Math.round((info.completedSegments / Math.max(1, info.totalSegments)) * 88) + 4)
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
      };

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
          onProgress,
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
      } else {
        const script = currentProj.podcastScript!;
        const assembled = await assemblePodcastAudio({
          script,
          outputMp3Path,
          ttsClient: params.ttsClient,
          onProgress,
        });

        const episode: CompletedEpisodePayload = {
          jobId,
          projectId: project.id,
          mode: "podcast",
          title: script.title,
          subtitle: script.subtitle,
          createdAt: new Date().toISOString(),
          mp3Filename,
          fileSizeBytes: assembled.fileSizeBytes,
          durationSec: assembled.durationSec,
          chapters: assembled.chapters,
          transcriptSegments: assembled.transcriptSegments,
          speakers: assembled.speakers,
          compression: script.compression,
        };

        await mutateProject(project.id, (p) => {
          const j = p.jobs[jobId];
          if (!j) return;
          j.status = "completed";
          j.progressPercent = 100;
          j.completedSegments = assembled.transcriptSegments.length;
          j.totalSegments = assembled.transcriptSegments.length;
          j.message = "Podcast MP3 episode assembled and verified.";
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
