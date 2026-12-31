import { CommonModule } from '@angular/common';
import { Component, OnInit, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { DomSanitizer, type SafeResourceUrl } from '@angular/platform-browser';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import type { DocumentData, QueryDocumentSnapshot } from 'firebase/firestore';
import {
  EventCoverPlaceholderComponent,
  YouTubeIconComponent,
  buildYouTubeEmbedUrl,
  buildYouTubeThumbnailUrl,
  extractYouTubeVideoId,
  formatNewsCategoryLabel,
  isExpiredTimestamp,
  type LocalityAlert,
} from '../../shared';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import { WebAuthService } from '../services/web-auth.service';
import { WebCommunityService } from '../services/web-community.service';
import {
  WEB_POST_CATEGORIES,
  WebDataService,
  type WebEventItem,
  type WebNewsItem,
  type WebPost,
  type WebPostCategory,
} from '../services/web-data.service';

const CMS_FEED_ONLY_LABELS = new Set([
  'community update',
  'local guide',
  'editorial original',
  'official update',
  'civic service',
  'sponsored',
  'event',
]);

@Component({
  selector: 'app-web-home-feed',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatIconModule,
    EventCoverPlaceholderComponent,
    YouTubeIconComponent,
  ],
  template: `
    <div class="home-grid">
      <div class="feed-wrap">
        <div class="card hero-card">
        <div class="hero-top">
          <div>
            <h1 class="page-title">{{ heading() }}</h1>
            <p class="muted">
              Local news, community discussions, and verified civic updates for {{ data.activeLocality().name }}.
            </p>
          </div>
        </div>

        <div class="filter-bar">
          @for (f of visibleFilters(); track f.id) {
            <button
              type="button"
              class="filter-chip"
              [class.active]="activeFilter() === f.id"
              (click)="selectFilter(f.id)"
            >
              {{ f.label }}
            </button>
          }
        </div>
      </div>

      <!-- Post composer entry -->
      <div class="card composer-card">
        @if (appSettings.checkPermission('create_post').allowed) {
          <textarea
            class="composer-input"
            rows="3"
            [(ngModel)]="draftBody"
            placeholder="Share an update, question, or civic alert with {{ data.activeLocality().name }}..."
          ></textarea>
          <div class="composer-foot">
            <select class="field-select" [(ngModel)]="draftCategory">
              @for (cat of postCategories; track cat) {
                <option [value]="cat">{{ formatCategory(cat) }}</option>
              }
            </select>
            <button
              type="button"
              class="btn-primary"
              [disabled]="posting() || !draftBody.trim()"
              (click)="submitPost()"
            >
              {{ posting() ? 'Posting...' : 'Post to locality' }}
            </button>
          </div>
        } @else {
          <div class="guest-bar">
            <div>
              <strong>Have something to share with {{ data.activeLocality().name }}?</strong>
              <p class="muted">Sign in or create a free account to post, like, and comment.</p>
            </div>
            <div class="btn-row">
              <a routerLink="/register" class="btn-primary">Create account</a>
              <a routerLink="/login" class="btn-outline">Sign in</a>
            </div>
          </div>
        }
        @if (feedback()) {
          <p class="feedback">{{ feedback() }}</p>
        }
      </div>

      <!-- Latest local news strip (actual news only) -->
      @if (newsOnly().length > 0 && (activeFilter() === 'for_you' || activeFilter() === 'local_news')) {
        <section class="card stack">
          <div class="section-head">
            <h2 class="section-title">Local News</h2>
            <a routerLink="/news" class="link">See all →</a>
          </div>
          <div class="news-strip">
            @for (item of newsOnly().slice(0, activeFilter() === 'local_news' ? 12 : 3); track item.id) {
              <div class="news-mini-card">
                @if (isPlayingVideo(item.id) && getInlineEmbedUrl(item.id); as embedUrl) {
                  <div class="yt-inline-frame-wrap">
                    <iframe
                      [src]="embedUrl"
                      [title]="item.headline"
                      class="yt-inline-frame"
                      referrerpolicy="strict-origin-when-cross-origin"
                      allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                      allowfullscreen
                    ></iframe>
                  </div>
                } @else if (newsThumb(item); as thumb) {
                  @if (isYouTubeNews(item)) {
                    <button
                      type="button"
                      class="relative w-full h-[120px] overflow-hidden thumb-play-btn"
                      (click)="playInlineVideo(item.id, item.sourceUrl, $event)"
                      [attr.aria-label]="'Play YouTube video: ' + item.headline"
                    >
                      <img [src]="thumb" [alt]="item.headline" loading="lazy" class="news-thumb" />
                      <span class="yt-play-overlay yt-play-overlay--sm" aria-hidden="true">
                        <mat-icon>play_arrow</mat-icon>
                      </span>
                      <span class="yt-play-badge">
                        <app-youtube-icon [size]="13" />
                        <span>YouTube</span>
                      </span>
                    </button>
                  } @else {
                    <a [routerLink]="['/news', item.id]" class="relative w-full h-[120px] overflow-hidden block">
                      <img [src]="thumb" [alt]="item.headline" loading="lazy" class="news-thumb" />
                    </a>
                  }
                }
                <a [routerLink]="['/news', item.id]" class="news-body no-underline text-inherit">
                  @if (isYouTubeNews(item)) {
                    <span class="badge yt-badge"><app-youtube-icon [size]="12" /> YouTube Video</span>
                  } @else {
                    <span class="badge">{{ formatCategory(item.category, item.categoryLabel) }}</span>
                  }
                  <div class="news-headline">{{ item.headline }}</div>
                  <div class="meta yt-meta-row">
                    @if (isYouTubeNews(item)) {
                      <app-youtube-icon [size]="12" />
                    }
                    <span>
                      {{ item.publisherSnapshot?.name || item.sourceName || 'Goa Connect' }} ·
                      {{ data.formatRelativeTime(item.sourcePublishedAt) }}
                    </span>
                  </div>
                </a>
                @if (isYouTubeNews(item) && item.sourceUrl) {
                  <div class="news-yt-foot">
                    <a [href]="item.sourceUrl" target="_blank" rel="noopener noreferrer" class="yt-ext-link">
                      Watch on YouTube ↗
                    </a>
                  </div>
                }
              </div>
            }
          </div>
        </section>
      }

      <!-- Feed Posts (user posts + CMS seeded guides, community updates, notices, stories, events) -->
      @if (loading()) {
        <div class="card skeleton"></div>
        <div class="card skeleton"></div>
      } @else if (feedPosts().length === 0 && newsOnly().length === 0 && activeFilter() !== 'local_news') {
        <div class="card empty">
          <h3>No posts in {{ data.activeLocality().name }} yet</h3>
          <p class="muted">Switch to All Goa or be the first neighbour to share a local update.</p>
          <button type="button" class="btn-outline" (click)="showAllGoa()">View All Goa</button>
        </div>
      } @else if (activeFilter() !== 'local_news') {
        @for (post of feedPosts(); track post.id) {
          <article class="card post-card">
            <div class="post-head">
              <div class="avatar">{{ (post.authorSnapshot?.displayName || 'N').slice(0, 1).toUpperCase() }}</div>
              <div class="post-author">
                @if (isClickableAuthor(post)) {
                  <a
                    [routerLink]="['/profile', post.authorId]"
                    [queryParams]="authorQueryParams(post)"
                    class="author-name"
                  >
                    {{ post.authorSnapshot?.displayName || 'Neighbour' }}
                  </a>
                } @else {
                  <span class="author-name" style="cursor: default; text-decoration: none;">
                    {{ post.authorSnapshot?.displayName || 'Goa Connect Editorial' }}
                  </span>
                }
                <div class="meta">
                  {{ post.localitySnapshot?.name || 'Goa' }} · {{ data.formatRelativeTime(post.createdAt) }}
                </div>
              </div>
              @if (isYouTubePost(post)) {
                <span class="badge yt-badge"><app-youtube-icon [size]="12" /> YouTube</span>
              }
              @if (post.categoryTag) {
                <span class="badge">{{ formatCategory(post.categoryTag) }}</span>
              }
            </div>

            <a [routerLink]="post.type === 'cms_feed' ? ['/news', post.id] : ['/post', post.id]" class="post-body-link">
              @let parts = splitHeadingAndBody(post);
              @if (parts.heading) {
                <h3 class="post-title">{{ parts.heading }}</h3>
              }
              @if (parts.summary) {
                <p class="post-body">{{ parts.summary }}</p>
              }
            </a>

            @if (isPlayingVideo(post.id) && getInlineEmbedUrl(post.id); as embedUrl) {
              <div class="yt-inline-frame-wrap rounded-[10px]">
                <iframe
                  [src]="embedUrl"
                  [title]="post.body.slice(0, 80)"
                  class="yt-inline-frame"
                  referrerpolicy="strict-origin-when-cross-origin"
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowfullscreen
                ></iframe>
              </div>
              @if (post.externalUrl) {
                <div style="display: flex; justify-content: flex-end;">
                  <a [href]="post.externalUrl" target="_blank" rel="noopener noreferrer" class="yt-ext-link">
                    Watch on YouTube ↗
                  </a>
                </div>
              }
            } @else if (post.media && post.media.length > 0 && post.media[0].url) {
              @if (isYouTubePost(post)) {
                <button
                  type="button"
                  class="relative overflow-hidden rounded-[10px] thumb-play-btn w-full"
                  (click)="playInlineVideo(post.id, post.externalUrl, $event)"
                  aria-label="Play YouTube video"
                >
                  <img [src]="postYouTubeThumb(post)" loading="lazy" alt="YouTube thumbnail" class="post-img" />
                  <span class="yt-play-overlay yt-play-overlay--lg" aria-hidden="true">
                    <mat-icon>play_arrow</mat-icon>
                  </span>
                  <span class="yt-play-badge">
                    <app-youtube-icon [size]="14" />
                    <span>YouTube</span>
                  </span>
                </button>
              } @else {
                <div class="relative overflow-hidden rounded-[10px]">
                  <img [src]="post.media[0].url" loading="lazy" alt="Post attachment" class="post-img" />
                  @if (post.media[0].type === 'video') {
                    <span class="yt-play-overlay yt-play-overlay--lg" aria-hidden="true">
                      <mat-icon>play_arrow</mat-icon>
                    </span>
                    <span class="yt-play-badge">
                      <mat-icon style="font-size: 16px; width: 16px; height: 16px;">videocam</mat-icon>
                      <span>Video</span>
                    </span>
                  }
                </div>
              }
            }

            @let readParts = splitHeadingAndBody(post);
            @if (readParts.hasMore) {
              <a
                [routerLink]="post.type === 'cms_feed' ? ['/news', post.id] : ['/post', post.id]"
                class="read-more-link"
              >
                Read full article →
              </a>
            }

            <div class="post-actions">
              <button type="button" class="action-btn" (click)="likePost(post)">
                <mat-icon>favorite_border</mat-icon>
                <span>{{ post.engagement?.likeCount || 0 }} Like</span>
              </button>
              <a [routerLink]="post.type === 'cms_feed' ? ['/news', post.id] : ['/post', post.id]" class="action-btn">
                <mat-icon>chat_bubble_outline</mat-icon>
                <span>{{ post.engagement?.commentCount || 0 }} Comment</span>
              </a>
              <button type="button" class="action-btn" (click)="savePost(post)">
                <mat-icon>bookmark_border</mat-icon>
                <span>Save</span>
              </button>
              <button type="button" class="action-btn" (click)="sharePost(post)">
                <mat-icon>share</mat-icon>
                <span>Share</span>
              </button>
              <button type="button" class="action-btn" (click)="reportPost(post)">
                <mat-icon>flag</mat-icon>
                <span>Report</span>
              </button>
            </div>
          </article>
        }

        @if (hasMore()) {
          <div class="center">
            <button type="button" class="btn-outline" [disabled]="loadingMore()" (click)="loadMore()">
              {{ loadingMore() ? 'Loading...' : 'Load more posts' }}
            </button>
          </div>
        }
      }
      </div>

      <!-- Complementary Right Highlights Column -->
      <aside class="right-rail">
        @if (activeAlerts().length > 0) {
          <div class="card stack">
            <div class="section-head">
              <h2 class="section-title">Active Alerts</h2>
              <a routerLink="/alerts" class="link">All alerts →</a>
            </div>
            @for (a of activeAlerts().slice(0, 2); track a.id) {
              <div class="text-xs border-b border-[#f1f3f1] pb-2">
                <div class="font-bold text-amber-900">{{ a.title }}</div>
                <div class="text-[var(--gc-text-secondary)]">{{ a.localitySnapshot.name }} · {{ a.severity }}</div>
              </div>
            }
          </div>
        }

        @if (appSettings.featureFlags().eventsEnabled) {
          <div class="card stack">
            <div class="section-head">
              <h2 class="section-title">Upcoming Events</h2>
              <a routerLink="/events" class="link">See all →</a>
            </div>
            @for (ev of upcomingEvents(); track ev.id) {
              <a routerLink="/events" class="no-underline text-inherit border-b border-[#f1f3f1] pb-2 flex items-center gap-2.5">
                @if (ev.coverUrl) {
                  <img
                    [src]="ev.coverUrl"
                    [alt]="ev.title"
                    loading="lazy"
                    class="w-11 h-11 rounded-lg object-cover shrink-0 border border-[#edf2ed]"
                  />
                } @else {
                  <app-event-cover-placeholder
                    [category]="ev.category"
                    [title]="ev.title"
                    [startAt]="ev.startAt"
                    mode="thumb"
                    [size]="44"
                  />
                }
                <div class="min-w-0">
                  <div class="text-sm font-semibold truncate">{{ ev.title }}</div>
                  <div class="text-xs text-[var(--gc-text-secondary)] truncate">{{ ev.venue || 'Goa' }}</div>
                </div>
              </a>
            } @empty {
              <p class="muted">No upcoming events listed yet.</p>
            }
          </div>
        }

        <div class="card stack">
          <div class="section-head">
            <h2 class="section-title">Explore Localities</h2>
            <a routerLink="/localities" class="link">All →</a>
          </div>
          <div class="flex flex-wrap gap-1.5">
            @for (loc of recommendedLocalities; track loc.id) {
              <button
                type="button"
                class="filter-chip"
                [class.active]="data.activeLocalityId() === loc.id"
                (click)="data.setActiveLocality(loc.id)"
              >
                {{ loc.name }}
              </button>
            }
          </div>
        </div>
      </aside>
    </div>
  `,
  styles: [
    `
      .home-grid { display: grid; grid-template-columns: minmax(0, 1fr) 295px; gap: 20px; max-width: 1120px; }
      .right-rail { display: flex; flex-direction: column; gap: 14px; }
      @media (max-width: 1160px) { .home-grid { grid-template-columns: minmax(0, 1fr); } .right-rail { display: none; } }
      .feed-wrap { display: flex; flex-direction: column; gap: 14px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .hero-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
      .page-title { margin: 0; font-size: 22px; font-weight: 700; }
      .muted { margin: 4px 0 0; font-size: 13px; color: var(--gc-text-secondary); }
      .filter-bar { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 12px; }
      .filter-chip { border: 1px solid var(--gc-border); background: #f8faf8; color: var(--gc-text); border-radius: 999px; padding: 6px 12px; font-size: 13px; font-weight: 500; cursor: pointer; }
      .filter-chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }
      .composer-input { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 10px 12px; font-family: inherit; font-size: 14px; resize: vertical; }
      .composer-foot { display: flex; justify-content: space-between; align-items: center; gap: 10px; margin-top: 10px; flex-wrap: wrap; }
      .field-select { border: 1px solid var(--gc-border); border-radius: 10px; padding: 7px 10px; font-size: 13px; background: #fff; }
      .guest-bar { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn-primary, .btn-outline { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 8px 14px; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; }
      .btn-primary { background: var(--gc-primary); color: #fff; border: none; }
      .btn-primary:disabled { opacity: 0.6; cursor: not-allowed; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
      .feedback { margin: 8px 0 0; font-size: 12px; color: var(--gc-primary-dark); }
      .stack { display: flex; flex-direction: column; gap: 10px; }
      .section-head { display: flex; justify-content: space-between; align-items: center; }
      .section-title { margin: 0; font-size: 16px; }
      .link { font-size: 13px; color: var(--gc-primary); font-weight: 600; text-decoration: none; }
      .news-strip { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; }
      .news-mini-card { border: 1px solid var(--gc-border); border-radius: 12px; overflow: hidden; text-decoration: none; color: inherit; display: flex; flex-direction: column; background: #fff; }
      .news-thumb { width: 100%; height: 120px; object-fit: cover; display: block; }
      .thumb-play-btn { position: relative; border: none; padding: 0; background: #0f172a; cursor: pointer; display: block; width: 100%; text-align: left; }
      .yt-inline-frame-wrap { width: 100%; aspect-ratio: 16 / 9; overflow: hidden; background: #0f172a; }
      .yt-inline-frame { width: 100%; height: 100%; border: 0; display: block; }
      .news-yt-foot { padding: 0 10px 8px; }
      .yt-ext-link { font-size: 11px; font-weight: 600; color: #b91c1c; text-decoration: none; }
      .yt-ext-link:hover { text-decoration: underline; }
      .yt-play-overlay { position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%); border-radius: 999px; background: rgba(75, 85, 99, 0.52); backdrop-filter: blur(4px); color: #fff; border: 2px solid rgba(255, 255, 255, 0.88); box-shadow: 0 4px 16px rgba(0, 0, 0, 0.24); display: inline-flex; align-items: center; justify-content: center; transition: transform 0.16s ease, background-color 0.16s ease; pointer-events: none; }
      .yt-play-overlay--sm { width: 42px; height: 42px; }
      .yt-play-overlay--sm mat-icon { font-size: 24px; width: 24px; height: 24px; }
      .yt-play-overlay--lg { width: 62px; height: 62px; }
      .yt-play-overlay--lg mat-icon { font-size: 36px; width: 36px; height: 36px; }
      .thumb-play-btn:hover .yt-play-overlay { transform: translate(-50%, -50%) scale(1.08); background: rgba(55, 65, 81, 0.72); }
      .yt-play-badge { position: absolute; bottom: 8px; left: 8px; display: inline-flex; align-items: center; gap: 4px; background: rgba(17, 24, 39, 0.88); color: #fff; border-radius: 999px; padding: 3px 9px; font-size: 11px; font-weight: 700; pointer-events: none; }
      .news-body { padding: 10px; display: flex; flex-direction: column; gap: 5px; }
      .news-headline { font-size: 14px; font-weight: 600; line-height: 1.3; }
      .badge { align-self: flex-start; background: var(--gc-primary-light); color: var(--gc-primary-dark); border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 600; }
      .badge.yt-badge { display: inline-flex; align-items: center; gap: 5px; background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
      .yt-meta-row { display: inline-flex; align-items: center; gap: 5px; }
      .meta { font-size: 12px; color: var(--gc-text-secondary); }
      .post-card { display: flex; flex-direction: column; gap: 12px; border-radius: var(--gc-card-radius, 16px); }
      .post-head { display: flex; align-items: center; gap: 10px; }
      .avatar { width: 40px; height: 40px; border-radius: 999px; background: var(--gc-primary-light); color: var(--gc-primary-dark); font-weight: 700; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .post-author { flex: 1; min-width: 0; }
      .author-name { font-weight: 600; font-size: 14px; color: var(--gc-text); text-decoration: none; }
      .post-body-link { color: inherit; text-decoration: none; display: flex; flex-direction: column; gap: 6px; }
      .post-body-link:hover .post-title { color: var(--gc-primary-dark); }
      .post-title { margin: 0; font-size: 19px; line-height: 27px; font-weight: 600; color: var(--gc-text); }
      .post-body { margin: 0; font-size: 16px; line-height: 25px; font-weight: 400; color: #3f4b43; word-break: break-word; }
      .post-img { width: 100%; aspect-ratio: 16 / 9; object-fit: cover; border-radius: var(--gc-image-radius, 12px); display: block; background: #f1f5f1; }
      .read-more-link { align-self: flex-start; font-size: 14px; font-weight: 600; color: var(--gc-primary); text-decoration: none; padding: 2px 0; }
      .read-more-link:hover { color: var(--gc-primary-dark); text-decoration: underline; }
      .post-actions { display: flex; gap: 10px; justify-content: space-between; border-top: 1px solid #f1f4f1; padding-top: 10px; }
      .action-btn { display: inline-flex; align-items: center; gap: 6px; background: transparent; border: none; color: var(--gc-text-secondary); font-size: 13px; font-weight: 500; cursor: pointer; text-decoration: none; padding: 8px 10px; border-radius: 8px; min-height: 40px; }
      .action-btn:hover { background: #f3f6f3; color: var(--gc-text); }
      .action-btn mat-icon { font-size: 18px; width: 18px; height: 18px; }
      .skeleton { height: 120px; background: linear-gradient(90deg, #eef2ee 25%, #f6f8f6 50%, #eef2ee 75%); }
      .empty { text-align: center; padding: 28px 16px; }
      .center { display: flex; justify-content: center; }
    `,
  ],
})
export class WebHomeFeedComponent implements OnInit {
  readonly data = inject(WebDataService);
  readonly auth = inject(WebAuthService);

