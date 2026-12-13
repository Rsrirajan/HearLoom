"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardPaste,
  Edit3,
  ExternalLink,
  FileText,
  FileUp,
  Headphones,
  Loader2,
  Mic2,
  Play,
  Radio,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ExtractionInspector } from "@/components/studio/ExtractionInspector";
import { PodcastScriptEditor } from "@/components/studio/PodcastScriptEditor";
import { BriefingScriptEditor } from "@/components/studio/BriefingScriptEditor";
import { EpisodeAudioPlayer } from "@/components/audio/EpisodeAudioPlayer";
import type { AudioGenerationJob, EphemeralProject } from "@/lib/jobs/projectStore";
import {
  BRIEFING_DURATION_TARGETS,
  BriefingDurationPreset,
  BriefingSettings,
  DEFAULT_BRIEFING_SETTINGS,
  ResearchBriefingScript,
} from "@/lib/briefing/types";
import {
  ContentDepthPreset,
  DEFAULT_PODCAST_SETTINGS,
  DURATION_PRESET_TARGETS,
  EpisodeDurationPreset,
  PodcastGenerationSettings,
  PodcastScript,
} from "@/lib/podcast/types";
import type { TTSVoiceCatalogItem } from "@/lib/tts-client/ttsClient";
import { formatDuration } from "@/lib/utils";

interface SystemStatusPayload {
  tts: {
    online: boolean;
    serviceUrl: string;
    model?: string;
    device?: string;
    error?: string;
  };
  voices: TTSVoiceCatalogItem[];
  llm: {
    configured: boolean;
    model: string | null;
    missingVars: string[];
  };
  privacy: {
    tempFileTtlMinutes: number;
  };
}

