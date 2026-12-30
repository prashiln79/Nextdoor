import { CommonModule } from '@angular/common';
import { Component, HostListener, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import {
  NEWS_CATEGORIES,
  YouTubeIconComponent,
  buildYouTubeEmbedUrl,
  buildYouTubeThumbnailUrl,
  extractYouTubeVideoId,
  formatNewsCategoryLabel,
  formatNewsTrustLabel,
  isExpiredTimestamp,
  resolveNewsTrustStatus,
} from '../../shared';
import { WebAuthService } from '../services/web-auth.service';
import {
  WebDataService,
  type WebComment,
  type WebNewsCursor,
  type WebNewsItem,
} from '../services/web-data.service';

@Component({
  selector: 'app-web-news',
  standalone: true,
  imports: [CommonModule, RouterLink, MatIconModule, YouTubeIconComponent],
  template: `
    <div class="stack">
      <div class="card">
        <div class="head-row">
          <div>
            <h1 class="title">Local News &amp; Official Notices</h1>
            <p class="muted">
              Verified publisher news and public notices for {{ data.activeLocality().name }}.
              Full articles remain on the original publisher's site.
            </p>
          </div>
          <button type="button" class="btn-outline" (click)="loadNews(true)">
            <mat-icon>refresh</mat-icon>
            Refresh
          </button>
        </div>
        <div class="chips">
          <button type="button" class="chip" [class.active]="category() === 'all'" (click)="setCategory('all')">All</button>
          <button type="button" class="chip" [class.active]="category() === 'videos'" (click)="setCategory('videos')">Videos</button>
          @for (cat of categories; track cat) {
            <button type="button" class="chip" [class.active]="category() === cat" (click)="setCategory(cat)">
              {{ formatLabel(cat) }}
            </button>
          }
        </div>
      </div>

      @if (loading()) {
        <div class="card skeleton"></div>
        <div class="card skeleton"></div>
      } @else {
        @for (item of items(); track item.id) {
          <article class="card news-row" [class.playing-video-row]="isPlayingInline(item)">
            @if (isPlayingInline(item) && inlineEmbedUrl(item); as embedUrl) {
              <div class="yt-inline-wrap">
                <iframe
                  [src]="embedUrl"
                  [title]="item.headline"
                  class="yt-inline-iframe"
                  referrerpolicy="strict-origin-when-cross-origin"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowfullscreen
                ></iframe>
              </div>
            } @else if (resolvedThumb(item); as thumb) {
              @if (youtubeVideoId(item)) {
                <button
                  type="button"
                  class="thumb-wrap thumb-btn"
                  (click)="playInline(item, $event)"
                  [attr.aria-label]="'Play YouTube video: ' + item.headline"
                >
                  <img [src]="thumb" [alt]="item.headline" loading="lazy" class="thumb" />
                  <span class="yt-play-overlay" aria-label="YouTube video">
                    <mat-icon>play_arrow</mat-icon>
                  </span>
                  <span class="yt-pill"><app-youtube-icon [size]="12" /> YouTube</span>
                </button>
              } @else {
                <a
                  [routerLink]="['/news', item.id]"
                  [state]="{ backTo: '/news', backLabel: '← Back to Local News', backCategory: category() }"
                  class="thumb-wrap"
                >
                  <img [src]="thumb" [alt]="item.headline" loading="lazy" class="thumb" />
                </a>
              }
            }
            <div class="news-content">
              <div class="badge-row">
                @if (youtubeVideoId(item)) {
                  <span class="badge yt-badge"><app-youtube-icon [size]="13" /> YouTube Video</span>
                } @else {
                  <span class="badge">{{ formatLabel(item.category, item.categoryLabel) }}</span>
                }
                @if (item.label === 'global_advisory') {
                  <span class="badge advisory-badge">Global advisory</span>
                } @else if (trustFor(item); as trust) {
                  @if (trust.articleStatus !== 'sourced') {
                    <span
                      class="badge"
                      [class.trust-badge]="trust.meta.tone === 'green'"
                      [style.background]="trust.meta.tone === 'blue' ? '#EFF6FF' : trust.meta.tone === 'amber' ? '#FEF3C7' : null"
                      [style.color]="trust.meta.tone === 'blue' ? '#1D4ED8' : trust.meta.tone === 'amber' ? '#92400E' : null"
                    >
                      {{ trust.meta.shortLabel }}
                    </span>
                  }
                  @if (trust.isCorrected) {
                    <span class="badge">Corrected</span>
                  }
                }
                <span class="muted small yt-inline">
                  @if (youtubeVideoId(item)) {
                    <app-youtube-icon [size]="12" />
                  }
                  <span>{{ item.publisherSnapshot?.name || item.sourceName || 'Goa Connect' }}</span>
                </span>
                @if (item.localitySnapshot?.name) {
                  <span class="muted small">· {{ item.localitySnapshot?.name }}</span>
                }
                <span class="muted small">· {{ data.formatRelativeTime(item.sourcePublishedAt) }}</span>
              </div>
              <a
                [routerLink]="['/news', item.id]"
                [state]="{ backTo: '/news', backLabel: '← Back to Local News', backCategory: category() }"
                class="headline"
              >
                {{ item.headline }}
              </a>
              <p class="excerpt">{{ item.excerpt }}</p>
              <div class="btn-row">
                @if (youtubeVideoId(item)) {
                  @if (!isPlayingInline(item)) {
                    <button type="button" class="btn-primary" (click)="playInline(item, $event)">
                      <mat-icon style="font-size: 16px; width: 16px; height: 16px;">play_arrow</mat-icon>
                      Play inline
                    </button>
                  }
                  <a
                    [routerLink]="['/news', item.id]"
                    [state]="{ backTo: '/news', backLabel: '← Back to Local News', backCategory: category() }"
                    class="btn-outline"
                  >
                    Open video &amp; comments
                  </a>
                } @else {
                  <a
                    [routerLink]="['/news', item.id]"
                    [state]="{ backTo: '/news', backLabel: '← Back to Local News', backCategory: category() }"
                    class="btn-outline"
                  >
                    Read summary
                  </a>
                }
                @if (item.sourceUrl) {
                  <a [href]="item.sourceUrl" target="_blank" rel="noopener noreferrer" [class]="youtubeVideoId(item) ? 'btn-outline' : 'btn-primary'">
                    {{ youtubeVideoId(item) ? 'Watch on YouTube ↗' : 'Original source ↗' }}
                  </a>
                }
              </div>
            </div>
          </article>
        } @empty {
          <div class="card empty">
            <h3>No news found</h3>
            <p class="muted">Try another category or switch locality to All Goa.</p>
          </div>
        }

        @if (hasMore()) {
          <div class="load-more-row">
            <button
              type="button"
              class="btn-outline"
              [disabled]="loadingMore()"
              (click)="loadMore()"
            >
              {{ loadingMore() ? 'Loading older news...' : 'Load Older News' }}
            </button>
          </div>
        }
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 14px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: var(--gc-card-radius, 16px); padding: var(--gc-card-pad, 16px); }
      .head-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
      .title { margin: 0; font-size: 26px; line-height: 34px; font-weight: 700; color: var(--gc-text); }
      .muted { margin: 4px 0 0; font-size: var(--gc-fs-secondary, 14px); line-height: var(--gc-lh-secondary, 21px); color: var(--gc-text-secondary); }
      .small { font-size: var(--gc-fs-meta, 13px); line-height: var(--gc-lh-meta, 19px); margin: 0; }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
      .chip { border: 1px solid var(--gc-border); background: #f8faf8; border-radius: 999px; padding: 6px 14px; font-size: 13px; font-weight: 500; cursor: pointer; }
      .chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }
      .news-row { display: flex; gap: 16px; align-items: flex-start; transition: border-color 0.15s ease; }
      .news-row:hover { border-color: #cbd5cb; }
      .news-row.playing-video-row { flex-direction: column; }
      .thumb-wrap { position: relative; width: 220px; aspect-ratio: 16 / 9; border-radius: var(--gc-image-radius, 12px); overflow: hidden; flex-shrink: 0; display: block; background: #f1f5f1; }
      .thumb-btn { padding: 0; border: none; background: #0f172a; cursor: pointer; text-align: left; }
      .yt-inline-wrap { width: 100%; aspect-ratio: 16 / 9; border-radius: var(--gc-image-radius, 12px); overflow: hidden; background: #0f172a; }
      .yt-inline-iframe { width: 100%; height: 100%; border: 0; display: block; }
      .thumb { width: 100%; height: 100%; object-fit: cover; display: block; }
      .yt-play-overlay { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); width: 44px; height: 44px; border-radius: 999px; background: rgba(75, 85, 99, 0.52); backdrop-filter: blur(4px); color: #fff; border: 2px solid rgba(255, 255, 255, 0.88); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24); display: flex; align-items: center; justify-content: center; transition: transform 0.16s ease, background-color 0.16s ease; pointer-events: none; }
      .yt-play-overlay mat-icon { font-size: 26px; width: 26px; height: 26px; }
      .thumb-btn:hover .yt-play-overlay { transform: translate(-50%, -50%) scale(1.08); background: rgba(55, 65, 81, 0.72); }
      .yt-pill { position: absolute; bottom: 6px; left: 6px; display: inline-flex; align-items: center; gap: 4px; background: rgba(17, 24, 39, 0.88); color: #fff; border-radius: 999px; padding: 3px 8px; font-size: 11px; font-weight: 600; }
      .news-content { display: flex; flex-direction: column; gap: 8px; min-width: 0; flex: 1; }
      .badge-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      .badge { background: var(--gc-primary-light); color: var(--gc-primary-dark); border-radius: 999px; padding: 3px 10px; font-size: 12px; font-weight: 600; }
      .badge.yt-badge { display: inline-flex; align-items: center; gap: 5px; background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
      .badge.trust-badge { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
      .badge.advisory-badge { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
      .yt-inline { display: inline-flex; align-items: center; gap: 5px; }
      .headline { font-size: var(--gc-fs-title, 19px); font-weight: 600; color: var(--gc-text); text-decoration: none; line-height: var(--gc-lh-title, 27px); }
      .headline:hover { color: var(--gc-primary-dark); }
      .excerpt { margin: 0; font-size: var(--gc-fs-body, 16px); color: #3f4b43; line-height: var(--gc-lh-body, 26px); display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 4px; }
      .btn-primary, .btn-outline { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 8px 16px; font-size: var(--gc-fs-btn, 15px); line-height: var(--gc-lh-btn, 22px); font-weight: 600; text-decoration: none; cursor: pointer; }
      .btn-primary { background: var(--gc-primary); color: #fff; border: none; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
      .skeleton { height: 120px; background: #eef2ee; }
      .empty { text-align: center; padding: 28px; }
      .load-more-row { display: flex; justify-content: center; padding: 6px 0 12px; }
      @media (max-width: 600px) {
        .news-row { flex-direction: column; }
        .thumb-wrap { width: 100%; height: 180px; }
      }
    `,
  ],
})
export class WebNewsComponent implements OnInit {
  readonly data = inject(WebDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);