  splitHeadingAndBody(post: { type?: string; body: string }): {
    heading: string | null;
    summary: string | null;
    hasMore: boolean;
  } {
    const raw = (post.body ?? '').trim();
    if (!raw) return { heading: null, summary: null, hasMore: false };

    let heading: string | null = null;
    let bodyText = raw;

    const sepIdx = raw.indexOf('\n\n');
    const singleIdx = sepIdx === -1 ? raw.indexOf('\n') : -1;
    const splitAt = sepIdx !== -1 ? sepIdx : singleIdx;
    if (splitAt > 0) {
      const firstLine = raw.slice(0, splitAt).trim();
      const rest = raw.slice(splitAt + (sepIdx !== -1 ? 2 : 1)).trim();
      if (firstLine && rest && firstLine.length <= 160 && (post.type === 'cms_feed' || sepIdx !== -1)) {
        heading = firstLine;
        bodyText = rest;
      }
    }

    // Deterministic word-safe excerpt (~200 chars, max 220) — never cuts mid-word
    const normalized = bodyText.replace(/\s+/g, ' ').trim();
    const maxLen = 210;
    const isLong = normalized.length > maxLen || bodyText.includes('\n\n');
    let summary = normalized;
    if (normalized.length > maxLen) {
      const slice = normalized.slice(0, maxLen);
      const lastSpace = slice.lastIndexOf(' ');
      summary = `${(lastSpace > 140 ? slice.slice(0, lastSpace) : slice).replace(/[,:;.\s]+$/, '')}…`;
    }

    return {
      heading,
      summary: summary || null,
      hasMore: isLong || post.type === 'cms_feed',
    };
  }
  readonly appSettings = inject(WebAppSettingsService);
  private readonly community = inject(WebCommunityService);
  private readonly route = inject(ActivatedRoute);
  private readonly sanitizer = inject(DomSanitizer);

