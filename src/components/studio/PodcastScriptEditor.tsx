"use client";

import React, { useState } from "react";
import {
  Info,
  Loader2,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
  Volume2,
  Wand2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { PodcastDialogueLine, PodcastScript } from "@/lib/podcast/types";

interface PodcastScriptEditorProps {
  script: PodcastScript;
  busy?: boolean;
  ttsOnline: boolean;
  onSaveScript: (updated: PodcastScript) => Promise<void>;
  onRegenerateWholeScript: () => Promise<void>;
  onRegenerateChapter: (chapterId: string, instruction?: string) => Promise<void>;
  onGenerateEpisodeAudio: () => Promise<void>;
}

export function PodcastScriptEditor({
  script,
  busy = false,
  ttsOnline,
  onSaveScript,
  onRegenerateWholeScript,
  onRegenerateChapter,
  onGenerateEpisodeAudio,
}: PodcastScriptEditorProps) {
  const [draft, setDraft] = useState<PodcastScript>(script);
  const [hasUnsavedEdits, setHasUnsavedEdits] = useState(false);
  const [regeneratingChapterId, setRegeneratingChapterId] = useState<string | null>(null);
  const [chapterPromptById, setChapterPromptById] = useState<Record<string, string>>({});

  // Sync local draft when an external regeneration updates script.updatedAt / script.id
  React.useEffect(() => {
    setDraft(script);
    setHasUnsavedEdits(false);
  }, [script]);

  const updateLineText = (chapterIdx: number, lineIdx: number, text: string) => {
    setDraft((prev) => {
      const chapters = prev.chapters.map((ch, cIdx) => {
        if (cIdx !== chapterIdx) return ch;
        const lines = ch.lines.map((l, lIdx) => (lIdx === lineIdx ? { ...l, text } : l));
        return { ...ch, lines };
      });
      return { ...prev, chapters };
    });
    setHasUnsavedEdits(true);
  };

  const toggleLineSpeaker = (chapterIdx: number, lineIdx: number) => {
    if (draft.hosts.length < 2) return;
    setDraft((prev) => {
      const chapters = prev.chapters.map((ch, cIdx) => {
        if (cIdx !== chapterIdx) return ch;
        const lines = ch.lines.map((l, lIdx) => {
          if (lIdx !== lineIdx) return l;
          const nextHost =
            l.speakerId === "host_a" ? prev.hosts[1] : prev.hosts[0];
          return {
            ...l,
            speakerId: nextHost.id,
            speakerName: nextHost.name,
            voiceId: nextHost.voiceId,
          };
        });
        return { ...ch, lines };
      });
      return { ...prev, chapters };
    });
    setHasUnsavedEdits(true);
  };

  const addLineAfter = (chapterIdx: number, afterLineIdx: number) => {
    setDraft((prev) => {
      const chapters = prev.chapters.map((ch, cIdx) => {
        if (cIdx !== chapterIdx) return ch;
        const currentLine = ch.lines[afterLineIdx];
        const nextHost =
          prev.hosts.length === 2 && currentLine?.speakerId === "host_a"
            ? prev.hosts[1]
            : prev.hosts[0];
        const newLine: PodcastDialogueLine = {
          id: `custom-line-${Date.now()}`,
          speakerId: nextHost.id,
          speakerName: nextHost.name,
          voiceId: nextHost.voiceId,
          text: "Add spoken dialogue here…",
        };
        const lines = [...ch.lines];
        lines.splice(afterLineIdx + 1, 0, newLine);
        return { ...ch, lines };
      });
      return { ...prev, chapters };
    });
    setHasUnsavedEdits(true);
  };

  const deleteLine = (chapterIdx: number, lineIdx: number) => {
    setDraft((prev) => {
      const chapters = prev.chapters.map((ch, cIdx) => {
        if (cIdx !== chapterIdx) return ch;
        if (ch.lines.length <= 1) return ch;
        return {
          ...ch,
          lines: ch.lines.filter((_, idx) => idx !== lineIdx),
        };
      });
      return { ...prev, chapters };
    });
    setHasUnsavedEdits(true);
  };

  const persistIfDirty = async () => {
    if (hasUnsavedEdits) {
      await onSaveScript(draft);
      setHasUnsavedEdits(false);
    }
  };

  const totalDialogueTurns = draft.chapters.reduce(
    (sum, ch) => sum + ch.lines.length,
    0
  );

  return (
    <Card className="border-primary/30" data-testid="podcast-script-editor">
      <CardHeader className="space-y-4 border-b border-border/70">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant="default">Podcast Script Review</Badge>
              <Badge variant="outline">
                {draft.chapters.length} Chapters • {totalDialogueTurns} Dialogue Turns
              </Badge>
              <Badge variant="secondary">
                ~{draft.compression.estimatedDurationMinutes} min ({draft.compression.scriptWordCount.toLocaleString()} words)
              </Badge>
            </div>
            <CardTitle className="text-xl pt-1">
              Review & Edit Podcast Script Before Audio Synthesis
            </CardTitle>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={busy}
              onClick={onRegenerateWholeScript}
              data-testid="regenerate-whole-script-btn"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              Regenerate Whole Script
            </Button>

            {hasUnsavedEdits && (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                disabled={busy}
                onClick={persistIfDirty}
                data-testid="save-script-edits-btn"
              >
                Save Script Changes
              </Button>
            )}
          </div>
        </div>

        {/* Clear Adaptation vs. Authoritative Source Disclosure */}
        <div className="rounded-xl border border-primary/20 bg-primary/5 p-3 text-xs text-muted-foreground flex items-start gap-2.5">
          <Info className="h-4 w-4 text-primary shrink-0 mt-0.5" />
          <div className="space-y-0.5">
            <p className="text-foreground font-medium">
              Podcast Adaptation Notice ({draft.compression.compressionRatioPercent}% of source word count)
            </p>
            <p>{draft.compression.disclosureText}</p>
          </div>
        </div>

        {/* Episode Title & Speaker Voice Mapping */}
        <div className="grid gap-3 md:grid-cols-2">
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Episode Title</label>
            <Input
              value={draft.title}
              data-testid="script-title-input"
              onChange={(e) => {
                setDraft((p) => ({ ...p, title: e.target.value }));
                setHasUnsavedEdits(true);
              }}
            />
          </div>
          <div className="space-y-1">
            <label className="text-xs font-medium text-muted-foreground">Speaker Voice Mapping</label>
            <div className="flex flex-wrap items-center gap-2 h-10 rounded-lg border border-border bg-secondary/30 px-3 text-xs">
              {draft.hosts.map((h) => (
                <span key={h.id} className="inline-flex items-center gap-1.5">
                  <span
                    className={`h-2 w-2 rounded-full ${
                      h.id === "host_a" ? "bg-primary" : "bg-emerald-500"
                    }`}
                  />
                  <strong className="text-foreground">{h.name}</strong>
                  <span className="text-muted-foreground">({h.voiceId})</span>
                </span>
              ))}
            </div>
          </div>
        </div>
      </CardHeader>

      <CardContent className="pt-6 space-y-6">
        {draft.chapters.map((chapter, chapIdx) => {
          const isRegeneratingThis = regeneratingChapterId === chapter.id;

          return (
            <div
              key={chapter.id}
              data-testid={`script-chapter-${chapIdx}`}
              className="rounded-xl border border-border bg-background/50 p-4 space-y-3.5"
            >
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-3">
                <div className="flex items-center gap-2.5 flex-1 min-w-[220px]">
                  <Badge variant="secondary">Ch. {chapIdx + 1}</Badge>
                  <Input
                    value={chapter.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDraft((prev) => ({
                        ...prev,
                        chapters: prev.chapters.map((c, idx) =>
                          idx === chapIdx ? { ...c, title: val } : c
                        ),
                      }));
                      setHasUnsavedEdits(true);
                    }}
                    className="h-8 font-semibold text-sm"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <Input
                    placeholder="Optional section focus…"
                    value={chapterPromptById[chapter.id] ?? ""}
                    onChange={(e) =>
                      setChapterPromptById((p) => ({ ...p, [chapter.id]: e.target.value }))
                    }
                    className="h-8 w-44 text-xs"
                  />
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={busy || isRegeneratingThis}
                    data-testid={`regen-chapter-btn-${chapIdx}`}
                    onClick={async () => {
                      await persistIfDirty();
                      setRegeneratingChapterId(chapter.id);
                      try {
                        await onRegenerateChapter(
                          chapter.id,
                          chapterPromptById[chapter.id]
                        );
                      } finally {
                        setRegeneratingChapterId(null);
                      }
                    }}
                  >
                    {isRegeneratingThis ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Wand2 className="h-3.5 w-3.5" />
                    )}
                    Regenerate Section
                  </Button>
                </div>
              </div>

              <div className="space-y-2.5">
                {chapter.lines.map((line, lineIdx) => {
                  const isHostA = line.speakerId === "host_a";
                  return (
                    <div
                      key={line.id}
                      data-testid={`dialogue-line-${chapIdx}-${lineIdx}`}
                      className="group rounded-lg border border-border/70 bg-card p-3 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => toggleLineSpeaker(chapIdx, lineIdx)}
                            disabled={draft.hosts.length < 2}
                            title={
                              draft.hosts.length === 2
                                ? "Click to switch speaker"
                                : "Single-host episode"
                            }
                            className={`inline-flex items-center gap-1.5 rounded-md px-2.5 py-0.5 text-xs font-semibold transition-colors ${
                              isHostA
                                ? "bg-primary/15 text-primary hover:bg-primary/25"
                                : "bg-emerald-500/15 text-emerald-500 hover:bg-emerald-500/25"
                            }`}
                          >
                            {line.speakerName}
                            <span className="font-normal opacity-80">({line.voiceId})</span>
                          </button>
                          {line.sourceReferences && line.sourceReferences.length > 0 && (
                            <span className="text-[11px] text-muted-foreground">
                              [{line.sourceReferences.join(", ")}]
                            </span>
                          )}
                        </div>

                        <div className="flex items-center gap-1">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7"
                            title="Add dialogue turn after this line"
                            onClick={() => addLineAfter(chapIdx, lineIdx)}
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-muted-foreground hover:text-destructive"
                            disabled={chapter.lines.length <= 1}
                            title="Delete dialogue turn"
                            onClick={() => deleteLine(chapIdx, lineIdx)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      </div>

                      <Textarea
                        value={line.text}
                        rows={2}
                        data-testid={`dialogue-textarea-${chapIdx}-${lineIdx}`}
                        onChange={(e) =>
                          updateLineText(chapIdx, lineIdx, e.target.value)
                        }
                        className="min-h-[62px] text-sm leading-relaxed"
                      />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}

        {/* Explicit User Initiation of Audio Synthesis */}
        <div className="rounded-xl border border-primary/30 bg-primary/10 p-4 flex flex-col sm:flex-row items-center justify-between gap-4">
          <div className="space-y-1 text-center sm:text-left">
            <p className="text-sm font-semibold text-foreground flex items-center justify-center sm:justify-start gap-2">
              <Volume2 className="h-4 w-4 text-primary" />
              Ready to Synthesize Multi-Speaker Audio?
            </p>
            <p className="text-xs text-muted-foreground">
              Each dialogue turn will be synthesized with its speaker&apos;s assigned Kokoro-82M voice, paced with natural conversational pauses, and assembled into a chaptered MP3.
            </p>
          </div>

          <Button
            type="button"
            size="lg"
            disabled={busy || !ttsOnline}
            data-testid="generate-podcast-audio-btn"
            onClick={async () => {
              await persistIfDirty();
              await onGenerateEpisodeAudio();
            }}
            className="shrink-0 w-full sm:w-auto"
          >
            <Sparkles className="h-4 w-4" />
            {hasUnsavedEdits ? "Save & Generate Episode MP3" : "Generate Episode MP3"}
          </Button>
        </div>
      </CardContent>
    </Card>
  );
}