  readonly categories = NEWS_CATEGORIES;
  readonly category = signal('all');
  readonly items = signal<WebNewsItem[]>([]);
  readonly loading = signal(true);
  readonly hasMore = signal(false);
  readonly loadingMore = signal(false);
  readonly playingVideoIds = signal<Set<string>>(new Set());
  private readonly inlineEmbedCache = new Map<string, SafeResourceUrl>();
  private newsCursor: WebNewsCursor | null = null;
  private initialized = false;
  private loadedLocalityId: string | null = null;

  @HostListener('window:scroll')
  onWindowScroll(): void {
    if (
      typeof window === 'undefined' ||
      typeof document === 'undefined' ||
      this.loading() ||
      this.loadingMore() ||
      !this.hasMore()
    ) {
      return;
    }
    const remainingPx =
      document.documentElement.scrollHeight - (window.scrollY + window.innerHeight);
    if (remainingPx <= 320) {
      void this.loadMore();
    }
  }

  constructor() {
    effect(() => {
      const locId = this.data.activeLocalityId();
      if (!this.initialized || locId === this.loadedLocalityId) return;
      this.loadedLocalityId = locId;
      untracked(() => {
        void this.loadNews(true);
      });
    });
  }

  async ngOnInit(): Promise<void> {
    const initialCat = this.route.snapshot.queryParamMap.get('category');
    if (initialCat) this.category.set(initialCat);
    this.data.updatePageMeta('Local News', 'Latest Goa local news, government notices, and civic updates.');
    this.loadedLocalityId = this.data.activeLocalityId();
    this.initialized = true;
    await this.loadNews(true);
  }

