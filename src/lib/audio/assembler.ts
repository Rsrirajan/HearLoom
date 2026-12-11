import { execFile } from "child_process";
import { promisify } from "util";
import fs from "fs/promises";
import path from "path";
import crypto from "crypto";
import { getAppConfig } from "../config";
import { ResearchBriefingScript } from "../briefing/types";
import { PodcastScript } from "../podcast/types";
import { defaultTTSClient, TTSClient } from "../tts-client/ttsClient";
import { splitBlockDeterministically, VerbatimReadingPlan } from "../verbatim/verbatimPipeline";

const execFileAsync = promisify(execFile);

export interface AssembledChapterTimestamp {
  id: string;
  orderIndex: number;
  title: string;
  summary?: string;
  startTimeSec: number;
  endTimeSec: number;
  sourceReferences?: string[];
}

export interface AssembledTranscriptSegment {
  id: string;
  orderIndex: number;
  chapterId: string;
  speakerId: string;
  speakerName: string;
  voiceId: string;
  text: string;
  startTimeSec: number;
  endTimeSec: number;
  pageNumber?: number;
  sourceReferences?: string[];
}

export interface AssembledSpeakerInfo {
  speakerId: string;
  speakerName: string;
  voiceId: string;
  role: string;
}

export interface AssembledEpisodeResult {
  mp3FilePath: string;
  fileSizeBytes: number;
  durationSec: number;
  chapters: AssembledChapterTimestamp[];
  transcriptSegments: AssembledTranscriptSegment[];
  speakers: AssembledSpeakerInfo[];
}

/**
 * Generates a valid 16-bit mono PCM WAV buffer containing exact silence of `durationMs`
 * at `sampleRate` Hz for natural conversational and chapter pauses.
 */
export function createSilenceWavBuffer(durationMs: number, sampleRate = 24000): Buffer {
  const numSamples = Math.max(1, Math.round((sampleRate * durationMs) / 1000));
  const dataBytes = numSamples * 2; // 16-bit mono = 2 bytes/sample
  const buffer = Buffer.alloc(44 + dataBytes, 0);

  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataBytes, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // PCM header size
  buffer.writeUInt16LE(1, 20); // AudioFormat = 1 (PCM)
  buffer.writeUInt16LE(1, 22); // NumChannels = 1 (Mono)
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28); // ByteRate
  buffer.writeUInt16LE(2, 32); // BlockAlign
  buffer.writeUInt16LE(16, 34); // BitsPerSample
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataBytes, 40);

  return buffer;
}

/**
 * Computes exact PCM WAV duration in seconds by parsing the WAV RIFF chunks.
 */
export function getWavBufferDurationSec(wavBuffer: Buffer): number {
  if (wavBuffer.length < 44 || wavBuffer.subarray(0, 4).toString("ascii") !== "RIFF") {
    return 0;
  }

  let offset = 12;
  let byteRate = 48000; // default 24kHz * 1ch * 2B
  let dataSize = 0;

  while (offset + 8 <= wavBuffer.length) {
    const chunkId = wavBuffer.subarray(offset, offset + 4).toString("ascii");
    const chunkSize = wavBuffer.readUInt32LE(offset + 4);
    if (chunkId === "fmt " && offset + 20 <= wavBuffer.length) {
      byteRate = wavBuffer.readUInt32LE(offset + 16) || byteRate;
    } else if (chunkId === "data") {
      dataSize = chunkSize;
      break;
    }
    offset += 8 + chunkSize + (chunkSize % 2);
  }

  if (dataSize > 0 && byteRate > 0) {
    return dataSize / byteRate;
  }
  return Math.max(0, (wavBuffer.length - 44) / byteRate);
}

