import type { KVNamespaceBinding } from '../types/env';

export type CostHealthStatus = 'NORMAL' | 'WARNING' | 'CRITICAL';

export interface FreeTierThresholds {
  dailyRequestLimit: number;
  dailyRequestWarning: number;
  dailyRequestCritical: number;
  cpuLimitMs: number;
  cpuWarningMs: number;
  cpuCriticalMs: number;
  maxSourcesPerCron: number;
  maxArticlesPerSource: number;
  maxArticlesPerExecution: number;
  maxPageSize: number;
}

export const DEFAULT_FREE_TIER_THRESHOLDS: FreeTierThresholds = {
  dailyRequestLimit: 100_000,
  dailyRequestWarning: 70_000,
  dailyRequestCritical: 85_000,
  cpuLimitMs: 10,
  cpuWarningMs: 7,
  cpuCriticalMs: 9,
  maxSourcesPerCron: 3,
  maxArticlesPerSource: 15,
  maxArticlesPerExecution: 30,
  maxPageSize: 50,
};

export function evaluateCostStatus(params: {
  dailyRequests: number;
  lastCpuMs: number;
  thresholds?: FreeTierThresholds;
}): CostHealthStatus {
  const t = params.thresholds ?? DEFAULT_FREE_TIER_THRESHOLDS;
  if (params.dailyRequests >= t.dailyRequestCritical || params.lastCpuMs >= t.cpuCriticalMs) {
    return 'CRITICAL';
  }
  if (params.dailyRequests >= t.dailyRequestWarning || params.lastCpuMs >= t.cpuWarningMs) {
    return 'WARNING';
  }
  return 'NORMAL';
}

export class ExecutionBudgetTracker {
  readonly startedAtMs: number;
  readonly thresholds: FreeTierThresholds;
  firestoreReads = 0;
  firestoreWrites = 0;

  constructor(thresholds = DEFAULT_FREE_TIER_THRESHOLDS, nowMs = Date.now()) {
    this.startedAtMs = nowMs;
    this.thresholds = thresholds;
  }

  elapsedMs(nowMs = Date.now()): number {
    return Math.max(0, nowMs - this.startedAtMs);
  }

  isCpuApproachingLimit(nowMs = Date.now()): boolean {
    return this.elapsedMs(nowMs) >= this.thresholds.cpuWarningMs;
  }

  recordRead(count = 1): void {
    this.firestoreReads += count;
  }

  recordWrite(count = 1): void {
    this.firestoreWrites += count;
  }
}

/**
 * Prevents duplicate overlapping Cron executions using KV (1 write per 15-min run).
 */
export async function acquireCronExecutionLock(
  kv: KVNamespaceBinding | undefined,
  lockKey: string,
  ttlSeconds = 600
): Promise<boolean> {
  if (!kv) return true;
  const existing = await kv.get(lockKey).catch(() => null);
  if (existing) {
    return false;
  }
  await kv.put(lockKey, String(Date.now()), { expirationTtl: ttlSeconds }).catch(() => undefined);
  return true;
}

export function paginateArray<T>(
  items: readonly T[],
  limitParam: string | null,
  offsetParam: string | null,
  maxLimit = DEFAULT_FREE_TIER_THRESHOLDS.maxPageSize
): { items: T[]; total: number; limit: number; offset: number; hasMore: boolean } {
  const limit = Math.max(1, Math.min(maxLimit, Number(limitParam ?? 25) || 25));
  const offset = Math.max(0, Number(offsetParam ?? 0) || 0);
  const sliced = items.slice(offset, offset + limit);
  return {
    items: sliced,
    total: items.length,
    limit,
    offset,
    hasMore: offset + sliced.length < items.length,
  };
}
