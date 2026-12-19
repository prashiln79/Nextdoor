import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { NEWS_CATEGORIES } from '../../shared';
import { WebDataService, type WebNewsItem } from '../services/web-data.service';

@Component({
  selector: 'app-web-news',
  standalone: true,
  imports: [CommonModule, RouterLink, MatIconModule],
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
          <button type="button" class="btn-outline" (click)="loadNews()">
            <mat-icon>refresh</mat-icon>
            Refresh
          </button>
        </div>
        <div class="chips">
          <button type="button" class="chip" [class.active]="category() === 'all'" (click)="setCategory('all')">All</button>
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
          <article class="card news-row">
            @if (item.thumbnailUrl) {
              <img [src]="item.thumbnailUrl" [alt]="item.headline" loading="lazy" class="thumb" />
            }
            <div class="news-content">
              <div class="badge-row">
                <span class="badge">{{ formatLabel(item.category) }}</span>
                <span class="muted small">{{ item.publisherSnapshot?.name || item.sourceName || 'Goa Connect' }}</span>
                <span class="muted small">· {{ data.formatRelativeTime(item.sourcePublishedAt) }}</span>
              </div>
              <a [routerLink]="['/news', item.id]" class="headline">{{ item.headline }}</a>
              <p class="excerpt">{{ item.excerpt }}</p>
              <div class="btn-row">
                <a [routerLink]="['/news', item.id]" class="btn-outline">Read summary</a>
                @if (item.sourceUrl) {
                  <a [href]="item.sourceUrl" target="_blank" rel="noopener noreferrer" class="btn-primary">
                    Original source ↗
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
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 14px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .head-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; flex-wrap: wrap; }
      .title { margin: 0; font-size: 22px; }
      .muted { margin: 4px 0 0; font-size: 13px; color: var(--gc-text-secondary); }
      .small { font-size: 12px; margin: 0; }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 12px; }
      .chip { border: 1px solid var(--gc-border); background: #f8faf8; border-radius: 999px; padding: 5px 12px; font-size: 12px; cursor: pointer; }
      .chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }
      .news-row { display: flex; gap: 14px; align-items: flex-start; }
      .thumb { width: 160px; height: 112px; border-radius: 10px; object-fit: cover; flex-shrink: 0; }
      .news-content { display: flex; flex-direction: column; gap: 8px; min-width: 0; flex: 1; }
      .badge-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
      .badge { background: var(--gc-primary-light); color: var(--gc-primary-dark); border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 600; }
      .headline { font-size: 17px; font-weight: 700; color: inherit; text-decoration: none; line-height: 1.3; }
      .headline:hover { color: var(--gc-primary-dark); }
      .excerpt { margin: 0; font-size: 13px; color: #3f4b43; line-height: 1.5; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn-primary, .btn-outline { display: inline-flex; align-items: center; gap: 6px; border-radius: 999px; padding: 7px 14px; font-size: 12px; font-weight: 600; text-decoration: none; cursor: pointer; }
      .btn-primary { background: var(--gc-primary); color: #fff; border: none; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
      .skeleton { height: 120px; background: #eef2ee; }
      .empty { text-align: center; padding: 28px; }
      @media (max-width: 600px) {
        .news-row { flex-direction: column; }
        .thumb { width: 100%; height: 180px; }
      }
    `,
  ],
})
export class WebNewsComponent implements OnInit {
  readonly data = inject(WebDataService);
  private readonly route = inject(ActivatedRoute);

  readonly categories = NEWS_CATEGORIES;
  readonly category = signal('all');
  readonly items = signal<WebNewsItem[]>([]);
  readonly loading = signal(true);

  async ngOnInit(): Promise<void> {
    const initialCat = this.route.snapshot.queryParamMap.get('category');
    if (initialCat) this.category.set(initialCat);
    this.data.updatePageMeta('Local News', 'Latest Goa local news, government notices, and civic updates.');
    await this.loadNews();
  }

  async setCategory(cat: string): Promise<void> {
    this.category.set(cat);
    await this.loadNews();
  }

  async loadNews(): Promise<void> {
    this.loading.set(true);
    try {
      const page = await this.data.fetchNewsPage({
        category: this.category(),
        localityId: this.data.activeLocalityId(),
        pageSize: 30,
      });
      this.items.set(page.items);
    } finally {
      this.loading.set(false);
    }
  }

  formatLabel(v: string): string {
    return v.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

@Component({
  selector: 'app-web-news-detail',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="stack">
      <a routerLink="/news" class="back-link">← Back to Local News</a>
      @if (loading()) {
        <div class="card skeleton"></div>
      } @else if (!item()) {
        <div class="card"><h2>Article not found</h2><p class="muted">It may have been removed or unpublished.</p></div>
      } @else {
        <article class="card stack">
          @if (item()!.thumbnailUrl) {
            <img [src]="item()!.thumbnailUrl" [alt]="item()!.headline" class="cover" />
          }
          <div class="badge-row">
            <span class="badge">{{ item()!.category }}</span>
            <span class="muted">{{ item()!.publisherSnapshot?.name || item()!.sourceName || 'Goa Connect' }}</span>
            <span class="muted">· {{ data.formatRelativeTime(item()!.sourcePublishedAt) }}</span>
          </div>
          <h1 class="title">{{ item()!.headline }}</h1>
          <p class="excerpt">{{ item()!.excerpt }}</p>
          <p class="notice">
            Goa Connect displays publisher-attributed summaries only. Read the complete article at the original source.
          </p>
          <div class="btn-row">
            @if (item()!.sourceUrl) {
              <a [href]="item()!.sourceUrl" target="_blank" rel="noopener noreferrer" class="btn-primary">
                Read full article at {{ item()!.publisherSnapshot?.name || 'source' }} ↗
              </a>
            }
            <button type="button" class="btn-outline" (click)="share()">Share</button>
          </div>
        </article>
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 18px; }
      .back-link { font-size: 13px; color: var(--gc-primary); font-weight: 600; text-decoration: none; }
      .cover { width: 100%; max-height: 360px; object-fit: cover; border-radius: 12px; }
      .badge-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      .badge { background: var(--gc-primary-light); color: var(--gc-primary-dark); border-radius: 999px; padding: 2px 10px; font-size: 11px; font-weight: 600; }
      .title { margin: 0; font-size: 24px; line-height: 1.25; }
      .excerpt { margin: 0; font-size: 15px; line-height: 1.6; color: #2b352e; }
      .notice { margin: 0; font-size: 12px; color: var(--gc-text-secondary); background: #f6f8f6; padding: 10px 12px; border-radius: 8px; }
      .muted { font-size: 13px; color: var(--gc-text-secondary); }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn-primary, .btn-outline { border-radius: 999px; padding: 9px 16px; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; }
      .btn-primary { background: var(--gc-primary); color: #fff; border: none; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
      .skeleton { height: 220px; background: #eef2ee; }
    `,
  ],
})
export class WebNewsDetailComponent implements OnInit {
  readonly data = inject(WebDataService);
  private readonly route = inject(ActivatedRoute);

  readonly item = signal<WebNewsItem | null>(null);
  readonly loading = signal(true);

  async ngOnInit(): Promise<void> {
    const newsId = this.route.snapshot.paramMap.get('newsId') ?? '';
    try {
      const doc = newsId ? await this.data.fetchNewsById(newsId) : null;
      this.item.set(doc);
      if (doc) {
        this.data.updatePageMeta(doc.headline, doc.excerpt || 'Goa Connect local news');
      }
    } finally {
      this.loading.set(false);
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
    }
  }
}
