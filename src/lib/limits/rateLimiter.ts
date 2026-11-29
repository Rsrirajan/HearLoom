import { getAppConfig } from "../config";

export class UsageLimitError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, code = "USAGE_LIMIT_EXCEEDED", statusCode = 429) {
    super(message);
    this.name = "UsageLimitError";
    this.code = code;
    this.statusCode = statusCode;
  }
}

interface GlobalUsageState {
  currentDateKey: string;
  dailyGenerationCount: number;
  activeJobIds: Set<string>;
}

const globalRef = globalThis as unknown as { __hearloomUsageState?: GlobalUsageState };

function todayKey(): string {
  return new Date().toISOString().slice(0, 10);
}

function getState(): GlobalUsageState {
  const key = todayKey();
  if (!globalRef.__hearloomUsageState) {
    globalRef.__hearloomUsageState = {
      currentDateKey: key,
      dailyGenerationCount: 0,
      activeJobIds: new Set<string>(),
    };
  }
  if (globalRef.__hearloomUsageState.currentDateKey !== key) {
    globalRef.__hearloomUsageState.currentDateKey = key;
    globalRef.__hearloomUsageState.dailyGenerationCount = 0;
  }
  return globalRef.__hearloomUsageState;
}

export function acquireGenerationJobSlot(jobId: string): void {
  const cfg = getAppConfig();
  const state = getState();

  if (state.activeJobIds.size >= cfg.limits.maxConcurrentJobs) {
    throw new UsageLimitError(
      `Maximum concurrent generation jobs (${cfg.limits.maxConcurrentJobs}) reached. Please wait for an active job to complete.`,
      "MAX_CONCURRENT_JOBS_REACHED",
      429
    );
  }

  if (state.dailyGenerationCount >= cfg.limits.maxDailyGenerations) {
    throw new UsageLimitError(
      `Daily generation limit (${cfg.limits.maxDailyGenerations}) reached.`,
      "DAILY_GENERATION_LIMIT_REACHED",
      429
    );
  }

  state.activeJobIds.add(jobId);
  state.dailyGenerationCount += 1;
}

export function releaseGenerationJobSlot(jobId: string): void {
  const state = getState();
  state.activeJobIds.delete(jobId);
}

export function getUsageSnapshot() {
  const cfg = getAppConfig();
  const state = getState();
  return {
    date: state.currentDateKey,
    dailyGenerationCount: state.dailyGenerationCount,
    activeConcurrentJobs: state.activeJobIds.size,
    limits: cfg.limits,
  };
}

export function resetUsageLimitsForTesting(): void {
  globalRef.__hearloomUsageState = {
    currentDateKey: todayKey(),
    dailyGenerationCount: 0,
    activeJobIds: new Set<string>(),
  };
}