  async setCategory(cat: string): Promise<void> {
    this.category.set(cat);
    await this.loadNews(true);
  }

  async loadNews(forceRefresh = false): Promise<void> {
    const locId = this.data.activeLocalityId();
    const fetchCat = this.category() === 'videos' ? 'all' : this.category();
    const cached = this.data.getCachedNews(locId, fetchCat);
    if (cached.length > 0) {
      this.applyNewsFilter(cached);
      this.loading.set(false);
    } else {
      this.loading.set(true);
    }
    this.newsCursor = null;
    this.hasMore.set(false);
    try {
      const page = await this.data.fetchNewsPage({
        category: fetchCat,
        localityId: locId,
        pageSize: this.category() === 'videos' ? 60 : 30,
        forceRefresh,
      });
      this.items.set(this.filterVisibleNews(page.items));
      this.newsCursor = page.cursor;
      this.hasMore.set(page.hasMore);
    } finally {
      this.loading.set(false);
    }
  }

  async loadMore(): Promise<void> {
    if (!this.newsCursor || this.loadingMore() || !this.hasMore()) return;
    this.loadingMore.set(true);
    try {
      const page = await this.data.fetchNewsPage({
        category: this.category() === 'videos' ? 'all' : this.category(),
        localityId: this.data.activeLocalityId(),
        pageSize: 30,
        cursor: this.newsCursor,
      });
      const existing = new Set(this.items().map((item) => item.id));
      const nextItems = this.filterVisibleNews(page.items).filter(
        (item) => !existing.has(item.id)
      );
      this.items.set([...this.items(), ...nextItems]);
      this.newsCursor = page.cursor;
      this.hasMore.set(page.hasMore);
    } finally {
      this.loadingMore.set(false);
    }
  }