export default function StudioAppPage() {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewAudioRef = useRef<HTMLAudioElement | null>(null);
  const generationPanelRef = useRef<HTMLDivElement | null>(null);

  const [status, setStatus] = useState<SystemStatusPayload | null>(null);
  const [project, setProject] = useState<EphemeralProject | null>(null);
  const [inputTab, setInputTab] = useState<"upload" | "paste">("upload");
  const [isDragOver, setIsDragOver] = useState(false);

  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");

  const [mode, setMode] = useState<"briefing" | "verbatim" | "podcast">("briefing");
  const [briefingSettings, setBriefingSettings] = useState<BriefingSettings>({
    ...DEFAULT_BRIEFING_SETTINGS,
  });
  const [isBriefingScriptLoading, setIsBriefingScriptLoading] = useState(false);
  const [isBriefingSaving, setIsBriefingSaving] = useState(false);
  const [regeneratingSectionId, setRegeneratingSectionId] = useState<string | null>(null);
  const [verbatimVoice, setVerbatimVoice] = useState("edge:en-US-AndrewMultilingualNeural");
  const [verbatimSpeed, setVerbatimSpeed] = useState(1.0);
  const [verbatimCustomTitle, setVerbatimCustomTitle] = useState("");
  const [voiceAccentFilter, setVoiceAccentFilter] = useState<string>("all");

  const [podcastSettings, setPodcastSettings] = useState<PodcastGenerationSettings>({
    ...DEFAULT_PODCAST_SETTINGS,
    hosts: [
      {
        id: "host_a",
        name: "Ava",
        role: "lead",
        voiceId: "edge:en-US-AvaMultilingualNeural",
        language: "English",
        accent: "American (Ultra-Natural)",
      },
      {
        id: "host_b",
        name: "Andrew",
        role: "cohost",
        voiceId: "edge:en-US-AndrewMultilingualNeural",
        language: "English",
        accent: "American (Ultra-Natural)",
      },
    ],
  });

  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<AudioGenerationJob | null>(null);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [showAdvancedScriptEditor, setShowAdvancedScriptEditor] = useState(false);
  const [previewingVoiceId, setPreviewingVoiceId] = useState<string | null>(null);

  const refreshSystemStatus = useCallback(async () => {
    try {
      const res = await fetch("/api/status", { cache: "no-store" });
      if (res.ok) {
        const data = (await res.json()) as SystemStatusPayload;
        setStatus(data);
      }
    } catch {
      // ignore transient network check
    }
  }, []);

  const initProject = useCallback(async (forceNew = false) => {
    const storedId = !forceNew
      ? window.sessionStorage.getItem("hearloom-project-id") ?? undefined
      : undefined;

    const res = await fetch("/api/projects", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ projectId: storedId }),
    });
    if (res.ok) {
      const data = await res.json();
      setProject(data.project);
      window.sessionStorage.setItem("hearloom-project-id", data.project.id);
    }
  }, []);

  useEffect(() => {
    void refreshSystemStatus();
    void initProject(false);
  }, [refreshSystemStatus, initProject]);

  const isJobRunning = Boolean(
    activeJob &&
      activeJob.status !== "completed" &&
      activeJob.status !== "failed"
  );

  // Live elapsed stopwatch while generation is active so user has unmistakable visual feedback
  useEffect(() => {
    if (!isJobRunning) return;
    const t0 = Date.now();
    setElapsedSec(0);
    const timer = setInterval(() => {
      setElapsedSec(Math.floor((Date.now() - t0) / 1000));
    }, 1000);
    return () => clearInterval(timer);
  }, [isJobRunning, activeJob?.id]);

  // Poll active audio job until completed or failed, and refresh project once done
  useEffect(() => {
    if (
      !activeJob ||
      activeJob.status === "completed" ||
      activeJob.status === "failed"
    ) {
      return;
    }

    const interval = setInterval(async () => {
      try {
        const res = await fetch(`/api/jobs/${activeJob.id}`, { cache: "no-store" });
        if (!res.ok) return;
        const data = await res.json();
        if (data?.job) {
          setActiveJob(data.job);
          if (data.job.status === "completed") {
            void initProject(false);
          } else if (data.job.status === "failed") {
            setErrorBanner(data.job.error || "Audio generation failed.");
          }
        }
      } catch {
        // continue polling
      }
    }, 1000);

    return () => clearInterval(interval);
  }, [activeJob, initProject]);

  const availableVoices = useMemo(() => {
    const list = status?.voices ?? [];
    if (voiceAccentFilter === "all") return list;
    return list.filter(
      (v) =>
        `${v.language} (${v.accent})` === voiceAccentFilter ||
        v.lang_code === voiceAccentFilter
    );
  }, [status?.voices, voiceAccentFilter]);

  const accentGroups = useMemo(() => {
    const set = new Set<string>();
    for (const v of status?.voices ?? []) {
      set.add(`${v.language} (${v.accent})`);
    }
    return Array.from(set);
  }, [status?.voices]);

  const handleFilesUpload = async (fileList: FileList | File[]) => {
    const files = Array.from(fileList);
    if (files.length === 0) return;

    setErrorBanner(null);
    setInfoBanner(null);
    setBusyMessage(`Extracting ${files.length} file(s)…`);

    try {
      let currentProj = project;
      if (!currentProj) {
        const initRes = await fetch("/api/projects", { method: "POST" });
        const initData = await initRes.json();
        currentProj = initData.project;
        setProject(currentProj);
        window.sessionStorage.setItem("hearloom-project-id", currentProj!.id);
      }

      const formData = new FormData();
      for (const f of files) {
        formData.append("files", f);
      }

      const res = await fetch(`/api/projects/${currentProj!.id}/documents`, {
        method: "POST",
        body: formData,
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Document extraction failed.");
      }

      setProject(payload.project);
      setInfoBanner(
        `Extracted ${payload.addedDocuments?.length ?? files.length} document(s) — ready to generate MP3 below.`
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Upload failed.");
    } finally {
      setBusyMessage(null);
      if (fileInputRef.current) {
        fileInputRef.current.value = "";
      }
    }
  };

  const handleAddPastedText = async () => {
    if (!pasteText.trim()) {
      setErrorBanner("Paste or type some document text before adding.");
      return;
    }

    setErrorBanner(null);
    setInfoBanner(null);
    setBusyMessage("Ingesting pasted text…");

    try {
      let currentProj = project;
      if (!currentProj) {
        const initRes = await fetch("/api/projects", { method: "POST" });
        const initData = await initRes.json();
        currentProj = initData.project;
        setProject(currentProj);
      }

      const res = await fetch(`/api/projects/${currentProj!.id}/documents`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: pasteTitle.trim() || "Pasted Document",
          text: pasteText,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Failed to ingest pasted text.");
      }

      setProject(payload.project);
      setPasteTitle("");
      setPasteText("");
      setInfoBanner("Added pasted text — click Generate MP3 below to start listening.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to add pasted text.");
    } finally {
      setBusyMessage(null);
    }
  };

  const patchDocuments = async (body: Record<string, unknown>) => {
    if (!project) return;
    setErrorBanner(null);
    const res = await fetch(`/api/projects/${project.id}/documents`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const payload = await res.json();
    if (!res.ok) {
      setErrorBanner(payload?.error || "Failed to update source document.");
      return;
    }
    setProject(payload.project);
  };

  const auditionVoice = async (voiceId: string) => {
    setErrorBanner(null);
    setPreviewingVoiceId(voiceId);
    try {
      const res = await fetch("/api/voices/preview", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ voice: voiceId }),
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        throw new Error(err?.error || "Voice preview unavailable.");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      if (previewAudioRef.current) {
        previewAudioRef.current.src = url;
        await previewAudioRef.current.play();
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Voice preview failed.");
    } finally {
      setPreviewingVoiceId(null);
    }
  };

  const handleSaveEditedScript = async (updated: PodcastScript) => {
    if (!project) return;
    setErrorBanner(null);
    const res = await fetch(`/api/projects/${project.id}/script`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ script: updated }),
    });
    const payload = await res.json();
    if (!res.ok) {
      throw new Error(payload?.error || "Failed to save script edits.");
    }
    setProject(payload.project);
  };

  const handleRegenerateChapter = async (chapterId: string, instruction?: string) => {
    if (!project) return;
    setErrorBanner(null);
    const res = await fetch(`/api/projects/${project.id}/script`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        action: "regenerate_chapter",
        chapterId,
        instruction,
      }),
    });
    const payload = await res.json();
    if (!res.ok) {
      setErrorBanner(payload?.error || "Section regeneration failed.");
      return;
    }
    setProject(payload.project);
  };

  const handleGenerateBriefingScript = async () => {
    if (!project || project.documents.length === 0) {
      setErrorBanner("Add at least one document first.");
      return;
    }
    setErrorBanner(null);
    setInfoBanner(null);
    setIsBriefingScriptLoading(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/briefing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: briefingSettings }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Failed to generate research briefing script.");
      }
      setProject((prev) =>
        prev ? { ...prev, briefingScript: payload.briefingScript } : prev
      );
      setInfoBanner(
        "Research briefing script generated with verified source citations. Review or edit sections below, then click Generate Briefing MP3."
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Briefing generation failed.");
    } finally {
      setIsBriefingScriptLoading(false);
    }
  };

  const handleSaveBriefingScript = async (updated: ResearchBriefingScript) => {
    if (!project) return;
    setErrorBanner(null);
    setIsBriefingSaving(true);
    try {
      const res = await fetch(`/api/projects/${project.id}/briefing`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ briefingScript: updated }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Failed to save briefing script edits.");
      }
      setProject((prev) =>
        prev ? { ...prev, briefingScript: payload.briefingScript } : prev
      );
      setInfoBanner("Saved briefing script & citation edits.");
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Failed to save briefing script.");
    } finally {
      setIsBriefingSaving(false);
    }
  };

  const handleRegenerateBriefingSection = async (sectionId: string, userInstruction?: string) => {
    if (!project) return;
    setErrorBanner(null);
    setRegeneratingSectionId(sectionId);
    try {
      const res = await fetch(`/api/projects/${project.id}/briefing`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "regenerate_section",
          sectionId,
          userInstruction,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Failed to regenerate briefing section.");
      }
      setProject((prev) =>
        prev ? { ...prev, briefingScript: payload.briefingScript } : prev
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Section regeneration failed.");
    } finally {
      setRegeneratingSectionId(null);
    }
  };

  /**
   * Direct One-Click Document -> MP3 Generation for Research Briefing, Verbatim & Podcast Modes.
   */
  const handleStartDirectMp3Generation = async (
    targetMode: "verbatim" | "podcast" | "briefing",
    useExistingScript = false
  ) => {
    if (!project || project.documents.length === 0) {
      setErrorBanner("Add at least one document first.");
      return;
    }

    setErrorBanner(null);
    setInfoBanner(null);
    setShowAdvancedScriptEditor(false);

    try {
      if (targetMode === "briefing" && useExistingScript && project.briefingScript) {
        await handleSaveBriefingScript(project.briefingScript);
      }

      const res = await fetch(`/api/projects/${project.id}/generate-audio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: targetMode,
          voiceId: targetMode === "briefing" ? briefingSettings.voiceId : verbatimVoice,
          speed:
            targetMode === "verbatim"
              ? verbatimSpeed
              : targetMode === "briefing"
                ? briefingSettings.speed
                : podcastSettings.speed ?? 1.0,
          customTitle: verbatimCustomTitle.trim() || undefined,
          podcastSettings: targetMode === "podcast" ? podcastSettings : undefined,
          briefingSettings: targetMode === "briefing" ? briefingSettings : undefined,
          useExistingScript,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Failed to start MP3 generation.");
      }
      setActiveJob(payload.job);
      setTimeout(() => {
        generationPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" });
      }, 80);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Audio synthesis failed.");
    }
  };

  const handleDeleteTemporaryProject = async () => {
    if (!project) return;
    setErrorBanner(null);
    await fetch(`/api/projects?projectId=${encodeURIComponent(project.id)}`, {
      method: "DELETE",
    });
    window.sessionStorage.removeItem("hearloom-project-id");
    setActiveJob(null);
    setShowAdvancedScriptEditor(false);
    await initProject(true);
    setInfoBanner("Deleted all temporary project documents, scripts, and audio files.");
  };

  const ttsOnline = Boolean(status?.tts.online);
  const llmConfigured = Boolean(status?.llm.configured);
  const hasDocuments = Boolean(project && project.documents.length > 0);

  const pipelineSteps = useMemo(() => {
    const st = activeJob?.status;
    if (activeJob?.mode === "verbatim") {
      return [
        { key: "extract", label: "1. Source Extracted", done: true, active: false },
        {
          key: "chunk",
          label: "2. Chunking Text",
          done: st === "synthesizing" || st === "assembling" || st === "completed",
          active: st === "queued",
        },
        {
          key: "synth",
          label: "3. Voice Synthesis",
          done: st === "assembling" || st === "completed",
          active: st === "synthesizing",
        },
        {
          key: "master",
          label: "4. Mastering MP3",
          done: st === "completed",
          active: st === "assembling",
        },
      ];
    }
    return [
      { key: "extract", label: "1. Source Extracted", done: true, active: false },
      {
        key: "script",
        label:
          activeJob?.mode === "briefing"
            ? "2. Drafting Grounded Briefing"
            : "2. Adapting Chapters",
        done: st === "synthesizing" || st === "assembling" || st === "completed",
        active: st === "queued" || st === "scripting",
      },
      {
        key: "synth",
        label: "3. Voice Synthesis",
        done: st === "assembling" || st === "completed",
        active: st === "synthesizing",
      },
      {
        key: "master",
        label: "4. Mastering MP3",
        done: st === "completed",
        active: st === "assembling",
      },
    ];
  }, [activeJob]);

  return (
    <div className="container py-8 sm:py-10 space-y-8">
      <audio ref={previewAudioRef} className="hidden" />

      {/* Unmissable Floating Live Generation Banner whenever a job is actively building */}
      {isJobRunning && activeJob && (
        <div
          data-testid="live-generation-sticky-banner"
          onClick={() =>
            generationPanelRef.current?.scrollIntoView({ behavior: "smooth", block: "center" })
          }
          className="sticky top-20 z-30 cursor-pointer rounded-2xl border-2 border-primary bg-background/95 p-3.5 sm:px-5 shadow-[0_12px_40px_-10px_hsl(var(--primary)/0.35)] backdrop-blur-md flex items-center justify-between gap-4"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="relative flex h-3.5 w-3.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
              <span className="relative inline-flex rounded-full h-3.5 w-3.5 bg-primary" />
            </span>
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-semibold text-foreground truncate">
                Generating{" "}
                {activeJob.mode === "briefing"
                  ? "Research Briefing"
                  : activeJob.mode === "podcast"
                    ? "2-Host Podcast"
                    : "Verbatim"}{" "}
                MP3 —{" "}
                <span className="text-primary">{activeJob.progressPercent}%</span>
              </p>
              <p className="text-xs text-muted-foreground truncate">{activeJob.message}</p>
            </div>
          </div>
          <span className="shrink-0 rounded-full bg-primary/10 px-3 py-1 text-xs font-mono font-semibold text-primary">
            {formatDuration(elapsedSec)}
          </span>
        </div>
      )}

      {/* Header + Infrastructure Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border/70 pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            Hearloom Audio Studio
          </h1>
          <p className="text-sm text-muted-foreground">
            Upload or paste documents for a Research Briefing, two-host Podcast, or Verbatim reading. Audio requires an online speech service.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={ttsOnline ? "success" : "warning"} className="gap-1.5 py-1">
            <span
              className={`h-2 w-2 rounded-full ${
                ttsOnline ? "bg-emerald-600" : "bg-amber-500"
              }`}
            />
            Speech: {ttsOnline ? "Ready" : "Unavailable"}
          </Badge>

          <Badge variant={llmConfigured ? "default" : "outline"} className="gap-1.5 py-1">
            LLM: {llmConfigured ? status?.llm.model : "Not Configured (Verbatim Ready)"}
          </Badge>

          <Badge variant="secondary" className="gap-1 py-1">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            Temp cleanup target: {status?.privacy.tempFileTtlMinutes ?? 60}m
          </Badge>

          {hasDocuments && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={isJobRunning}
              onClick={handleDeleteTemporaryProject}
              data-testid="delete-project-data-btn"
              className="text-destructive hover:text-destructive"
            >
              <Trash2 className="h-3.5 w-3.5" />
              Delete Temp Data
            </Button>
          )}
        </div>
      </div>
      {status && !ttsOnline && (
        <p role="status" className="rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
          {status.voices.length} voice options are shown for reference. Preview and MP3 generation require the speech service, which is currently unavailable.
        </p>
      )}

      {errorBanner && (
        <div
          role="alert"
          data-testid="studio-error-banner"
          className="rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive flex items-start gap-2.5"
        >
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="flex-1">{errorBanner}</div>
        </div>
      )}

      {infoBanner && !errorBanner && (
        <div className="rounded-xl border border-emerald-600/25 bg-emerald-50 dark:bg-emerald-500/10 px-4 py-3 text-sm text-emerald-800 dark:text-emerald-400 flex items-start gap-2.5">
          <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5" />
          <div className="flex-1">{infoBanner}</div>
        </div>
      )}

      {/* Step 1: Add Source Documents */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg">1. Add Source Document(s)</CardTitle>
              <CardDescription>
                Upload files or paste any raw text — studies, guides, forum posts, books, PDFs, or scans.
              </CardDescription>
            </div>

            <div className="inline-flex rounded-lg border border-border bg-secondary/40 p-1">
              <button
                type="button"
                onClick={() => setInputTab("upload")}
                data-testid="tab-upload-files"
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  inputTab === "upload"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <FileUp className="h-3.5 w-3.5" />
                Upload Files
              </button>
              <button
                type="button"
                onClick={() => setInputTab("paste")}
                data-testid="tab-paste-text"
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors ${
                  inputTab === "paste"
                    ? "bg-card text-foreground shadow-sm"
                    : "text-muted-foreground hover:text-foreground"
                }`}
              >
                <ClipboardPaste className="h-3.5 w-3.5" />
                Paste Text
              </button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-6">
          {inputTab === "upload" ? (
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                if (e.dataTransfer.files?.length) {
                  void handleFilesUpload(e.dataTransfer.files);
                }
              }}
              onClick={() => fileInputRef.current?.click()}
              data-testid="file-dropzone"
              className={`cursor-pointer rounded-2xl border-2 border-dashed p-8 sm:p-10 text-center transition-colors ${
                isDragOver
                  ? "border-primary bg-primary/10"
                  : "border-border hover:border-primary/50 hover:bg-secondary/20"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                multiple
                data-testid="file-upload-input"
                accept=".pdf,.docx,.doc,.epub,.txt,.md,.markdown,.html,.htm,.rtf,.odt,.pptx,.csv,.xlsx,.png,.jpg,.jpeg"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    void handleFilesUpload(e.target.files);
                  }
                }}
                className="hidden"
              />
              <FileUp className="mx-auto h-9 w-9 text-primary mb-3" />
              <p className="text-sm sm:text-base font-medium text-foreground">
                Drag and drop documents here, or click to browse
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                Supports PDF, Scanned PDF, DOCX, DOC, EPUB, PPTX, XLSX, CSV, HTML, RTF, Markdown, TXT, JPG, and PNG (up to 50 MB).
              </p>
              <p className="mt-2 text-[11px] text-muted-foreground/80">
                Hearloom operates as an automated technical conduit. By submitting files or text, you confirm lawful rights and agree to our{" "}
                <Link
                  href="/terms"
                  onClick={(e) => e.stopPropagation()}
                  className="underline hover:text-foreground"
                >
                  Terms of Service
                </Link>{" "}
                &{" "}
                <Link
                  href="/privacy"
                  onClick={(e) => e.stopPropagation()}
                  className="underline hover:text-foreground"
                >
                  Privacy Policy
                </Link>
                .
              </p>
            </div>
          ) : (
            <div className="space-y-3" data-testid="paste-text-panel">
              <div className="grid gap-3 sm:grid-cols-2">
                <Input
                  placeholder="Optional title (e.g., Forum Guide / Research Paper)"
                  value={pasteTitle}
                  data-testid="paste-title-input"
                  onChange={(e) => setPasteTitle(e.target.value)}
                />
              </div>
              <Textarea
                placeholder="Paste any article, post, guide, study, or notes here — uncensored and read/explained as written…"
                rows={6}
                value={pasteText}
                data-testid="paste-text-textarea"
                onChange={(e) => setPasteText(e.target.value)}
              />
              <div className="flex justify-end">
                <Button
                  type="button"
                  disabled={Boolean(busyMessage) || !pasteText.trim()}
                  data-testid="add-pasted-text-btn"
                  onClick={handleAddPastedText}
                >
                  <ClipboardPaste className="h-4 w-4" />
                  Add Text to Queue
                </Button>
              </div>
            </div>
          )}

          {busyMessage && (
            <div className="flex items-center gap-2.5 rounded-xl bg-primary/10 px-4 py-3 text-sm text-primary font-medium">
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>{busyMessage}</span>
            </div>
          )}

          {project && project.documents.length > 0 && (
            <ExtractionInspector
              documents={project.documents}
              busy={Boolean(busyMessage) || isJobRunning}
              onReorder={(documentIds) =>
                patchDocuments({ action: "reorder", documentIds })
              }
              onRemove={(documentId) =>
                patchDocuments({ action: "remove", documentId })
              }
              onSavePageEdit={(documentId, pageNumber, text) =>
                patchDocuments({
                  action: "edit_page",
                  documentId,
                  pageNumber,
                  text,
                })
              }
            />
          )}
        </CardContent>
      </Card>

      {/* Step 2: Mode, Voices & Audio Briefing Generation */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">2. Choose Mode &amp; Generate Audio</CardTitle>
          <CardDescription>
            Produce a source-backed Research Briefing for client work, a 2-Host Podcast walkthrough, or an exact word-for-word Verbatim reading.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          <div className="grid gap-4 md:grid-cols-3">
            <button
              type="button"
              onClick={() => setMode("briefing")}
              data-testid="mode-select-briefing"
              className={`rounded-2xl border p-4 text-left transition-all ${
                mode === "briefing"
                  ? "border-primary bg-primary/[0.06] ring-1 ring-primary"
                  : "border-border bg-card hover:bg-secondary/30"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                  <FileText className="h-4 w-4 text-primary" />
                  Research Briefing
                </span>
                <Badge variant="default">Single Narrator • Cited</Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                10–15 min structured briefing: Executive Summary, Key Findings, Implications, Counterarguments, Missing Evidence, and Page Citations.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode("podcast")}
              data-testid="mode-select-podcast"
              className={`rounded-2xl border p-4 text-left transition-all ${
                mode === "podcast"
                  ? "border-primary bg-primary/[0.06] ring-1 ring-primary"
                  : "border-border bg-card hover:bg-secondary/30"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                  <Mic2 className="h-4 w-4 text-primary" />
                  2-Host Podcast
                </span>
                <Badge variant="secondary">Conversational • As-Is</Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Two hosts walk directly through every section and argument of your document AS IS from the author&apos;s perspective.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode("verbatim")}
              data-testid="mode-select-verbatim"
              className={`rounded-2xl border p-4 text-left transition-all ${
                mode === "verbatim"
                  ? "border-emerald-600 bg-emerald-50/70 dark:bg-emerald-500/10 ring-1 ring-emerald-600"
                  : "border-border bg-card hover:bg-secondary/30"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                  <BookOpen className="h-4 w-4 text-emerald-600" />
                  Verbatim Reader
                </span>
                <Badge variant="success">Exact Text • Zero LLM</Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Reads every sentence word for word in exact order. Zero summarization, zero rewriting, zero editorial filtering.
              </p>
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs font-medium text-muted-foreground">
              Voice Filter:
            </span>
            <button
              type="button"
              onClick={() => setVoiceAccentFilter("all")}
              className={`rounded-full px-3 py-1 text-xs font-medium ${
                voiceAccentFilter === "all"
                  ? "bg-primary text-primary-foreground"
                  : "bg-secondary text-secondary-foreground"
              }`}
            >
              All Voices ({status?.voices.length ?? 0})
            </button>
            {accentGroups.map((grp) => (
              <button
                key={grp}
                type="button"
                onClick={() => setVoiceAccentFilter(grp)}
                className={`rounded-full px-3 py-1 text-xs font-medium ${
                  voiceAccentFilter === grp
                    ? "bg-primary text-primary-foreground"
                    : "bg-secondary text-secondary-foreground"
                }`}
              >
                {grp}
              </button>
            ))}
          </div>

          {mode === "briefing" ? (
            <div className="rounded-xl border border-border bg-secondary/20 p-5 space-y-5">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Briefing Length
                  </label>
                  <select
                    value={briefingSettings.durationPreset}
                    data-testid="briefing-duration-select"
                    onChange={(e) =>
                      setBriefingSettings((b) => ({
                        ...b,
                        durationPreset: e.target.value as BriefingDurationPreset,
                      }))
                    }
                    className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {(Object.keys(BRIEFING_DURATION_TARGETS) as BriefingDurationPreset[]).map(
                      (key) => (
                        <option key={key} value={key}>
                          {BRIEFING_DURATION_TARGETS[key].label}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Single Narrator Voice (Default)
                  </label>
                  <div className="flex items-center gap-1.5">
                    <select
                      value={briefingSettings.voiceId}
                      data-testid="briefing-voice-select"
                      onChange={(e) =>
                        setBriefingSettings((b) => ({ ...b, voiceId: e.target.value }))
                      }
                      className="flex h-10 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                    >
                      {(availableVoices.length > 0 ? availableVoices : status?.voices ?? []).map(
                        (v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} ({v.accent})
                          </option>
                        )
                      )}
                    </select>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={!ttsOnline || previewingVoiceId === briefingSettings.voiceId}
                      onClick={() => auditionVoice(briefingSettings.voiceId)}
                      title="Preview narrator voice"
                    >
                      {previewingVoiceId === briefingSettings.voiceId ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Pacing Speed ({briefingSettings.speed}x)
                  </label>
                  <select
                    value={String(briefingSettings.speed)}
                    onChange={(e) =>
                      setBriefingSettings((b) => ({
                        ...b,
                        speed: Number.parseFloat(e.target.value) || 1.0,
                      }))
                    }
                    className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="0.9">0.9x Deliberate Executive</option>
                    <option value="1">1.0x Standard Professional</option>
                    <option value="1.15">1.15x Brisk Advisory</option>
                    <option value="1.25">1.25x Fast Review</option>
                  </select>
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  Optional Advisory Question or Focus
                </label>
                <Input
                  placeholder="Optional: e.g., Focus on capital expenditure numbers, adoption risks, and client rollout timelines"
                  value={briefingSettings.focusPrompt ?? ""}
                  data-testid="briefing-focus-input"
                  onChange={(e) =>
                    setBriefingSettings((b) => ({ ...b, focusPrompt: e.target.value }))
                  }
                />
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-border/60 pt-4">
                <p className="text-xs text-muted-foreground">
                  Produces all 6 structured sections with verifiable page citations and explicit missing-evidence callouts. Edit before audio synthesis.
                </p>
                <div className="flex flex-wrap items-center gap-2.5 w-full sm:w-auto justify-end">
                  <Button
                    type="button"
                    variant="outline"
                    size="lg"
                    disabled={
                      !hasDocuments ||
                      !ttsOnline ||
                      isJobRunning ||
                      isBriefingScriptLoading ||
                      Boolean(busyMessage)
                    }
                    data-testid="generate-briefing-audio-direct-btn"
                    onClick={() => handleStartDirectMp3Generation("briefing", false)}
                    className="rounded-full"
                  >
                    <Play className="h-4 w-4" />
                    Direct to MP3
                  </Button>
                  <Button
                    type="button"
                    size="lg"
                    disabled={
                      !hasDocuments ||
                      isJobRunning ||
                      isBriefingScriptLoading ||
                      Boolean(busyMessage)
                    }
                    data-testid="generate-briefing-script-btn"
                    onClick={handleGenerateBriefingScript}
                    className="w-full sm:w-auto rounded-full px-7 font-semibold shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.5)]"
                  >
                    {isBriefingScriptLoading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        Drafting Cited Briefing…
                      </>
                    ) : (
                      <>
                        <Edit3 className="h-4 w-4" />
                        Generate &amp; Review Script
                      </>
                    )}
                  </Button>
                </div>
              </div>
            </div>
          ) : mode === "verbatim" ? (
            <div className="rounded-xl border border-border bg-secondary/20 p-5 space-y-5">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Reader Voice
                  </label>
                  <div className="flex items-center gap-2">
                    <select
                      value={verbatimVoice}
                      data-testid="verbatim-voice-select"
                      onChange={(e) => setVerbatimVoice(e.target.value)}
                      className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                    >
                      {(availableVoices.length > 0 ? availableVoices : status?.voices ?? []).map(
                        (v) => (
                          <option key={v.id} value={v.id}>
                            {v.name} — {v.accent}
                          </option>
                        )
                      )}
                    </select>
                    <Button
                      type="button"
                      variant="outline"
                      size="icon"
                      disabled={!ttsOnline || previewingVoiceId === verbatimVoice}
                      onClick={() => auditionVoice(verbatimVoice)}
                      title="Preview voice"
                    >
                      {previewingVoiceId === verbatimVoice ? (
                        <Loader2 className="h-4 w-4 animate-spin" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </Button>
                  </div>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Reading Speed ({verbatimSpeed}x)
                  </label>
                  <select
                    value={String(verbatimSpeed)}
                    onChange={(e) => setVerbatimSpeed(Number.parseFloat(e.target.value))}
                    className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="0.9">0.9x — Deliberate</option>
                    <option value="1">1.0x — Natural</option>
                    <option value="1.1">1.1x — Brisk</option>
                    <option value="1.2">1.2x — Fast</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Custom Episode Title (Optional)
                  </label>
                  <Input
                    placeholder="Defaults to document filename"
                    value={verbatimCustomTitle}
                    onChange={(e) => setVerbatimCustomTitle(e.target.value)}
                  />
                </div>
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-border/60 pt-4">
                <p className="text-xs text-muted-foreground">
                  Reads 100% of your document word for word straight into a chaptered MP3.
                </p>
                <Button
                  type="button"
                  size="lg"
                  disabled={!hasDocuments || !ttsOnline || isJobRunning || Boolean(busyMessage)}
                  data-testid="generate-verbatim-audio-btn"
                  onClick={() => handleStartDirectMp3Generation("verbatim")}
                  className="w-full sm:w-auto rounded-full px-7 font-semibold"
                >
                  {isJobRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Generating MP3…
                    </>
                  ) : (
                    <>
                      <Play className="h-4 w-4" />
                      Generate Verbatim MP3
                    </>
                  )}
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-secondary/20 p-5 space-y-5">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Episode Duration
                  </label>
                  <select
                    value={podcastSettings.durationPreset}
                    data-testid="podcast-duration-select"
                    onChange={(e) =>
                      setPodcastSettings((p) => ({
                        ...p,
                        durationPreset: e.target.value as EpisodeDurationPreset,
                      }))
                    }
                    className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    {(Object.keys(DURATION_PRESET_TARGETS) as EpisodeDurationPreset[]).map(
                      (key) => (
                        <option key={key} value={key}>
                          {DURATION_PRESET_TARGETS[key].label}
                        </option>
                      )
                    )}
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Host Format
                  </label>
                  <select
                    value={String(podcastSettings.hostCount)}
                    data-testid="podcast-host-count-select"
                    onChange={(e) => {
                      const count = Number(e.target.value) === 1 ? 1 : 2;
                      setPodcastSettings((p) => ({ ...p, hostCount: count }));
                    }}
                    className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="2">Two-Host Conversation (Default)</option>
                    <option value="1">Single-Host Walkthrough</option>
                  </select>
                </div>

                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Detail Level
                  </label>
                  <select
                    value={podcastSettings.depth}
                    data-testid="podcast-depth-select"
                    onChange={(e) =>
                      setPodcastSettings((p) => ({
                        ...p,
                        depth: e.target.value as ContentDepthPreset,
                      }))
                    }
                    className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="concise">Concise Walkthrough</option>
                    <option value="balanced">Balanced Step-by-Step (Default)</option>
                    <option value="detailed">Deep Full-Detail Breakdown</option>
                  </select>
                </div>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                {podcastSettings.hosts.slice(0, podcastSettings.hostCount).map((host, idx) => (
                  <div
                    key={host.id}
                    className="rounded-xl border border-border bg-card p-3.5 space-y-2.5"
                  >
                    <div className="flex items-center justify-between">
                      <Badge variant={idx === 0 ? "default" : "secondary"}>
                        {idx === 0 ? "Host A (Lead)" : "Host B (Co-Host)"}
                      </Badge>
                      <span className="text-xs text-muted-foreground">Human Conversational</span>
                    </div>

                    <div className="grid gap-2 sm:grid-cols-2">
                      <Input
                        value={host.name}
                        placeholder="Host Name"
                        onChange={(e) => {
                          const name = e.target.value;
                          setPodcastSettings((p) => ({
                            ...p,
                            hosts: p.hosts.map((h) =>
                              h.id === host.id ? { ...h, name } : h
                            ),
                          }));
                        }}
                      />

                      <div className="flex items-center gap-1.5">
                        <select
                          value={host.voiceId}
                          data-testid={`host-voice-select-${idx}`}
                          onChange={(e) => {
                            const voiceId = e.target.value;
                            setPodcastSettings((p) => ({
                              ...p,
                              hosts: p.hosts.map((h) =>
                                h.id === host.id ? { ...h, voiceId } : h
                              ),
                            }));
                          }}
                          className="flex h-10 w-full rounded-lg border border-input bg-background px-2.5 text-xs"
                        >
                          {(availableVoices.length > 0 ? availableVoices : status?.voices ?? []).map(
                            (v) => (
                              <option key={v.id} value={v.id}>
                                {v.name} ({v.accent})
                              </option>
                            )
                          )}
                        </select>
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          disabled={!ttsOnline || previewingVoiceId === host.voiceId}
                          onClick={() => auditionVoice(host.voiceId)}
                          title={`Preview ${host.name}'s voice`}
                        >
                          {previewingVoiceId === host.voiceId ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Volume2 className="h-4 w-4" />
                          )}
                        </Button>
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  Optional Focus / Instructions
                </label>
                <Input
                  placeholder="Optional: e.g., Emphasize every specific technique and checklist item in order"
                  value={podcastSettings.focusPrompt ?? ""}
                  data-testid="podcast-focus-input"
                  onChange={(e) =>
                    setPodcastSettings((p) => ({ ...p, focusPrompt: e.target.value }))
                  }
                />
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-border/60 pt-4">
                <p className="text-xs text-muted-foreground">
                  One click: adapts every section from the author&apos;s perspective AS IS and synthesizes the complete multi-speaker MP3 directly.
                </p>
                <Button
                  type="button"
                  size="lg"
                  disabled={!hasDocuments || !ttsOnline || isJobRunning || Boolean(busyMessage)}
                  data-testid="generate-podcast-audio-direct-btn"
                  onClick={() => handleStartDirectMp3Generation("podcast", false)}
                  className="w-full sm:w-auto rounded-full px-7 font-semibold shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.5)]"
                >
                  {isJobRunning ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" />
                      Generating Podcast MP3…
                    </>
                  ) : (
                    <>
                      <Sparkles className="h-4 w-4" />
                      Generate Podcast MP3
                    </>
                  )}
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Prominent, Unmissable Live Generation & Ready Audio Panel */}
      <div ref={generationPanelRef}>
        {activeJob && (
          <Card
            data-testid="audio-job-card"
            className={`overflow-hidden transition-all ${
              isJobRunning
                ? "border-2 border-primary shadow-[0_20px_60px_-15px_hsl(var(--primary)/0.25)]"
                : activeJob.status === "completed"
                  ? "border-2 border-emerald-600/40 shadow-lg"
                  : "border-destructive/50"
            }`}
          >
            {isJobRunning ? (
              <div className="p-6 sm:p-8 space-y-6 bg-gradient-to-b from-primary/[0.06] to-background">
                {/* Top Live Header with Equalizer + Stopwatch + Big Percentage */}
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div className="flex items-center gap-4">
                    <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-primary text-primary-foreground shadow-md">
                      <Radio className="h-7 w-7 animate-pulse" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex items-center gap-1.5 rounded-full bg-primary/15 px-3 py-0.5 text-xs font-semibold text-primary">
                          <Loader2 className="h-3 w-3 animate-spin" />
                          LIVE GENERATION IN PROGRESS
                        </span>
                        <span className="text-xs font-mono text-muted-foreground">
                          {formatDuration(elapsedSec)} elapsed
                        </span>
                      </div>
                      <h3 className="mt-1.5 text-xl sm:text-2xl font-bold tracking-tight text-foreground">
                        {activeJob.status === "scripting"
                          ? "Adapting Document Sections Into Spoken Dialogue…"
                          : activeJob.status === "synthesizing"
                            ? "Synthesizing Human Multi-Speaker Audio…"
                            : "Mastering & Merging Final MP3 via FFmpeg…"}
                      </h3>
                    </div>
                  </div>

                  <div className="text-right">
                    <span className="text-3xl sm:text-4xl font-bold tabular-nums text-primary">
                      {activeJob.progressPercent}%
                    </span>
                  </div>
                </div>

                {/* High-Visibility Animated Progress Bar */}
                <div className="space-y-2">
                  <div className="relative h-4 w-full overflow-hidden rounded-full bg-secondary border border-border/70">
                    <div
                      className="h-full rounded-full bg-primary transition-all duration-500 ease-out"
                      style={{ width: `${Math.max(5, activeJob.progressPercent)}%` }}
                    />
                  </div>
                  <div className="flex items-center justify-between text-xs sm:text-sm font-medium text-muted-foreground">
                    <span>{activeJob.message}</span>
                    {activeJob.totalSegments > 0 && (
                      <span className="tabular-nums font-mono text-foreground">
                        Step {activeJob.completedSegments} / {activeJob.totalSegments}
                      </span>
                    )}
                  </div>
                </div>

                {/* 4-Stage Visual Pipeline Stepper */}
                <div className="grid gap-2.5 sm:grid-cols-4 pt-1">
                  {pipelineSteps.map((step) => (
                    <div
                      key={step.key}
                      className={`rounded-xl border px-3.5 py-3 flex items-center gap-2.5 text-xs font-semibold transition-all ${
                        step.active
                          ? "border-primary bg-primary/10 text-primary shadow-xs"
                          : step.done
                            ? "border-emerald-600/25 bg-emerald-50/70 dark:bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                            : "border-border bg-card text-muted-foreground"
                      }`}
                    >
                      {step.done ? (
                        <Check className="h-4 w-4 shrink-0" />
                      ) : step.active ? (
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                      ) : (
                        <span className="h-2 w-2 rounded-full bg-muted-foreground/40 shrink-0" />
                      )}
                      <span className="truncate">{step.label}</span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <>
                <CardHeader className="pb-3 border-b border-border/60 bg-secondary/20">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      {activeJob.status === "completed" ? (
                        <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                      ) : (
                        <AlertCircle className="h-5 w-5 text-destructive" />
                      )}
                      <CardTitle className="text-lg">
                        {activeJob.status === "completed"
                          ? "MP3 Episode Ready — Stream or Download Below"
                          : "Audio Generation Failed"}
                      </CardTitle>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {activeJob.status === "completed" &&
                        activeJob.mode === "podcast" &&
                        project?.podcastScript && (
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            onClick={() => setShowAdvancedScriptEditor((v) => !v)}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            {showAdvancedScriptEditor
                              ? "Hide Transcript Editor"
                              : "Edit Dialogue & Re-Render"}
                          </Button>
                        )}

                      {activeJob.status === "completed" && activeJob.episode && (
                        <Button asChild size="sm" data-testid="open-audio-workspace-btn">
                          <Link href={`/workspace/${activeJob.id}`}>
                            <Headphones className="h-4 w-4" />
                            Open Full Audio Workspace
                            <ExternalLink className="h-3.5 w-3.5" />
                          </Link>
                        </Button>
                      )}
                    </div>
                  </div>
                </CardHeader>

                <CardContent className="pt-5 space-y-4">
                  {activeJob.status === "failed" && (
                    <p className="text-sm text-destructive">{activeJob.error}</p>
                  )}

                  {activeJob.status === "completed" && activeJob.episode && (
                    <EpisodeAudioPlayer
                      src={`/api/jobs/${activeJob.id}/audio`}
                      downloadUrl={`/api/jobs/${activeJob.id}/audio?download=1`}
                      title={activeJob.episode.title}
                      subtitle={activeJob.episode.subtitle}
                      mode={activeJob.episode.mode}
                      initialDurationSec={activeJob.episode.durationSec}
                      chapters={activeJob.episode.chapters}
                    />
                  )}
                </CardContent>
              </>
            )}
          </Card>
        )}
      </div>

      {/* Research Briefing Script & Citation Editor */}
      {mode === "briefing" && project?.briefingScript && (
        <BriefingScriptEditor
          briefing={project.briefingScript}
          onChange={(updated) =>
            setProject((prev) => (prev ? { ...prev, briefingScript: updated } : prev))
          }
          onSave={handleSaveBriefingScript}
          onRegenerateWhole={handleGenerateBriefingScript}
          onRegenerateSection={handleRegenerateBriefingSection}
          onGenerateAudio={() => handleStartDirectMp3Generation("briefing", true)}
          isSaving={isBriefingSaving}
          isRegenerating={isBriefingScriptLoading}
          regeneratingSectionId={regeneratingSectionId}
          isGeneratingAudio={isJobRunning}
        />
      )}

      {/* Optional Post-Generation Script Editor (only shown if user clicks 'Edit Dialogue & Re-Render') */}
      {showAdvancedScriptEditor && project?.podcastScript && (
        <PodcastScriptEditor
          script={project.podcastScript}
          busy={Boolean(busyMessage) || isJobRunning}
          ttsOnline={ttsOnline}
          onSaveScript={handleSaveEditedScript}
          onRegenerateWholeScript={() => handleStartDirectMp3Generation("podcast", false)}
          onRegenerateChapter={handleRegenerateChapter}
          onGenerateEpisodeAudio={() => handleStartDirectMp3Generation("podcast", true)}
        />
      )}
    </div>
  );
}
