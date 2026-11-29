import { NextRequest, NextResponse } from "next/server";
import { findJobAcrossProjects } from "@/lib/jobs/projectStore";

export const dynamic = "force-dynamic";

export async function GET(
  _req: NextRequest,
  { params }: { params: { jobId: string } }
) {
  const found = await findJobAcrossProjects(params.jobId);
  if (!found) {
    return NextResponse.json(
      { error: "Audio generation job not found or expired." },
      { status: 404 }
    );
  }

  return NextResponse.json({
    job: found.job,
    projectExpiresAt: found.project.expiresAt,
  });
}