  readonly playingVideoIds = signal<Set<string>>(new Set());
  private readonly inlineEmbedCache = new Map<string, SafeResourceUrl>();

  readonly postCategories = WEB_POST_CATEGORIES;
  readonly recommendedLocalities = this.data.allLocalities
    .filter((l) => l.level === 'taluka')
    .slice(0, 8);
  readonly filters = [
    { id: 'for_you', label: 'For You', tag: null },
    { id: 'latest', label: 'Latest', tag: null },
    { id: 'nearby', label: 'Nearby', tag: null },
    { id: 'community', label: 'Community', tag: 'general_community' },
    { id: 'local_news', label: 'News', tag: null },
    { id: 'events', label: 'Events', tag: 'events' },
    { id: 'public_info', label: 'Public Info', tag: 'public_information' },
    { id: 'infrastructure', label: 'Infrastructure', tag: 'infrastructure_issues' },
  ];
  readonly visibleFilters = computed(() =>
    this.appSettings.featureFlags().eventsEnabled
      ? this.filters
      : this.filters.filter((f) => f.id !== 'events')
  );

  readonly activeAlerts = signal<LocalityAlert[]>([]);
  readonly upcomingEvents = signal<WebEventItem[]>([]);

  readonly heading = signal('Home Feed');
  readonly activeFilter = signal('for_you');
  readonly posts = signal<WebPost[]>([]);
  readonly news = signal<WebNewsItem[]>([]);
  private isCmsFeedOnlyNews(item: WebNewsItem): boolean {
    const catLabel = String(item.categoryLabel ?? '').trim().toLowerCase();
    return item.id.startsWith('cms_') || CMS_FEED_ONLY_LABELS.has(catLabel);
  }

