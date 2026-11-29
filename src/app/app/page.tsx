"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  ClipboardPaste,
  ExternalLink,
  FileUp,
  Headphones,
  Loader2,
  Mic2,
  Play,
  ShieldCheck,
  Sparkles,
  Trash2,
  Volume2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Textarea } from "@/components/ui/textarea";
import { ExtractionInspector } from "@/components/studio/ExtractionInspector";
import { PodcastScriptEditor } from "@/components/studio/PodcastScriptEditor";
import { EpisodeAudioPlayer } from "@/components/audio/EpisodeAudioPlayer";
import type { AudioGenerationJob, EphemeralProject } from "@/lib/jobs/projectStore";
import {
  ContentDepthPreset,
  DEFAULT_PODCAST_SETTINGS,
  DURATION_PRESET_TARGETS,
  EpisodeDurationPreset,
  PodcastGenerationSettings,
  PodcastScript,
} from "@/lib/podcast/types";
import type { TTSVoiceCatalogItem } from "@/lib/tts-client/ttsClient";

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

  const [status, setStatus] = useState<SystemStatusPayload | null>(null);
  const [project, setProject] = useState<EphemeralProject | null>(null);
  const [inputTab, setInputTab] = useState<"upload" | "paste">("upload");
  const [isDragOver, setIsDragOver] = useState(false);

  // Paste state
  const [pasteTitle, setPasteTitle] = useState("");
  const [pasteText, setPasteText] = useState("");

  // Mode & Settings state
  const [mode, setMode] = useState<"verbatim" | "podcast">("podcast");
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

  // Action & Job state
  const [busyMessage, setBusyMessage] = useState<string | null>(null);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [infoBanner, setInfoBanner] = useState<string | null>(null);
  const [activeJob, setActiveJob] = useState<AudioGenerationJob | null>(null);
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

  // Poll active audio job until completed or failed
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
          if (data.job.status === "failed") {
            setErrorBanner(data.job.error || "Audio generation failed.");
          }
        }
      } catch {
        // continue polling
      }
    }, 1200);

    return () => clearInterval(interval);
  }, [activeJob]);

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
        `Extracted ${payload.addedDocuments?.length ?? files.length} document(s) into your source queue.`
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
      setInfoBanner("Added pasted text to your source queue.");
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

  const handleGeneratePodcastScript = async () => {
    if (!project || project.documents.length === 0) {
      setErrorBanner("Upload or paste at least one document first.");
      return;
    }

    setErrorBanner(null);
    setInfoBanner(null);
    setBusyMessage("Generating grounded podcast script from your documents…");

    try {
      const res = await fetch(`/api/projects/${project.id}/script`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ settings: podcastSettings }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Podcast script generation failed.");
      }
      setProject(payload.project);
      setInfoBanner(
        "Podcast script generated! Review and edit the dialogue below, then click Generate Episode MP3."
      );
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Script generation failed.");
    } finally {
      setBusyMessage(null);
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
    setInfoBanner("Saved script edits.");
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
    setInfoBanner("Regenerated selected chapter.");
  };

  const handleStartAudioGeneration = async (targetMode: "verbatim" | "podcast") => {
    if (!project || project.documents.length === 0) {
      setErrorBanner("Add at least one document first.");
      return;
    }

    setErrorBanner(null);
    setInfoBanner(null);
    setBusyMessage(
      targetMode === "verbatim"
        ? "Queueing deterministic Verbatim audio synthesis…"
        : "Queueing multi-speaker Podcast audio synthesis…"
    );

    try {
      const res = await fetch(`/api/projects/${project.id}/generate-audio`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: targetMode,
          voiceId: verbatimVoice,
          speed: targetMode === "verbatim" ? verbatimSpeed : podcastSettings.speed ?? 1.0,
          customTitle: verbatimCustomTitle.trim() || undefined,
        }),
      });
      const payload = await res.json();
      if (!res.ok) {
        throw new Error(payload?.error || "Failed to start audio generation.");
      }
      setActiveJob(payload.job);
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : "Audio synthesis failed.");
    } finally {
      setBusyMessage(null);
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
    await initProject(true);
    setInfoBanner("Deleted all temporary project documents, scripts, and audio files.");
  };

  const ttsOnline = Boolean(status?.tts.online);
  const llmConfigured = Boolean(status?.llm.configured);
  const hasDocuments = Boolean(project && project.documents.length > 0);
  const isJobRunning = Boolean(
    activeJob &&
      activeJob.status !== "completed" &&
      activeJob.status !== "failed"
  );

  return (
    <div className="container py-8 sm:py-10 space-y-8">
      <audio ref={previewAudioRef} className="hidden" />

      {/* Header + Infrastructure & Ephemeral Privacy Bar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 border-b border-border/70 pb-6">
        <div className="space-y-1">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
            Hearloom Audio Studio
          </h1>
          <p className="text-sm text-muted-foreground">
            Upload documents, verify extraction, and synthesize Verbatim audio or a personalized AI Podcast.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge variant={ttsOnline ? "success" : "warning"} className="gap-1.5 py-1">
            <span
              className={`h-2 w-2 rounded-full ${
                ttsOnline ? "bg-emerald-500" : "bg-amber-500"
              }`}
            />
            TTS: {ttsOnline ? `Kokoro-82M (${status?.tts.device ?? "ready"})` : "Offline"}
          </Badge>

          <Badge variant={llmConfigured ? "default" : "outline"} className="gap-1.5 py-1">
            LLM:{" "}
            {llmConfigured
              ? status?.llm.model
              : "Not Configured (Verbatim Ready)"}
          </Badge>

          <Badge variant="secondary" className="gap-1 py-1">
            <ShieldCheck className="h-3.5 w-3.5 text-primary" />
            Auto-Delete: {status?.privacy.tempFileTtlMinutes ?? 60}m
          </Badge>

          {hasDocuments && (
            <Button
              type="button"
              variant="outline"
              size="sm"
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

      {/* Banners */}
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

      {status && !ttsOnline && (
        <div className="rounded-xl border border-amber-600/25 bg-amber-50 dark:bg-amber-500/10 px-4 py-3 text-xs sm:text-sm text-amber-800 dark:text-amber-400 flex items-start gap-2.5">
          <AlertCircle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <strong>Kokoro-82M Speech Service Offline:</strong> {status.tts.error}{" "}
            You can still upload documents, inspect extraction, and edit scripts. Start the speech server via{" "}
            <code className="rounded bg-background/60 px-1.5 py-0.5">npm run tts:dev</code> before generating audio.
          </div>
        </div>
      )}

      {/* Step 1: Document Ingestion (Upload / Drag-and-Drop / Paste) */}
      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-lg">1. Add Source Documents</CardTitle>
              <CardDescription>
                Upload multiple files or paste text. Supports PDF, Scanned PDF, DOCX, DOC, EPUB, ODT, PPTX, XLSX, CSV, HTML, RTF, Markdown, TXT, JPG, and PNG.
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
                Upload one or multiple documents to build an ordered reading or podcast queue (up to 50 MB per file).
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
                  placeholder="Optional title (e.g., Q3 Research Notes)"
                  value={pasteTitle}
                  data-testid="paste-title-input"
                  onChange={(e) => setPasteTitle(e.target.value)}
                />
              </div>
              <Textarea
                placeholder="Paste any article, essay, report, technical specification, or study notes here…"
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
            <div className="flex items-center gap-2.5 text-sm text-primary font-medium">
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

      {/* Step 2: Listening Mode & Voice / Podcast Settings */}
      <Card>
        <CardHeader>
          <CardTitle className="text-lg">2. Choose Listening Mode & Voice Configuration</CardTitle>
          <CardDescription>
            Select faithful word-for-word Verbatim Reading (no LLM) or conversational AI Podcast Adaptation.
          </CardDescription>
        </CardHeader>

        <CardContent className="space-y-6">
          {/* Mode Selector Cards */}
          <div className="grid gap-4 md:grid-cols-2">
            <button
              type="button"
              onClick={() => setMode("verbatim")}
              data-testid="mode-select-verbatim"
              className={`rounded-2xl border p-4 text-left transition-all ${
                mode === "verbatim"
                  ? "border-emerald-500 bg-emerald-500/10 ring-1 ring-emerald-500"
                  : "border-border bg-card hover:border-border/80 hover:bg-secondary/20"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                  <BookOpen className="h-4 w-4 text-emerald-500" />
                  Mode 1: Verbatim Document Reading
                </span>
                <Badge variant="success">Zero LLM</Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Reads your exact extracted or edited source text word for word in page order. No summarization, rewriting, or editorial content filtering.
              </p>
            </button>

            <button
              type="button"
              onClick={() => setMode("podcast")}
              data-testid="mode-select-podcast"
              className={`rounded-2xl border p-4 text-left transition-all ${
                mode === "podcast"
                  ? "border-primary bg-primary/10 ring-1 ring-primary"
                  : "border-border bg-card hover:border-border/80 hover:bg-secondary/20"
              }`}
            >
              <div className="flex items-center justify-between mb-2">
                <span className="inline-flex items-center gap-2 font-semibold text-foreground">
                  <Mic2 className="h-4 w-4 text-primary" />
                  Mode 2: Document-to-Podcast
                </span>
                <Badge variant="default">AI Adaptation</Badge>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed">
                Transforms one or multiple documents into a chaptered single-host or two-host educational podcast script that you review and edit first.
              </p>
            </button>
          </div>

          {/* Language / Accent Filter */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <span className="text-xs font-medium text-muted-foreground">
              Filter Voices by Language & Accent:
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
              All ({status?.voices.length ?? 0})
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

          {mode === "verbatim" ? (
            <div className="rounded-xl border border-border bg-secondary/15 p-5 space-y-5">
              <div className="grid gap-4 md:grid-cols-3">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Narrator Voice (Kokoro-82M)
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
                            {v.name} — {v.accent} {v.gender} ({v.language})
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
                      title="Preview narrator voice"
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
                    Synthesis Cadence ({verbatimSpeed}x)
                  </label>
                  <select
                    value={String(verbatimSpeed)}
                    onChange={(e) => setVerbatimSpeed(Number.parseFloat(e.target.value))}
                    className="flex h-10 w-full rounded-lg border border-input bg-background px-3 text-sm"
                  >
                    <option value="0.9">0.9x — Deliberate</option>
                    <option value="1">1.0x — Natural Studio</option>
                    <option value="1.1">1.1x — Brisk</option>
                    <option value="1.2">1.2x — Fast Review</option>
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
                  Authoritative source mode: reads every section and page continuously with zero LLM rewriting.
                </p>
                <Button
                  type="button"
                  size="lg"
                  disabled={!hasDocuments || !ttsOnline || isJobRunning || Boolean(busyMessage)}
                  data-testid="generate-verbatim-audio-btn"
                  onClick={() => handleStartAudioGeneration("verbatim")}
                  className="w-full sm:w-auto"
                >
                  <Play className="h-4 w-4" />
                  Generate Verbatim MP3
                </Button>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-border bg-secondary/15 p-5 space-y-5">
              {!llmConfigured && (
                <div className="rounded-lg border border-amber-600/25 bg-amber-50 dark:bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-400">
                  <strong>LLM Provider Required for Podcast Script Generation:</strong> Configure{" "}
                  <code>LLM_BASE_URL</code>, <code>LLM_API_KEY</code>, and <code>LLM_MODEL</code> in{" "}
                  <code>.env.local</code> (for example local Ollama or OpenAI). Note: when using a remote LLM API, document text is sent to that provider.
                </div>
              )}

              <div className="grid gap-4 md:grid-cols-3">
                {/* Episode Duration */}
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

                {/* Host Count */}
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
                    <option value="1">Single-Host Explainer</option>
                  </select>
                </div>

                {/* Content Depth */}
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-foreground">
                    Content Depth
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
                    <option value="concise">Concise Overview</option>
                    <option value="balanced">Balanced Explanation (Default)</option>
                    <option value="detailed">Detailed Exploration</option>
                  </select>
                </div>
              </div>

              {/* Host Voices */}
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
                      <span className="text-xs text-muted-foreground">Distinct Speaker Identity</span>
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
                                {v.name} ({v.accent} {v.gender})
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

              {/* Optional Emphasis / Focus */}
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-foreground">
                  Optional Focus or Topics to Emphasize
                </label>
                <Input
                  placeholder="e.g., Focus on quantitative methodology, Q4 risk factors, and conflicting findings in Section 3"
                  value={podcastSettings.focusPrompt ?? ""}
                  data-testid="podcast-focus-input"
                  onChange={(e) =>
                    setPodcastSettings((p) => ({ ...p, focusPrompt: e.target.value }))
                  }
                />
              </div>

              <div className="flex flex-col sm:flex-row items-center justify-between gap-4 border-t border-border/60 pt-4">
                <p className="text-xs text-muted-foreground">
                  Step 1 of 2: Generate the full podcast script first. Audio is only synthesized after you review the script.
                </p>
                <Button
                  type="button"
                  size="lg"
                  disabled={!hasDocuments || Boolean(busyMessage) || isJobRunning}
                  data-testid="generate-podcast-script-btn"
                  onClick={handleGeneratePodcastScript}
                  className="w-full sm:w-auto"
                >
                  <Sparkles className="h-4 w-4" />
                  Generate Podcast Script
                </Button>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Step 3: Interactive Script Editor (shown in Podcast Mode once script exists) */}
      {mode === "podcast" && project?.podcastScript && (
        <PodcastScriptEditor
          script={project.podcastScript}
          busy={Boolean(busyMessage) || isJobRunning}
          ttsOnline={ttsOnline}
          onSaveScript={handleSaveEditedScript}
          onRegenerateWholeScript={handleGeneratePodcastScript}
          onRegenerateChapter={handleRegenerateChapter}
          onGenerateEpisodeAudio={() => handleStartAudioGeneration("podcast")}
        />
      )}

      {/* Step 4: Audio Generation Progress & Completed Episode Preview */}
      {activeJob && (
        <Card
          data-testid="audio-job-card"
          className="border-primary/35 bg-card/90 shadow-md"
        >
          <CardHeader className="pb-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {activeJob.status === "completed" ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-500" />
                ) : activeJob.status === "failed" ? (
                  <AlertCircle className="h-5 w-5 text-destructive" />
                ) : (
                  <Loader2 className="h-5 w-5 text-primary animate-spin" />
                )}
                <CardTitle className="text-lg">
                  {activeJob.status === "completed"
                    ? "Episode Ready to Stream & Download"
                    : activeJob.status === "failed"
                      ? "Audio Synthesis Failed"
                      : "Synthesizing & Assembling Audio…"}
                </CardTitle>
              </div>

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
          </CardHeader>

          <CardContent className="space-y-4">
            {activeJob.status !== "completed" && (
              <div className="space-y-2">
                <Progress value={activeJob.progressPercent} />
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{activeJob.message}</span>
                  <span className="tabular-nums">{activeJob.progressPercent}%</span>
                </div>
              </div>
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
        </Card>
      )}
    </div>
  );
}