  private applyNewsFilter(list: WebNewsItem[]): void {
    this.items.set(this.filterVisibleNews(list));
  }

  private filterVisibleNews(list: WebNewsItem[]): WebNewsItem[] {
    const nonNewsLabels = new Set([
      'community update',
      'local guide',
      'editorial original',
      'event',
    ]);
    const now = Date.now();
    return list.filter((item) => {
      if (item.isWithdrawn || isExpiredTimestamp(item.expiresAt, now)) return false;
      if (this.category() === 'videos' && !extractYouTubeVideoId(item.sourceUrl)) {
        return false;
      }
      const catLabel = String(
        (item as unknown as { categoryLabel?: string }).categoryLabel ?? ''
      )
        .trim()
        .toLowerCase();
      return !nonNewsLabels.has(catLabel);
    });
  }

  youtubeVideoId(item: WebNewsItem): string | null {
    return extractYouTubeVideoId(item.sourceUrl);
  }

  isPlayingInline(item: WebNewsItem): boolean {
    return this.playingVideoIds().has(item.id);
  }

  playInline(item: WebNewsItem, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const ytId = this.youtubeVideoId(item);
    if (!ytId) return;
    if (!this.inlineEmbedCache.has(item.id)) {
      this.inlineEmbedCache.set(
        item.id,
        this.sanitizer.bypassSecurityTrustResourceUrl(
          buildYouTubeEmbedUrl(ytId, { autoplay: true })
        )
      );
    }
    this.playingVideoIds.update((prev) => {
      const next = new Set(prev);
      next.add(item.id);
      return next;
    });
  }