  readonly newsOnly = computed(() =>
    this.news().filter((item) => !this.isCmsFeedOnlyNews(item))
  );
  readonly feedPosts = computed<WebPost[]>(() => {
    const directPosts = this.posts();
    const directIds = new Set(directPosts.map((p) => p.id));
    const filter = this.activeFilter();
    const stripShownIds =
      filter === 'for_you'
        ? new Set(this.newsOnly().slice(0, 3).map((item) => item.id))
        : new Set<string>();
    const cmsFeedItems: WebPost[] = this.news()
      .filter((item) => {
        if (directIds.has(item.id) || stripShownIds.has(item.id)) return false;
        const catLabel = String(item.categoryLabel ?? '').trim().toLowerCase();
        const isGenericNewsOnly =
          !item.id.startsWith('cms_') &&
          (catLabel === 'news' || catLabel === 'publisher news');
        if (isGenericNewsOnly) return false;
        if (filter === 'community') return catLabel.includes('community') || catLabel.includes('guide') || catLabel.includes('editorial');
        if (filter === 'public_info') return catLabel.includes('official') || catLabel.includes('service') || item.category === 'government';
        if (filter === 'events') return catLabel.includes('event') || item.category === 'events';
        if (filter === 'infrastructure') return item.category === 'infrastructure' || item.category === 'roads';
        return true;
      })
      .map((item) => {
        const catLabel = String((item as unknown as { categoryLabel?: string }).categoryLabel ?? item.category ?? 'update');
        const ytId = extractYouTubeVideoId(item.sourceUrl);
        const mediaUrl = item.thumbnailUrl || (ytId ? buildYouTubeThumbnailUrl(ytId) : null);
        return {
          id: item.id,
          authorId: item.publisherId ? `publisher:${item.publisherId}` : 'goa_connect_editorial',
          authorSnapshot: {
            displayName: item.publisherSnapshot?.name || item.sourceName || 'Goa Connect',
            avatarUrl: item.publisherSnapshot?.logoUrl ?? null,
          },
          type: 'cms_feed',
          body:
            item.excerpt && item.excerpt !== item.headline
              ? `${item.headline}\n\n${item.excerpt}`
              : item.headline,
          externalUrl: item.sourceUrl ?? null,
          media: mediaUrl ? [{ url: mediaUrl, type: ytId ? 'video' : 'image' }] : [],
          localityId: item.localityId || 'loc_in_ga',
          localitySnapshot: item.localitySnapshot,
          categoryTag: catLabel,
          createdAt: item.sourcePublishedAt,
          engagement: item.engagement ?? { likeCount: 0, commentCount: 0, shareCount: 0 },
        };
      });
    return [...directPosts, ...cmsFeedItems].sort((a, b) => (b.createdAt || 0) - (a.createdAt || 0));
  });
  readonly loading = signal(true);
  readonly loadingMore = signal(false);
  readonly hasMore = signal(false);
  readonly posting = signal(false);
  readonly feedback = signal('');

