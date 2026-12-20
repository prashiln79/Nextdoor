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
import { RouterLink } from '@angular/router';
import type {
  NewsCategory,
  Publisher,
  PublisherSource,
  PublisherSourceAdapterConfig,
  PublisherSourceType,
} from '../../shared';
import { AdminNewsService, type SourceTestResponse } from './admin-news.service';
import {
  GOA_ASSIGNABLE_LOCALITIES,
  NEWS_CATEGORY_OPTIONS,
  formatTimestampSafe,
} from './news-ui-helpers';

@Component({
  selector: 'app-news-sources-page',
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
    RouterLink,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Publisher Source Integrations</h1>
        <p class="muted">
          Manage RSS, Atom, Sitemap, JSON API adapters, and manual article URL imports. Podcast
          audio sources are automatically classified and isolated from written news feeds.
        </p>
      </div>
      <div class="btn-row">
        <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading">
          <mat-icon>refresh</mat-icon>
          Refresh
        </button>
        <button mat-flat-button color="primary" type="button" (click)="syncDueNow()" [disabled]="syncingAll">
          <mat-icon>sync</mat-icon>
          {{ syncingAll ? 'Syncing due sources...' : 'Run Scheduled Sync Now' }}
        </button>
      </div>
    </div>

    <!-- Connect Additional Feed / JSON API Source -->
    <div class="two-col">
      <mat-card class="panel">
        <h2>Connect Feed / API / Sitemap Source</h2>
        @if (!loading && publishers.length === 0) {
          <div class="warn-banner">
            <div>
              <strong>No publishers created yet.</strong> Add a publisher first (or onboard one
              using the 5-step wizard), then attach feeds to it.
            </div>
            <a mat-stroked-button color="primary" routerLink="/dashboard/news/publishers">
              Go to Publishers
            </a>
          </div>
        }
        <div class="form-grid">
          <mat-form-field appearance="outline">
            <mat-label>Publisher</mat-label>
            <mat-select [(ngModel)]="newPublisherId" [disabled]="publishers.length === 0">
              @for (p of publishers; track p.id) {
                <mat-option [value]="p.id">{{ p.name }}</mat-option>
              }
            </mat-select>
            @if (publishers.length === 0) {
              <mat-hint>Create a publisher in Publishers first</mat-hint>
            } @else if (!newPublisherId) {
              <mat-hint>Select a publisher to enable saving</mat-hint>
            }
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Source Type</mat-label>
            <mat-select [(ngModel)]="newSourceType" (ngModelChange)="onSourceTypeChange($event)">
              <mat-option value="rss">RSS 2.0</mat-option>
              <mat-option value="atom">Atom 1.0</mat-option>
              <mat-option value="sitemap">XML Sitemap / News Sitemap</mat-option>
              <mat-option value="api">JSON API Adapter</mat-option>
              <mat-option value="podcast_rss">Podcast RSS (Isolated Audio)</mat-option>
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Primary Content Type</mat-label>
            <mat-select [(ngModel)]="newContentType">
              @for (type of contentTypes; track type.id) {
                <mat-option [value]="type.id">{{ type.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Feed / Sitemap / API Endpoint URL</mat-label>
            <input
              matInput
              [(ngModel)]="newFeedUrl"
              (ngModelChange)="newTestPreview = null"
              placeholder="https://publisher.example/feed"
            />
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Sync Frequency (minutes)</mat-label>
            <input matInput type="number" min="5" max="1440" [(ngModel)]="newSyncMinutes" />
          </mat-form-field>

          @if (newSourceType === 'api') {
            <mat-form-field appearance="outline">
              <mat-label>JSON Items Array Path (e.g. data.articles)</mat-label>
              <input matInput [(ngModel)]="apiItemsPath" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Title Field</mat-label>
              <input matInput [(ngModel)]="apiTitleField" placeholder="title" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>URL Field</mat-label>
              <input matInput [(ngModel)]="apiUrlField" placeholder="url" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Published Date Field</mat-label>
              <input matInput [(ngModel)]="apiPubDateField" placeholder="publishedAt" />
            </mat-form-field>
          }
        </div>

        <div class="btn-row">
          <button mat-stroked-button type="button" (click)="testNewSource()" [disabled]="!newFeedUrl.trim()">
            Test Connection
          </button>
          <button
            mat-flat-button
            color="primary"
            type="button"
            (click)="saveNewSource()"
            [disabled]="!newPublisherId || !newFeedUrl.trim()"
          >
            Confirm & Save Source
          </button>
        </div>
        @if (!newPublisherId && newFeedUrl.trim()) {
          <div class="warn-text" style="margin-top: 8px;">
            {{
              publishers.length === 0
                ? 'Cannot save source yet: create a Publisher first under News Management -> Publishers.'
                : 'Select a Publisher above to enable Confirm & Save Source.'
            }}
          </div>
        }

        @if (newTestPreview; as tr) {
          <div class="preview-box">
            <span class="pill">{{ tr.sourceType }}</span>
            <span class="pill" [class.warn]="tr.contentClassification === 'podcast_audio'" [class.ok]="tr.validStructure">
              {{ tr.contentClassification }}
            </span>
            <strong>{{ tr.feedTitle }}</strong> ({{ tr.samples.length }} items extracted)
            @for (w of tr.warnings; track w) {
              <div class="warn-text">{{ w }}</div>
            }
            @for (e of tr.errors; track e) {
              <div class="err-text">{{ e }}</div>
            }
            @if (tr.samples.length > 0) {
              <div style="margin-top: 8px; display: flex; flex-direction: column; gap: 4px;">
                @for (sample of tr.samples.slice(0, 3); track sample.canonicalUrl || sample.title) {
                  <div class="muted" style="font-size: 12px;">
                    <strong>{{ sample.title }}</strong>
                    @if (sample.suggestedCategoryLabel || sample.suggestedLocalityNames?.length) {
                      — Detected:
                      @if (sample.suggestedCategoryLabel) {
                        [{{ sample.suggestedCategoryLabel }}]
                      }
                      @if (sample.suggestedLocalityNames?.length) {
                        {{ sample.suggestedLocalityNames?.join(', ') }}
                      }
                    }
                  </div>
                }
              </div>
            }
          </div>
        }
      </mat-card>

      <!-- Submit Manual Article URL -->
      <mat-card class="panel">
        <h2>Submit Manual Article URL</h2>
        <p class="muted">
          Inspects OpenGraph/canonical article metadata cleanly (without copying copyrighted body text)
          and sends it through validation & duplicate detection.
        </p>
        <div class="form-grid">
          <mat-form-field appearance="outline">
            <mat-label>Publisher</mat-label>
            <mat-select [(ngModel)]="manualPubId">
              @for (p of publishers; track p.id) {
                <mat-option [value]="p.id">{{ p.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Category Override (optional)</mat-label>
            <mat-select [(ngModel)]="manualCatOverride">
              <mat-option [value]="''">Auto-detect</mat-option>
              @for (c of categories; track c.value) {
                <mat-option [value]="c.value">{{ c.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Article URL (https://)</mat-label>
            <input matInput [(ngModel)]="manualArticleUrl" placeholder="https://..." />
          </mat-form-field>
          <mat-form-field appearance="outline" class="span-2">
            <mat-label>Locality Override (optional)</mat-label>
            <mat-select [(ngModel)]="manualLocalityId">
              <mat-option [value]="''">Auto-detect from news keywords (default Goa)</mat-option>
              @for (loc of localityOptions; track loc.id) {
                <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>

        <button
          mat-flat-button
          color="primary"
          type="button"
          (click)="submitManualArticle()"
          [disabled]="submittingManual || !manualPubId || !manualArticleUrl.trim()"
        >
          {{ submittingManual ? 'Importing URL...' : 'Import Article URL' }}
        </button>
      </mat-card>
    </div>

    @if (loading) {
      <div class="center-pad"><mat-spinner diameter="32"></mat-spinner></div>
    } @else {
      <div class="stack" style="margin-top: 16px;">
        @for (src of sources; track src.id) {
          <mat-card class="panel">
            <div class="row-between">
              <div class="flex-1">
                <span class="pill">{{ src.sourceType }}</span>
                <span class="pill">{{ (src.contentTypes ?? ['news']).join(', ') }}</span>
                <span class="pill">Verification: {{ src.verificationStatus ?? 'pending' }}</span>
                <span
                  class="pill"
                  [class.warn]="src.contentClassification === 'podcast_audio'"
                  [class.ok]="src.contentClassification === 'news_article'"
                >
                  {{ src.contentClassification }}
                </span>
                <span class="pill" [class.ok]="src.isActive" [class.warn]="!src.isActive">
                  {{ src.isActive ? 'active' : 'paused' }}
                </span>
                <span class="pill">Every {{ src.syncFrequencyMinutes }}m</span>
                <strong>{{ src.publisherName || src.publisherId }} — {{ src.title }}</strong>
                <div class="muted">
                  Feed URL: <code>{{ src.feedUrl }}</code> · Discovery: {{ src.discoveryStatus }} ·
                  Last OK Sync: {{ formatTime(src.lastSuccessfulSyncAt) }} · Failures:
                  {{ src.consecutiveFailures }}
                </div>
                @if (src.lastError) {
                  <div class="err-text">Last error: {{ src.lastError }}</div>
                }
              </div>

              <div class="btn-row">
                <button mat-stroked-button type="button" (click)="syncOne(src)">
                  Sync Now
                </button>
                <button mat-stroked-button type="button" (click)="toggleSourceActive(src)">
                  {{ src.isActive ? 'Pause Source' : 'Resume Source' }}
                </button>
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="!isNewsOnlySource(src)"
                  (click)="toggleAutoSync(src)"
                >
                  {{ src.autoSyncEnabled ? 'Disable Cron' : 'Enable Cron' }}
                </button>
              </div>
            </div>
          </mat-card>
        } @empty {
          <mat-card class="panel muted">
            No news sources connected yet. Use the Add Publisher Wizard or the Connect Source form above.
          </mat-card>
        }
      </div>
    }
  `,
  styles: [
    `
      .page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
      h1 { margin: 0; font-size: 22px; }
      h2 { margin: 0 0 10px; font-size: 17px; }
      .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(360px, 1fr)); gap: 14px; }
      .panel { padding: 18px; border-radius: 12px; border: 1px solid var(--gc-border); }
      .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-top: 8px; }
      .span-2 { grid-column: span 2; }
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .row-between { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .flex-1 { flex: 1; min-width: 260px; }
      .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #eef2ee; margin-right: 6px; }
      .pill.ok { background: var(--gc-primary-light); color: var(--gc-primary-dark); }
      .pill.warn { background: #fff3e0; color: #a15500; }
      .muted { font-size: 12px; color: var(--gc-text-secondary); margin-top: 4px; }
      .preview-box { margin-top: 12px; padding: 10px; border-radius: 8px; background: var(--gc-bg); border: 1px solid var(--gc-border); font-size: 13px; }
      .warn-text { color: #a15500; font-size: 12px; margin-top: 4px; }
      .warn-banner {
        display: flex; justify-content: space-between; align-items: center; gap: 12px;
        flex-wrap: wrap; padding: 10px 12px; margin-bottom: 12px; border-radius: 8px;
        background: #fff3e0; border: 1px solid #f59e0b; color: #7c2d12; font-size: 13px;
      }
      .err-text { color: #b71c1c; font-size: 12px; margin-top: 4px; }
      .center-pad { padding: 32px; display: flex; justify-content: center; }
    `,
  ],
})
export class NewsSourcesPageComponent implements OnInit {
  private readonly newsService = inject(AdminNewsService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly categories = NEWS_CATEGORY_OPTIONS;
  readonly localityOptions = GOA_ASSIGNABLE_LOCALITIES;
  contentTypes: { id: string; label: string; isActive: boolean; isSystem: boolean }[] = [];

  loading = false;
  syncingAll = false;
  submittingManual = false;
  publishers: Publisher[] = [];
  sources: PublisherSource[] = [];

  newPublisherId = '';
  newSourceType: PublisherSourceType = 'rss';
  newContentType = 'news';
  newFeedUrl = '';
  newSyncMinutes = 30;
  apiItemsPath = '';
  apiTitleField = 'title';
  apiUrlField = 'url';
  apiPubDateField = 'publishedAt';
  newTestPreview: SourceTestResponse | null = null;

  manualPubId = '';
  manualArticleUrl = '';
  manualCatOverride: NewsCategory | '' = '';
  manualLocalityId = '';

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const [pubs, srcs, contentTypes] = await Promise.all([
        this.newsService.fetchPublishers(),
        this.newsService.fetchSources(),
        this.newsService.fetchContentTypes(),
      ]);
      this.publishers = pubs;
      this.sources = srcs;
      this.contentTypes = contentTypes;
      if (!this.newPublisherId && pubs[0]) this.newPublisherId = pubs[0].id;
      if (!this.manualPubId && pubs[0]) this.manualPubId = pubs[0].id;
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed loading sources', 'Close', {
        duration: 4000,
      });
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  onSourceTypeChange(sourceType: PublisherSourceType): void {
    this.newTestPreview = null;
    if (sourceType === 'podcast_rss') this.newContentType = 'podcast';
    else if (this.newContentType === 'podcast') this.newContentType = 'news';
  }

  isNewsOnlySource(source: PublisherSource): boolean {
    return (
      source.contentClassification === 'news_article' &&
      (!source.contentTypes ||
        source.contentTypes.every(
          (t) => t === 'news' || t === 'public_alert' || t === 'government_notice'
        ))
    );
  }

  private buildAdapterConfig(): PublisherSourceAdapterConfig | undefined {
    if (this.newSourceType !== 'api') return undefined;
    return {
      kind: 'json_api',
      ...(this.apiItemsPath.trim() ? { itemsPath: this.apiItemsPath.trim() } : {}),
      titleField: this.apiTitleField.trim() || 'title',
      urlField: this.apiUrlField.trim() || 'url',
      publishedAtField: this.apiPubDateField.trim() || 'publishedAt',
    };
  }

  async testNewSource(): Promise<void> {
    this.newTestPreview = null;
    try {
      this.newTestPreview = await this.newsService.testSourceConnection({
        feedUrl: this.newFeedUrl.trim(),
        sourceType: this.newSourceType,
        adapterConfig: this.buildAdapterConfig(),
      });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Test failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  async saveNewSource(): Promise<void> {
    try {
      const tested =
        this.newTestPreview ??
        (await this.newsService.testSourceConnection({
          feedUrl: this.newFeedUrl.trim(),
          sourceType: this.newSourceType,
          adapterConfig: this.buildAdapterConfig(),
        }));
      await this.newsService.registerSource({
        publisherId: this.newPublisherId,
        sourceUrl: this.newFeedUrl.trim(),
        feedUrl: tested.feedUrl || this.newFeedUrl.trim(),
        sourceType: tested.sourceType,
        contentClassification: tested.contentClassification,
        contentTypes: [this.newContentType],
        title: tested.feedTitle || this.newFeedUrl.trim(),
        description: tested.feedDescription,
        syncFrequencyMinutes: this.newSyncMinutes,
        autoSyncEnabled:
          ['news', 'government_notice', 'public_alert'].includes(this.newContentType) &&
          tested.contentClassification === 'news_article',
        isActive: true,
        discoveryStatus: 'confirmed',
        adapterConfig: this.buildAdapterConfig(),
      });
      this.newFeedUrl = '';
      this.newContentType = 'news';
      this.newTestPreview = null;
      this.snack.open('News source connected!', 'OK', { duration: 2500 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed saving source', 'Close', {
        duration: 4500,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  async submitManualArticle(): Promise<void> {
    this.submittingManual = true;
    this.cdr.detectChanges();
    try {
      const art = await this.newsService.submitManualArticleUrl({
        publisherId: this.manualPubId,
        articleUrl: this.manualArticleUrl.trim(),
        ...(this.manualCatOverride ? { categoryOverride: this.manualCatOverride } : {}),
        ...(this.manualLocalityId ? { localityIds: [this.manualLocalityId] } : {}),
      });
      this.manualArticleUrl = '';
      this.snack.open(`Imported "${art.title}" -> status: ${art.publishingStatus}`, 'OK', {
        duration: 3500,
      });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Manual URL import failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.submittingManual = false;
      this.cdr.detectChanges();
    }
  }

  async syncOne(src: PublisherSource): Promise<void> {
    try {
      const res = await this.newsService.syncSourceNow(src.id);
      this.snack.open(
        `Sync complete: ${res.published} published, ${res.queued} queued, ${res.duplicates} dupes skipped.`,
        'OK',
        { duration: 4000 }
      );
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Sync failed', 'Close', {
        duration: 4000,
      });
    }
  }

  async syncDueNow(): Promise<void> {
    this.syncingAll = true;
    this.cdr.detectChanges();
    try {
      const res = await this.newsService.syncAllDueSources();
      this.snack.open(
        `Synced ${res.sourcesSynced}/${res.sourcesChecked} source(s): ${res.totalPublished} published, ${res.totalQueued} queued.`,
        'OK',
        { duration: 4000 }
      );
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Bulk sync failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.syncingAll = false;
      this.cdr.detectChanges();
    }
  }

  async toggleSourceActive(src: PublisherSource): Promise<void> {
    try {
      await this.newsService.updateSource(src.id, { isActive: !src.isActive });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', {
        duration: 4000,
      });
    }
  }

  async toggleAutoSync(src: PublisherSource): Promise<void> {
    try {
      await this.newsService.updateSource(src.id, { autoSyncEnabled: !src.autoSyncEnabled });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', {
        duration: 4000,
      });
    }
  }

  formatTime(ts: number | null | undefined): string {
    return formatTimestampSafe(ts);
  }
}
