import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';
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
import {
  YouTubeIconComponent,
  isYouTubeFeedUrl,
  isYouTubeSourceRecord,
  type NewsCategory,
  type Publisher,
  type PublisherSource,
  type PublisherSourceAdapterConfig,
  type PublisherSourceType,
  type PublisherVerificationStatus,
  type SourceContentClassification,
} from '../../shared';
import { AdminNewsService, type SourceTestResponse } from './admin-news.service';
import {
  GOA_ASSIGNABLE_LOCALITIES,
  NEWS_CATEGORY_OPTIONS,
  SYNC_FREQUENCY_OPTIONS,
  formatSyncFrequencyLabel,
  formatTimestampSafe,
  hasPresetSyncFrequency,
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
    YouTubeIconComponent,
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
        <button mat-stroked-button type="button" (click)="selectYouTubePreset()">
          <app-youtube-icon [size]="18" />
          Add YouTube Channel
        </button>
        <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading || refreshing">
          <span class="btn-inline">
            @if (refreshing && !syncingAll && !syncingSourceId) {
              <mat-spinner diameter="16"></mat-spinner>
              <span>Refreshing...</span>
            } @else {
              <mat-icon>refresh</mat-icon>
              <span>Refresh</span>
            }
          </span>
        </button>
        <button
          mat-flat-button
          color="primary"
          type="button"
          (click)="syncDueNow()"
          [disabled]="syncingAll || syncingSourceId !== null"
        >
          <span class="btn-inline">
            @if (syncingAll) {
              <mat-spinner diameter="16" class="btn-spinner-light"></mat-spinner>
              <span>Syncing due sources...</span>
            } @else {
              <mat-icon>sync</mat-icon>
              <span>Run Scheduled Sync Now</span>
            }
          </span>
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
            <mat-select [(ngModel)]="newSourcePreset" (ngModelChange)="onSourceTypeChange($event)">
              <mat-select-trigger>
                @if (newSourcePreset === 'youtube_channel') {
                  <span class="yt-inline"><app-youtube-icon [size]="15" /> YouTube Channel (RSS Videos)</span>
                } @else if (newSourcePreset === 'rss') {
                  RSS 2.0
                } @else if (newSourcePreset === 'atom') {
                  Atom 1.0
                } @else if (newSourcePreset === 'sitemap') {
                  XML Sitemap / News Sitemap
                } @else if (newSourcePreset === 'api') {
                  JSON API Adapter
                } @else if (newSourcePreset === 'podcast_rss') {
                  Podcast RSS (Isolated Audio)
                }
              </mat-select-trigger>
              <mat-option value="rss">RSS 2.0</mat-option>
              <mat-option value="atom">Atom 1.0</mat-option>
              <mat-option value="youtube_channel">
                <span class="yt-inline"><app-youtube-icon [size]="15" /> YouTube Channel (RSS Videos)</span>
              </mat-option>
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
            <mat-label>
              {{
                newSourcePreset === 'youtube_channel'
                  ? 'YouTube Channel URL, @handle, UC... ID, or YouTube RSS Feed URL'
                  : 'Feed / Sitemap / API Endpoint URL'
              }}
            </mat-label>
            <input
              matInput
              [(ngModel)]="newFeedUrl"
              (ngModelChange)="newTestPreview = null"
              [placeholder]="
                newSourcePreset === 'youtube_channel'
                  ? 'https://www.youtube.com/@HeraldGoa or UC... or https://www.youtube.com/feeds/videos.xml?channel_id=UC...'
                  : 'https://publisher.example/feed'
              "
            />
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Sync Frequency (Days)</mat-label>
            <mat-select [(ngModel)]="newSyncMinutes">
              @for (opt of syncFrequencyOptions; track opt.minutes) {
                <mat-option [value]="opt.minutes">{{ opt.label }}</mat-option>
              }
            </mat-select>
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

        <div class="check-row" style="margin-bottom: 10px;">
          <mat-checkbox [(ngModel)]="newOverrideRobotsTxt" (ngModelChange)="newTestPreview = null">
            Override disallowed robots.txt rule (admin authorized)
          </mat-checkbox>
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
            @if (isYouTubeSource(tr)) {
              <span class="pill yt-pill"><app-youtube-icon [size]="13" /> YouTube RSS</span>
            } @else {
              <span class="pill">{{ tr.sourceType }}</span>
            }
            <span class="pill" [class.warn]="tr.contentClassification === 'podcast_audio'" [class.ok]="tr.validStructure">
              {{ tr.contentClassification }}
            </span>
            @if (tr.httpStatus) {
              <span class="pill" [class.ok]="tr.httpStatus === 200" [class.warn]="tr.httpStatus !== 200">
                HTTP {{ tr.httpStatus }}
                @if (tr.responseTimeMs !== null && tr.responseTimeMs !== undefined) {
                  · {{ tr.responseTimeMs }}ms
                }
                @if (tr.retryAttempts) {
                  · {{ tr.retryAttempts }} retries
                }
              </span>
            }
            @if (tr.failureCategory === 'temporary') {
              <span class="pill warn">Temporary upstream failure</span>
            } @else if (tr.failureCategory === 'permanent') {
              <span class="pill">Permanent feed error</span>
            }
            <strong>{{ tr.feedTitle }}</strong> ({{ tr.samples.length }} items extracted)
            @for (w of tr.warnings; track w) {
              <div class="warn-text">{{ w }}</div>
            }
            @for (e of tr.errors; track e) {
              <div class="err-text">{{ e }}</div>
            }
            @if (!tr.validStructure || tr.errors.length > 0) {
              <div class="btn-row" style="margin-top: 8px;">
                <button mat-stroked-button color="primary" type="button" (click)="testNewSource()" [disabled]="!newFeedUrl.trim()">
                  <mat-icon>refresh</mat-icon>
                  Retry Validation
                </button>
                @if (!tr.robotsAllowed && !newOverrideRobotsTxt) {
                  <button mat-stroked-button color="warn" type="button" (click)="overrideAndRetestNewSource()" [disabled]="!newFeedUrl.trim()">
                    <mat-icon>gpp_maybe</mat-icon>
                    Override Disallowed Rule & Re-Test
                  </button>
                }
              </div>
            }
            @if (tr.samples.length > 0) {
              <div style="margin-top: 8px; display: flex; flex-direction: column; gap: 6px;">
                @for (sample of tr.samples.slice(0, 3); track sample.canonicalUrl || sample.title) {
                  <div class="muted" style="font-size: 12px; display: flex; align-items: center; gap: 8px;">
                    @if (sample.thumbnailUrl) {
                      <img [src]="sample.thumbnailUrl" alt="thumbnail" style="width: 56px; height: 34px; object-fit: cover; border-radius: 4px; flex-shrink: 0;" />
                    }
                    <div>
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

    <!-- Connected Sources Filter & List -->
    <mat-card class="panel" style="margin-top: 16px;">
      <div class="row-between">
        <div>
          <h2>Connected Sources ({{ filteredSources.length }} / {{ sources.length }})</h2>
          <p class="muted" style="margin: 0;">
            Click any source card or press Edit to inspect and update its feed URL, adapter fields,
            sync schedule, or verification details.
          </p>
        </div>
      </div>
      <div class="form-grid" style="margin-top: 10px;">
        <mat-form-field appearance="outline">
          <mat-label>Search Sources</mat-label>
          <input
            matInput
            [(ngModel)]="sourceSearch"
            placeholder="Title, feed URL, or publisher..."
          />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Filter by Publisher</mat-label>
          <mat-select [(ngModel)]="filterPublisherId">
            <mat-option [value]="'all'">All Publishers</mat-option>
            @for (p of publishers; track p.id) {
              <mat-option [value]="p.id">{{ p.name }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Filter by Status</mat-label>
          <mat-select [(ngModel)]="filterStatus">
            <mat-option [value]="'all'">All</mat-option>
            <mat-option [value]="'active'">Active</mat-option>
            <mat-option [value]="'paused'">Paused</mat-option>
          </mat-select>
        </mat-form-field>
      </div>
    </mat-card>

    @if (loading) {
      <div class="center-pad"><mat-spinner diameter="32"></mat-spinner></div>
    } @else {
      <div class="stack" style="margin-top: 14px;">
        @for (src of filteredSources; track src.id) {
          <mat-card
            class="panel source-card"
            [class.selected-card]="selectedSource?.id === src.id"
            (click)="selectSource(src)"
          >
            <div class="row-between">
              <div class="flex-1">
                @if (isYouTubeSource(src)) {
                  <span class="pill yt-pill"><app-youtube-icon [size]="13" /> YouTube RSS</span>
                } @else {
                  <span class="pill">{{ src.sourceType }}</span>
                }
                <span class="pill">{{ (src.contentTypes ?? ['news']).join(', ') }}</span>
                <span class="pill">Verification: {{ src.verificationStatus ?? 'pending' }}</span>
                <span
                  class="pill"
                  [class.warn]="src.contentClassification === 'podcast_audio'"
                  [class.ok]="src.contentClassification === 'news_article' || src.contentClassification === 'video'"
                >
                  {{ src.contentClassification }}
                </span>
                @if (src.overrideRobotsTxt) {
                  <span class="pill warn">robots.txt overridden</span>
                }
                <span class="pill" [class.ok]="src.isActive" [class.warn]="!src.isActive">
                  {{ src.isActive ? 'active' : 'paused' }}
                </span>
                <span class="pill">Every {{ formatSyncFrequency(src.syncFrequencyMinutes) }}</span>
                <strong class="yt-inline">
                  @if (isYouTubeSource(src)) {
                    <app-youtube-icon [size]="16" />
                  }
                  <span>{{ src.publisherName || src.publisherId }} — {{ src.title }}</span>
                </strong>
                <div class="muted">
                  Feed URL: <code>{{ src.feedUrl }}</code> · Discovery: {{ src.discoveryStatus }} ·
                  Last OK Sync: {{ formatTime(src.lastSuccessfulSyncAt) }} · Failures:
                  {{ src.consecutiveFailures }}
                </div>
                @if (src.description) {
                  <div class="muted">{{ src.description }}</div>
                }
                @if (src.lastError) {
                  <div class="err-text">Last error: {{ src.lastError }}</div>
                }
              </div>

              <div class="btn-row" (click)="$event.stopPropagation()">
                <button
                  mat-stroked-button
                  [color]="selectedSource?.id === src.id ? 'primary' : undefined"
                  type="button"
                  (click)="toggleSelectSource(src)"
                >
                  <mat-icon>{{ selectedSource?.id === src.id ? 'close' : 'edit' }}</mat-icon>
                  {{ selectedSource?.id === src.id ? 'Close' : 'Edit' }}
                </button>
                <button
                  mat-stroked-button
                  type="button"
                  (click)="syncOne(src)"
                  [disabled]="
                    !src.isActive ||
                    syncingAll ||
                    syncingSourceId === src.id ||
                    retryingSourceId === src.id ||
                    deletingSourceId === src.id
                  "
                >
                  <span class="btn-inline">
                    @if (syncingSourceId === src.id) {
                      <mat-spinner diameter="16"></mat-spinner>
                      <span>Syncing...</span>
                    } @else {
                      <mat-icon>sync</mat-icon>
                      <span>Sync Now</span>
                    }
                  </span>
                </button>
                @if (!src.isActive || src.discoveryStatus !== 'confirmed' || src.lastError) {
                  <button
                    mat-stroked-button
                    color="primary"
                    type="button"
                    (click)="retryValidateSource(src)"
                    [disabled]="retryingSourceId === src.id || syncingSourceId === src.id || syncingAll"
                  >
                    <span class="btn-inline">
                      @if (retryingSourceId === src.id) {
                        <mat-spinner diameter="16"></mat-spinner>
                        <span>Retrying...</span>
                      } @else {
                        <mat-icon>refresh</mat-icon>
                        <span>Retry Validation</span>
                      }
                    </span>
                  </button>
                }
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
                <button
                  mat-stroked-button
                  color="warn"
                  type="button"
                  (click)="deleteSelectedSource(src)"
                  [disabled]="deletingSourceId === src.id"
                >
                  <mat-icon>delete</mat-icon>
                  {{ deletingSourceId === src.id ? 'Deleting...' : 'Delete' }}
                </button>
              </div>
            </div>

            @if (selectedSource?.id === src.id) {
              <div class="edit-drawer" (click)="$event.stopPropagation()">
                <div class="row-between" style="margin-bottom: 10px;">
                  <h3 class="yt-inline" style="margin: 0; font-size: 15px;">
                    @if (isYouTubeSource(src)) {
                      <app-youtube-icon [size]="16" />
                    }
                    <span>Edit Source: {{ src.title }}</span>
                  </h3>
                  <button mat-button type="button" (click)="closeEditor()">Cancel</button>
                </div>

                <div class="form-grid">
                  <mat-form-field appearance="outline">
                    <mat-label>Source Title</mat-label>
                    <input matInput [(ngModel)]="editTitle" maxlength="160" />
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Publisher</mat-label>
                    <mat-select [(ngModel)]="editPublisherId">
                      @for (p of publishers; track p.id) {
                        <mat-option [value]="p.id">{{ p.name }}</mat-option>
                      }
                      @if (!hasPublisherOption(editPublisherId)) {
                        <mat-option [value]="editPublisherId">
                          {{ src.publisherName || editPublisherId }}
                        </mat-option>
                      }
                    </mat-select>
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Source Type</mat-label>
                    <mat-select
                      [(ngModel)]="editSourceType"
                      (ngModelChange)="onEditSourceTypeChange($event)"
                    >
                      <mat-option value="rss">RSS 2.0</mat-option>
                      <mat-option value="atom">Atom 1.0</mat-option>
                      <mat-option value="sitemap">XML Sitemap / News Sitemap</mat-option>
                      <mat-option value="api">JSON API Adapter</mat-option>
                      <mat-option value="podcast_rss">Podcast RSS (Isolated Audio)</mat-option>
                      <mat-option value="manual_url">Manual URL</mat-option>
                    </mat-select>
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Content Classification</mat-label>
                    <mat-select
                      [(ngModel)]="editContentClassification"
                      (ngModelChange)="onEditClassificationChange()"
                    >
                      <mat-option value="news_article">News Article</mat-option>
                      <mat-option value="podcast_audio">Podcast Audio (Isolated)</mat-option>
                      <mat-option value="video">Video</mat-option>
                      <mat-option value="unknown">Unknown</mat-option>
                    </mat-select>
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Content Types</mat-label>
                    <mat-select
                      multiple
                      [(ngModel)]="editContentTypes"
                      (ngModelChange)="onEditClassificationChange()"
                    >
                      @for (type of editContentTypeOptions; track type.id) {
                        <mat-option [value]="type.id">{{ type.label }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Sync Frequency (Days)</mat-label>
                    <mat-select [(ngModel)]="editSyncMinutes">
                      @if (!hasPresetFrequency(editSyncMinutes)) {
                        <mat-option [value]="editSyncMinutes">
                          Every {{ formatSyncFrequency(editSyncMinutes) }}
                        </mat-option>
                      }
                      @for (opt of syncFrequencyOptions; track opt.minutes) {
                        <mat-option [value]="opt.minutes">{{ opt.label }}</mat-option>
                      }
                    </mat-select>
                  </mat-form-field>

                  <mat-form-field appearance="outline" class="span-2">
                    <mat-label>Feed / Sitemap / API Endpoint URL</mat-label>
                    <input
                      matInput
                      [(ngModel)]="editFeedUrl"
                      (ngModelChange)="editTestPreview = null"
                      placeholder="https://publisher.example/feed"
                    />
                  </mat-form-field>

                  <mat-form-field appearance="outline" class="span-2">
                    <mat-label>Source Website URL (defaults to Feed URL)</mat-label>
                    <input matInput [(ngModel)]="editSourceUrl" placeholder="https://publisher.example" />
                  </mat-form-field>

                  <mat-form-field appearance="outline" class="span-2">
                    <mat-label>Description</mat-label>
                    <input matInput [(ngModel)]="editDescription" maxlength="500" />
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Verification Status</mat-label>
                    <mat-select [(ngModel)]="editVerificationStatus">
                      <mat-option value="unverified">unverified</mat-option>
                      <mat-option value="pending">pending</mat-option>
                      <mat-option value="in_progress">in progress</mat-option>
                      <mat-option value="verified">verified</mat-option>
                      <mat-option value="rejected">rejected</mat-option>
                      <mat-option value="suspended">suspended</mat-option>
                    </mat-select>
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Verification Evidence URL (optional)</mat-label>
                    <input matInput [(ngModel)]="editVerificationEvidenceUrl" placeholder="https://..." />
                  </mat-form-field>

                  @if (editSourceType === 'api') {
                    <mat-form-field appearance="outline">
                      <mat-label>JSON Items Array Path (e.g. data.articles)</mat-label>
                      <input matInput [(ngModel)]="editApiItemsPath" />
                    </mat-form-field>
                    <mat-form-field appearance="outline">
                      <mat-label>Title Field</mat-label>
                      <input matInput [(ngModel)]="editApiTitleField" placeholder="title" />
                    </mat-form-field>
                    <mat-form-field appearance="outline">
                      <mat-label>URL Field</mat-label>
                      <input matInput [(ngModel)]="editApiUrlField" placeholder="url" />
                    </mat-form-field>
                    <mat-form-field appearance="outline">
                      <mat-label>Published Date Field</mat-label>
                      <input matInput [(ngModel)]="editApiPubDateField" placeholder="publishedAt" />
                    </mat-form-field>
                    <mat-form-field appearance="outline">
                      <mat-label>Summary Field (optional)</mat-label>
                      <input matInput [(ngModel)]="editApiSummaryField" placeholder="summary" />
                    </mat-form-field>
                    <mat-form-field appearance="outline">
                      <mat-label>Thumbnail Field (optional)</mat-label>
                      <input matInput [(ngModel)]="editApiThumbnailField" placeholder="image" />
                    </mat-form-field>
                  }
                </div>

                <div class="check-row">
                  <mat-checkbox [(ngModel)]="editIsActive">Source Active</mat-checkbox>
                  <mat-checkbox
                    [(ngModel)]="editAutoSyncEnabled"
                    [disabled]="!isEditNewsOnlySource()"
                  >
                    Enable Automated Cron Sync
                  </mat-checkbox>
                  <mat-checkbox [(ngModel)]="editOverrideRobotsTxt">
                    Override disallowed robots.txt rule
                  </mat-checkbox>
                </div>

                @if (editTestPreview; as tr) {
                  <div class="preview-box">
                    <div class="row-between">
                      <div>
                        @if (isYouTubeSource(tr)) {
                          <span class="pill yt-pill"><app-youtube-icon [size]="13" /> YouTube RSS</span>
                        } @else {
                          <span class="pill">{{ tr.sourceType }}</span>
                        }
                        <span
                          class="pill"
                          [class.warn]="tr.contentClassification === 'podcast_audio'"
                          [class.ok]="tr.validStructure"
                        >
                          {{ tr.contentClassification }}
                        </span>
                        <strong>{{ tr.feedTitle }}</strong> ({{ tr.samples.length }} items extracted)
                      </div>
                      <button mat-stroked-button type="button" (click)="applyEditTestMetadata(tr)">
                        Apply Detected Info
                      </button>
                    </div>
                    @if (tr.httpStatus) {
                      <div class="muted">
                        HTTP {{ tr.httpStatus }} · {{ tr.failureCategory || 'none' }}
                        @if (tr.responseTimeMs !== null && tr.responseTimeMs !== undefined) {
                          · {{ tr.responseTimeMs }}ms
                        }
                        @if (tr.retryAttempts) {
                          · {{ tr.retryAttempts }} retries
                        }
                      </div>
                    }
                    @for (w of tr.warnings; track w) {
                      <div class="warn-text">{{ w }}</div>
                    }
                    @for (e of tr.errors; track e) {
                      <div class="err-text">{{ e }}</div>
                    }
                    @if (!tr.validStructure || tr.errors.length > 0) {
                      <div class="btn-row" style="margin-top: 8px;">
                        <button mat-stroked-button color="primary" type="button" (click)="testEditSource()" [disabled]="testingEdit || !editFeedUrl.trim()">
                          <mat-icon>refresh</mat-icon>
                          Retry Validation
                        </button>
                      </div>
                    }
                  </div>
                }

                <div class="row-between" style="margin-top: 12px;">
                  <div class="btn-row">
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="testEditSource()"
                      [disabled]="testingEdit || !editFeedUrl.trim()"
                    >
                      {{ testingEdit ? 'Testing...' : 'Test Connection' }}
                    </button>
                    <button
                      mat-flat-button
                      color="primary"
                      type="button"
                      (click)="saveEditSource()"
                      [disabled]="savingEdit || !editTitle.trim() || !editFeedUrl.trim()"
                    >
                      {{ savingEdit ? 'Saving...' : 'Save Changes' }}
                    </button>
                    <button mat-button type="button" (click)="closeEditor()">Cancel</button>
                  </div>
                  <button
                    mat-stroked-button
                    color="warn"
                    type="button"
                    (click)="deleteSelectedSource(src)"
                    [disabled]="deletingSourceId === src.id"
                  >
                    {{ deletingSourceId === src.id ? 'Deleting...' : 'Delete Source' }}
                  </button>
                </div>
              </div>
            }
          </mat-card>
        } @empty {
          <mat-card class="panel muted">
            {{
              sources.length === 0
                ? 'No news sources connected yet. Use the Add Publisher Wizard or the Connect Source form above.'
                : 'No sources match your current search/filter.'
            }}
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
      .source-card { cursor: pointer; transition: border-color 0.15s ease, box-shadow 0.15s ease; }
      .source-card:hover { border-color: var(--gc-primary); }
      .selected-card { border: 2px solid var(--gc-primary); box-shadow: 0 2px 10px rgba(22, 131, 74, 0.08); }
      .edit-drawer { margin-top: 14px; padding-top: 14px; border-top: 1px solid var(--gc-border); cursor: default; }
      .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-top: 8px; }
      .span-2 { grid-column: span 2; }
      @media (max-width: 600px) { .span-2 { grid-column: span 1; } }
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .row-between { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn-inline { display: inline-flex; align-items: center; gap: 6px; }
      .btn-spinner-light { --mdc-circular-progress-active-indicator-color: currentColor; }
      .check-row { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 6px; }
      .flex-1 { flex: 1; min-width: 260px; }
      .pill { display: inline-flex; align-items: center; gap: 5px; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #eef2ee; margin-right: 6px; vertical-align: middle; }
      .pill.ok { background: var(--gc-primary-light); color: var(--gc-primary-dark); }
      .pill.warn { background: #fff3e0; color: #a15500; }
      .pill.yt-pill { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
      .yt-inline { display: inline-flex; align-items: center; gap: 6px; vertical-align: middle; }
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
export class NewsSourcesPageComponent implements OnInit, OnDestroy {
  private readonly newsService = inject(AdminNewsService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);
  private sourcesChangedSub: Subscription | null = null;
  private loadInFlight: Promise<void> | null = null;

  readonly categories = NEWS_CATEGORY_OPTIONS;
  readonly localityOptions = GOA_ASSIGNABLE_LOCALITIES;
  readonly syncFrequencyOptions = SYNC_FREQUENCY_OPTIONS;
  contentTypes: { id: string; label: string; isActive: boolean; isSystem: boolean }[] = [];

  loading = false;
  refreshing = false;
  syncingAll = false;
  syncingSourceId: string | null = null;
  submittingManual = false;
  publishers: Publisher[] = [];
  sources: PublisherSource[] = [];

  // Source list filters
  sourceSearch = '';
  filterPublisherId = 'all';
  filterStatus: 'all' | 'active' | 'paused' = 'all';

  // New source form
  newPublisherId = '';
  newSourcePreset: PublisherSourceType | 'youtube_channel' = 'rss';
  newSourceType: PublisherSourceType = 'rss';
  newContentType = 'news';
  newFeedUrl = '';
  newSyncMinutes = 1440;
  newOverrideRobotsTxt = false;
  apiItemsPath = '';
  apiTitleField = 'title';
  apiUrlField = 'url';
  apiPubDateField = 'publishedAt';
  newTestPreview: SourceTestResponse | null = null;

  // Manual URL form
  manualPubId = '';
  manualArticleUrl = '';
  manualCatOverride: NewsCategory | '' = '';
  manualLocalityId = '';

  // Selected source editor state
  selectedSource: PublisherSource | null = null;
  savingEdit = false;
  testingEdit = false;
  deletingSourceId: string | null = null;
  editPublisherId = '';
  editTitle = '';
  editDescription = '';
  editSourceType: PublisherSourceType = 'rss';
  editContentClassification: SourceContentClassification = 'news_article';
  editContentTypes: string[] = ['news'];
  editFeedUrl = '';
  editSourceUrl = '';
  editSyncMinutes = 1440;
  editVerificationStatus: PublisherVerificationStatus = 'pending';
  editVerificationEvidenceUrl = '';
  editIsActive = true;
  editAutoSyncEnabled = false;
  editOverrideRobotsTxt = false;
  editApiItemsPath = '';
  editApiTitleField = 'title';
  editApiUrlField = 'url';
  editApiPubDateField = 'publishedAt';
  editApiSummaryField = '';
  editApiThumbnailField = '';
  editTestPreview: SourceTestResponse | null = null;

  get filteredSources(): PublisherSource[] {
    const q = this.sourceSearch.trim().toLowerCase();
    return this.sources.filter((src) => {
      if (this.filterPublisherId !== 'all' && src.publisherId !== this.filterPublisherId) {
        return false;
      }
      if (this.filterStatus === 'active' && !src.isActive) return false;
      if (this.filterStatus === 'paused' && src.isActive) return false;
      if (!q) return true;
      return (
        src.title.toLowerCase().includes(q) ||
        src.feedUrl.toLowerCase().includes(q) ||
        (src.publisherName ?? src.publisherId).toLowerCase().includes(q) ||
        src.sourceType.toLowerCase().includes(q)
      );
    });
  }

  get editContentTypeOptions(): { id: string; label: string }[] {
    const map = new Map(this.contentTypes.map((t) => [t.id, { id: t.id, label: t.label }]));
    for (const id of this.editContentTypes) {
      if (id && !map.has(id)) {
        map.set(id, { id, label: id });
      }
    }
    return Array.from(map.values());
  }

  hasPublisherOption(publisherId: string): boolean {
    return this.publishers.some((p) => p.id === publisherId);
  }

  async ngOnInit(): Promise<void> {
    this.sourcesChangedSub = this.newsService.sourcesChanged$.subscribe(() => {
      void this.loadAll({ silent: true });
    });
    await this.loadAll();
  }

  ngOnDestroy(): void {
    this.sourcesChangedSub?.unsubscribe();
  }

  async loadAll(options: { silent?: boolean } = {}): Promise<void> {
    if (this.loadInFlight) {
      return this.loadInFlight;
    }
    const showFullSpinner = !options.silent && this.sources.length === 0;
    if (showFullSpinner) {
      this.loading = true;
    } else {
      this.refreshing = true;
    }
    this.cdr.detectChanges();
    this.loadInFlight = (async () => {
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
        if (this.selectedSource) {
          const refreshed = srcs.find((s) => s.id === this.selectedSource?.id) ?? null;
          if (!refreshed) {
            this.selectedSource = null;
          } else {
            this.selectedSource = refreshed;
            this.editIsActive = Boolean(refreshed.isActive);
            this.editAutoSyncEnabled = Boolean(refreshed.autoSyncEnabled);
          }
        }
      } catch (err) {
        this.snack.open(err instanceof Error ? err.message : 'Failed loading sources', 'Close', {
          duration: 4000,
        });
      } finally {
        this.loading = false;
        this.refreshing = false;
        this.loadInFlight = null;
        this.cdr.detectChanges();
      }
    })();
    return this.loadInFlight;
  }

  selectSource(src: PublisherSource): void {
    if (this.selectedSource?.id === src.id) return;
    this.populateEditor(src);
  }

  toggleSelectSource(src: PublisherSource): void {
    if (this.selectedSource?.id === src.id) {
      this.closeEditor();
      return;
    }
    this.populateEditor(src);
  }

  closeEditor(): void {
    this.selectedSource = null;
    this.editTestPreview = null;
    this.cdr.detectChanges();
  }

  private populateEditor(src: PublisherSource): void {
    this.selectedSource = src;
    this.editPublisherId = src.publisherId;
    this.editTitle = src.title;
    this.editDescription = src.description ?? '';
    this.editSourceType = src.sourceType;
    this.editContentClassification = src.contentClassification;
    this.editContentTypes = [...(src.contentTypes?.length ? src.contentTypes : ['news'])];
    this.editFeedUrl = src.feedUrl;
    this.editSourceUrl = src.sourceUrl || src.feedUrl;
    this.editSyncMinutes = src.syncFrequencyMinutes ?? 30;
    this.editVerificationStatus = src.verificationStatus ?? 'pending';
    this.editVerificationEvidenceUrl = src.verificationEvidenceUrl ?? '';
    this.editIsActive = Boolean(src.isActive);
    this.editAutoSyncEnabled = Boolean(src.autoSyncEnabled);
    this.editOverrideRobotsTxt = Boolean(src.overrideRobotsTxt);
    this.editApiItemsPath = src.adapterConfig?.itemsPath ?? '';
    this.editApiTitleField = src.adapterConfig?.titleField ?? 'title';
    this.editApiUrlField = src.adapterConfig?.urlField ?? 'url';
    this.editApiPubDateField = src.adapterConfig?.publishedAtField ?? 'publishedAt';
    this.editApiSummaryField = src.adapterConfig?.summaryField ?? '';
    this.editApiThumbnailField = src.adapterConfig?.thumbnailField ?? '';
    this.editTestPreview = null;
    this.cdr.detectChanges();
  }

  selectYouTubePreset(): void {
    this.newSourcePreset = 'youtube_channel';
    this.onSourceTypeChange('youtube_channel');
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  }

  isYouTubeSource(src: { feedUrl?: string | null; sourceUrl?: string | null; contentClassification?: string | null }): boolean {
    return isYouTubeSourceRecord(src);
  }

  onSourceTypeChange(sourceType: PublisherSourceType | 'youtube_channel'): void {
    this.newTestPreview = null;
    this.newSourcePreset = sourceType;
    if (sourceType === 'youtube_channel') {
      this.newSourceType = 'atom';
      this.newContentType = 'video';
      return;
    }
    this.newSourceType = sourceType;
    if (sourceType === 'podcast_rss') this.newContentType = 'podcast';
    else if (this.newContentType === 'podcast' || this.newContentType === 'video') this.newContentType = 'news';
  }

  onEditSourceTypeChange(sourceType: PublisherSourceType): void {
    this.editTestPreview = null;
    if (sourceType === 'podcast_rss') {
      this.editContentClassification = 'podcast_audio';
      this.editContentTypes = ['podcast'];
      this.editAutoSyncEnabled = false;
    } else if (this.editContentClassification === 'podcast_audio') {
      this.editContentClassification = 'news_article';
      this.editContentTypes = ['news'];
    }
  }

  onEditClassificationChange(): void {
    if (!this.isEditNewsOnlySource()) {
      this.editAutoSyncEnabled = false;
    }
  }

  isNewsOnlySource(source: Pick<PublisherSource, 'contentClassification' | 'contentTypes'>): boolean {
    const syncableClass =
      source.contentClassification === 'news_article' ||
      source.contentClassification === 'video';
    return (
      syncableClass &&
      (!source.contentTypes ||
        source.contentTypes.length === 0 ||
        source.contentTypes.every(
          (t) =>
            t === 'news' ||
            t === 'video' ||
            t === 'public_alert' ||
            t === 'government_notice'
        ))
    );
  }

  isEditNewsOnlySource(): boolean {
    return this.isNewsOnlySource({
      contentClassification: this.editContentClassification,
      contentTypes: this.editContentTypes,
    });
  }

  private buildAdapterConfig(fields: {
    sourceType: PublisherSourceType;
    itemsPath: string;
    titleField: string;
    urlField: string;
    pubDateField: string;
    summaryField?: string;
    thumbnailField?: string;
    existing?: PublisherSourceAdapterConfig;
  }): PublisherSourceAdapterConfig | undefined {
    if (fields.sourceType !== 'api') return undefined;
    const summaryField = fields.summaryField?.trim();
    const thumbnailField = fields.thumbnailField?.trim();
    const itemsPath = fields.itemsPath.trim();
    const {
      itemsPath: _oldItemsPath,
      summaryField: _oldSummary,
      thumbnailField: _oldThumb,
      ...preservedExisting
    } = fields.existing ?? {};
    return {
      ...preservedExisting,
      kind: 'json_api',
      ...(itemsPath ? { itemsPath } : {}),
      titleField: fields.titleField.trim() || 'title',
      urlField: fields.urlField.trim() || 'url',
      publishedAtField: fields.pubDateField.trim() || 'publishedAt',
      ...(summaryField ? { summaryField } : {}),
      ...(thumbnailField ? { thumbnailField } : {}),
    };
  }

  private getNewAdapterConfig(): PublisherSourceAdapterConfig | undefined {
    return this.buildAdapterConfig({
      sourceType: this.newSourceType,
      itemsPath: this.apiItemsPath,
      titleField: this.apiTitleField,
      urlField: this.apiUrlField,
      pubDateField: this.apiPubDateField,
    });
  }

  private getEditAdapterConfig(): PublisherSourceAdapterConfig | null {
    const cfg = this.buildAdapterConfig({
      sourceType: this.editSourceType,
      itemsPath: this.editApiItemsPath,
      titleField: this.editApiTitleField,
      urlField: this.editApiUrlField,
      pubDateField: this.editApiPubDateField,
      summaryField: this.editApiSummaryField,
      thumbnailField: this.editApiThumbnailField,
      existing: this.selectedSource?.adapterConfig,
    });
    return cfg ?? null;
  }

  async testNewSource(): Promise<void> {
    this.newTestPreview = null;
    try {
      this.newTestPreview = await this.newsService.testSourceConnection({
        feedUrl: this.newFeedUrl.trim(),
        sourceType: this.newSourceType,
        youtubeMode: this.newSourcePreset === 'youtube_channel',
        adapterConfig: this.getNewAdapterConfig(),
        ...(this.newOverrideRobotsTxt ? { respectRobotsTxt: false } : {}),
      });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Test failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  async overrideAndRetestNewSource(): Promise<void> {
    this.newOverrideRobotsTxt = true;
    await this.testNewSource();
  }

  async saveNewSource(): Promise<void> {
    try {
      const adapterConfig = this.getNewAdapterConfig();
      const tested =
        this.newTestPreview ??
        (await this.newsService.testSourceConnection({
          feedUrl: this.newFeedUrl.trim(),
          sourceType: this.newSourceType,
          youtubeMode: this.newSourcePreset === 'youtube_channel',
          adapterConfig,
          ...(this.newOverrideRobotsTxt ? { respectRobotsTxt: false } : {}),
        }));
      const isYt =
        this.newSourcePreset === 'youtube_channel' ||
        tested.contentClassification === 'video' ||
        isYouTubeFeedUrl(tested.feedUrl);
      const isValidated = Boolean(
        tested.validStructure && (tested.robotsAllowed || this.newOverrideRobotsTxt)
      );
      const isTemporaryError = tested.failureCategory === 'temporary';

      if (!isValidated && tested.failureCategory === 'permanent') {
        this.newTestPreview = tested;
        this.snack.open(
          tested.errors[0] || 'Validation failed permanently. Fix the feed URL and retry.',
          'Close',
          { duration: 5000 }
        );
        return;
      }

      const savedSource = await this.newsService.registerSource({
        publisherId: this.newPublisherId,
        sourceUrl: tested.sourceUrl || this.newFeedUrl.trim(),
        feedUrl: tested.feedUrl || this.newFeedUrl.trim(),
        sourceType: tested.sourceType,
        contentClassification: isYt ? 'video' : tested.contentClassification,
        contentTypes: [isYt ? 'video' : this.newContentType],
        title: tested.feedTitle || this.newFeedUrl.trim(),
        description: tested.feedDescription,
        syncFrequencyMinutes: this.newSyncMinutes,
        autoSyncEnabled:
          isValidated &&
          (isYt || ['news', 'government_notice', 'public_alert'].includes(this.newContentType)) &&
          (tested.contentClassification === 'news_article' ||
            tested.contentClassification === 'video'),
        isActive: isValidated,
        discoveryStatus: isValidated ? 'confirmed' : isTemporaryError ? 'detected' : 'error',
        lastError: isValidated ? null : tested.errors[0] ?? 'Pending feed validation',
        articleSampleCount: tested.samples.length,
        overrideRobotsTxt: this.newOverrideRobotsTxt,
        adapterConfig,
      });
      if (!isValidated) {
        this.newTestPreview = tested;
        this.snack.open(
          `Saved as INACTIVE pending validation (${tested.errors[0] || 'temporary error'}). Click Retry Validation once YouTube RSS recovers.`,
          'OK',
          { duration: 5500 }
        );
        await this.loadAll({ silent: true });
        return;
      }
      let syncMsg = isYt ? 'YouTube channel connected & verified!' : 'News source connected & verified!';
      if (isYt) {
        try {
          const syncRes = await this.newsService.syncSourceNow(savedSource.id);
          syncMsg = `YouTube channel connected! Synced ${syncRes.published} published, ${syncRes.queued} queued.`;
        } catch {
          syncMsg = 'YouTube channel connected! Click Sync Now if initial fetch is needed.';
        }
      }
      this.newFeedUrl = '';
      this.newSourcePreset = 'rss';
      this.newSourceType = 'rss';
      this.newContentType = 'news';
      this.newOverrideRobotsTxt = false;
      this.newTestPreview = null;
      this.snack.open(syncMsg, 'OK', { duration: 3500 });
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed saving source', 'Close', {
        duration: 4500,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  async testEditSource(): Promise<void> {
    this.testingEdit = true;
    this.editTestPreview = null;
    this.cdr.detectChanges();
    try {
      const adapterConfig = this.getEditAdapterConfig() ?? undefined;
      this.editTestPreview = await this.newsService.testSourceConnection({
        feedUrl: this.editFeedUrl.trim(),
        sourceType: this.editSourceType,
        adapterConfig,
        ...(this.editOverrideRobotsTxt ? { respectRobotsTxt: false } : {}),
      });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Test failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.testingEdit = false;
      this.cdr.detectChanges();
    }
  }

  applyEditTestMetadata(tr: SourceTestResponse): void {
    if (tr.feedTitle) this.editTitle = tr.feedTitle.slice(0, 160);
    if (tr.feedDescription) this.editDescription = tr.feedDescription.slice(0, 500);
    if (tr.feedUrl) this.editFeedUrl = tr.feedUrl;
    this.editSourceType = tr.sourceType;
    this.editContentClassification = tr.contentClassification;
    this.onEditClassificationChange();
    this.cdr.detectChanges();
  }

  async saveEditSource(): Promise<void> {
    const target = this.selectedSource;
    if (!target) return;
    this.savingEdit = true;
    this.cdr.detectChanges();
    try {
      const updated = await this.newsService.updateSource(target.id, {
        publisherId: this.editPublisherId,
        title: this.editTitle.trim(),
        description: this.editDescription.trim(),
        feedUrl: this.editFeedUrl.trim(),
        sourceUrl: this.editSourceUrl.trim() || this.editFeedUrl.trim(),
        sourceType: this.editSourceType,
        contentClassification: this.editContentClassification,
        contentTypes: this.editContentTypes.length > 0 ? this.editContentTypes : ['news'],
        syncFrequencyMinutes: this.editSyncMinutes,
        verificationStatus: this.editVerificationStatus,
        verificationEvidenceUrl: this.editVerificationEvidenceUrl.trim() || null,
        isActive: this.editIsActive,
        autoSyncEnabled: this.isEditNewsOnlySource() ? this.editAutoSyncEnabled : false,
        overrideRobotsTxt: this.editOverrideRobotsTxt,
        adapterConfig: this.getEditAdapterConfig(),
        ...(this.editTestPreview?.validStructure
          ? { discoveryStatus: 'confirmed', lastTestedAt: Date.now() }
          : {}),
      });
      this.sources = this.sources.map((s) => (s.id === updated.id ? updated : s));
      this.selectedSource = null;
      this.editTestPreview = null;
      this.snack.open(`Updated "${updated.title}"!`, 'OK', { duration: 2500 });
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed updating source', 'Close', {
        duration: 4500,
      });
    } finally {
      this.savingEdit = false;
      this.cdr.detectChanges();
    }
  }

  async deleteSelectedSource(src: PublisherSource): Promise<void> {
    const confirmed = window.confirm(
      `Delete source "${src.title}" (${src.feedUrl})? Imported articles will be preserved.`
    );
    if (!confirmed) return;

    this.deletingSourceId = src.id;
    this.cdr.detectChanges();
    try {
      await this.newsService.deleteSource(src.id);
      this.sources = this.sources.filter((item) => item.id !== src.id);
      if (this.selectedSource?.id === src.id) {
        this.selectedSource = null;
        this.editTestPreview = null;
      }
      this.snack.open(`Deleted source "${src.title}".`, 'OK', { duration: 3000 });
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed deleting source', 'Close', {
        duration: 4500,
      });
    } finally {
      this.deletingSourceId = null;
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
    if (this.syncingSourceId || this.syncingAll) return;
    this.syncingSourceId = src.id;
    this.cdr.detectChanges();
    try {
      const res = await this.newsService.syncSourceNow(src.id);
      this.snack.open(
        `Sync complete: ${res.published} published, ${res.queued} queued, ${res.duplicates} dupes skipped.`,
        'OK',
        { duration: 4000 }
      );
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Sync failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.syncingSourceId = null;
      this.cdr.detectChanges();
    }
  }

  async syncDueNow(): Promise<void> {
    if (this.syncingAll || this.syncingSourceId) return;
    this.syncingAll = true;
    this.cdr.detectChanges();
    try {
      const res = await this.newsService.syncAllDueSources();
      this.snack.open(
        `Synced ${res.sourcesSynced}/${res.sourcesChecked} source(s): ${res.totalPublished} published, ${res.totalQueued} queued.`,
        'OK',
        { duration: 4000 }
      );
      await this.loadAll({ silent: true });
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
    if (!src.isActive && src.discoveryStatus !== 'confirmed') {
      await this.retryValidateSource(src);
      return;
    }
    try {
      await this.newsService.updateSource(src.id, { isActive: !src.isActive });
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', {
        duration: 4000,
      });
    }
  }

  retryingSourceId: string | null = null;

  async retryValidateSource(src: PublisherSource): Promise<void> {
    this.retryingSourceId = src.id;
    this.cdr.detectChanges();
    try {
      const tested = await this.newsService.testSourceConnection({
        feedUrl: src.feedUrl,
        sourceType: src.sourceType,
        adapterConfig: src.adapterConfig,
        ...(src.overrideRobotsTxt ? { respectRobotsTxt: false } : {}),
      });
      const validated = Boolean(tested.validStructure && (tested.robotsAllowed || src.overrideRobotsTxt));
      if (validated) {
        const isYt = this.isYouTubeSource(src) || tested.contentClassification === 'video';
        await this.newsService.updateSource(src.id, {
          title: tested.feedTitle ? tested.feedTitle.slice(0, 160) : src.title,
          description: tested.feedDescription ? tested.feedDescription.slice(0, 500) : src.description,
          sourceType: tested.sourceType,
          contentClassification: isYt ? 'video' : tested.contentClassification,
          discoveryStatus: 'confirmed',
          lastTestedAt: Date.now(),
          lastError: null,
          consecutiveFailures: 0,
          articleSampleCount: tested.samples.length || src.articleSampleCount,
          isActive: true,
          autoSyncEnabled: isYt || this.isNewsOnlySource(src),
        });
        this.snack.open(
          `Validation succeeded (HTTP ${tested.httpStatus ?? 200}, ${tested.samples.length} items). Source activated!`,
          'OK',
          { duration: 4000 }
        );
      } else {
        const isTemp = tested.failureCategory === 'temporary';
        await this.newsService.updateSource(src.id, {
          lastTestedAt: Date.now(),
          lastError: tested.errors[0] || `HTTP ${tested.httpStatus ?? 'error'}`,
          consecutiveFailures: (src.consecutiveFailures ?? 0) + 1,
          // Preserve confirmed status during temporary 429/5xx outages; never wipe last successful feed data.
          discoveryStatus: isTemp && src.discoveryStatus === 'confirmed' ? 'confirmed' : src.discoveryStatus,
        });
        this.snack.open(
          tested.errors[0] || 'Retry validation failed. Source remains paused.',
          'Close',
          { duration: 5000 }
        );
      }
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Retry validation failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.retryingSourceId = null;
      this.cdr.detectChanges();
    }
  }

  async toggleAutoSync(src: PublisherSource): Promise<void> {
    try {
      await this.newsService.updateSource(src.id, { autoSyncEnabled: !src.autoSyncEnabled });
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', {
        duration: 4000,
      });
    }
  }

  formatTime(ts: number | null | undefined): string {
    return formatTimestampSafe(ts);
  }

  formatSyncFrequency(minutes: number | null | undefined): string {
    return formatSyncFrequencyLabel(minutes);
  }

  hasPresetFrequency(minutes: number | null | undefined): boolean {
    return hasPresetSyncFrequency(minutes);
  }
}
