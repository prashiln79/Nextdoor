export interface PerformanceMetricsSnapshot {
  appStartedAtMs: number;
  firstVisiblePostMs: number | null;
  feedCacheHits: number;
  feedNetworkFetches: number;
  cacheHitRate: number;
  firestoreReadsCount: number;
  duplicatesRemovedCount: number;
  imageLoadCount: number;
  imageLoadAvgMs: number;
  imageLoadMaxMs: number;
}

class CachePerformanceTracker {
  private appStartedAtMs = Date.now();
  private firstVisiblePostMs: number | null = null;
  private feedCacheHits = 0;
  private feedNetworkFetches = 0;
  private firestoreReadsCount = 0;
  private duplicatesRemovedCount = 0;
  private imageDurationsMs: number[] = [];

  resetForTests(startTimeMs = Date.now()): void {
    this.appStartedAtMs = startTimeMs;
    this.firstVisiblePostMs = null;
    this.feedCacheHits = 0;
    this.feedNetworkFetches = 0;
    this.firestoreReadsCount = 0;
    this.duplicatesRemovedCount = 0;
    this.imageDurationsMs = [];
  }

  markFirstVisiblePost(nowMs = Date.now()): void {
    if (this.firstVisiblePostMs === null) {
      this.firstVisiblePostMs = Math.max(0, nowMs - this.appStartedAtMs);
    }
  }

  recordFeedCacheHit(): void {
    this.feedCacheHits += 1;
  }

  recordFeedNetworkFetch(docsReadCount: number): void {
    this.feedNetworkFetches += 1;
    this.recordFirestoreReads(docsReadCount);
  }

  recordFirestoreReads(docsReadCount: number): void {
    if (Number.isFinite(docsReadCount) && docsReadCount > 0) {
      this.firestoreReadsCount += docsReadCount;
    }
  }

  recordDuplicatesRemoved(count: number): void {
    if (Number.isFinite(count) && count > 0) {
      this.duplicatesRemovedCount += count;
    }
  }

  recordImageLoad(durationMs: number): void {
    if (!Number.isFinite(durationMs) || durationMs < 0) return;
    if (this.imageDurationsMs.length >= 200) {
      this.imageDurationsMs.shift();
    }
    this.imageDurationsMs.push(durationMs);
  }

  getSnapshot(): PerformanceMetricsSnapshot {
    const totalFeedRequests = this.feedCacheHits + this.feedNetworkFetches;
    const cacheHitRate = totalFeedRequests > 0 ? this.feedCacheHits / totalFeedRequests : 0;
    const imageLoadCount = this.imageDurationsMs.length;
    const imageLoadAvgMs =
      imageLoadCount > 0
        ? Math.round(this.imageDurationsMs.reduce((a, b) => a + b, 0) / imageLoadCount)
        : 0;
    const imageLoadMaxMs = imageLoadCount > 0 ? Math.max(...this.imageDurationsMs) : 0;

    return {
      appStartedAtMs: this.appStartedAtMs,
      firstVisiblePostMs: this.firstVisiblePostMs,
      feedCacheHits: this.feedCacheHits,
      feedNetworkFetches: this.feedNetworkFetches,
      cacheHitRate: Number(cacheHitRate.toFixed(3)),
      firestoreReadsCount: this.firestoreReadsCount,
      duplicatesRemovedCount: this.duplicatesRemovedCount,
      imageLoadCount,
      imageLoadAvgMs,
      imageLoadMaxMs,
    };
  }
}

export const performanceTracker = new CachePerformanceTracker();
