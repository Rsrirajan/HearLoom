"use client";

import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  FileText,
  Headphones,
  Loader2,
  RefreshCw,
  Save,
  Sparkles,
  Volume2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { BriefingSection, ResearchBriefingScript } from "@/lib/briefing/types";

interface BriefingScriptEditorProps {
  briefing: ResearchBriefingScript;
  onChange: (updated: ResearchBriefingScript) => void;
  onSave: (briefingToSave: ResearchBriefingScript) => Promise<void>;
  onRegenerateWhole: () => Promise<void>;
  onRegenerateSection: (sectionId: string, instruction?: string) => Promise<void>;
  onGenerateAudio: () => Promise<void>;
  isSaving: boolean;
  isRegenerating: boolean;
  regeneratingSectionId: string | null;
  isGeneratingAudio: boolean;
}

const SECTION_TYPE_LABELS: Record<BriefingSection["sectionType"], string> = {
  executive_summary: "Executive Summary",
  key_findings: "Key Findings",
  implications: "Implications",
  counterarguments: "Counterarguments",
  uncertainties: "Uncertainties",
  source_references: "Source References",
};

export function BriefingScriptEditor({
  briefing,
  onChange,
  onSave,
  onRegenerateWhole,
  onRegenerateSection,
  onGenerateAudio,
  isSaving,
  isRegenerating,
  regeneratingSectionId,
  isGeneratingAudio,
}: BriefingScriptEditorProps) {
  const [sectionInstructions, setSectionInstructions] = useState<Record<string, string>>({});
  const [openInstructionId, setOpenInstructionId] = useState<string | null>(null);

  const verifiedCount = briefing.verifiedCitations.filter((c) => c.verifiedInSource).length;
  const unverifiedNotes = briefing.unverifiedOrMissingNotes;

  const updateSection = (sectionId: string, patch: Partial<BriefingSection>) => {
    const nextSections = briefing.sections.map((sec) =>
      sec.id === sectionId ? { ...sec, ...patch } : sec
    );
    const totalWords = nextSections.reduce(
      (sum, sec) => sum + sec.spokenText.split(/\s+/).filter(Boolean).length,
      0
    );
    onChange({
      ...briefing,
      sections: nextSections,
      wordCount: totalWords,
      estimatedDurationMinutes: Math.max(1, Math.round((totalWords / 145) * 10) / 10),
    });
  };

  return (
    <div
      data-testid="briefing-script-editor"
      className="rounded-2xl border border-border bg-card p-5 sm:p-6 shadow-xs space-y-6"
    >
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4 border-b border-border/70 pb-5">
        <div className="space-y-2 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="default" className="gap-1">
              <FileText className="h-3.5 w-3.5" />
              Research Briefing Script Review
            </Badge>
            <Badge variant="secondary" className="gap-1">
              <Volume2 className="h-3 w-3" />
              Single Narrator · {briefing.settings.voiceId.replace("edge:", "")}
            </Badge>
            <Badge variant="outline">
              {briefing.sections.length} Sections · ~{Math.round(briefing.estimatedDurationMinutes)} min (
              {briefing.wordCount.toLocaleString()} words)
            </Badge>
          </div>
          <p className="text-xs text-muted-foreground">
            Review every claim, source citation, and uncertainty note before generating the final MP3.
            Edit narration prose or key takeaways inline.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={onRegenerateWhole}
            disabled={isRegenerating || isGeneratingAudio}
          >
            {isRegenerating ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
            ) : (
              <RefreshCw className="h-3.5 w-3.5 mr-1.5" />
            )}
            Regenerate All
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onSave(briefing)}
            disabled={isSaving || isGeneratingAudio}
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin mr-1.5" />
            ) : (
              <Save className="h-3.5 w-3.5 mr-1.5" />
            )}
            Save Script
          </Button>
        </div>
      </div>

      {/* Title & Subtitle */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-foreground">Briefing Title</label>
          <Input
            value={briefing.title}
            onChange={(e) => onChange({ ...briefing, title: e.target.value })}
            placeholder="Briefing title"
          />
        </div>
        <div className="space-y-1.5">
          <label className="text-xs font-medium text-foreground">Subtitle / Client Scope</label>
          <Input
            value={briefing.subtitle}
            onChange={(e) => onChange({ ...briefing, subtitle: e.target.value })}
            placeholder="Briefing subtitle"
          />
        </div>
      </div>

      {/* Source Attribution & Missing Evidence Guardrail Status */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
        <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-3.5 text-xs space-y-1.5">
          <div className="flex items-center gap-1.5 font-semibold text-emerald-900">
            <CheckCircle2 className="h-4 w-4 text-emerald-600" />
            Source Attribution Check ({verifiedCount} verified citations)
          </div>
          <div className="flex flex-wrap gap-1.5 pt-1">
            {briefing.sourceInventory.map((src) => (
              <span
                key={src.documentId}
                className="inline-flex items-center rounded-md bg-white border border-emerald-200 px-2 py-0.5 text-[11px] font-medium text-emerald-900"
              >
                {src.filename} · {src.totalPages}p
                {src.failedPages.length > 0 ? ` (${src.failedPages.length} failed)` : ""}
              </span>
            ))}
          </div>
        </div>

        <div
          className={`rounded-xl border p-3.5 text-xs space-y-1 ${
            unverifiedNotes.length > 0
              ? "border-amber-200 bg-amber-50/80 text-amber-950"
              : "border-border bg-secondary/40 text-muted-foreground"
          }`}
        >
          <div className="flex items-center gap-1.5 font-semibold">
            <AlertTriangle
              className={`h-4 w-4 ${
                unverifiedNotes.length > 0 ? "text-amber-600" : "text-muted-foreground"
              }`}
            />
            Missing Evidence & Verification Notes
          </div>
          {unverifiedNotes.length > 0 ? (
            <ul className="list-disc pl-4 space-y-0.5 text-[11px]">
              {unverifiedNotes.slice(0, 5).map((note, i) => (
                <li key={i}>{note}</li>
              ))}
            </ul>
          ) : (
            <p className="text-[11px]">
              All parsed citations matched uploaded filenames and page boundaries.
            </p>
          )}
        </div>
      </div>

      {/* Editable Briefing Sections */}
      <div className="space-y-4">
        {briefing.sections.map((section, idx) => {
          const isSectionBusy = regeneratingSectionId === section.id;
          return (
            <div
              key={section.id}
              data-testid={`briefing-section-${section.sectionType}`}
              className="rounded-xl border border-border bg-background p-4 sm:p-5 space-y-3"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="flex items-center gap-2 flex-1">
                  <Badge variant="outline" className="shrink-0 font-mono text-[11px]">
                    0{idx + 1}
                  </Badge>
                  <Badge variant="secondary" className="shrink-0 text-[11px]">
                    {SECTION_TYPE_LABELS[section.sectionType] || section.sectionType}
                  </Badge>
                  <Input
                    value={section.title}
                    onChange={(e) => updateSection(section.id, { title: e.target.value })}
                    className="h-8 text-sm font-semibold"
                  />
                </div>

                <div className="flex items-center gap-1.5">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 text-xs"
                    onClick={() =>
                      setOpenInstructionId(openInstructionId === section.id ? null : section.id)
                    }
                  >
                    <Sparkles className="h-3 w-3 mr-1" />
                    Guide Regen
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 text-xs"
                    disabled={isSectionBusy || isRegenerating || isGeneratingAudio}
                    onClick={() =>
                      onRegenerateSection(section.id, sectionInstructions[section.id])
                    }
                  >
                    {isSectionBusy ? (
                      <Loader2 className="h-3 w-3 animate-spin mr-1" />
                    ) : (
                      <RefreshCw className="h-3 w-3 mr-1" />
                    )}
                    Regenerate Section
                  </Button>
                </div>
              </div>

              {openInstructionId === section.id && (
                <div className="flex items-center gap-2 pt-1">
                  <Input
                    value={sectionInstructions[section.id] || ""}
                    onChange={(e) =>
                      setSectionInstructions((prev) => ({
                        ...prev,
                        [section.id]: e.target.value,
                      }))
                    }
                    placeholder="Optional instruction (e.g., emphasize 2025 margin numbers and add page citations)"
                    className="h-8 text-xs"
                  />
                  <Button
                    type="button"
                    size="sm"
                    className="h-8 text-xs shrink-0"
                    disabled={isSectionBusy || isRegenerating}
                    onClick={() =>
                      onRegenerateSection(section.id, sectionInstructions[section.id])
                    }
                  >
                    Apply
                  </Button>
                </div>
              )}

              <div className="space-y-1.5">
                <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                  Spoken Narration (Single Narrator)
                </label>
                <Textarea
                  value={section.spokenText}
                  onChange={(e) => updateSection(section.id, { spokenText: e.target.value })}
                  rows={5}
                  className="text-sm leading-relaxed"
                />
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Key Points (one per line)
                  </label>
                  <Textarea
                    value={section.keyPoints.join("\n")}
                    onChange={(e) =>
                      updateSection(section.id, {
                        keyPoints: e.target.value
                          .split("\n")
                          .map((l) => l.trim())
                          .filter(Boolean),
                      })
                    }
                    rows={3}
                    className="text-xs font-mono"
                    placeholder="Concise bullet points shown in the written briefing notes"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">
                    Source References (one per line: filename | p. X)
                  </label>
                  <Textarea
                    value={section.sourceReferences.join("\n")}
                    onChange={(e) =>
                      updateSection(section.id, {
                        sourceReferences: e.target.value
                          .split("\n")
                          .map((l) => l.trim())
                          .filter(Boolean),
                      })
                    }
                    rows={3}
                    className="text-xs font-mono"
                    placeholder="e.g. Q3-Market-Report.pdf | p. 4-6"
                  />
                </div>
              </div>

              {section.missingEvidenceNotes.length > 0 && (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-3 py-2 text-[11px] text-amber-900">
                  <strong>Missing / Unverified Notes:</strong>{" "}
                  {section.missingEvidenceNotes.join(" · ")}
                </div>
              )}
            </div>
          );
        })}
      </div>

      {/* Bottom Synthesis CTA */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 rounded-xl border border-primary/25 bg-primary/5 p-4">
        <div className="space-y-0.5">
          <p className="text-sm font-semibold text-foreground">
            Ready to synthesize your Research Briefing MP3?
          </p>
          <p className="text-xs text-muted-foreground">
            Saves your script edits automatically, synthesizes with{" "}
            <span className="font-medium text-foreground">
              {briefing.settings.voiceId.replace("edge:", "")}
            </span>
            , and preserves chapter timestamps &amp; source references.
          </p>
        </div>

        <Button
          type="button"
          data-testid="generate-briefing-mp3-btn"
          size="lg"
          onClick={onGenerateAudio}
          disabled={isGeneratingAudio || isRegenerating}
          className="shrink-0"
        >
          {isGeneratingAudio ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin mr-2" />
              Synthesizing Briefing...
            </>
          ) : (
            <>
              <Headphones className="h-4 w-4 mr-2" />
              Generate Briefing MP3
            </>
          )}
        </Button>
      </div>
    </div>
  );
}
