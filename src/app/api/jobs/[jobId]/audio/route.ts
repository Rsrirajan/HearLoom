import fs from "fs/promises";
import { createReadStream } from "fs";
import { Readable } from "stream";
import { NextRequest, NextResponse } from "next/server";
import { findJobAcrossProjects } from "@/lib/jobs/projectStore";

export const dynamic = "force-dynamic";

export async function GET(
  req: NextRequest,
  { params }: { params: { jobId: string } }
) {
  const found = await findJobAcrossProjects(params.jobId);
  if (!found || found.job.status !== "completed" || !found.mp3FilePath || !found.job.episode) {
    return NextResponse.json(
      { error: "Completed episode audio not found." },
      { status: 404 }
    );
  }

  let stat;
  try {
    stat = await fs.stat(found.mp3FilePath);
  } catch {
    return NextResponse.json(
      { error: "MP3 file has expired or been cleaned up." },
      { status: 404 }
    );
  }

  const totalSize = stat.size;
  const isDownload = req.nextUrl.searchParams.get("download") === "1";
  const safeFilename = `${found.job.episode.title
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 80) || "hearloom-episode"}.mp3`;

  const disposition = isDownload
    ? `attachment; filename="${safeFilename}"`
    : `inline; filename="${safeFilename}"`;

  const rangeHeader = req.headers.get("range");
  if (rangeHeader && !isDownload) {
    const match = /bytes=(\d*)-(\d*)/.exec(rangeHeader);
    if (match) {
      const start = match[1] ? Number.parseInt(match[1], 10) : 0;
      const end = match[2] ? Math.min(totalSize - 1, Number.parseInt(match[2], 10)) : totalSize - 1;

      if (start >= 0 && start <= end && end < totalSize) {
        const chunkLength = end - start + 1;
        const nodeStream = createReadStream(found.mp3FilePath, { start, end });
        const webStream = Readable.toWeb(nodeStream) as ReadableStream;

        return new NextResponse(webStream, {
          status: 206,
          headers: {
            "Content-Type": "audio/mpeg",
            "Content-Length": String(chunkLength),
            "Content-Range": `bytes ${start}-${end}/${totalSize}`,
            "Accept-Ranges": "bytes",
            "Content-Disposition": disposition,
            "Cache-Control": "private, max-age=3600",
          },
        });
      }
    }
  }

  const nodeStream = createReadStream(found.mp3FilePath);
  const webStream = Readable.toWeb(nodeStream) as ReadableStream;

  return new NextResponse(webStream, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(totalSize),
      "Accept-Ranges": "bytes",
      "Content-Disposition": disposition,
      "Cache-Control": "private, max-age=3600",
    },
  });
}