  inlineEmbedUrl(item: WebNewsItem): SafeResourceUrl | null {
    return this.inlineEmbedCache.get(item.id) ?? null;
  }

  trustFor(item: WebNewsItem) {
    return resolveNewsTrustStatus(item);
  }

  resolvedThumb(item: WebNewsItem): string | null {
    if (item.thumbnailUrl) return item.thumbnailUrl;
    const ytId = extractYouTubeVideoId(item.sourceUrl);
    return ytId ? buildYouTubeThumbnailUrl(ytId) : null;
  }

  formatLabel(v: string, rawLabel?: string | null): string {
    return formatNewsCategoryLabel(v, rawLabel);
  }

  trustLabel(item: WebNewsItem): string | null {
    return formatNewsTrustLabel(item.label);
  }
}

@Component({
  selector: 'app-web-news-detail',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink, YouTubeIconComponent],
  template: `
    <div class="stack">
      <a [routerLink]="backRoute()" [queryParams]="backQueryParams()" class="back-link">{{ backLabel() }}</a>
      @if (loading()) {
        <div class="card skeleton"></div>
      } @else if (!item()) {
        <div class="card"><h2>Item not found</h2><p class="muted">It may have been removed or unpublished.</p></div>
      } @else {
        <article class="card stack">
          @if (youtubeEmbedUrl(); as embedUrl) {
            <div class="yt-frame-wrap">
              <iframe
                [src]="embedUrl"
                [title]="item()!.headline"
                class="yt-iframe"
                referrerpolicy="strict-origin-when-cross-origin"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                allowfullscreen
              ></iframe>
            </div>
          } @else if (item()!.thumbnailUrl) {
            <img [src]="item()!.thumbnailUrl" [alt]="item()!.headline" class="cover" />
          }
          <div class="badge-row">
            @if (isYouTubeVideo()) {
              <span class="badge yt-badge"><app-youtube-icon [size]="13" /> YouTube Video</span>
            } @else {
              <span class="badge">{{ formatCategory(item()!.category, item()!.categoryLabel) }}</span>
            }
            @if (trustLabel(item()!); as tl) {
              <span
                class="badge"
                [class.trust-badge]="item()!.label !== 'global_advisory'"
                [class.advisory-badge]="item()!.label === 'global_advisory'"
              >
                {{ tl }}
              </span>
            }
            <span class="muted">{{ item()!.publisherSnapshot?.name || item()!.sourceName || 'Goa Connect' }}</span>
            <span class="muted">· {{ data.formatRelativeTime(item()!.sourcePublishedAt) }}</span>
          </div>
          <h1 class="title">{{ item()!.headline }}</h1>
          <p class="excerpt">{{ item()!.excerpt }}</p>
          @if (item()!.sourceUrl && !item()!.sourceUrl!.includes('github.io/Nextdoor')) {
            <p class="notice">
              {{
                isYouTubeVideo()
                  ? 'YouTube video synced via public channel RSS. If the channel owner restricted embedding, click "Watch on YouTube ↗" below.'
                  : 'Goa Connect displays publisher-attributed summaries only. Read the complete article at the original source.'
              }}
            </p>
          }
          <div class="btn-row">
            <button type="button" class="btn-outline" (click)="like()">
              Like ({{ item()!.engagement?.likeCount || 0 }})
            </button>
            @if (item()!.sourceUrl && !item()!.sourceUrl!.includes('github.io/Nextdoor')) {
              <a [href]="item()!.sourceUrl" target="_blank" rel="noopener noreferrer" class="btn-primary">
                {{
                  isYouTubeVideo()
                    ? 'Watch on YouTube ↗'
                    : 'Read full article at ' + (item()!.publisherSnapshot?.name || 'source') + ' ↗'
                }}
              </a>
            }
            <button type="button" class="btn-outline" (click)="share()">Share</button>
            <button type="button" class="btn-outline" (click)="report()">Report</button>
          </div>
        </article>

        <section class="card stack">
          <h2 class="sub">Comments ({{ comments().length }})</h2>
          @if (auth.isRegistered()) {
            <div class="comment-form">
              <input class="input" [(ngModel)]="newComment" placeholder="Add a helpful comment..." />
              <button type="button" class="btn-primary" [disabled]="!newComment.trim()" (click)="submitComment()">
                Reply
              </button>
            </div>
          } @else {
            <p class="muted">
              <a routerLink="/register" class="back-link">Create an account</a> or
              <a routerLink="/login" class="back-link">sign in</a> to like and comment.
            </p>
          }

          @if (feedback()) {
            <p class="feedback">{{ feedback() }}</p>
          }

          @for (c of comments(); track c.id) {
            <div class="comment-item">
              <div class="comment-head">
                <strong>{{ c.authorSnapshot?.displayName || 'Neighbour' }}</strong>
                <span class="muted">{{ data.formatRelativeTime(c.createdAt) }}</span>
              </div>
              <p class="comment-body">{{ c.body }}</p>
            </div>
          } @empty {
            <p class="muted">No comments yet. Be the first to reply.</p>
          }
        </section>
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 18px; }
      .back-link { font-size: 13px; color: var(--gc-primary); font-weight: 600; text-decoration: none; }
      .yt-frame-wrap { width: 100%; aspect-ratio: 16 / 9; border-radius: 12px; overflow: hidden; background: #0f172a; }
      .yt-iframe { width: 100%; height: 100%; border: 0; display: block; }
      .cover { width: 100%; max-height: 360px; object-fit: cover; border-radius: 12px; }
      .badge-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      .badge { background: var(--gc-primary-light); color: var(--gc-primary-dark); border-radius: 999px; padding: 2px 10px; font-size: 11px; font-weight: 600; }
      .badge.yt-badge { display: inline-flex; align-items: center; gap: 5px; background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
      .badge.trust-badge { background: #ecfdf5; color: #065f46; border: 1px solid #a7f3d0; }
      .badge.advisory-badge { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
      .title { margin: 0; font-size: 24px; line-height: 1.25; }
      .sub { margin: 0; font-size: 16px; }
      .excerpt { margin: 0; font-size: 15px; line-height: 1.6; color: #2b352e; white-space: pre-wrap; }
      .notice { margin: 0; font-size: 12px; color: var(--gc-text-secondary); background: #f6f8f6; padding: 10px 12px; border-radius: 8px; }
      .muted { font-size: 13px; color: var(--gc-text-secondary); margin: 0; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn-primary, .btn-outline { border-radius: 999px; padding: 9px 16px; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; }
      .btn-primary { background: var(--gc-primary); color: #fff; border: none; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
      .comment-form { display: flex; gap: 8px; }
      .input { flex: 1; border: 1px solid var(--gc-border); border-radius: 10px; padding: 9px 12px; font-size: 14px; }
      .feedback { margin: 0; font-size: 12px; color: var(--gc-primary-dark); }
      .comment-item { border-top: 1px solid #f1f4f1; padding-top: 10px; }
      .comment-head { display: flex; justify-content: space-between; font-size: 13px; }
      .comment-body { margin: 4px 0 0; font-size: 14px; }
      .skeleton { height: 220px; background: #eef2ee; }
    `,
  ],
})
export class WebNewsDetailComponent implements OnInit {
  readonly data = inject(WebDataService);
  readonly auth = inject(WebAuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);

