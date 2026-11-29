import { NextRequest, NextResponse } from "next/server";
import {
  updateDocumentPageText,
  updateFullDocumentText,
} from "@/lib/canonical/builder";
import { CanonicalDocument } from "@/lib/canonical/types";
import { getAppConfig } from "@/lib/config";
import { defaultIngestionRegistry } from "@/lib/extraction/registry";
import { DocumentExtractionError } from "@/lib/extraction/types";
import { createOrLoadProject, mutateProject } from "@/lib/jobs/projectStore";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const cfg = getAppConfig();
    const project = await createOrLoadProject(params.projectId);
    const contentType = req.headers.get("content-type") ?? "";

    const newlyExtracted: CanonicalDocument[] = [];
    let currentOrder = project.documents.length;

    if (contentType.includes("multipart/form-data")) {
      const formData = await req.formData();
      const files = formData.getAll("files");

      if (files.length === 0) {
        return NextResponse.json(
          { error: "No files were attached to the upload request." },
          { status: 400 }
        );
      }

      for (const entry of files) {
        if (
          !entry ||
          typeof entry === "string" ||
          typeof (entry as Blob).arrayBuffer !== "function"
        ) {
          continue;
        }
        const fileLike = entry as Blob & { name?: string; type?: string };
        const arrayBuf = await fileLike.arrayBuffer();
        const buffer = Buffer.from(arrayBuf);
        const doc = await defaultIngestionRegistry.ingestBuffer({
          filename: fileLike.name || "Untitled",
          mimeType: fileLike.type || "application/octet-stream",
          buffer,
          orderInProject: currentOrder,
        });
        currentOrder += 1;
        newlyExtracted.push(doc);
      }
    } else {
      const body = await req.json();
      const doc = defaultIngestionRegistry.ingestPastedText({
        title: typeof body?.title === "string" ? body.title : "Pasted Text",
        text: typeof body?.text === "string" ? body.text : "",
        orderInProject: currentOrder,
      });
      newlyExtracted.push(doc);
    }

    const existingChars = project.documents.reduce(
      (sum, d) => sum + d.stats.totalCharCount,
      0
    );
    const addedChars = newlyExtracted.reduce(
      (sum, d) => sum + d.stats.totalCharCount,
      0
    );
    if (existingChars + addedChars > cfg.limits.maxExtractedChars) {
      return NextResponse.json(
        {
          error: `Total project extracted text (${(existingChars + addedChars).toLocaleString()} chars) exceeds configured limit (${cfg.limits.maxExtractedChars.toLocaleString()} chars).`,
          code: "LIMIT_EXCEEDED_CHARS",
        },
        { status: 413 }
      );
    }

    const updatedProject = await mutateProject(project.id, (p) => {
      p.documents.push(...newlyExtracted);
      p.documents.forEach((d, idx) => {
        d.orderInProject = idx;
      });
    });

    return NextResponse.json({
      project: updatedProject,
      addedDocuments: newlyExtracted,
    });
  } catch (err) {
    if (err instanceof DocumentExtractionError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Document ingestion failed." },
      { status: 500 }
    );
  }
}

export async function PATCH(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const body = await req.json();
    const action = body?.action as string;

    const updated = await mutateProject(params.projectId, (project) => {
      if (action === "reorder" && Array.isArray(body.documentIds)) {
        const byId = new Map(project.documents.map((d) => [d.id, d]));
        const nextDocs: CanonicalDocument[] = [];
        for (const id of body.documentIds) {
          const doc = byId.get(String(id));
          if (doc) {
            nextDocs.push(doc);
            byId.delete(String(id));
          }
        }
        // Keep any remaining docs not mentioned
        for (const leftover of byId.values()) {
          nextDocs.push(leftover);
        }
        nextDocs.forEach((d, idx) => {
          d.orderInProject = idx;
        });
        project.documents = nextDocs;
      } else if (action === "remove" && typeof body.documentId === "string") {
        project.documents = project.documents.filter((d) => d.id !== body.documentId);
        project.documents.forEach((d, idx) => {
          d.orderInProject = idx;
        });
      } else if (
        action === "edit_page" &&
        typeof body.documentId === "string" &&
        typeof body.pageNumber === "number" &&
        typeof body.text === "string"
      ) {
        project.documents = project.documents.map((doc) =>
          doc.id === body.documentId
            ? updateDocumentPageText(doc, body.pageNumber, body.text)
            : doc
        );
      } else if (
        action === "edit_full" &&
        typeof body.documentId === "string" &&
        typeof body.text === "string"
      ) {
        project.documents = project.documents.map((doc) =>
          doc.id === body.documentId ? updateFullDocumentText(doc, body.text) : doc
        );
      } else {
        throw new Error("Unsupported document update action.");
      }
    });

    return NextResponse.json({ project: updated });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update documents." },
      { status: 400 }
    );
  }
}
