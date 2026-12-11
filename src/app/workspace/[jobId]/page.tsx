"use client";

import React, { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  Clock,
  Download,
  FileText,
  Info,
  ListMusic,
  Loader2,
  Mic2,
  Trash2,
  Users,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { EpisodeAudioPlayer } from "@/components/audio/EpisodeAudioPlayer";
import type { AudioGenerationJob } from "@/lib/jobs/projectStore";
import { formatBytes, formatDuration } from "@/lib/utils";

export default function AudioWorkspacePage() {
  const params = useParams<{ jobId: string }>();
  const router = useRouter();
  const jobId = params.jobId;

  const [job, setJob] = useState<AudioGenerationJob | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentTimeSec, setCurrentTimeSec] = useState(0);
  const [seekRequest, setSeekRequest] = useState<{
    timeSec: number;
    nonce: number;
  } | null>(null);

  useEffect(() => {
    let active = true;
    const load = async () => {
      try {
        const res = await fetch(`/api/jobs/${jobId}`, { cache: "no-store" });
        const payload = await res.json();
        if (!res.ok) {
          throw new Error(payload?.error || "Episode not found.");
        }
        if (active) {
          setJob(payload.job);
        }
      } catch (err) {
        if (active) {
          setError(err instanceof Error ? err.message : "Failed to load workspace.");
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();
    return () => {
      active = false;
    };
  }, [jobId]);

  const episode = job?.episode;

  const activeSegmentId = useMemo(() => {
    if (!episode) return null;
    for (let i = episode.transcriptSegments.length - 1; i >= 0; i -= 1) {
      const seg = episode.transcriptSegments[i];
      if (currentTimeSec >= seg.startTimeSec - 0.1) {
        return seg.id;
      }
    }
    return episode.transcriptSegments[0]?.id ?? null;
  }, [episode, currentTimeSec]);

  const activeChapterId = useMemo(() => {
    if (!episode) return null;
    for (let i = episode.chapters.length - 1; i >= 0; i -= 1) {
      const ch = episode.chapters[i];
      if (currentTimeSec >= ch.startTimeSec - 0.1) {
        return ch.id;
      }
    }
    return episode.chapters[0]?.id ?? null;
  }, [episode, currentTimeSec]);

  const triggerSeek = (timeSec: number) => {
    setSeekRequest({ timeSec, nonce: Date.now() + Math.random() });
  };

  const handleDeleteWorkspaceData = async () => {
    if (!job) return;
    await fetch(`/api/projects?projectId=${encodeURIComponent(job.projectId)}`, {
      method: "DELETE",
    });
    window.sessionStorage.removeItem("hearloom-project-id");
    router.push("/app");
  };

  if (loading) {
    return (
      <div className="container py-24 flex flex-col items-center justify-center gap-3 text-muted-foreground">
        <Loader2 className="h-7 w-7 animate-spin text-primary" />
        <p className="text-sm">Loading Audio Workspace…</p>
      </div>
    );
  }

  if (error || !episode) {
    return (
      <div className="container max-w-xl py-24 text-center space-y-4">
        <h1 className="text-2xl font-bold">Episode Not Found or Expired</h1>
        <p className="text-sm text-muted-foreground">
          {error ||
            "Temporary episode files may have been automatically cleaned up after their retention window."}
        </p>
        <Button asChild>
          <Link href="/app">
            <ArrowLeft className="h-4 w-4" />
            Back to Audio Studio
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="container py-8 pb-36 space-y-8" data-testid="audio-workspace-page">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="ghost" size="sm">
          <Link href="/app">
            <ArrowLeft className="h-4 w-4" />
            Back to Studio
          </Link>
        </Button>

        <div className="flex flex-wrap items-center gap-2">
          {episode.mode === "briefing" && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="workspace-download-transcript"
              onClick={() => {
                const mdLines: string[] = [
                  `# ${episode.title}`,
                  episode.subtitle ? `_${episode.subtitle}_` : "",
                  "",
                  "## Source Documents",
                  ...(episode.briefingMetadata?.sourceInventory.map(
                    (src) =>
                      `- **${src.filename}** (${src.totalPages} page(s), ${src.wordCount.toLocaleString()} words${
                        src.failedPages.length > 0
                          ? `, failed pages: ${src.failedPages.join(", ")}`
                          : ""
                      })`
                  ) ?? []),
                  "",
                  ...(episode.briefingMetadata?.unverifiedOrMissingNotes.length
                    ? [
                        "## Uncertainties & Missing Evidence Notes",
                        ...episode.briefingMetadata.unverifiedOrMissingNotes.map((n) => `- ${n}`),
                        "",
                      ]
                    : []),
                  "## Briefing Transcript & Source References",
                ];

                for (const ch of episode.chapters) {
                  mdLines.push("", `### ${ch.title}`);
                  const segs = episode.transcriptSegments.filter((s) => s.chapterId === ch.id);
                  for (const seg of segs) {
                    const refs =
                      seg.sourceReferences && seg.sourceReferences.length > 0
                        ? ` [${seg.sourceReferences.join("; ")}]`
                        : "";
                    mdLines.push("", `[${formatDuration(seg.startTimeSec)}] ${seg.text}${refs}`);
                  }
                }

                const blob = new Blob([mdLines.join("\n")], { type: "text/markdown;charset=utf-8" });
                const url = URL.createObjectURL(blob);
                const a = document.createElement("a");
                a.href = url;
                a.download = `${episode.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}-briefing.md`;
                a.click();
                URL.revokeObjectURL(url);
              }}
            >
              <FileText className="h-3.5 w-3.5" />
              Download Transcript (.md)
            </Button>
          )}
          <Button asChild variant="outline" size="sm">
            <a
              href={`/api/jobs/${episode.jobId}/audio?download=1`}
              download
              data-testid="workspace-download-mp3"
            >
              <Download className="h-3.5 w-3.5" />
              Download Full MP3 ({formatBytes(episode.fileSizeBytes)})
            </a>
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            onClick={handleDeleteWorkspaceData}
            data-testid="workspace-delete-btn"
            className="text-destructive hover:text-destructive"
          >
            <Trash2 className="h-3.5 w-3.5" />
            Delete Episode Data
          </Button>
        </div>
      </div>

      {/* Episode Header */}
      <div className="space-y-3 border-b border-border/70 pb-6">
        <div className="flex flex-wrap items-center gap-2">
          {episode.mode === "verbatim" ? (
            <Badge variant="success" className="gap-1">
              <BookOpen className="h-3.5 w-3.5" />
              Authoritative Verbatim Reading (Zero LLM)
            </Badge>
          ) : episode.mode === "briefing" ? (
            <Badge variant="default" className="gap-1">
              <FileText className="h-3.5 w-3.5" />
              Research Briefing · Single Narrator
            </Badge>
          ) : (
            <Badge variant="default" className="gap-1">
              <Mic2 className="h-3.5 w-3.5" />
              AI Podcast Adaptation
            </Badge>
          )}
          <Badge variant="secondary" className="gap-1">
            <Clock className="h-3 w-3" />
            {formatDuration(episode.durationSec)}
          </Badge>
          <Badge variant="outline">{episode.chapters.length} Chapters</Badge>
        </div>

        <h1
          data-testid="workspace-episode-title"
          className="text-2xl sm:text-4xl font-bold tracking-tight"
        >
          {episode.title}
        </h1>
        <p className="text-sm sm:text-base text-muted-foreground max-w-3xl">
          {episode.subtitle}
        </p>

        {episode.compression && (
          <div className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3 text-xs text-muted-foreground flex items-start gap-2.5 max-w-3xl">
            <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
            <span>{episode.compression.disclosureText}</span>
          </div>
        )}

        {episode.mode === "briefing" && episode.briefingMetadata && (
          <div className="grid gap-3 md:grid-cols-2 max-w-5xl pt-2">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-3 text-xs space-y-1.5">
              <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
                <CheckCircle2 className="h-4 w-4 text-emerald-600" />
                Source Inventory (
                {episode.briefingMetadata.verifiedCitations.filter((c) => c.verifiedInSource).length}{" "}
                verified citations)
              </div>
              <div className="flex flex-wrap gap-1.5">
                {episode.briefingMetadata.sourceInventory.map((src) => (
                  <span
                    key={src.documentId}
                    className="inline-flex items-center rounded-md bg-white border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-900"
                  >
                    {src.filename} · {src.totalPages}p
                  </span>
                ))}
              </div>
            </div>

            {episode.briefingMetadata.unverifiedOrMissingNotes.length > 0 && (
              <div className="rounded-xl border border-amber-200 bg-amber-50/80 px-4 py-3 text-xs text-amber-950 space-y-1">
                <div className="flex items-center gap-1.5 font-semibold">
                  <AlertTriangle className="h-4 w-4 text-amber-600" />
                  Uncertainties &amp; Missing Evidence Notes
                </div>
                <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
                  {episode.briefingMetadata.unverifiedOrMissingNotes.slice(0, 4).map((note, idx) => (
                    <li key={idx}>{note}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Main Workspace Grid: Left = Chapters + Speakers, Right = Interactive Transcript */}
      <div className="grid gap-6 lg:grid-cols-12">
        <div className="lg:col-span-4 space-y-6">
          {/* Chapters Card */}
          <Card data-testid="workspace-chapter-list">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <ListMusic className="h-4 w-4 text-primary" />
                Episode Chapters
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              {episode.chapters.map((ch, idx) => {
                const isActive = ch.id === activeChapterId;
                return (
                  <button
                    key={ch.id}
                    type="button"
                    data-testid={`workspace-chapter-btn-${idx}`}
                    onClick={() => triggerSeek(ch.startTimeSec)}
                    className={`w-full rounded-xl border p-3 text-left transition-colors ${
                      isActive
                        ? "border-primary bg-primary/10"
                        : "border-border/70 bg-background/50 hover:bg-secondary/50"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-primary">
                        Chapter {idx + 1}
                      </span>
                      <span className="text-xs tabular-nums text-muted-foreground">
                        {formatDuration(ch.startTimeSec)}
                      </span>
                    </div>
                    <p className="mt-1 text-sm font-medium text-foreground leading-snug">
                      {ch.title}
                    </p>
                    {ch.summary && (
                      <p className="mt-1 text-xs text-muted-foreground line-clamp-2">
                        {ch.summary}
                      </p>
                    )}
                  </button>
                );
              })}
            </CardContent>
          </Card>

          {/* Speakers Card */}
          <Card data-testid="workspace-speakers-card">
            <CardHeader className="pb-3">
              <CardTitle className="text-base flex items-center gap-2">
                <Users className="h-4 w-4 text-primary" />
                Speaker Identification
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2.5">
              {episode.speakers.map((sp, idx) => (
                <div
                  key={sp.speakerId}
                  className="flex items-center justify-between rounded-xl border border-border/70 bg-background/50 px-3.5 py-2.5 text-sm"
                >
                  <div className="flex items-center gap-2.5">
                    <span
                      className={`h-2.5 w-2.5 rounded-full ${
                        idx === 0 ? "bg-primary" : "bg-emerald-500"
                      }`}
                    />
                    <div>
                      <p className="font-medium text-foreground">{sp.speakerName}</p>
                      <p className="text-xs text-muted-foreground">{sp.role}</p>
                    </div>
                  </div>
                  <Badge variant="outline" className="font-mono text-[11px]">
                    {sp.voiceId}
                  </Badge>
                </div>
              ))}
            </CardContent>
          </Card>
        </div>

        {/* Full Synchronized Transcript / Script */}
        <div className="lg:col-span-8">
          <Card data-testid="workspace-transcript-card">
            <CardHeader className="border-b border-border/60 pb-4">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-base">
                  {episode.mode === "verbatim"
                    ? "Synchronized Verbatim Source Transcript"
                    : episode.mode === "briefing"
                      ? "Synchronized Briefing Transcript & Source References"
                      : "Synchronized Podcast Script & Dialogue"}
                </CardTitle>
                <span className="text-xs text-muted-foreground">
                  Click any passage to jump audio
                </span>
              </div>
            </CardHeader>
            <CardContent className="pt-5 space-y-6 max-h-[70vh] overflow-y-auto">
              {episode.chapters.map((chapter, chapIdx) => {
                const segs = episode.transcriptSegments.filter(
                  (s) => s.chapterId === chapter.id
                );
                return (
                  <div key={chapter.id} className="space-y-3">
                    <div className="flex items-center gap-2 border-b border-border/50 pb-1.5">
                      <Badge variant="secondary">Ch. {chapIdx + 1}</Badge>
                      <h3 className="text-sm font-semibold text-foreground">
                        {chapter.title}
                      </h3>
                      <span className="ml-auto text-xs tabular-nums text-muted-foreground">
                        {formatDuration(chapter.startTimeSec)}
                      </span>
                    </div>

                    <div className="space-y-2.5">
                      {segs.map((seg) => {
                        const isActive = seg.id === activeSegmentId;
                        const isSecondarySpeaker = seg.speakerId === "host_b";

                        return (
                          <button
                            key={seg.id}
                            type="button"
                            onClick={() => triggerSeek(seg.startTimeSec)}
                            className={`w-full rounded-xl border p-3.5 text-left transition-all ${
                              isActive
                                ? "border-primary bg-primary/10 shadow-sm"
                                : "border-border/50 bg-background/40 hover:bg-secondary/35"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 mb-1.5">
                              <span
                                className={`text-xs font-semibold ${
                                  isSecondarySpeaker ? "text-emerald-500" : "text-primary"
                                }`}
                              >
                                {seg.speakerName}
                                <span className="ml-1.5 font-normal text-muted-foreground">
                                  ({seg.voiceId})
                                </span>
                                {seg.pageNumber ? (
                                  <span className="ml-2 font-normal text-muted-foreground">
                                    • p. {seg.pageNumber}
                                  </span>
                                ) : null}
                              </span>
                              <span className="text-xs tabular-nums text-muted-foreground">
                                {formatDuration(seg.startTimeSec)}
                              </span>
                            </div>
                            <p className="text-sm text-foreground/95 leading-relaxed">
                              {seg.text}
                            </p>
                            {seg.sourceReferences && seg.sourceReferences.length > 0 && (
                              <div className="mt-2 flex flex-wrap gap-1.5">
                                {seg.sourceReferences.map((ref, refIdx) => (
                                  <span
                                    key={refIdx}
                                    className="inline-flex items-center rounded-md border border-primary/25 bg-primary/5 px-2 py-0.5 text-[11px] font-medium text-primary"
                                  >
                                    {ref}
                                  </span>
                                ))}
                              </div>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </CardContent>
          </Card>
        </div>
      </div>

      {/* Sticky Bottom Docked Player */}
      <div className="fixed bottom-0 left-0 right-0 z-30 border-t border-border/80 bg-background/90 p-3 sm:p-4 backdrop-blur-lg">
        <div className="container">
          <EpisodeAudioPlayer
            src={`/api/jobs/${episode.jobId}/audio`}
            downloadUrl={`/api/jobs/${episode.jobId}/audio?download=1`}
            title={episode.title}
            subtitle={episode.subtitle}
            mode={episode.mode}
            initialDurationSec={episode.durationSec}
            chapters={episode.chapters}
            seekToTimeRequest={seekRequest}
            onTimeUpdate={setCurrentTimeSec}
          />
        </div>
      </div>
    </div>
  );
}