  readonly item = signal<WebNewsItem | null>(null);
  readonly isYouTubeVideo = computed(() => Boolean(extractYouTubeVideoId(this.item()?.sourceUrl)));
  readonly youtubeEmbedUrl = computed<SafeResourceUrl | null>(() => {
    const ytId = extractYouTubeVideoId(this.item()?.sourceUrl);
    if (!ytId) return null;
    return this.sanitizer.bypassSecurityTrustResourceUrl(buildYouTubeEmbedUrl(ytId));
  });

  formatCategory(cat: string, rawLabel?: string | null): string {
    return formatNewsCategoryLabel(cat, rawLabel);
  }

  trustLabel(item: WebNewsItem): string | null {
    return formatNewsTrustLabel(item.label);
  }

  readonly comments = signal<WebComment[]>([]);
  readonly loading = signal(true);
  readonly feedback = signal('');
  readonly backRoute = signal<string>('/');
  readonly backQueryParams = signal<Record<string, string> | null>(null);
  readonly backLabel = signal<string>('← Back to Feed');
  newComment = '';

  async ngOnInit(): Promise<void> {
    const navState =
      typeof window !== 'undefined'
        ? (window.history.state as { backTo?: string; backLabel?: string; backCategory?: string } | null)
        : null;
    if (navState?.backTo && navState.backTo.startsWith('/')) {
      this.backRoute.set(navState.backTo);
      this.backLabel.set(
        navState.backLabel ||
          (navState.backTo === '/news' ? '← Back to Local News' : '← Back')
      );
      if (navState.backCategory && navState.backCategory !== 'all') {
        this.backQueryParams.set({ category: navState.backCategory });
      }
    }
    const newsId = this.route.snapshot.paramMap.get('newsId') ?? '';
    try {
      const [doc, comments] = await Promise.all([
        newsId ? this.data.fetchNewsById(newsId) : Promise.resolve(null),
        newsId ? this.data.fetchNewsComments(newsId).catch(() => []) : Promise.resolve([]),
      ]);
      this.item.set(doc);
      this.comments.set(comments);
      if (doc) {
        this.data.updatePageMeta(doc.headline, doc.excerpt || 'Goa Connect local news');
      }
    } finally {
      this.loading.set(false);
    }
  }

