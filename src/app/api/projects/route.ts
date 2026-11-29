import { NextRequest, NextResponse } from "next/server";
import {
  createOrLoadProject,
  deleteProjectWorkspace,
  getProject,
} from "@/lib/jobs/projectStore";
import { sweepExpiredTempFiles } from "@/lib/cleanup/tempCleanup";

export const dynamic = "force-dynamic";

export async function POST(req: NextRequest) {
  try {
    const body = await req.json().catch(() => ({}));
    const project = await createOrLoadProject(
      typeof body?.projectId === "string" ? body.projectId : undefined
    );
    return NextResponse.json({ project });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Unable to initialize project." },
      { status: 400 }
    );
  }
}

export async function GET(req: NextRequest) {
  const projectId = req.nextUrl.searchParams.get("projectId");
  if (!projectId) {
    return NextResponse.json({ error: "Missing projectId parameter." }, { status: 400 });
  }
  const project = await getProject(projectId);
  if (!project) {
    return NextResponse.json({ error: "Project not found or expired." }, { status: 404 });
  }
  return NextResponse.json({ project });
}

export async function DELETE(req: NextRequest) {
  const projectId = req.nextUrl.searchParams.get("projectId");
  const sweep = await sweepExpiredTempFiles();

  if (projectId) {
    const deleted = await deleteProjectWorkspace(projectId);
    return NextResponse.json({
      deleted,
      projectId,
      expiredSwept: sweep.deletedProjectIds.length,
    });
  }

  return NextResponse.json({
    deleted: false,
    expiredSwept: sweep.deletedProjectIds.length,
  });
}
