import { NextRequest, NextResponse } from "next/server";
import {
  generateResearchBriefingScript,
  regenerateBriefingSection,
  syncBriefingMetadata,
} from "@/lib/briefing/briefingEngine";
import {
  BriefingSettings,
  DEFAULT_BRIEFING_SETTINGS,
  ResearchBriefingScript,
} from "@/lib/briefing/types";
import { getProject, mutateProject } from "@/lib/jobs/projectStore";
import { defaultLLMProvider, LLMConfigurationError } from "@/lib/llm/provider";

export const dynamic = "force-dynamic";

function mergeBriefingSettings(raw?: Partial<BriefingSettings>): BriefingSettings {
  return {
    durationPreset:
      raw?.durationPreset === "focused" ? "focused" : DEFAULT_BRIEFING_SETTINGS.durationPreset,
    narratorName:
      typeof raw?.narratorName === "string" && raw.narratorName.trim()
        ? raw.narratorName.trim()
        : DEFAULT_BRIEFING_SETTINGS.narratorName,
    voiceId:
      typeof raw?.voiceId === "string" && raw.voiceId.trim()
        ? raw.voiceId.trim()
        : DEFAULT_BRIEFING_SETTINGS.voiceId,
    speed:
      typeof raw?.speed === "number" && Number.isFinite(raw.speed)
        ? Math.min(1.5, Math.max(0.7, raw.speed))
        : DEFAULT_BRIEFING_SETTINGS.speed,
    focusPrompt:
      typeof raw?.focusPrompt === "string" && raw.focusPrompt.trim()
        ? raw.focusPrompt.trim()
        : undefined,
  };
}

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
        { error: "Upload or paste at least one document before generating a research briefing." },
        { status: 400 }
      );
    }

    const llmStatus = defaultLLMProvider.getStatusSummary();
    if (!llmStatus.configured) {
      return NextResponse.json(
        {
          error: `LLM provider is not configured. Missing environment variables: ${llmStatus.missingVars.join(", ")}.`,
          code: "MISSING_LLM_CREDENTIALS",
          missingVars: llmStatus.missingVars,
        },
        { status: 503 }
      );
    }

    const body = await req.json().catch(() => ({}));

    if (body?.action === "regenerate_section") {
      if (!project.briefingScript) {
        return NextResponse.json(
          { error: "No existing research briefing found to regenerate." },
          { status: 400 }
        );
      }
      const sectionId = typeof body.sectionId === "string" ? body.sectionId : "";
      if (!sectionId) {
        return NextResponse.json({ error: "sectionId is required." }, { status: 400 });
      }

      const updated = await regenerateBriefingSection({
        documents: project.documents,
        briefing: project.briefingScript,
        sectionId,
        userInstruction:
          typeof body.userInstruction === "string" ? body.userInstruction : undefined,
      });

      await mutateProject(project.id, (curr) => {
        curr.briefingScript = updated;
      });

      return NextResponse.json({ briefingScript: updated });
    }

    const settings = mergeBriefingSettings(body?.settings);
    const briefingScript = await generateResearchBriefingScript({
      documents: project.documents,
      settings,
    });

    await mutateProject(project.id, (curr) => {
      curr.briefingScript = briefingScript;
    });

    return NextResponse.json({ briefingScript });
  } catch (err) {
    if (err instanceof LLMConfigurationError) {
      return NextResponse.json(
        {
          error: err.message,
          code: err.code,
          missingVars: defaultLLMProvider.getStatusSummary().missingVars,
        },
        { status: err.statusCode }
      );
    }
    const message =
      err instanceof Error ? err.message : "Failed to generate research briefing script.";
    return NextResponse.json({ error: message }, { status: 422 });
  }
}

export async function PUT(
  req: NextRequest,
  { params }: { params: { projectId: string } }
) {
  const project = await getProject(params.projectId);
  if (!project) {
    return NextResponse.json({ error: "Project session not found." }, { status: 404 });
  }

  const body = await req.json().catch(() => null);
  const incoming = body?.briefingScript as ResearchBriefingScript | undefined;
  if (!incoming || !Array.isArray(incoming.sections) || incoming.sections.length === 0) {
    return NextResponse.json(
      { error: "Invalid research briefing payload. At least one section is required." },
      { status: 400 }
    );
  }

  const sanitizedSections = incoming.sections.map((sec, idx) => ({
    ...sec,
    id: sec.id || `sec-${idx + 1}`,
    orderIndex: idx,
    title: String(sec.title || `Section ${idx + 1}`).trim(),
    keyPoints: Array.isArray(sec.keyPoints)
      ? sec.keyPoints.map((kp) => String(kp).trim()).filter(Boolean)
      : [],
    spokenText: String(sec.spokenText || "").trim(),
    sourceReferences: Array.isArray(sec.sourceReferences)
      ? sec.sourceReferences.map((ref) => String(ref).trim()).filter(Boolean)
      : [],
    missingEvidenceNotes: Array.isArray(sec.missingEvidenceNotes)
      ? sec.missingEvidenceNotes.map((note) => String(note).trim()).filter(Boolean)
      : [],
  }));

  const synced = syncBriefingMetadata(
    {
      ...incoming,
      title: String(incoming.title || "Research Briefing").trim(),
      subtitle: String(incoming.subtitle || "Source-backed audio briefing").trim(),
      sections: sanitizedSections,
    },
    project.documents
  );

  await mutateProject(project.id, (curr) => {
    curr.briefingScript = synced;
  });

  return NextResponse.json({ briefingScript: synced });
}