  private cursor: QueryDocumentSnapshot<DocumentData> | null = null;
  private initialized = false;
  private loadedLocalityId: string | null = null;
  draftBody = '';
  draftCategory: WebPostCategory = 'local_updates';

  constructor() {
    effect(() => {
      const locId = this.data.activeLocalityId();
      if (!this.initialized || locId === this.loadedLocalityId) return;
      this.loadedLocalityId = locId;
      untracked(() => {
        window.scrollTo({ top: 0 });
        void this.refresh(true);
      });
    });
  }

  async ngOnInit(): Promise<void> {
    window.scrollTo({ top: 0 });
    const slug = this.route.snapshot.paramMap.get('slug');
    if (slug) {
      const matched = this.data.findLocalityBySlugOrId(slug);
      if (matched) {
        this.data.setActiveLocality(matched.id);
        this.heading.set(matched.name);
      }
    } else if (this.route.snapshot.data['mode'] === 'community') {
      this.heading.set('Community Discussions');
      this.activeFilter.set('community');
    }
    this.data.updatePageMeta(
      this.heading(),
      `Discover local news, discussions, and public updates in ${this.data.activeLocality().name}, Goa.`
    );
    this.loadedLocalityId = this.data.activeLocalityId();
    this.initialized = true;
    await this.refresh(true);
  }