export async function probeAudioDurationSec(filePath: string): Promise<number> {
  const cfg = getAppConfig();
  try {
    const { stdout } = await execFileAsync(cfg.ffprobePath, [
      "-v",
      "error",
      "-show_entries",
      "format=duration",
      "-of",
      "default=noprint_wrappers=1:nokey=1",
      filePath,
    ]);
    const parsed = Number.parseFloat(stdout.trim());
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

interface InternalSegmentSpec {
  id: string;
  chapterId: string;
  speakerId: string;
  speakerName: string;
  voiceId: string;
  text: string;
  pauseAfterMs: number;
  pageNumber?: number;
  sourceReferences?: string[];
}

interface InternalChapterSpec {
  id: string;
  orderIndex: number;
  title: string;
  summary?: string;
  sourceReferences?: string[];
}

async function synthesizeAndMergeToMp3(params: {
  chapters: InternalChapterSpec[];
  segments: InternalSegmentSpec[];
  speakers: AssembledSpeakerInfo[];
  speed: number;
  outputMp3Path: string;
  ttsClient?: TTSClient;
  onProgress?: (info: {
    completedSegments: number;
    totalSegments: number;
    stage: "synthesizing" | "assembling";
    message: string;
  }) => Promise<void> | void;
}): Promise<AssembledEpisodeResult> {
  const cfg = getAppConfig();
  const tts = params.ttsClient ?? defaultTTSClient;

  if (params.segments.length === 0) {
    throw new Error("Cannot assemble episode with zero spoken segments.");
  }

  const scratchDir = path.join(
    path.dirname(params.outputMp3Path),
    `work-${crypto.randomUUID()}`
  );
  await fs.mkdir(scratchDir, { recursive: true });

  try {
    const concatEntries: string[] = [];
    const transcriptSegments: AssembledTranscriptSegment[] = [];
    const chapterTimeBounds = new Map<string, { start: number; end: number }>();

    let cursorSec = 0;

    for (let i = 0; i < params.segments.length; i += 1) {
      const seg = params.segments[i];

      await params.onProgress?.({
        completedSegments: i,
        totalSegments: params.segments.length,
        stage: "synthesizing",
        message: `Synthesizing segment ${i + 1} of ${params.segments.length} (${seg.speakerName})…`,
      });

      const synthOut = await tts.synthesize({
        text: seg.text,
        voice: seg.voiceId,
        speed: params.speed,
        outputFormat: "wav",
      });

      const segWavPath = path.join(scratchDir, `seg-${String(i).padStart(5, "0")}.wav`);
      await fs.writeFile(segWavPath, synthOut.audioBuffer);
      concatEntries.push(segWavPath);

      const exactWavSec =
        getWavBufferDurationSec(synthOut.audioBuffer) || synthOut.durationSec || 0.25;
      const startTimeSec = Math.round(cursorSec * 1000) / 1000;
      const endTimeSec = Math.round((cursorSec + exactWavSec) * 1000) / 1000;

      transcriptSegments.push({
        id: seg.id,
        orderIndex: i,
        chapterId: seg.chapterId,
        speakerId: seg.speakerId,
        speakerName: seg.speakerName,
        voiceId: seg.voiceId,
        text: seg.text,
        startTimeSec,
        endTimeSec,
        pageNumber: seg.pageNumber,
        sourceReferences: seg.sourceReferences,
      });

      const existingChapBounds = chapterTimeBounds.get(seg.chapterId);
      if (!existingChapBounds) {
        chapterTimeBounds.set(seg.chapterId, { start: startTimeSec, end: endTimeSec });
      } else {
        existingChapBounds.end = endTimeSec;
      }

      cursorSec += exactWavSec;

      // Insert natural pause after segment (except the very last segment)
      if (i < params.segments.length - 1 && seg.pauseAfterMs > 0) {
        const nextSeg = params.segments[i + 1];
        const isChapterTransition = nextSeg.chapterId !== seg.chapterId;
        const pauseMs = isChapterTransition
          ? Math.max(seg.pauseAfterMs, 720)
          : seg.pauseAfterMs;

        const silenceBuf = createSilenceWavBuffer(pauseMs, synthOut.sampleRate || 24000);
        const silencePath = path.join(scratchDir, `pause-${String(i).padStart(5, "0")}.wav`);
        await fs.writeFile(silencePath, silenceBuf);
        concatEntries.push(silencePath);

        const pauseSec = getWavBufferDurationSec(silenceBuf);
        cursorSec += pauseSec;
        const bounds = chapterTimeBounds.get(seg.chapterId);
        if (bounds) {
          bounds.end = Math.round(cursorSec * 1000) / 1000;
        }
      }
    }

    await params.onProgress?.({
      completedSegments: params.segments.length,
      totalSegments: params.segments.length,
      stage: "assembling",
      message: "Merging audio segments and encoding final MP3 via FFmpeg…",
    });

    // Write FFmpeg concat demuxer manifest
    const concatListPath = path.join(scratchDir, "concat.txt");
    const concatText = concatEntries
      .map((filePath) => `file '${filePath.replace(/'/g, "'\\''")}'`)
      .join("\n");
    await fs.writeFile(concatListPath, concatText, "utf-8");

    await fs.mkdir(path.dirname(params.outputMp3Path), { recursive: true });

    await execFileAsync(
      cfg.ffmpegPath,
      [
        "-y",
        "-f",
        "concat",
        "-safe",
        "0",
        "-i",
        concatListPath,
        "-vn",
        "-ar",
        "24000",
        "-ac",
        "1",
        "-codec:a",
        "libmp3lame",
        "-b:a",
        "128k",
        params.outputMp3Path,
      ],
      { timeout: 300_000, maxBuffer: 16 * 1024 * 1024 }
    );

    const stat = await fs.stat(params.outputMp3Path);
    if (!stat.isFile() || stat.size === 0) {
      throw new Error("FFmpeg completed without producing a non-empty MP3 file.");
    }

    const probedDuration = await probeAudioDurationSec(params.outputMp3Path);
    const totalDurationSec =
      probedDuration > 0 ? Math.round(probedDuration * 1000) / 1000 : Math.round(cursorSec * 1000) / 1000;

    const assembledChapters: AssembledChapterTimestamp[] = params.chapters.map((ch, idx) => {
      const bounds = chapterTimeBounds.get(ch.id);
      return {
        id: ch.id,
        orderIndex: idx,
        title: ch.title,
        summary: ch.summary,
        startTimeSec: bounds?.start ?? 0,
        endTimeSec:
          idx === params.chapters.length - 1
            ? Math.max(bounds?.end ?? 0, totalDurationSec)
            : bounds?.end ?? 0,
        sourceReferences: ch.sourceReferences,
      };
    });

    return {
      mp3FilePath: params.outputMp3Path,
      fileSizeBytes: stat.size,
      durationSec: totalDurationSec,
      chapters: assembledChapters,
      transcriptSegments,
      speakers: params.speakers,
    };
  } finally {
    await fs.rm(scratchDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

export async function assembleVerbatimAudio(params: {
  plan: VerbatimReadingPlan;
  outputMp3Path: string;
  ttsClient?: TTSClient;
  onProgress?: Parameters<typeof synthesizeAndMergeToMp3>[0]["onProgress"];
}): Promise<AssembledEpisodeResult> {
  return synthesizeAndMergeToMp3({
    chapters: params.plan.chapters.map((ch) => ({
      id: ch.id,
      orderIndex: ch.orderIndex,
      title: ch.title,
      sourceReferences: [
        ch.startPage === ch.endPage
          ? `${ch.sourceDocumentName} (p. ${ch.startPage})`
          : `${ch.sourceDocumentName} (pp. ${ch.startPage}–${ch.endPage})`,
      ],
    })),
    segments: params.plan.segments.map((seg) => ({
      id: seg.id,
      chapterId: seg.chapterId,
      speakerId: seg.speakerId,
      speakerName: seg.speakerName,
      voiceId: seg.voiceId,
      text: seg.text,
      pauseAfterMs: seg.pauseAfterMs,
      pageNumber: seg.pageNumber,
    })),
    speakers: [
      {
        speakerId: "narrator",
        speakerName: params.plan.segments[0]?.speakerName ?? "Verbatim Reader",
        voiceId: params.plan.voiceId,
        role: "Authoritative Source Reader",
      },
    ],
    speed: params.plan.speed,
    outputMp3Path: params.outputMp3Path,
    ttsClient: params.ttsClient,
    onProgress: params.onProgress,
  });
}

export async function assemblePodcastAudio(params: {
  script: PodcastScript;
  outputMp3Path: string;
  ttsClient?: TTSClient;
  onProgress?: Parameters<typeof synthesizeAndMergeToMp3>[0]["onProgress"];
}): Promise<AssembledEpisodeResult> {
  // Enforce speaker-to-voice consistency across the entire podcast episode
  const hostVoiceMap = new Map(params.script.hosts.map((h) => [h.id, h]));

  const segments: InternalSegmentSpec[] = [];
  for (const ch of params.script.chapters) {
    for (let i = 0; i < ch.lines.length; i += 1) {
      const line = ch.lines[i];
      if (!line.text.trim()) continue;
      const host = hostVoiceMap.get(line.speakerId) ?? params.script.hosts[0];
      const nextLine = ch.lines[i + 1];
      const speakerSwitches = nextLine && nextLine.speakerId !== line.speakerId;

      segments.push({
        id: line.id,
        chapterId: ch.id,
        speakerId: host.id,
        speakerName: host.name,
        voiceId: host.voiceId,
        text: line.text.trim(),
        pauseAfterMs: speakerSwitches ? 380 : 240,
      });
    }
  }

  return synthesizeAndMergeToMp3({
    chapters: params.script.chapters.map((ch, idx) => ({
      id: ch.id,
      orderIndex: idx,
      title: ch.title,
      summary: ch.summary,
      sourceReferences: ch.sourceReferences,
    })),
    segments,
    speakers: params.script.hosts.map((h) => ({
      speakerId: h.id,
      speakerName: h.name,
      voiceId: h.voiceId,
      role: h.role === "lead" ? "Lead Host" : "Co-Host",
    })),
    speed: params.script.settings.speed ?? 1.0,
    outputMp3Path: params.outputMp3Path,
    ttsClient: params.ttsClient,
    onProgress: params.onProgress,
  });
}

export async function assembleBriefingAudio(params: {
  briefing: ResearchBriefingScript;
  outputMp3Path: string;
  ttsClient?: TTSClient;
  onProgress?: Parameters<typeof synthesizeAndMergeToMp3>[0]["onProgress"];
}): Promise<AssembledEpisodeResult> {
  const voiceId = params.briefing.settings.voiceId || "edge:en-US-AndrewMultilingualNeural";
  const narratorName = params.briefing.settings.narratorName || "Senior Briefing Narrator";
  const segments: InternalSegmentSpec[] = [];

  for (const sec of params.briefing.sections) {
    const trimmed = sec.spokenText.trim();
    if (!trimmed) continue;

    // Spoken section header cue for crisp executive briefing navigation
    const chunks = splitBlockDeterministically(`${sec.title}. ${trimmed}`, 600);
    chunks.forEach((chunkText, chunkIdx) => {
      segments.push({
        id: `${sec.id}-seg-${chunkIdx + 1}`,
        chapterId: sec.id,
        speakerId: "narrator",
        speakerName: narratorName,
        voiceId,
        text: chunkText,
        pauseAfterMs: chunkIdx === chunks.length - 1 ? 520 : 210,
        sourceReferences: chunkIdx === 0 ? sec.sourceReferences : undefined,
      });
    });
  }

  return synthesizeAndMergeToMp3({
    chapters: params.briefing.sections.map((sec, idx) => ({
      id: sec.id,
      orderIndex: idx,
      title: sec.title,
      summary: sec.keyPoints[0] ?? sec.missingEvidenceNotes[0] ?? undefined,
      sourceReferences: sec.sourceReferences,
    })),
    segments,
    speakers: [
      {
        speakerId: "narrator",
        speakerName: narratorName,
        voiceId,
        role: "Single Research Briefing Narrator",
      },
    ],
    speed: params.briefing.settings.speed ?? 1.0,
    outputMp3Path: params.outputMp3Path,
    ttsClient: params.ttsClient,
    onProgress: params.onProgress,
  });
}
