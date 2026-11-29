import fs from "fs/promises";
import path from "path";
import { getAppConfig } from "../config";
import { logger } from "../logger";

export function getProjectsRootDir(): string {
  return path.join(getAppConfig().tempStorageDir, "projects");
}

export function sanitizeIdSegment(id: string): string {
  const cleaned = id.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!cleaned || cleaned !== id) {
    throw new Error("Invalid identifier.");
  }
  return cleaned;
}

export function getProjectDir(projectId: string): string {
  return path.join(getProjectsRootDir(), sanitizeIdSegment(projectId));
}

export async function ensureProjectDir(projectId: string): Promise<string> {
  const dir = getProjectDir(projectId);
  await fs.mkdir(dir, { recursive: true });
  return dir;
}

export async function deleteProjectFiles(projectId: string): Promise<boolean> {
  const dir = getProjectDir(projectId);
  try {
    await fs.stat(dir);
  } catch {
    return false;
  }
  await fs.rm(dir, { recursive: true, force: true });
  logger.info("Deleted ephemeral project workspace", { projectId });
  return true;
}

/**
 * Automatically deletes ephemeral project directories whose last-modified timestamp
 * exceeds TEMP_FILE_TTL_MINUTES.
 */
export async function sweepExpiredTempFiles(customTtlMs?: number): Promise<{
  scannedCount: number;
  deletedProjectIds: string[];
}> {
  const cfg = getAppConfig();
  const ttlMs = customTtlMs ?? cfg.tempFileTtlMinutes * 60 * 1000;
  const root = getProjectsRootDir();

  let entries: string[] = [];
  try {
    entries = await fs.readdir(root);
  } catch {
    return { scannedCount: 0, deletedProjectIds: [] };
  }

  const now = Date.now();
  const deletedProjectIds: string[] = [];

  for (const name of entries) {
    const fullPath = path.join(root, name);
    try {
      const metaPath = path.join(fullPath, "project.json");
      const stat = await fs.stat(metaPath).catch(() => fs.stat(fullPath));
      if (now - stat.mtimeMs > ttlMs) {
        await fs.rm(fullPath, { recursive: true, force: true });
        deletedProjectIds.push(name);
      }
    } catch {
      // ignore concurrent delete
    }
  }

  if (deletedProjectIds.length > 0) {
    logger.info("Automatic ephemeral cleanup removed expired projects", {
      count: deletedProjectIds.length,
    });
  }

  return {
    scannedCount: entries.length,
    deletedProjectIds,
  };
}