  async selectFilter(id: string): Promise<void> {
    this.activeFilter.set(id);
    window.scrollTo({ top: 0 });
    await this.refresh(true);
  }

  async showAllGoa(): Promise<void> {
    this.data.setActiveLocality('loc_in_ga');
    await this.refresh(true);
  }

  async refresh(forceRefresh = false): Promise<void> {
    const filterObj = this.filters.find((f) => f.id === this.activeFilter());
    const locId = this.data.activeLocalityId();
    const cachedPosts = this.data.getCachedPosts(locId, filterObj?.tag ?? null);
    const cachedNews = this.data.getCachedNews(locId, 'all');
    if (cachedPosts.length > 0 || cachedNews.length > 0) {
      this.posts.set(cachedPosts);
      this.news.set(cachedNews);
      this.loading.set(false);
    } else {
      this.loading.set(true);
    }
    this.cursor = null;
    try {
      const [postPage, newsPage, alerts, events] = await Promise.all([
        this.data.fetchPostsPage({
          localityId: locId,
          categoryTag: filterObj?.tag ?? null,
          pageSize: 15,
          forceRefresh,
        }),
        this.data.fetchNewsPage({
          localityId: locId,
          pageSize: 40,
          forceRefresh,
        }),
        this.community.fetchActiveAlerts(4, locId).catch(() => []),
        this.community.fetchAllEvents(4).catch(() => []),
      ]);
      this.posts.set(postPage.items);
      this.cursor = postPage.cursor;
      this.hasMore.set(postPage.hasMore);
      this.news.set(newsPage.items);
      this.activeAlerts.set(alerts.filter((a) => a.active && !isExpiredTimestamp(a.expiresAt)));
      this.upcomingEvents.set(events);
    } finally {
      this.loading.set(false);
    }
  }

