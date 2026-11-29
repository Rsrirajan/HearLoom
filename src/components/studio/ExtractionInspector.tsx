"use client";

import React, { useEffect, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Edit3,
  FileText,
  Save,
  ScanLine,
  Trash2,
} from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Textarea } from "@/components/ui/textarea";
import type { CanonicalDocument } from "@/lib/canonical/types";
import { formatBytes } from "@/lib/utils";

interface ExtractionInspectorProps {
  documents: CanonicalDocument[];
  busy?: boolean;
  onReorder: (orderedIds: string[]) => Promise<void>;
  onRemove: (documentId: string) => Promise<void>;
  onSavePageEdit: (
    documentId: string,
    pageNumber: number,
    updatedText: string
  ) => Promise<void>;
}

export function ExtractionInspector({
  documents,
  busy = false,
  onReorder,
  onRemove,
  onSavePageEdit,
}: ExtractionInspectorProps) {
  const [expandedDocId, setExpandedDocId] = useState<string | null>(
    documents[0]?.id ?? null
  );
  const [selectedPageByDoc, setSelectedPageByDoc] = useState<Record<string, number>>({});
  const [editingPageDraft, setEditingPageDraft] = useState<string>("");
  const [isEditing, setIsEditing] = useState(false);

  useEffect(() => {
    if (documents.length > 0 && (!expandedDocId || !documents.some((d) => d.id === expandedDocId))) {
      setExpandedDocId(documents[0].id);
    }
  }, [documents, expandedDocId]);

  const moveDoc = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= documents.length) return;
    const ids = documents.map((d) => d.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(targetIdx, 0, moved);
    await onReorder(ids);
  };

  if (documents.length === 0) {
    return null;
  }

  const totalChars = documents.reduce((sum, d) => sum + d.stats.totalCharCount, 0);
  const totalWords = documents.reduce((sum, d) => sum + d.stats.wordCount, 0);
  const totalPages = documents.reduce((sum, d) => sum + d.stats.totalPages, 0);

  return (
    <div className="space-y-4" data-testid="extraction-inspector">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-foreground">
            Source Queue ({documents.length} {documents.length === 1 ? "Document" : "Documents"})
          </h3>
          <p className="text-xs text-muted-foreground">
            {totalPages} page(s) • {totalWords.toLocaleString()} words •{" "}
            {totalChars.toLocaleString()} extracted characters in reading order
          </p>
        </div>
      </div>

      <div className="space-y-3">
        {documents.map((doc, idx) => {
          const isExpanded = expandedDocId === doc.id;
          const activePageNum = selectedPageByDoc[doc.id] ?? doc.pages[0]?.pageNumber ?? 1;
          const activePage =
            doc.pages.find((p) => p.pageNumber === activePageNum) ?? doc.pages[0];
          const activePageText = activePage
            ? activePage.blocks.map((b) => b.text).join("\n\n")
            : "";

          return (
            <Card
              key={doc.id}
              data-testid={`doc-card-${idx}`}
              className="overflow-hidden border-border/90"
            >
              <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5 bg-secondary/30">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-primary/15 text-xs font-semibold text-primary">
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="truncate font-medium text-sm text-foreground">
                        {doc.filename}
                      </span>
                      <Badge variant="secondary" className="uppercase text-[10px]">
                        {doc.format.replace("_", " ")}
                      </Badge>
                      {doc.stats.ocrPages > 0 && (
                        <Badge variant="outline" className="gap-1 text-[10px]">
                          <ScanLine className="h-3 w-3" />
                          OCR ({doc.stats.ocrPages}p)
                        </Badge>
                      )}
                      {doc.stats.isComplete ? (
                        <Badge variant="success" className="gap-1 text-[10px]">
                          <CheckCircle2 className="h-3 w-3" />
                          Complete
                        </Badge>
                      ) : (
                        <Badge variant="warning" className="gap-1 text-[10px]">
                          <AlertTriangle className="h-3 w-3" />
                          Incomplete Pages
                        </Badge>
                      )}
                      {doc.userEdited && (
                        <Badge variant="default" className="text-[10px]">
                          Edited
                        </Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {doc.stats.totalPages} page(s) •{" "}
                      {doc.stats.totalCharCount.toLocaleString()} chars •{" "}
                      {doc.stats.wordCount.toLocaleString()} words •{" "}
                      {formatBytes(doc.fileSizeBytes)}
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-1">
                  {documents.length > 1 && (
                    <>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={busy || idx === 0}
                        onClick={() => moveDoc(idx, -1)}
                        aria-label="Move document earlier in queue"
                        title="Move up"
                      >
                        <ArrowUp className="h-4 w-4" />
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={busy || idx === documents.length - 1}
                        onClick={() => moveDoc(idx, 1)}
                        aria-label="Move document later in queue"
                        title="Move down"
                      >
                        <ArrowDown className="h-4 w-4" />
                      </Button>
                    </>
                  )}

                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setIsEditing(false);
                      setExpandedDocId(isExpanded ? null : doc.id);
                    }}
                  >
                    {isExpanded ? (
                      <>
                        Hide Text <ChevronUp className="h-3.5 w-3.5" />
                      </>
                    ) : (
                      <>
                        Inspect / Edit <ChevronDown className="h-3.5 w-3.5" />
                      </>
                    )}
                  </Button>

                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={busy}
                    onClick={() => onRemove(doc.id)}
                    aria-label={`Remove ${doc.filename}`}
                    className="text-muted-foreground hover:text-destructive"
                  >
                    <Trash2 className="h-4 w-4" />
                  </Button>
                </div>
              </div>

              {doc.stats.warnings.length > 0 && (
                <div className="border-t border-amber-600/20 bg-amber-50 dark:bg-amber-500/5 px-4 py-2 text-xs text-amber-800 dark:text-amber-400 flex items-start gap-2">
                  <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
                  <div>
                    {doc.stats.warnings.map((w, wIdx) => (
                      <p key={wIdx}>{w}</p>
                    ))}
                  </div>
                </div>
              )}

              {isExpanded && (
                <CardContent className="pt-4 space-y-3 border-t border-border/60">
                  {doc.pages.length > 1 && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs text-muted-foreground mr-1">Page:</span>
                      {doc.pages.map((p) => (
                        <button
                          key={p.pageNumber}
                          type="button"
                          onClick={() => {
                            setIsEditing(false);
                            setSelectedPageByDoc((prev) => ({
                              ...prev,
                              [doc.id]: p.pageNumber,
                            }));
                          }}
                          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                            p.pageNumber === activePageNum
                              ? "bg-primary text-primary-foreground"
                              : p.status === "failed" || p.status === "partial"
                                ? "bg-amber-500/15 text-amber-500 hover:bg-amber-500/25"
                                : "bg-secondary text-secondary-foreground hover:bg-secondary/80"
                          }`}
                        >
                          {p.pageNumber}
                          {p.status === "ocr" ? " (OCR)" : ""}
                          {p.status === "failed" ? " (!)" : ""}
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <FileText className="h-3.5 w-3.5" />
                      <span>
                        Page {activePage?.pageNumber ?? 1} •{" "}
                        {activePage?.charCount.toLocaleString() ?? 0} chars •{" "}
                        {activePage?.blocks.length ?? 0} structural block(s)
                      </span>
                    </div>

                    {!isEditing ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid="edit-extracted-text-btn"
                        onClick={() => {
                          setEditingPageDraft(activePageText);
                          setIsEditing(true);
                        }}
                      >
                        <Edit3 className="h-3.5 w-3.5" />
                        Edit Extracted Text
                      </Button>
                    ) : (
                      <div className="flex items-center gap-2">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          onClick={() => setIsEditing(false)}
                        >
                          Cancel
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy}
                          data-testid="save-extracted-text-btn"
                          onClick={async () => {
                            await onSavePageEdit(
                              doc.id,
                              activePage?.pageNumber ?? 1,
                              editingPageDraft
                            );
                            setIsEditing(false);
                          }}
                        >
                          <Save className="h-3.5 w-3.5" />
                          Save Authoritative Text
                        </Button>
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <Textarea
                      value={editingPageDraft}
                      onChange={(e) => setEditingPageDraft(e.target.value)}
                      rows={9}
                      data-testid="extracted-text-editor"
                      className="font-mono text-xs leading-relaxed"
                    />
                  ) : (
                    <div
                      data-testid="extracted-text-preview"
                      className="max-h-64 overflow-y-auto rounded-xl border border-border/70 bg-background/60 p-3.5 space-y-2.5 text-sm leading-relaxed"
                    >
                      {activePage && activePage.blocks.length > 0 ? (
                        activePage.blocks.map((blk) => (
                          <div key={blk.id}>
                            {blk.type === "heading" ? (
                              <p className="font-semibold text-foreground tracking-tight">
                                {blk.text}
                              </p>
                            ) : (
                              <p className="text-muted-foreground whitespace-pre-wrap">
                                {blk.text}
                              </p>
                            )}
                          </div>
                        ))
                      ) : (
                        <p className="italic text-amber-500 text-xs">
                          {activePage?.errorMessage ||
                            "No text extracted on this page. Click 'Edit Extracted Text' to enter text manually."}
                        </p>
                      )}
                    </div>
                  )}
                </CardContent>
              )}
            </Card>
          );
        })}
      </div>
    </div>
  );
}