  async like(): Promise<void> {
    const current = this.item();
    if (!current) return;
    try {
      const liked = await this.data.toggleNewsLike(current.id);
      const delta = liked ? 1 : -1;
      this.item.set({
        ...current,
        engagement: {
          ...(current.engagement ?? {}),
          likeCount: Math.max(0, (current.engagement?.likeCount ?? 0) + delta),
        },
      });
      this.feedback.set(liked ? 'Liked!' : 'Like removed.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Sign in to like.');
    }
  }

  async submitComment(): Promise<void> {
    const current = this.item();
    if (!current || !this.newComment.trim()) return;
    try {
      await this.data.addNewsComment(current.id, this.newComment);
      this.newComment = '';
      this.comments.set(await this.data.fetchNewsComments(current.id));
      this.feedback.set('Comment posted.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Could not post comment.');
    }
  }

  async report(): Promise<void> {
    const current = this.item();
    if (!current) return;
    try {
      await this.data.reportContent('news', current.id, 'Reported from web');
      this.feedback.set('Report submitted for moderation review.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Could not submit report.');
    }
  }

  share(): void {
    const current = this.item();
    if (!current) return;
    const url = window.location.href;
    if (navigator.share) {
      void navigator.share({ title: current.headline, text: current.excerpt, url });
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(url);
      this.feedback.set('Link copied to clipboard.');
    }
  }
}