  async loadMore(): Promise<void> {
    if (!this.cursor) return;
    this.loadingMore.set(true);
    try {
      const filterObj = this.filters.find((f) => f.id === this.activeFilter());
      const next = await this.data.fetchPostsPage({
        localityId: this.data.activeLocalityId(),
        categoryTag: filterObj?.tag ?? null,
        pageSize: 15,
        cursor: this.cursor,
      });
      const existing = new Set(this.posts().map((p) => p.id));
      const merged = [...this.posts(), ...next.items.filter((p) => !existing.has(p.id))];
      this.posts.set(merged);
      this.cursor = next.cursor;
      this.hasMore.set(next.hasMore);
    } finally {
      this.loadingMore.set(false);
    }
  }

  async submitPost(): Promise<void> {
    this.posting.set(true);
    this.feedback.set('');
    try {
      await this.data.createCommunityPost({
        body: this.draftBody,
        categoryTag: this.draftCategory,
        localityId: this.data.activeLocalityId(),
      });
      this.draftBody = '';
      this.feedback.set('Post published to your locality feed.');
      await this.refresh();
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Could not publish post.');
    } finally {
      this.posting.set(false);
    }
  }

  async likePost(post: WebPost): Promise<void> {
    try {
      const liked = await this.data.togglePostLike(post);
      const delta = liked ? 1 : -1;
      if (post.type === 'cms_feed') {
        this.news.update((list) =>
          list.map((n) =>
            n.id === post.id
              ? {
                  ...n,
                  engagement: {
                    ...(n.engagement ?? {}),
                    likeCount: Math.max(0, (n.engagement?.likeCount ?? 0) + delta),
                  },
                }
              : n
          )
        );
      } else {
        this.posts.update((list) =>
          list.map((p) =>
            p.id === post.id
              ? {
                  ...p,
                  engagement: {
                    ...(p.engagement ?? {}),
                    likeCount: Math.max(0, (p.engagement?.likeCount ?? 0) + delta),
                  },
                }
              : p
          )
        );
      }
      this.feedback.set(liked ? 'Liked!' : 'Like removed.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Sign in to like posts.');
    }
  }

