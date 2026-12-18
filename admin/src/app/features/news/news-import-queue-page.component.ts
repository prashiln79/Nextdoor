import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import type {
  NewsArticle,
  NewsCategory,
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
  selector: 'app-news-import-queue-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatCheckboxModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatIconModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>News Import Queue</h1>
        <p class="muted">
          Review imported articles requiring approval, failed validations, and flagged items before
          publishing to Goa Connect feeds. Only short attribution-safe excerpts are stored.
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
        <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading || backfillingLocalities">
          <mat-icon>refresh</mat-icon>
          Refresh
        </button>
      </div>
    </div>

    <!-- Filters & Bulk Selection Bar -->
    <mat-card class="filters-card">
      <div class="filters-row">
        <mat-form-field appearance="outline" class="search-field">
          <mat-label>Search headline, URL, or publisher</mat-label>
          <input matInput [(ngModel)]="searchText" (ngModelChange)="applyFilter()" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Queue Status</mat-label>
          <mat-select [(ngModel)]="statusFilter" (ngModelChange)="applyFilter()">
            <mat-option value="queued">Awaiting Review (queued)</mat-option>
            <mat-option value="imported_draft">Import Only (imported_draft)</mat-option>
            <mat-option value="rejected">Rejected / Failed Validation</mat-option>
            <mat-option value="duplicate">Duplicates</mat-option>
            <mat-option value="archived">Archived / Ignored</mat-option>
            <mat-option value="all_reviewable">All Non-Published</mat-option>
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

      <div class="bulk-bar">
        <div class="bulk-left">
          <mat-checkbox
            [checked]="allVisibleSelected()"
            [indeterminate]="someVisibleSelected() && !allVisibleSelected()"
            (change)="toggleSelectAllVisible($event.checked)"
          >
            Select all visible ({{ filtered.length }})
          </mat-checkbox>
          @if (selectedCount() > 0) {
            <span class="selected-pill">{{ selectedCount() }} selected</span>
          }
        </div>

        <div class="btn-row">
          <button
            mat-flat-button
            color="primary"
            type="button"
            [disabled]="selectedCount() === 0 || busy"
            (click)="requestBulkAction('approve_publish')"
          >
            Bulk Approve & Publish ({{ selectedCount() }})
          </button>
          <button
            mat-stroked-button
            color="warn"
            type="button"
            [disabled]="selectedCount() === 0 || busy"
            (click)="requestBulkAction('reject')"
          >
            Bulk Reject ({{ selectedCount() }})
          </button>
        </div>
      </div>

      @if (pendingBulkAction) {
        <div class="confirm-banner">
          <div>
            <strong>
              Confirm {{ pendingBulkAction === 'approve_publish' ? 'Bulk Approve & Publish' : 'Bulk Reject' }}
            </strong>
            for {{ selectedCount() }} selected article(s)?
            <mat-form-field appearance="outline" class="inline-note">
              <mat-label>Review note (optional)</mat-label>
              <input matInput [(ngModel)]="bulkNote" placeholder="Reason or editorial note" />
            </mat-form-field>
          </div>
          <div class="btn-row">
            <button mat-button type="button" (click)="pendingBulkAction = null">Cancel</button>
            <button
              mat-flat-button
              [color]="pendingBulkAction === 'approve_publish' ? 'primary' : 'warn'"
              type="button"
              [disabled]="busy"
              (click)="executeBulkAction()"
            >
              Confirm Execute
            </button>
          </div>
        </div>
      }
    </mat-card>

    @if (loading) {
      <div class="center-loader"><mat-spinner diameter="36" /></div>
    } @else if (filtered.length === 0) {
      <mat-card class="empty-card">
        No articles match this queue filter.
      </mat-card>
    } @else {
      <div class="queue-list">
        @for (art of filtered; track art.id) {
          <mat-card class="article-card">
            <div class="article-head">
              <div class="head-left">
                <mat-checkbox
                  [checked]="isSelected(art.id)"
                  (change)="toggleOne(art.id, $event.checked)"
                />
                <div class="pub-meta">
                  <div class="pub-title-row">
                    @if (art.publisherLogoUrl) {
                      <img [src]="art.publisherLogoUrl" alt="Logo" class="pub-logo" />
                    }
                    <strong>{{ art.publisherName }}</strong>
                    @if (art.publisherVerified) {
                      <span class="badge verified">Verified Publisher</span>
                    }
                    <span class="badge neutral">{{ art.sourceType }}</span>
                    <span class="badge" [class]="'status-' + art.publishingStatus">
                      {{ art.publishingStatus }}
                    </span>
                    <span class="badge" [class]="'val-' + art.validationStatus">
                      validation: {{ art.validationStatus }}
                    </span>
                  </div>
                  <div class="muted small-meta">
                    Published at source: {{ formatTime(art.originalPublishedAt) }} ·
                    Imported: {{ formatTime(art.importedAt) }} ·
                    Category: {{ art.categoryLabel }} ·
                    Localities: {{ formatLocalities(art.localityIds) }}
                  </div>
                </div>
              </div>

              <div class="btn-row">
                <button mat-stroked-button type="button" (click)="openOriginal(art.originalUrl)">
                  <mat-icon>open_in_new</mat-icon>
                  Open Original
                </button>
                <button mat-stroked-button type="button" (click)="toggleEdit(art)">
                  {{ editingId === art.id ? 'Close Editor' : 'Edit Metadata' }}
                </button>
              </div>
            </div>

            <div class="article-body">
              @if (art.thumbnailUrl) {
                <img [src]="art.thumbnailUrl" alt="Thumbnail" class="thumb-img" />
              } @else {
                <div class="thumb-placeholder">No Image</div>
              }
              <div class="content-col">
                <h3>{{ art.title }}</h3>
                <p class="excerpt">{{ art.description || '(No description excerpt provided by feed)' }}</p>
                <div class="url-line muted">{{ art.canonicalUrl }}</div>

                @if (art.validationErrors && art.validationErrors.length > 0) {
                  <div class="validation-box">
                    <strong>Validation Issues:</strong>
                    @for (err of art.validationErrors; track err) {
                      <span class="err-chip">{{ err }}</span>
                    }
                  </div>
                }

                @if (art.rejectionReason) {
                  <div class="muted small-meta">Note / Reason: {{ art.rejectionReason }}</div>
                }
              </div>
            </div>

            <!-- Inline Metadata Editor -->
            @if (editingId === art.id) {
              <div class="editor-box">
                <div class="editor-grid">
                  <mat-form-field appearance="outline" class="span-2">
                    <mat-label>Headline Title</mat-label>
                    <input matInput [(ngModel)]="editDraft.title" />
                  </mat-form-field>

                  <mat-form-field appearance="outline" class="span-2">
                    <mat-label>Short Excerpt / Summary (max 420 chars recommended)</mat-label>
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
                    <mat-label>Goa Localities</mat-label>
                    <mat-select multiple [(ngModel)]="editDraft.localityIds">
                      @for (loc of goaLocalities; track loc.id) {
                        <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>

                  <mat-form-field appearance="outline" class="span-2">
                    <mat-label>Editorial / Moderation Note</mat-label>
                    <input matInput [(ngModel)]="editDraft.note" />
                  </mat-form-field>
                </div>

                <div class="btn-row">
                  <button
                    mat-stroked-button
                    color="primary"
                    type="button"
                    [disabled]="busy"
                    (click)="saveMetadata(art)"
                  >
                    Save Metadata Only
                  </button>
                  <button
                    mat-flat-button
                    color="primary"
                    type="button"
                    [disabled]="busy"
                    (click)="decide(art, 'approve_publish', true)"
                  >
                    Save & Approve Publish
                  </button>
                </div>
              </div>
            }

            <!-- Quick Row Actions -->
            <div class="card-actions">
              <button
                mat-flat-button
                color="primary"
                type="button"
                [disabled]="busy"
                (click)="decide(art, 'approve_publish', editingId === art.id)"
              >
                Approve & Publish
              </button>
              <button
                mat-stroked-button
                color="warn"
                type="button"
                [disabled]="busy"
                (click)="decide(art, 'reject', editingId === art.id)"
              >
                Reject
              </button>
              <button mat-button type="button" [disabled]="busy" (click)="decide(art, 'ignore', false)">
                Ignore
              </button>
              <button
                mat-button
                type="button"
                [disabled]="busy"
                (click)="decide(art, 'mark_duplicate', false)"
              >
                Mark Duplicate
              </button>
              <button
                mat-button
                color="warn"
                type="button"
                [disabled]="busy"
                (click)="decide(art, 'flag_source', false)"
              >
                Flag Source
              </button>
            </div>
          </mat-card>
        }
      </div>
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
      .filters-card { padding: 14px; margin-bottom: 16px; }
      .filters-row { display: flex; gap: 12px; flex-wrap: wrap; }
      .search-field { flex: 1; min-width: 240px; }
      .bulk-bar {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        padding-top: 8px;
        border-top: 1px solid #e2e8f0;
      }
      .bulk-left { display: flex; align-items: center; gap: 12px; }
      .selected-pill {
        background: #dcfce7;
        color: #166534;
        padding: 3px 10px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
      }
      .confirm-banner {
        margin-top: 12px;
        padding: 12px;
        border-radius: 10px;
        background: #fef3c7;
        border: 1px solid #f59e0b;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }
      .inline-note { margin-left: 12px; min-width: 240px; }
      .center-loader { display: flex; justify-content: center; padding: 48px; }
      .empty-card { padding: 28px; text-align: center; color: #64748b; }
      .queue-list { display: flex; flex-direction: column; gap: 12px; }
      .article-card { padding: 16px; }
      .article-head {
        display: flex;
        justify-content: space-between;
        gap: 12px;
        align-items: flex-start;
        flex-wrap: wrap;
      }
      .head-left { display: flex; align-items: flex-start; gap: 8px; flex: 1; }
      .pub-title-row { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .pub-logo { width: 22px; height: 22px; border-radius: 6px; object-fit: cover; }
      .small-meta { font-size: 12px; margin-top: 4px; }
      .article-body { display: flex; gap: 14px; margin-top: 12px; flex-wrap: wrap; }
      .thumb-img { width: 136px; height: 88px; border-radius: 8px; object-fit: cover; border: 1px solid #e2e8f0; }
      .thumb-placeholder {
        width: 136px; height: 88px; border-radius: 8px; background: #f1f5f9;
        color: #64748b; display: flex; align-items: center; justify-content: center; font-size: 12px;
      }
      .content-col { flex: 1; min-width: 260px; }
      .content-col h3 { margin: 0 0 6px; font-size: 16px; font-weight: 600; }
      .excerpt { margin: 0 0 6px; font-size: 13px; color: #334155; }
      .url-line { font-size: 12px; word-break: break-all; }
      .validation-box {
        margin-top: 8px; padding: 8px 10px; border-radius: 8px; background: #fee2e2;
        color: #991b1b; font-size: 12px; display: flex; gap: 6px; flex-wrap: wrap; align-items: center;
      }
      .err-chip { background: #fff; padding: 2px 8px; border-radius: 999px; font-weight: 600; }
      .editor-box {
        margin-top: 12px; padding: 14px; border-radius: 10px;
        background: #f8fafc; border: 1px solid #e2e8f0;
      }
      .editor-grid { display: grid; grid-template-columns: repeat(2, minmax(220px, 1fr)); gap: 10px; }
      .span-2 { grid-column: span 2; }
      .card-actions {
        margin-top: 12px; padding-top: 10px; border-top: 1px solid #e2e8f0;
        display: flex; gap: 8px; flex-wrap: wrap;
      }
      .badge {
        display: inline-block; padding: 2px 8px; border-radius: 999px;
        font-size: 11px; font-weight: 600;
      }
      .badge.verified { background: #dcfce7; color: #166534; }
      .badge.neutral { background: #f1f5f9; color: #334155; }
      .status-queued { background: #fef3c7; color: #92400e; }
      .status-draft { background: #e0f2fe; color: #075985; }
      .status-rejected { background: #fee2e2; color: #991b1b; }
      .status-duplicate { background: #f3e8ff; color: #6b21a8; }
      .status-ignored { background: #f1f5f9; color: #475569; }
      .val-valid { background: #dcfce7; color: #166534; }
      .val-failed, .val-suspicious { background: #fee2e2; color: #991b1b; }
      @media (max-width: 720px) {
        .editor-grid { grid-template-columns: 1fr; }
        .span-2 { grid-column: span 1; }
      }
    `,
  ],
})
export class NewsImportQueuePageComponent implements OnInit {
  private readonly newsService = inject(AdminNewsService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly categoryOptions = NEWS_CATEGORY_OPTIONS;
  readonly goaLocalities = GOA_ASSIGNABLE_LOCALITIES;

  loading = true;
  busy = false;
  backfillingLocalities = false;
  articles: NewsArticle[] = [];
  filtered: NewsArticle[] = [];
  publishers: Publisher[] = [];

  searchText = '';
  statusFilter = 'queued';
  publisherFilter = 'ALL';

  selectedMap: Record<string, boolean> = {};
  pendingBulkAction: 'approve_publish' | 'reject' | null = null;
  bulkNote = '';

  editingId: string | null = null;
  editDraft = {
    title: '',
    description: '',
    categoryId: 'local_news' as NewsCategory,
    localityIds: ['loc_in_ga'] as string[],
    note: '',
  };

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const [articles, publishers] = await Promise.all([
        this.newsService.fetchArticles(),
        this.newsService.fetchPublishers(),
      ]);
      this.articles = articles;
      this.publishers = publishers;
      this.selectedMap = {};
      this.applyFilter();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to load queue', 'Close', {
        duration: 4000,
      });
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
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

  applyFilter(): void {
    const q = this.searchText.trim().toLowerCase();
    this.filtered = this.articles.filter((a) => {
      const isPublishedSide = a.publishingStatus === 'published';
      if (this.statusFilter === 'all_reviewable') {
        if (isPublishedSide) return false;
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
        a.originalUrl.toLowerCase().includes(q) ||
        a.description.toLowerCase().includes(q)
      );
    });
  }

  isSelected(id: string): boolean {
    return this.selectedMap[id] === true;
  }

  toggleOne(id: string, checked: boolean): void {
    this.selectedMap[id] = checked;
  }

  selectedIds(): string[] {
    return this.filtered.filter((a) => this.selectedMap[a.id] === true).map((a) => a.id);
  }

  selectedCount(): number {
    return this.selectedIds().length;
  }

  allVisibleSelected(): boolean {
    return this.filtered.length > 0 && this.filtered.every((a) => this.selectedMap[a.id] === true);
  }

  someVisibleSelected(): boolean {
    return this.filtered.some((a) => this.selectedMap[a.id] === true);
  }

  toggleSelectAllVisible(checked: boolean): void {
    for (const art of this.filtered) {
      this.selectedMap[art.id] = checked;
    }
  }

  requestBulkAction(action: 'approve_publish' | 'reject'): void {
    if (this.selectedCount() === 0) return;
    this.pendingBulkAction = action;
    this.bulkNote = '';
  }

  async executeBulkAction(): Promise<void> {
    const action = this.pendingBulkAction;
    const ids = this.selectedIds();
    if (!action || ids.length === 0) return;
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const res = await this.newsService.bulkDecideArticles(
        ids,
        action,
        this.bulkNote.trim() || undefined
      );
      const updatedById = new Map(res.articles.map((article) => [article.id, article]));
      this.articles = this.articles.map((article) => updatedById.get(article.id) ?? article);
      this.selectedMap = {};
      this.applyFilter();
      this.pendingBulkAction = null;
      this.bulkNote = '';
      this.snack.open(`Updated ${res.count} article(s).`, 'OK', { duration: 3500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Bulk action failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  toggleEdit(art: NewsArticle): void {
    if (this.editingId === art.id) {
      this.editingId = null;
      return;
    }
    this.editingId = art.id;
    this.editDraft = {
      title: art.title,
      description: art.description,
      categoryId: art.categoryId,
      localityIds: [...(art.localityIds?.length ? art.localityIds : ['loc_in_ga'])],
      note: art.rejectionReason ?? '',
    };
  }

  async saveMetadata(art: NewsArticle): Promise<void> {
    await this.decide(art, 'edit_metadata', true);
  }

  async decide(
    art: NewsArticle,
    action:
      | 'approve_publish'
      | 'reject'
      | 'ignore'
      | 'mark_duplicate'
      | 'flag_source'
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
      this.articles = this.articles.map((article) =>
        article.id === updated.id ? updated : article
      );
      this.selectedMap[updated.id] = false;
      this.applyFilter();
      this.editingId = null;
      this.snack.open(`Article action "${action}" applied.`, 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Action failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  openOriginal(url: string): void {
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
