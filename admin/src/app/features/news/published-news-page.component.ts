import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AdminDataService } from '../../core/firebase/admin-data.service';
import type {
  NewsArticle,
  NewsCategory,
  NewsItem,
  NewsSourceType,
  Publisher,
} from '../../shared';
import { AdminNewsService } from './admin-news.service';
import {
  GOA_ASSIGNABLE_LOCALITIES,
  NEWS_CATEGORY_OPTIONS,
  formatLocalityLabel,
  formatTimestampSafe,
} from './news-ui-helpers';

@Component({
  selector: 'app-published-news-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatIconModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Published News Management</h1>
        <p class="muted">
          Manage published stories, attribution, metadata, corrections, unpublishing, archiving, and
          withdrawals. Short excerpts link back to the original publisher article.
        </p>
      </div>
      <div class="btn-row">
        <button
          mat-stroked-button
          type="button"
          (click)="autoDetectExistingLocalities()"
          [disabled]="loading || busy || backfillingLocalities"
        >
          <mat-icon>location_searching</mat-icon>
          {{ backfillingLocalities ? 'Updating News…' : 'Auto-Detect Localities & Categories' }}
        </button>
        <button mat-stroked-button type="button" (click)="toggleManualForm()">
          <mat-icon>edit_note</mat-icon>
          {{ showManualForm ? 'Close Manual Story' : 'Publish Manual Story' }}
        </button>
        <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading || backfillingLocalities">
          <mat-icon>refresh</mat-icon>
          Refresh
        </button>
      </div>
    </div>

    <!-- Optional Quick Publish Manual Story (for Official Announcements / Breaking Updates) -->
    @if (showManualForm) {
      <mat-card class="panel">
        <h2>Publish Official / Verified Manual Story</h2>
        <div class="grid-form">
          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Headline</mat-label>
            <input matInput [(ngModel)]="manualForm.headline" />
          </mat-form-field>

          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Short Excerpt / Official Summary</mat-label>
            <textarea matInput rows="2" [(ngModel)]="manualForm.excerpt"></textarea>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Category</mat-label>
            <mat-select [(ngModel)]="manualForm.category">
              @for (c of categoryOptions; track c.value) {
                <mat-option [value]="c.value">{{ c.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Source Type</mat-label>
            <mat-select [(ngModel)]="manualForm.sourceType">
              <mat-option value="official">Official Government</mat-option>
              <mat-option value="admin">Admin Announcement</mat-option>
              <mat-option value="publisher">Approved Publisher</mat-option>
              <mat-option value="journalist">Approved Journalist</mat-option>
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Locality</mat-label>
            <mat-select [(ngModel)]="manualForm.localityId">
              @for (loc of goaLocalities; track loc.id) {
                <mat-option [value]="loc.id">{{ loc.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Publisher Name</mat-label>
            <input matInput [(ngModel)]="manualForm.sourceName" />
          </mat-form-field>

          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Original Article / Official Source URL</mat-label>
            <input matInput [(ngModel)]="manualForm.sourceUrl" placeholder="https://..." />
          </mat-form-field>
        </div>

        <button
          mat-flat-button
          color="primary"
          type="button"
          [disabled]="busy || !manualForm.headline.trim() || !manualForm.sourceUrl.trim()"
          (click)="publishManualStory()"
        >
          Publish Story Now
        </button>
      </mat-card>
    }

    <!-- Filters -->
    <mat-card class="filters-card">
      <div class="filters-row">
        <mat-form-field appearance="outline" class="search-field">
          <mat-label>Search published headline or publisher</mat-label>
          <input matInput [(ngModel)]="searchText" (ngModelChange)="applyFilter()" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Status</mat-label>
          <mat-select [(ngModel)]="statusFilter" (ngModelChange)="applyFilter()">
            <mat-option value="ACTIVE">Published (incl. Corrected)</mat-option>
            <mat-option value="published">Published Only</mat-option>
            <mat-option value="unpublished">Unpublished</mat-option>
            <mat-option value="archived">Archived</mat-option>
            <mat-option value="withdrawn">Withdrawn</mat-option>
          </mat-select>
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Publisher</mat-label>
          <mat-select [(ngModel)]="publisherFilter" (ngModelChange)="applyFilter()">
            <mat-option value="ALL">All Publishers</mat-option>
            @for (pub of publishers; track pub.id) {
              <mat-option [value]="pub.id">{{ pub.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>
    </mat-card>

    @if (loading) {
      <div class="center-loader"><mat-spinner diameter="36" /></div>
    } @else {
      <div class="list-col">
        @for (art of filteredArticles; track art.id) {
          <mat-card class="article-card">
            <div class="card-top">
              <div class="pub-meta">
                <div class="pub-row">
                  @if (art.publisherLogoUrl) {
                    <img [src]="art.publisherLogoUrl" alt="Logo" class="pub-logo" />
                  }
                  <strong>{{ art.publisherName }}</strong>
                  @if (art.publisherVerified) {
                    <span class="badge verified">Verified</span>
                  }
                  <span class="badge" [class]="'status-' + art.publishingStatus">
                    {{ art.publishingStatus }}
                  </span>
                  @if (art.isWithdrawn) {
                    <span class="badge withdrawn">WITHDRAWN</span>
                  }
                  @if (art.revisionCount && art.revisionCount > 1) {
                    <span class="badge neutral">Rev {{ art.revisionCount }}</span>
                  }
                  <span class="badge neutral">Image Rights: {{ art.imageRightsStatus }}</span>
                </div>
                <div class="muted small-meta">
                  Original pub: {{ formatTime(art.originalPublishedAt) }} ·
                  Goa Connect pub: {{ formatTime(art.publishedAt) }} ·
                  Category: {{ art.categoryLabel }} ·
                  Localities: {{ formatLocalities(art.localityIds) }}
                </div>
              </div>

              <div class="btn-row">
                <button mat-stroked-button type="button" (click)="openUrl(art.originalUrl)">
                  <mat-icon>open_in_new</mat-icon>
                  Original Article
                </button>
                <button mat-stroked-button type="button" (click)="toggleEdit(art)">
                  {{ editingId === art.id ? 'Close' : 'Edit / Correct' }}
                </button>
              </div>
            </div>

            <div class="article-body">
              @if (art.thumbnailUrl) {
                <img [src]="art.thumbnailUrl" alt="Thumbnail" class="thumb-img" />
              }
              <div class="content-col">
                <h3>{{ art.title }}</h3>
                <p class="excerpt">{{ art.description }}</p>
                <div class="muted small-meta">{{ art.canonicalUrl }}</div>
                @if (art.rejectionReason) {
                  <div class="note-line">History / Note: {{ art.rejectionReason }}</div>
                }
              </div>
            </div>

            @if (editingId === art.id) {
              <div class="editor-box">
                <div class="grid-form">
                  <mat-form-field appearance="outline" class="span-2">
                    <mat-label>Headline</mat-label>
                    <input matInput [(ngModel)]="editDraft.title" />
                  </mat-form-field>

                  <mat-form-field appearance="outline" class="span-2">
                    <mat-label>Short Excerpt</mat-label>
                    <textarea matInput rows="2" [(ngModel)]="editDraft.description"></textarea>
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Category</mat-label>
                    <mat-select [(ngModel)]="editDraft.categoryId">
                      @for (cat of categoryOptions; track cat.value) {
                        <mat-option [value]="cat.value">{{ cat.label }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Localities</mat-label>
                    <mat-select multiple [(ngModel)]="editDraft.localityIds">
                      @for (loc of goaLocalities; track loc.id) {
                        <mat-option [value]="loc.id">{{ loc.name }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>

                  <mat-form-field appearance="outline" class="span-2">
                    <mat-label>Correction / Audit Note</mat-label>
                    <input matInput [(ngModel)]="editDraft.note" />
                  </mat-form-field>
                </div>

                <div class="btn-row">
                  <button
                    mat-stroked-button
                    color="primary"
                    type="button"
                    [disabled]="busy"
                    (click)="applyAction(art, 'edit_metadata', true)"
                  >
                    Save Metadata
                  </button>
                  <button
                    mat-flat-button
                    color="primary"
                    type="button"
                    [disabled]="busy"
                    (click)="applyAction(art, 'correct', true)"
                  >
                    Publish Correction Notice
                  </button>
                </div>
              </div>
            }

            <div class="card-actions">
              @if (art.publishingStatus === 'published') {
                <button mat-button type="button" [disabled]="busy" (click)="applyAction(art, 'unpublish', false)">
                  Unpublish
                </button>
                <button mat-button type="button" [disabled]="busy" (click)="applyAction(art, 'archive', false)">
                  Archive
                </button>
                <button
                  mat-button
                  color="warn"
                  type="button"
                  [disabled]="busy"
                  (click)="applyAction(art, 'withdraw', false)"
                >
                  Mark Withdrawn
                </button>
              } @else {
                <button
                  mat-flat-button
                  color="primary"
                  type="button"
                  [disabled]="busy"
                  (click)="applyAction(art, 'approve_publish', false)"
                >
                  Republish
                </button>
              }
            </div>
          </mat-card>
        } @empty {
          <mat-card class="empty-card">No managed publisher articles in this filter.</mat-card>
        }
      </div>

      <!-- Legacy / Direct Public News Collection Overview -->
      @if (legacyPublicItems.length > 0) {
        <h2 class="subhead">Public Mobile Feed Projection (<code>news/</code> — {{ legacyPublicItems.length }})</h2>
        <mat-card class="legacy-card">
          @for (item of legacyPublicItems; track item.id) {
            <div class="legacy-row">
              <div>
                <strong>{{ item.headline }}</strong>
                <div class="muted small-meta">
                  {{ item.publisherSnapshot.name }} · {{ item.localitySnapshot.name }} ·
                  status: {{ item.status }} · {{ formatTime(item.sourcePublishedAt) }}
                </div>
              </div>
              <a [href]="item.sourceUrl" target="_blank" rel="noopener noreferrer">Source</a>
            </div>
          }
        </mat-card>
      }
    }
  `,
  styles: [
    `
      .page-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 16px;
        margin-bottom: 16px;
        flex-wrap: wrap;
      }
      .page-head h1 { margin: 0 0 4px; font-size: 24px; font-weight: 700; }
      .muted { color: #64748b; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      .panel, .filters-card { padding: 16px; margin-bottom: 16px; }
      .filters-row { display: flex; gap: 12px; flex-wrap: wrap; }
      .search-field { flex: 1; min-width: 240px; }
      .grid-form { display: grid; grid-template-columns: repeat(2, minmax(220px, 1fr)); gap: 10px; }
      .span-2 { grid-column: span 2; }
      .center-loader { display: flex; justify-content: center; padding: 48px; }
      .list-col { display: flex; flex-direction: column; gap: 12px; }
      .article-card { padding: 16px; }
      .card-top { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .pub-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .pub-logo { width: 22px; height: 22px; border-radius: 6px; object-fit: cover; }
      .small-meta { font-size: 12px; margin-top: 4px; }
      .article-body { display: flex; gap: 14px; margin-top: 10px; flex-wrap: wrap; }
      .thumb-img { width: 136px; height: 88px; border-radius: 8px; object-fit: cover; border: 1px solid #e2e8f0; }
      .content-col { flex: 1; min-width: 260px; }
      .content-col h3 { margin: 0 0 6px; font-size: 16px; font-weight: 600; }
      .excerpt { margin: 0 0 6px; font-size: 13px; color: #334155; }
      .note-line { margin-top: 6px; font-size: 12px; color: #92400e; }
      .editor-box {
        margin-top: 12px; padding: 14px; border-radius: 10px;
        background: #f8fafc; border: 1px solid #e2e8f0;
      }
      .card-actions {
        margin-top: 10px; padding-top: 8px; border-top: 1px solid #e2e8f0;
        display: flex; gap: 8px; flex-wrap: wrap;
      }
      .empty-card { padding: 28px; text-align: center; color: #64748b; }
      .badge {
        display: inline-block; padding: 2px 8px; border-radius: 999px;
        font-size: 11px; font-weight: 600;
      }
      .badge.verified { background: #dcfce7; color: #166534; }
      .badge.neutral { background: #f1f5f9; color: #334155; }
      .badge.withdrawn { background: #fee2e2; color: #991b1b; }
      .status-published { background: #dcfce7; color: #166534; }
      .status-corrected { background: #dbeafe; color: #1e40af; }
      .status-unpublished, .status-archived { background: #fef3c7; color: #92400e; }
      .status-withdrawn { background: #fee2e2; color: #991b1b; }
      .subhead { margin: 24px 0 10px; font-size: 16px; }
      .legacy-card { padding: 12px 16px; }
      .legacy-row {
        display: flex; justify-content: space-between; align-items: center;
        gap: 12px; padding: 8px 0; border-bottom: 1px solid #f1f5f9;
      }
      .legacy-row:last-child { border-bottom: none; }
      @media (max-width: 720px) {
        .grid-form { grid-template-columns: 1fr; }
        .span-2 { grid-column: span 1; }
      }
    `,
  ],
})
export class PublishedNewsPageComponent implements OnInit {
  private readonly newsService = inject(AdminNewsService);
  private readonly adminData = inject(AdminDataService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly categoryOptions = NEWS_CATEGORY_OPTIONS;
  readonly goaLocalities = GOA_ASSIGNABLE_LOCALITIES;

  loading = true;
  busy = false;
  backfillingLocalities = false;
  showManualForm = false;

  articles: NewsArticle[] = [];
  filteredArticles: NewsArticle[] = [];
  legacyPublicItems: NewsItem[] = [];
  publishers: Publisher[] = [];

  searchText = '';
  statusFilter = 'ACTIVE';
  publisherFilter = 'ALL';

  editingId: string | null = null;
  editDraft = {
    title: '',
    description: '',
    categoryId: 'goa_news' as NewsCategory,
    localityIds: ['loc_in_ga'] as string[],
    note: '',
  };

  manualForm = {
    headline: '',
    excerpt: '',
    category: 'goa_news' as NewsCategory,
    sourceType: 'official' as NewsSourceType,
    localityId: 'loc_in_ga',
    sourceName: 'Goa Connect Official Desk',
    sourceUrl: 'https://goa.gov.in',
  };

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const [articles, publishers, legacy] = await Promise.all([
        this.newsService.fetchArticles(),
        this.newsService.fetchPublishers(),
        this.newsService.fetchLegacyPublicNews(),
      ]);
      this.articles = articles;
      this.publishers = publishers;
      this.legacyPublicItems = legacy;
      this.applyFilter();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to load published news', 'Close', {
        duration: 4000,
      });
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  applyFilter(): void {
    const q = this.searchText.trim().toLowerCase();
    this.filteredArticles = this.articles.filter((a) => {
      if (this.statusFilter === 'ACTIVE') {
        if (a.publishingStatus !== 'published') return false;
      } else if (a.publishingStatus !== this.statusFilter) {
        return false;
      }
      if (this.publisherFilter !== 'ALL' && a.publisherId !== this.publisherFilter) {
        return false;
      }
      if (!q) return true;
      return (
        a.title.toLowerCase().includes(q) ||
        a.publisherName.toLowerCase().includes(q) ||
        a.originalUrl.toLowerCase().includes(q)
      );
    });
  }

  async autoDetectExistingLocalities(): Promise<void> {
    this.backfillingLocalities = true;
    this.cdr.detectChanges();
    try {
      const result = await this.newsService.backfillExistingNewsLocalities();
      await this.loadAll();
      const total = result.updatedArticles + result.updatedPublicNews;
      const msg =
        total > 0
          ? `Updated localities for ${result.updatedArticles} article(s) and ${result.updatedPublicNews} public news item(s) across ${result.scannedArticles} scanned.`
          : `All ${result.scannedArticles} scanned news articles already have matching localities.`;
      this.snack.open(msg, 'OK', { duration: 5000 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Failed to auto-detect localities',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.backfillingLocalities = false;
      this.cdr.detectChanges();
    }
  }

  toggleManualForm(): void {
    this.showManualForm = !this.showManualForm;
    this.cdr.detectChanges();
  }

  toggleEdit(art: NewsArticle): void {
    if (this.editingId === art.id) {
      this.editingId = null;
      this.cdr.detectChanges();
      return;
    }
    this.editingId = art.id;
    this.editDraft = {
      title: art.title ?? '',
      description: art.description ?? '',
      categoryId: art.categoryId ?? 'goa_news',
      localityIds: [
        ...(Array.isArray(art.localityIds) && art.localityIds.length > 0
          ? art.localityIds
          : ['loc_in_ga']),
      ],
      note: '',
    };
    this.cdr.detectChanges();
  }

  async applyAction(
    art: NewsArticle,
    action:
      | 'approve_publish'
      | 'unpublish'
      | 'archive'
      | 'withdraw'
      | 'correct'
      | 'edit_metadata',
    includeEdits: boolean
  ): Promise<void> {
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const catOpt = this.categoryOptions.find((c) => c.value === this.editDraft.categoryId);
      const updated = await this.newsService.decideArticle(art.id, {
        action,
        ...(includeEdits
          ? {
              title: this.editDraft.title,
              description: this.editDraft.description,
              categoryId: this.editDraft.categoryId,
              categoryLabel: catOpt?.label ?? art.categoryLabel,
              localityIds: this.editDraft.localityIds,
              note: this.editDraft.note || undefined,
            }
          : {}),
      });
      this.articles = this.articles.map((item) => (item.id === updated.id ? updated : item));
      this.applyFilter();
      this.editingId = null;
      this.legacyPublicItems = await this.newsService
        .fetchLegacyPublicNews()
        .catch(() => this.legacyPublicItems);
      this.snack.open(`Story updated (${action}).`, 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Operation failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async publishManualStory(): Promise<void> {
    this.busy = true;
    this.cdr.detectChanges();
    try {
      await this.adminData.publishNewsItem({
        headline: this.manualForm.headline.trim(),
        excerpt: this.manualForm.excerpt.trim(),
        category: this.manualForm.category,
        label:
          this.manualForm.sourceType === 'official' || this.manualForm.sourceType === 'admin'
            ? 'official_update'
            : 'verified_news',
        sourceType: this.manualForm.sourceType,
        publisherId: null,
        localityId: this.manualForm.localityId,
        sourceName: this.manualForm.sourceName.trim(),
        sourceUrl: this.manualForm.sourceUrl.trim(),
        thumbnailUrl: null,
      });
      this.manualForm.headline = '';
      this.manualForm.excerpt = '';
      this.showManualForm = false;
      this.snack.open('Manual story published.', 'OK', { duration: 3000 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Manual publish failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  openUrl(url: string): void {
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  }

  formatLocalities(ids: string[] | undefined): string {
    if (!ids || ids.length === 0) return 'Goa';
    return ids.map((id) => formatLocalityLabel(id)).join(', ');
  }

  formatTime(ts: number | null | undefined): string {
    return formatTimestampSafe(ts);
  }
}