  async savePost(post: WebPost): Promise<void> {
    try {
      const saved = await this.community.toggleBookmark(
        post.type === 'cms_feed' ? 'news' : 'post',
        post.id,
        post.body.slice(0, 140),
        post.localitySnapshot?.name || 'Goa'
      );
      this.feedback.set(saved ? 'Saved to bookmarks.' : 'Removed from bookmarks.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Sign in to save items.');
    }
  }

  async reportPost(post: WebPost): Promise<void> {
    try {
      await this.community.submitContentReport({
        targetType: post.type === 'cms_feed' ? 'news' : 'post',
        targetId: post.id,
        reason: 'inappropriate',
        details: 'Reported from Home Feed',
      });
      this.feedback.set('Content reported for moderation review.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Could not submit report.');
    }
  }

  sharePost(post: WebPost): void {
    const url = `${window.location.origin}${window.location.pathname}#/post/${post.id}`;
    if (navigator.share) {
      void navigator.share({ title: 'Goa Connect', text: post.body.slice(0, 120), url });
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(url);
      this.feedback.set('Post link copied to clipboard.');
    }
  }

  formatCategory(cat: string, rawLabel?: string | null): string {
    return formatNewsCategoryLabel(cat, rawLabel);
  }

  isYouTubeNews(item: WebNewsItem): boolean {
    return Boolean(extractYouTubeVideoId(item.sourceUrl));
  }

  isYouTubePost(post: WebPost): boolean {
    return Boolean(extractYouTubeVideoId(post.externalUrl)) || Boolean(post.media?.some((m) => m.type === 'video'));
  }

  isClickableAuthor(post: WebPost): boolean {
    const id = String(post.authorId ?? '').trim();
    if (!id) return false;
    if (
      id === 'goa_connect_editorial' ||
      id === 'publisher:editorial' ||
      id === 'publisher:pub_manual_discovery' ||
      id === 'cms_editorial'
    ) {
      return false;
    }
    // Admin-added CMS posts / guides only link when backed by a real publisher:<id>
    if (
      (post.type === 'cms_feed' || String(post.id ?? '').startsWith('cms_')) &&
      !id.startsWith('publisher:')
    ) {
      return false;
    }
    return true;
  }

  authorQueryParams(post: WebPost): { publisher: string } | null {
    const name = post.authorSnapshot?.displayName?.trim();
    return post.type === 'cms_feed' && name ? { publisher: name } : null;
  }

  isPlayingVideo(id: string): boolean {
    return this.playingVideoIds().has(id);
  }

  getInlineEmbedUrl(id: string): SafeResourceUrl | null {
    return this.inlineEmbedCache.get(id) ?? null;
  }

  playInlineVideo(id: string, url: string | null | undefined, event?: Event): void {
    event?.preventDefault();
    event?.stopPropagation();
    const ytId = extractYouTubeVideoId(url);
    if (!ytId) return;
    if (!this.inlineEmbedCache.has(id)) {
      this.inlineEmbedCache.set(
        id,
        this.sanitizer.bypassSecurityTrustResourceUrl(
          buildYouTubeEmbedUrl(ytId, { autoplay: true })
        )
      );
    }
    this.playingVideoIds.update((prev) => {
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }

  postYouTubeThumb(post: { externalUrl?: string | null; media?: Array<{ url?: string; thumbUrl?: string | null }> }): string {
    const first = post.media?.[0];
    if (first?.thumbUrl && !extractYouTubeVideoId(first.thumbUrl)) {
      return first.thumbUrl;
    }
    const ytId = extractYouTubeVideoId(post.externalUrl || first?.url || '');
    if (ytId) return buildYouTubeThumbnailUrl(ytId);
    return first?.thumbUrl || first?.url || '';
  }

  newsThumb(item: WebNewsItem): string | null {
    if (item.thumbnailUrl) return item.thumbnailUrl;
    const ytId = extractYouTubeVideoId(item.sourceUrl);
    return ytId ? buildYouTubeThumbnailUrl(ytId) : null;
  }
}
