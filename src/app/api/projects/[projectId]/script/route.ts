import { NextRequest, NextResponse } from "next/server";
import { getProject, mutateProject } from "@/lib/jobs/projectStore";
import { LLMConfigurationError } from "@/lib/llm/provider";
import {
  generatePodcastScript,
  regeneratePodcastChapter,
  syncScriptVoicesAndMetadata,
} from "@/lib/podcast/scriptEngine";
import { DEFAULT_PODCAST_SETTINGS, PodcastGenerationSettings, PodcastScript } from "@/lib/podcast/types";

export const dynamic = "force-dynamic";

export async function POST(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const project = await getProject(params.projectId);
    if (!project) {
      return NextResponse.json({ error: "Project session not found." }, { status: 404 });
    }
    if (project.documents.length === 0) {
      return NextResponse.json(
        { error: "Upload or paste at least one document first." },
        { status: 400 }
      );
    }

    const body = await req.json().catch(() => ({}));

    if (body?.action === "regenerate_chapter" && typeof body?.chapterId === "string") {
      if (!project.podcastScript) {
        return NextResponse.json(
          { error: "No existing podcast script found to regenerate." },
          { status: 400 }
        );
      }

      const regenerated = await regeneratePodcastChapter({
        documents: project.documents,
        script: project.podcastScript,
        chapterId: body.chapterId,
        userInstruction:
          typeof body.instruction === "string" ? body.instruction : undefined,
      });

      const updatedProject = await mutateProject(project.id, (p) => {
        p.podcastScript = regenerated;
      });

      return NextResponse.json({
        script: regenerated,
        project: updatedProject,
      });
    }

    const settings: PodcastGenerationSettings = {
      ...DEFAULT_PODCAST_SETTINGS,
      ...(body?.settings ?? {}),
    };

    const script = await generatePodcastScript({
      documents: project.documents,
      settings,
    });

    const updatedProject = await mutateProject(project.id, (p) => {
      p.podcastScript = script;
    });

    return NextResponse.json({
      script,
      project: updatedProject,
    });
  } catch (err) {
    if (err instanceof LLMConfigurationError) {
      return NextResponse.json(
        { error: err.message, code: err.code },
        { status: err.statusCode }
      );
    }
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Podcast script generation failed." },
      { status: 422 }
    );
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  try {
    const project = await getProject(params.projectId);
    if (!project) {
      return NextResponse.json({ error: "Project session not found." }, { status: 404 });
    }

    const body = await req.json();
    const incomingScript = body?.script as PodcastScript | undefined;
    if (!incomingScript || !Array.isArray(incomingScript.chapters)) {
      return NextResponse.json({ error: "Invalid script payload." }, { status: 400 });
    }

    const synced = syncScriptVoicesAndMetadata(incomingScript, project.documents);

    const updatedProject = await mutateProject(project.id, (p) => {
      p.podcastScript = synced;
    });

    return NextResponse.json({
      script: synced,
      project: updatedProject,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save edited script." },
      { status: 400 }
    );
  }
}
