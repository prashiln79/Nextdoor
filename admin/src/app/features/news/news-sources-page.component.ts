import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';
import { AgGridAngular } from 'ag-grid-angular';
import type { ColDef, GridApi, GridReadyEvent, ModelUpdatedEvent } from 'ag-grid-community';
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
  AdminActionButtonsCellComponent,
  AdminAutoGridHeightDirective,
  GOA_AG_GRID_THEME,
  GOA_DATE_FILTER_PARAMS,
  GOA_DEFAULT_COL_DEF,
  GOA_PAGINATION_PAGE_SIZE,
  GOA_PAGINATION_SIZE_SELECTOR,
  createGridPill,
  createYouTubeSvgIcon,
  type AdminGridAction,
} from '../../shared/components/admin-ag-grid';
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
    AgGridAngular,
    AdminAutoGridHeightDirective,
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
          Manage RSS, Atom, Sitemap, JSON API adapters, YouTube RSS channels, and manual article
          URL imports. Podcast audio sources are automatically isolated from written news feeds.
        </p>
      </div>
      <div class="btn-row">
        <button mat-stroked-button type="button" (click)="selectYouTubePreset()">
          <app-youtube-icon [size]="18" />
          {{ connectOpen && newSourcePreset === 'youtube_channel' ? 'Close YouTube Form' : 'Add YouTube Channel' }}
        </button>
        <button
          mat-stroked-button
          type="button"
          (click)="connectOpen = !connectOpen; manualOpen = false"
        >
          <mat-icon>{{ connectOpen ? 'close' : 'add_link' }}</mat-icon>
          {{ connectOpen ? 'Close Connect Form' : 'Connect Source' }}
        </button>
        <button
          mat-stroked-button
          type="button"
          (click)="manualOpen = !manualOpen; connectOpen = false"
        >
          <mat-icon>{{ manualOpen ? 'close' : 'article' }}</mat-icon>
          {{ manualOpen ? 'Close URL Import' : 'Import Article URL' }}
        </button>
        <button mat-stroked-button type="button" (click)="loadAll({ forceRefresh: true })" [disabled]="loading || refreshing">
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

    <!-- Collapsible Connect Feed / JSON API Source -->
    @if (connectOpen) {
      <mat-card class="panel" style="margin-bottom: 14px;">
        <div class="row-between">
          <h2>Connect Feed / API / Sitemap Source</h2>
          <button mat-button type="button" (click)="connectOpen = false">Close</button>
        </div>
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
            <mat-label>Sync Mode</mat-label>
            <mat-select [(ngModel)]="newAutoSyncEnabled">
              <mat-option [value]="true">Automatic (Scheduled Cron)</mat-option>
              <mat-option [value]="false">Manual Only (Click Sync Now)</mat-option>
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Sync Frequency (Days)</mat-label>
            <mat-select [(ngModel)]="newSyncMinutes" [disabled]="!newAutoSyncEnabled">
              @for (opt of syncFrequencyOptions; track opt.minutes) {
                <mat-option [value]="opt.minutes">{{ opt.label }}</mat-option>
              }
            </mat-select>
            @if (!newAutoSyncEnabled) {
              <mat-hint>Manual only — skipped by cron; sync via Sync Now</mat-hint>
            }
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
          <button mat-stroked-button type="button" (click)="testNewSource()" [disabled]="testingNew || !newFeedUrl.trim()">
            <span class="btn-inline">
              @if (testingNew) {
                <mat-spinner diameter="16"></mat-spinner>
                <span>Testing...</span>
              } @else {
                <span>Test Connection</span>
              }
            </span>
          </button>
          <button
            mat-flat-button
            color="primary"
            type="button"
            (click)="saveNewSource()"
            [disabled]="savingNew || !newPublisherId || !newFeedUrl.trim()"
          >
            <span class="btn-inline">
              @if (savingNew) {
                <mat-spinner diameter="16" class="btn-spinner-light"></mat-spinner>
                <span>Saving...</span>
              } @else {
                <span>Confirm & Save Source</span>
              }
            </span>
          </button>
        </div>
        @if (!newPublisherId && newFeedUrl.trim()) {
          <div class="warn-text" style="margin-top: 8px;">
            {{
              publishers.length === 0
                ? 'Cannot save source yet: create a Publisher first under News -> Publishers & Sources.'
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
                <button mat-stroked-button color="primary" type="button" (click)="testNewSource()" [disabled]="testingNew || !newFeedUrl.trim()">
                  <mat-icon>refresh</mat-icon>
                  Retry Validation
                </button>
                @if (!tr.robotsAllowed && !newOverrideRobotsTxt) {
                  <button mat-stroked-button color="warn" type="button" (click)="overrideAndRetestNewSource()" [disabled]="testingNew || !newFeedUrl.trim()">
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
    }

    <!-- Collapsible Manual Article URL Import -->
    @if (manualOpen) {
      <mat-card class="panel" style="margin-bottom: 14px;">
        <div class="row-between">
          <h2>Submit Manual Article URL</h2>
          <button mat-button type="button" (click)="manualOpen = false">Close</button>
        </div>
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
    }

    <!-- Connected Sources AG Grid Table -->
    @if (loading) {
      <div class="center-pad"><mat-spinner diameter="32"></mat-spinner></div>
    } @else {
      <mat-card class="panel table-card">
        <div class="table-toolbar">
          <input
            type="search"
            class="grid-quick-input"
            [(ngModel)]="quickFilterText"
            placeholder="Quick filter across publisher, source title, feed URL, type, verification, status, or error..."
          />
          <span class="muted" style="margin-top: 0;">
            Showing <strong>{{ gridDisplayedCount }}</strong> of <strong>{{ sources.length }}</strong> source(s) · Use column filters below headers to filter
          </span>
          <div class="slide-controls">
            <button
              mat-stroked-button
              type="button"
              [class.active-mode-btn]="viewMode === 'grouped'"
              (click)="viewMode = 'grouped'"
            >
              <mat-icon>workspaces</mat-icon>
              Grouped ({{ groupedSources.length }})
            </button>
            <button
              mat-stroked-button
              type="button"
              [class.active-mode-btn]="viewMode === 'table'"
              (click)="viewMode = 'table'"
            >
              <mat-icon>table_rows</mat-icon>
              Flat Table
            </button>
            @if (viewMode === 'grouped') {
              <button mat-stroked-button type="button" (click)="expandAllGroups()">
                Expand All
              </button>
              <button mat-stroked-button type="button" (click)="collapseAllGroups()">
                Collapse All
              </button>
            }
            @if (hasActiveFilters) {
              <button mat-stroked-button type="button" (click)="resetFilters()">
                Reset Filters
              </button>
            }
            @if (viewMode === 'table') {
              <button
                mat-stroked-button
                type="button"
                (click)="scrollTableBy(-420)"
                aria-label="Slide table left"
              >
                <mat-icon>chevron_left</mat-icon>
                Left
              </button>
              <button
                mat-stroked-button
                type="button"
                (click)="scrollTableBy(420)"
                aria-label="Slide table right"
              >
                Right
                <mat-icon>chevron_right</mat-icon>
              </button>
            }
          </div>
        </div>

        @if (viewMode === 'grouped') {
          <div class="pub-group-list">
            @for (group of groupedSources; track group.publisherId) {
              <div class="pub-group-card" [class.pub-group-has-error]="group.failingCount > 0">
                <button
                  type="button"
                  class="pub-group-head"
                  (click)="toggleGroup(group.publisherId)"
                >
                  <div class="pub-group-left">
                    <mat-icon class="pub-group-chevron">
                      {{ isGroupExpanded(group.publisherId) ? 'expand_more' : 'chevron_right' }}
                    </mat-icon>
                    <strong class="pub-group-name">{{ group.publisherName }}</strong>
                    <span class="grp-pill">{{ group.sources.length }} source{{ group.sources.length === 1 ? '' : 's' }}</span>
                    <span class="grp-pill ok">{{ group.activeCount }} active</span>
                    @if (group.manualCount > 0) {
                      <span class="grp-pill info">{{ group.manualCount }} manual</span>
                    }
                    @if (group.failingCount > 0) {
                      <span class="grp-pill err">{{ group.failingCount }} failing</span>
                    }
                  </div>
                  <span class="muted" style="margin-top: 0;">
                    {{ isGroupExpanded(group.publisherId) ? 'Hide sources' : 'Show sources' }}
                  </span>
                </button>

                @if (isGroupExpanded(group.publisherId)) {
                  <div class="pub-group-rows">
                    @for (src of group.sources; track src.id) {
                      <div class="grp-source-row" [class.grp-source-paused]="!src.isActive">
                        <div class="grp-source-main">
                          <div class="grp-source-title-row">
                            @if (isYouTubeSource(src)) {
                              <app-youtube-icon [size]="16" />
                            }
                            <strong class="grp-source-title">{{ src.title }}</strong>
                            @if (group.publisherId === '__manual_fetch__' && src.publisherName) {
                              <span class="grp-pill">{{ src.publisherName }}</span>
                            }
                            <span class="grp-pill">{{ src.sourceType }}</span>
                            <span class="grp-pill" [class.ok]="src.isActive" [class.warn]="!src.isActive">
                              {{ src.isActive ? 'active' : 'paused' }}
                            </span>
                            <span class="grp-pill" [class.info]="!src.autoSyncEnabled">
                              {{ src.autoSyncEnabled ? 'Auto Cron' : 'Manual Only' }}
                            </span>
                            @if (src.consecutiveFailures > 0) {
                              <span class="grp-pill err">{{ src.consecutiveFailures }} fail{{ src.consecutiveFailures === 1 ? '' : 's' }}</span>
                            }
                          </div>
                          <div class="grp-source-url">{{ src.feedUrl }}</div>
                          <div class="muted" style="margin-top: 2px;">
                            Discovery: {{ src.discoveryStatus }} · Last OK:
                            {{ src.lastSuccessfulSyncAt ? formatTime(src.lastSuccessfulSyncAt) : 'Never' }}
                          </div>
                          @if (src.lastError) {
                            <div class="grp-source-err">Last error: {{ src.lastError }}</div>
                          }
                        </div>
                        <div class="grp-source-actions">
                          <button
                            mat-flat-button
                            color="primary"
                            type="button"
                            [disabled]="
                              !src.isActive ||
                              syncingAll ||
                              syncingSourceId === src.id ||
                              retryingSourceId === src.id ||
                              deletingSourceId === src.id
                            "
                            (click)="syncOne(src)"
                          >
                            {{ syncingSourceId === src.id ? 'Syncing…' : 'Sync Now' }}
                          </button>
                          <button mat-stroked-button type="button" (click)="populateEditor(src)">
                            Edit
                          </button>
                          <button mat-stroked-button type="button" (click)="toggleSourceActive(src)">
                            {{ src.isActive ? 'Pause' : 'Resume' }}
                          </button>
                          <button
                            mat-stroked-button
                            type="button"
                            [disabled]="!isNewsOnlySource(src)"
                            (click)="toggleAutoSync(src)"
                          >
                            {{ src.autoSyncEnabled ? 'Manual Only' : 'Enable Auto' }}
                          </button>
                          <button
                            mat-stroked-button
                            color="warn"
                            type="button"
                            [disabled]="deletingSourceId === src.id"
                            (click)="deleteSelectedSource(src)"
                          >
                            {{ deletingSourceId === src.id ? 'Deleting…' : 'Delete' }}
                          </button>
                        </div>
                      </div>
                    }
                  </div>
                }
              </div>
            } @empty {
              <div class="muted" style="padding: 20px; text-align: center;">
                No matching sources found.
              </div>
            }
          </div>
        } @else {
          <ag-grid-angular
            class="sources-ag-grid"
            appAutoGridHeight
            [theme]="gridTheme"
            [rowData]="sources"
            [columnDefs]="sourceColDefs"
            [defaultColDef]="defaultColDef"
            [quickFilterText]="quickFilterText"
            [rowHeight]="96"
            [headerHeight]="48"
            [pagination]="true"
            [paginationPageSize]="paginationPageSize"
            [paginationPageSizeSelector]="paginationSizeSelector"
            [getRowId]="getSourceRowId"
            (gridReady)="onGridReady($event)"
            (modelUpdated)="onModelUpdated($event)"
          ></ag-grid-angular>
        }
      </mat-card>
    }

    <!-- Edit Source Centered Modal Popup -->
    @if (selectedSource; as src) {
      <div class="drawer-backdrop" (click)="closeEditor()">
        <mat-card class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <div class="muted" style="margin-top: 0;">{{ src.publisherName || src.publisherId }}</div>
              <h2 class="yt-inline" style="margin: 2px 0 0; font-size: 18px;">
                @if (isYouTubeSource(src)) {
                  <app-youtube-icon [size]="18" />
                }
                <span>Edit Source: {{ src.title }}</span>
              </h2>
            </div>
            <button
              mat-icon-button
              type="button"
              (click)="closeEditor()"
              aria-label="Close source editor popup"
            >
              <mat-icon>close</mat-icon>
            </button>
          </div>

          <div class="drawer-body">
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
                <mat-label>Sync Mode</mat-label>
                <mat-select
                  [(ngModel)]="editAutoSyncEnabled"
                  [disabled]="!isEditNewsOnlySource()"
                >
                  <mat-option [value]="true">Automatic (Scheduled Cron)</mat-option>
                  <mat-option [value]="false">Manual Only (Click Sync Now)</mat-option>
                </mat-select>
                @if (!isEditNewsOnlySource()) {
                  <mat-hint>Cron sync applies only to news, video, or alert feeds</mat-hint>
                }
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Sync Frequency (Days)</mat-label>
                <mat-select [(ngModel)]="editSyncMinutes" [disabled]="!editAutoSyncEnabled || !isEditNewsOnlySource()">
                  @if (!hasPresetFrequency(editSyncMinutes)) {
                    <mat-option [value]="editSyncMinutes">
                      Every {{ formatSyncFrequency(editSyncMinutes) }}
                    </mat-option>
                  }
                  @for (opt of syncFrequencyOptions; track opt.minutes) {
                    <mat-option [value]="opt.minutes">{{ opt.label }}</mat-option>
                  }
                </mat-select>
                @if (!editAutoSyncEnabled) {
                  <mat-hint>Manual only — runs when you click Sync Now</mat-hint>
                }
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
              <mat-checkbox [(ngModel)]="editOverrideRobotsTxt">
                Override disallowed robots.txt rule
              </mat-checkbox>
            </div>

            @if (src.lastError) {
              <div class="preview-box" style="border-color: #fecaca; background: #fef2f2;">
                <strong style="color: #b91c1c;">Last Recorded Error</strong>
                <div class="err-text">{{ src.lastError }}</div>
              </div>
            }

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
          </div>

          <div class="drawer-foot drawer-foot--split">
            <button
              mat-stroked-button
              color="warn"
              type="button"
              (click)="deleteSelectedSource(src)"
              [disabled]="deletingSourceId === src.id"
            >
              <span class="btn-inline">
                @if (deletingSourceId === src.id) {
                  <mat-spinner diameter="16"></mat-spinner>
                  <span>Deleting...</span>
                } @else {
                  <mat-icon>delete</mat-icon>
                  <span>Delete Source</span>
                }
              </span>
            </button>
            <div class="btn-row">
              <button mat-button type="button" (click)="closeEditor()">Cancel</button>
              <button
                mat-stroked-button
                type="button"
                (click)="testEditSource()"
                [disabled]="testingEdit || !editFeedUrl.trim()"
              >
                <span class="btn-inline">
                  @if (testingEdit) {
                    <mat-spinner diameter="16"></mat-spinner>
                    <span>Testing...</span>
                  } @else {
                    <span>Test Connection</span>
                  }
                </span>
              </button>
              <button
                mat-flat-button
                color="primary"
                type="button"
                (click)="saveEditSource()"
                [disabled]="savingEdit || !editTitle.trim() || !editFeedUrl.trim()"
              >
                <span class="btn-inline">
                  @if (savingEdit) {
                    <mat-spinner diameter="16" class="btn-spinner-light"></mat-spinner>
                    <span>Saving...</span>
                  } @else {
                    <span>Save Changes</span>
                  }
                </span>
              </button>
            </div>
          </div>
        </mat-card>
      </div>
    }
  `,
  styles: [
    `
      .page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
      h1 { margin: 0; font-size: 22px; }
      h2 { margin: 0 0 10px; font-size: 17px; }
      .panel { padding: 18px; border-radius: 12px; border: 1px solid var(--gc-border); }
      .table-card { width: 100%; padding: 0; overflow: hidden; }
      .table-toolbar {
        display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
        padding: 12px 14px; border-bottom: 1px solid var(--gc-border); background: #fafcfa;
      }
      .grid-quick-input {
        flex: 1;
        min-width: 260px;
        height: 40px;
        padding: 0 14px;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        font-size: 15px;
        background: #ffffff;
        color: #0f172a;
        outline: none;
      }
      .grid-quick-input:focus { border-color: #16834a; }
      .slide-controls { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .active-mode-btn {
        background: #dcfce7 !important;
        border-color: #16834a !important;
        color: #14532d !important;
      }
      .pub-group-list {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .pub-group-card {
        border: 1px solid #dbe4de;
        border-radius: 12px;
        overflow: hidden;
        background: #ffffff;
      }
      .pub-group-has-error {
        border-color: #fca5a5;
      }
      .pub-group-head {
        width: 100%;
        border: none;
        background: #f1f7f3;
        padding: 12px 16px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        cursor: pointer;
        text-align: left;
      }
      .pub-group-has-error .pub-group-head {
        background: #fef2f2;
      }
      .pub-group-left {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        min-width: 0;
      }
      .pub-group-chevron {
        color: #14532d;
        flex-shrink: 0;
      }
      .pub-group-name {
        font-size: 15px;
        color: #0f172a;
      }
      .grp-pill {
        display: inline-flex;
        align-items: center;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
        background: #e2e8f0;
        color: #334155;
      }
      .grp-pill.ok {
        background: #dcfce7;
        color: #166534;
      }
      .grp-pill.warn {
        background: #fef3c7;
        color: #92400e;
      }
      .grp-pill.info {
        background: #dbeafe;
        color: #1e40af;
      }
      .grp-pill.err {
        background: #fee2e2;
        color: #991b1b;
      }
      .pub-group-rows {
        display: flex;
        flex-direction: column;
        padding: 10px 16px 12px 16px;
        gap: 8px;
        background: #fafcfb;
        border-top: 1px solid #e2ece6;
      }
      .grp-source-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
        margin-left: 28px;
        padding: 12px 16px;
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-left: 3px solid #86efac;
        border-radius: 10px;
      }
      .grp-source-paused {
        background: #f8fafc;
        border-left-color: #cbd5e1;
        opacity: 0.85;
      }
      .grp-source-main {
        flex: 1 1 360px;
        min-width: 0;
      }
      .grp-source-title-row {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        margin-bottom: 4px;
      }
      .grp-source-title {
        font-size: 14px;
        color: #0f172a;
      }
      .grp-source-url {
        font-size: 12px;
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        color: #475569;
        word-break: break-all;
      }
      .grp-source-err {
        font-size: 12px;
        font-weight: 600;
        color: #b91c1c;
        margin-top: 4px;
        word-break: break-word;
      }
      .grp-source-actions {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
      }
      .sources-ag-grid { width: 100%; height: 520px; display: block; }
      .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 10px; margin-top: 8px; }
      .span-2 { grid-column: span 2; }
      @media (max-width: 600px) { .span-2 { grid-column: span 1; } }
      .row-between { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn-inline { display: inline-flex; align-items: center; gap: 6px; }
      .btn-spinner-light { --mdc-circular-progress-active-indicator-color: currentColor; }
      .check-row { display: flex; gap: 16px; flex-wrap: wrap; margin-top: 6px; }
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
      .drawer-backdrop {
        position: fixed;
        inset: 0;
        z-index: 900;
        background: rgba(15, 23, 42, 0.45);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }
      .drawer-modal {
        width: 100%;
        max-width: 920px;
        max-height: 90vh;
        display: flex;
        flex-direction: column;
        padding: 0;
        border-radius: 16px;
        background: #ffffff;
        box-shadow: 0 24px 48px rgba(15, 23, 42, 0.22);
        overflow: hidden;
      }
      .drawer-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        padding: 16px 20px 12px;
        border-bottom: 1px solid #e2e8f0;
        background: #ffffff;
        flex-shrink: 0;
      }
      .drawer-body {
        flex: 1;
        min-height: 0;
        padding: 16px 20px 20px;
        overflow-y: auto;
      }
      .drawer-foot {
        display: flex;
        justify-content: flex-end;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        padding: 12px 20px;
        border-top: 1px solid #e2e8f0;
        background: #fafcfa;
        flex-shrink: 0;
      }
      .drawer-foot--split {
        justify-content: space-between;
      }
    `,
  ],
})
export class NewsSourcesPageComponent implements OnInit, OnDestroy {
  private readonly newsService = inject(AdminNewsService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);
  private sourcesChangedSub: Subscription | null = null;
  private loadInFlight: Promise<void> | null = null;
  private gridApi: GridApi<PublisherSource> | null = null;

  readonly categories = NEWS_CATEGORY_OPTIONS;
  readonly localityOptions = GOA_ASSIGNABLE_LOCALITIES;
  readonly syncFrequencyOptions = SYNC_FREQUENCY_OPTIONS;
  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly paginationPageSize = GOA_PAGINATION_PAGE_SIZE;
  readonly paginationSizeSelector = GOA_PAGINATION_SIZE_SELECTOR;
  readonly getSourceRowId = (params: { data: PublisherSource }): string => params.data.id;

  contentTypes: { id: string; label: string; isActive: boolean; isSystem: boolean }[] = [];

  loading = false;
  refreshing = false;
  syncingAll = false;
  syncingSourceId: string | null = null;
  retryingSourceId: string | null = null;
  submittingManual = false;
  testingNew = false;
  savingNew = false;
  connectOpen = false;
  manualOpen = false;

  publishers: Publisher[] = [];
  sources: PublisherSource[] = [];
  quickFilterText = '';
  gridDisplayedCount = 0;

  // New source form
  newPublisherId = '';
  newSourcePreset: PublisherSourceType | 'youtube_channel' = 'rss';
  newSourceType: PublisherSourceType = 'rss';
  newContentType = 'news';
  newFeedUrl = '';
  newSyncMinutes = 1440;
  newAutoSyncEnabled = true;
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

  readonly sourceColDefs: ColDef<PublisherSource>[] = [
    {
      colId: 'source',
      headerName: 'Publisher & Source Feed',
      width: 450,
      minWidth: 420,
      pinned: typeof window !== 'undefined' && window.innerWidth >= 1100 ? 'left' : undefined,
      valueGetter: (params) => {
        const s = params.data;
        if (!s) return '';
        return `${s.publisherName || s.publisherId} ${s.title} ${s.feedUrl} ${s.lastError || ''}`.trim();
      },
      cellRenderer: (params: { data?: PublisherSource }) => {
        const s = params.data;
        if (!s) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.justifyContent = 'center';
        wrap.style.gap = '2px';
        wrap.style.lineHeight = '1.35';
        wrap.style.padding = '4px 0';
        wrap.style.minWidth = '0';

        const titleRow = document.createElement('div');
        titleRow.style.display = 'flex';
        titleRow.style.alignItems = 'center';
        titleRow.style.gap = '6px';
        titleRow.style.minWidth = '0';
        if (this.isYouTubeSource(s)) {
          titleRow.appendChild(createYouTubeSvgIcon(16));
        }
        const title = document.createElement('strong');
        title.textContent = `${s.publisherName || s.publisherId} — ${s.title}`;
        title.title = `${s.publisherName || s.publisherId} — ${s.title}`;
        title.style.fontSize = '15px';
        title.style.whiteSpace = 'nowrap';
        title.style.overflow = 'hidden';
        title.style.textOverflow = 'ellipsis';
        titleRow.appendChild(title);
        wrap.appendChild(titleRow);

        const feedUrl = document.createElement('div');
        feedUrl.textContent = s.feedUrl;
        feedUrl.title = s.feedUrl;
        feedUrl.style.fontSize = '12px';
        feedUrl.style.fontFamily = 'ui-monospace, SFMono-Regular, Menlo, monospace';
        feedUrl.style.color = '#475569';
        feedUrl.style.whiteSpace = 'nowrap';
        feedUrl.style.overflow = 'hidden';
        feedUrl.style.textOverflow = 'ellipsis';
        wrap.appendChild(feedUrl);

        if (s.lastError) {
          const err = document.createElement('div');
          err.textContent = `Last error: ${s.lastError}`;
          err.title = s.lastError;
          err.style.fontSize = '11.5px';
          err.style.fontWeight = '600';
          err.style.color = '#b91c1c';
          err.style.whiteSpace = 'nowrap';
          err.style.overflow = 'hidden';
          err.style.textOverflow = 'ellipsis';
          wrap.appendChild(err);
        } else if (s.description) {
          const desc = document.createElement('div');
          desc.textContent = s.description;
          desc.title = s.description;
          desc.style.fontSize = '12px';
          desc.style.color = '#64748b';
          desc.style.whiteSpace = 'nowrap';
          desc.style.overflow = 'hidden';
          desc.style.textOverflow = 'ellipsis';
          wrap.appendChild(desc);
        }
        return wrap;
      },
    },
    {
      colId: 'type',
      headerName: 'Type & Classification',
      width: 225,
      valueGetter: (params) => {
        const s = params.data;
        if (!s) return '';
        const base = this.isYouTubeSource(s) ? 'YouTube RSS' : s.sourceType;
        return `${base} ${s.contentClassification} ${(s.contentTypes ?? ['news']).join(', ')}`;
      },
      cellRenderer: (params: { data?: PublisherSource }) => {
        const s = params.data;
        if (!s) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.justifyContent = 'center';
        wrap.style.gap = '4px';

        const top = document.createElement('div');
        top.style.display = 'flex';
        top.style.alignItems = 'center';
        top.style.gap = '4px';
        top.style.flexWrap = 'wrap';
        if (this.isYouTubeSource(s)) {
          const ytPill = createGridPill('YouTube RSS', 'yt');
          ytPill.prepend(createYouTubeSvgIcon(12));
          top.appendChild(ytPill);
        } else {
          top.appendChild(createGridPill(s.sourceType, 'neutral'));
        }
        top.appendChild(
          createGridPill(
            s.contentClassification,
            s.contentClassification === 'podcast_audio'
              ? 'warn'
              : s.contentClassification === 'news_article' || s.contentClassification === 'video'
                ? 'ok'
                : 'neutral'
          )
        );
        wrap.appendChild(top);

        const meta = document.createElement('div');
        meta.style.fontSize = '12px';
        meta.style.color = '#64748b';
        meta.textContent =
          (s.contentTypes ?? ['news']).join(', ') +
          (s.overrideRobotsTxt ? ' · robots overridden' : '');
        wrap.appendChild(meta);
        return wrap;
      },
    },
    {
      colId: 'verification',
      headerName: 'Verification & Discovery',
      width: 195,
      valueGetter: (params) => {
        const s = params.data;
        return s ? `${s.verificationStatus ?? 'pending'} (${s.discoveryStatus})` : '';
      },
      cellRenderer: (params: { data?: PublisherSource }) => {
        const s = params.data;
        if (!s) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.justifyContent = 'center';
        wrap.style.gap = '4px';
        const ver = s.verificationStatus ?? 'pending';
        wrap.appendChild(
          createGridPill(ver, ver === 'verified' ? 'ok' : ver === 'suspended' ? 'warn' : 'neutral')
        );
        const disc = document.createElement('div');
        disc.style.fontSize = '12px';
        disc.style.color = s.discoveryStatus === 'error' ? '#b91c1c' : '#64748b';
        disc.textContent = `Discovery: ${s.discoveryStatus}`;
        wrap.appendChild(disc);
        return wrap;
      },
    },
    {
      colId: 'status',
      headerName: 'Status',
      width: 145,
      valueGetter: (params) => {
        const s = params.data;
        return s ? (s.isActive ? 'active' : 'paused') : '';
      },
      cellRenderer: (params: { data?: PublisherSource }) => {
        const s = params.data;
        if (!s) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.justifyContent = 'center';
        wrap.style.gap = '4px';
        wrap.appendChild(createGridPill(s.isActive ? 'active' : 'paused', s.isActive ? 'ok' : 'warn'));
        if (s.consecutiveFailures > 0) {
          const fail = document.createElement('div');
          fail.style.fontSize = '12px';
          fail.style.color = '#b91c1c';
          fail.style.fontWeight = '600';
          fail.textContent = `Failures: ${s.consecutiveFailures}`;
          wrap.appendChild(fail);
        }
        return wrap;
      },
    },
    {
      colId: 'syncFrequency',
      headerName: 'Sync Frequency',
      width: 145,
      valueGetter: (params) => {
        const s = params.data;
        if (!s) return 0;
        return Number(s.syncFrequencyMinutes ?? 0);
      },
      valueFormatter: (params) => {
        const mins = Number(params.value ?? 0);
        return mins > 0 ? `Every ${this.formatSyncFrequency(mins)}` : 'Not set';
      },
      filterValueGetter: (params) => {
        const mins = Number(params.data?.syncFrequencyMinutes ?? 0);
        return mins > 0 ? `Every ${this.formatSyncFrequency(mins)}` : 'Not set';
      },
      cellStyle: { fontWeight: '600', color: '#0f172a' },
    },
    {
      colId: 'schedule',
      headerName: 'Schedule & Cron',
      width: 195,
      valueGetter: (params) => {
        const s = params.data;
        if (!s) return '';
        return s.autoSyncEnabled
          ? `Every ${this.formatSyncFrequency(s.syncFrequencyMinutes)} · Auto Cron ON`
          : `Manual Only (Configured: ${this.formatSyncFrequency(s.syncFrequencyMinutes)})`;
      },
      cellRenderer: (params: { data?: PublisherSource }) => {
        const s = params.data;
        if (!s) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.justifyContent = 'center';
        wrap.style.gap = '4px';
        const freq = document.createElement('div');
        freq.style.fontSize = '13px';
        freq.style.fontWeight = '600';
        freq.textContent = s.autoSyncEnabled
          ? `Every ${this.formatSyncFrequency(s.syncFrequencyMinutes)}`
          : `Manual (${this.formatSyncFrequency(s.syncFrequencyMinutes)})`;
        wrap.appendChild(freq);
        wrap.appendChild(
          createGridPill(
            s.autoSyncEnabled ? 'Auto Cron ON' : 'Manual (Sync Now)',
            s.autoSyncEnabled ? 'ok' : 'neutral'
          )
        );
        return wrap;
      },
    },
    {
      colId: 'lastSync',
      headerName: 'Last OK Sync',
      width: 215,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueGetter: (params) => params.data?.lastSuccessfulSyncAt ?? 0,
      valueFormatter: (params) => this.formatTime(params.value ? Number(params.value) : null),
    },
    {
      colId: 'actions',
      headerName: 'Actions',
      width: 610,
      minWidth: 610,
      sortable: false,
      filter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (src: PublisherSource): AdminGridAction[] => {
          const actions: AdminGridAction[] = [
            {
              label: 'Edit',
              onClick: () => this.populateEditor(src),
            },
            {
              label: this.syncingSourceId === src.id ? 'Syncing...' : 'Sync Now',
              loading: this.syncingSourceId === src.id,
              disabled:
                !src.isActive ||
                this.syncingAll ||
                this.syncingSourceId === src.id ||
                this.retryingSourceId === src.id ||
                this.deletingSourceId === src.id,
              onClick: () => void this.syncOne(src),
            },
          ];

          if (!src.isActive || src.discoveryStatus !== 'confirmed' || src.lastError) {
            actions.push({
              label: this.retryingSourceId === src.id ? 'Retrying...' : 'Retry Validation',
              tone: 'primary',
              loading: this.retryingSourceId === src.id,
              disabled:
                this.retryingSourceId === src.id ||
                this.syncingSourceId === src.id ||
                this.syncingAll,
              onClick: () => void this.retryValidateSource(src),
            });
          }

          actions.push(
            {
              label: src.isActive ? 'Pause' : 'Resume',
              onClick: () => void this.toggleSourceActive(src),
            },
            {
              label: src.autoSyncEnabled ? 'Set Manual Only' : 'Enable Auto Cron',
              disabled: !this.isNewsOnlySource(src),
              onClick: () => void this.toggleAutoSync(src),
            },
            {
              label: this.deletingSourceId === src.id ? 'Deleting...' : 'Delete',
              tone: 'warn',
              loading: this.deletingSourceId === src.id,
              disabled: this.deletingSourceId === src.id,
              onClick: () => void this.deleteSelectedSource(src),
            }
          );
          return actions;
        },
      },
    },
  ];

  get editContentTypeOptions(): { id: string; label: string }[] {
    const map = new Map(this.contentTypes.map((t) => [t.id, { id: t.id, label: t.label }]));
    for (const id of this.editContentTypes) {
      if (id && !map.has(id)) {
        map.set(id, { id, label: id });
      }
    }
    return Array.from(map.values());
  }

  get hasActiveFilters(): boolean {
    return (
      Boolean(this.quickFilterText.trim()) ||
      Boolean(this.gridApi?.isAnyFilterPresent())
    );
  }

  viewMode: 'grouped' | 'table' = 'grouped';
  private collapsedGroupIds = new Set<string>();

  get groupedSources(): Array<{
    publisherId: string;
    publisherName: string;
    sources: PublisherSource[];
    activeCount: number;
    manualCount: number;
    failingCount: number;
  }> {
    const q = this.quickFilterText.trim().toLowerCase();
    const map = new Map<string, PublisherSource[]>();
    const manualSources: PublisherSource[] = [];
    for (const src of this.sources) {
      if (q) {
        const hay = `${src.publisherName || src.publisherId} ${src.title} ${src.feedUrl} ${src.sourceType} ${src.discoveryStatus} ${src.lastError || ''}`.toLowerCase();
        if (!hay.includes(q)) continue;
      }
      if (!src.autoSyncEnabled) {
        manualSources.push(src);
        continue;
      }
      const list = map.get(src.publisherId) ?? [];
      list.push(src);
      map.set(src.publisherId, list);
    }

    const groups = [...map.entries()]
      .map(([publisherId, sources]) => ({
        publisherId,
        publisherName: sources[0]?.publisherName || publisherId,
        sources: [...sources].sort((a, b) => a.title.localeCompare(b.title)),
        activeCount: sources.filter((s) => s.isActive).length,
        manualCount: 0,
        failingCount: sources.filter((s) => s.isActive && ((s.consecutiveFailures ?? 0) > 0 || Boolean(s.lastError))).length,
      }))
      .sort((a, b) => a.publisherName.localeCompare(b.publisherName));

    if (manualSources.length > 0) {
      groups.push({
        publisherId: '__manual_fetch__',
        publisherName: 'Manual Fetch Sources',
        sources: [...manualSources].sort((a, b) =>
          `${a.publisherName || ''} ${a.title}`.localeCompare(
            `${b.publisherName || ''} ${b.title}`
          )
        ),
        activeCount: manualSources.filter((s) => s.isActive).length,
        manualCount: manualSources.length,
        failingCount: manualSources.filter(
          (s) => s.isActive && ((s.consecutiveFailures ?? 0) > 0 || Boolean(s.lastError))
        ).length,
      });
    }

    return groups;
  }

  isGroupExpanded(publisherId: string): boolean {
    return !this.collapsedGroupIds.has(publisherId);
  }

  toggleGroup(publisherId: string): void {
    if (this.collapsedGroupIds.has(publisherId)) {
      this.collapsedGroupIds.delete(publisherId);
    } else {
      this.collapsedGroupIds.add(publisherId);
    }
  }

  expandAllGroups(): void {
    this.collapsedGroupIds.clear();
  }

  collapseAllGroups(): void {
    this.collapsedGroupIds = new Set(this.groupedSources.map((g) => g.publisherId));
  }

  hasPublisherOption(publisherId: string): boolean {
    return this.publishers.some((p) => p.id === publisherId);
  }

  async ngOnInit(): Promise<void> {
    this.sourcesChangedSub = this.newsService.sourcesChanged$.subscribe(() => {
      void this.loadAll({ silent: true, forceRefresh: true });
    });
    await this.loadAll();
  }

  ngOnDestroy(): void {
    this.sourcesChangedSub?.unsubscribe();
  }

  onGridReady(event: GridReadyEvent<PublisherSource>): void {
    this.gridApi = event.api;
    queueMicrotask(() => {
      this.gridDisplayedCount = event.api.getDisplayedRowCount();
      this.cdr.detectChanges();
    });
  }

  onModelUpdated(event: ModelUpdatedEvent<PublisherSource>): void {
    const count = event.api.getDisplayedRowCount();
    if (count === this.gridDisplayedCount) return;
    queueMicrotask(() => {
      this.gridDisplayedCount = count;
      this.cdr.detectChanges();
    });
  }

  resetFilters(): void {
    this.quickFilterText = '';
    this.gridApi?.setFilterModel(null);
    this.gridApi?.setGridOption('quickFilterText', '');
  }

  scrollTableBy(deltaX: number): void {
    const viewport = document.querySelector<HTMLElement>(
      '.sources-ag-grid .ag-center-cols-viewport'
    );
    if (!viewport) return;
    viewport.scrollBy({ left: deltaX, behavior: 'smooth' });
  }

  private refreshGrid(): void {
    this.sources = [...this.sources];
    queueMicrotask(() => {
      this.gridApi?.refreshCells({ force: true });
      this.gridDisplayedCount = this.gridApi?.getDisplayedRowCount() ?? this.sources.length;
      this.cdr.detectChanges();
    });
  }

  async loadAll(options: { silent?: boolean; forceRefresh?: boolean } = {}): Promise<void> {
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
        const forceRefresh = Boolean(options.forceRefresh);
        const [pubs, srcs, contentTypes] = await Promise.all([
          this.newsService.fetchPublishers({ forceRefresh }),
          this.newsService.fetchSources({ forceRefresh }),
          this.newsService.fetchContentTypes({ forceRefresh }),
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
        this.refreshGrid();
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

  closeEditor(): void {
    this.selectedSource = null;
    this.editTestPreview = null;
    this.cdr.detectChanges();
  }

  populateEditor(src: PublisherSource): void {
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
    if (this.connectOpen && this.newSourcePreset === 'youtube_channel') {
      this.connectOpen = false;
      return;
    }
    this.connectOpen = true;
    this.manualOpen = false;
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
    this.testingNew = true;
    this.newTestPreview = null;
    this.cdr.detectChanges();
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
      this.testingNew = false;
      this.cdr.detectChanges();
    }
  }

  async overrideAndRetestNewSource(): Promise<void> {
    this.newOverrideRobotsTxt = true;
    await this.testNewSource();
  }

  async saveNewSource(): Promise<void> {
    this.savingNew = true;
    this.cdr.detectChanges();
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
          this.newAutoSyncEnabled &&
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
      this.newAutoSyncEnabled = true;
      this.newOverrideRobotsTxt = false;
      this.newTestPreview = null;
      this.connectOpen = false;
      this.snack.open(syncMsg, 'OK', { duration: 3500 });
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed saving source', 'Close', {
        duration: 4500,
      });
    } finally {
      this.savingNew = false;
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
      this.refreshGrid();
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
    this.gridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
    try {
      await this.newsService.deleteSource(src.id);
      this.sources = this.sources.filter((item) => item.id !== src.id);
      if (this.selectedSource?.id === src.id) {
        this.selectedSource = null;
        this.editTestPreview = null;
      }
      this.refreshGrid();
      this.snack.open(`Deleted source "${src.title}".`, 'OK', { duration: 3000 });
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed deleting source', 'Close', {
        duration: 4500,
      });
    } finally {
      this.deletingSourceId = null;
      this.gridApi?.refreshCells({ force: true });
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
      this.manualOpen = false;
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
    this.gridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
    try {
      const res = await this.newsService.syncSourceNow(src.id);
      this.snack.open(
        `Sync complete: ${res.published} published, ${res.queued} queued, ${res.duplicates} dupes skipped.`,
        'OK',
        { duration: 4000 }
      );
      await this.loadAll({ silent: true, forceRefresh: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Sync failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.syncingSourceId = null;
      this.gridApi?.refreshCells({ force: true });
      this.cdr.detectChanges();
    }
  }

  async syncDueNow(): Promise<void> {
    if (this.syncingAll || this.syncingSourceId) return;
    this.syncingAll = true;
    this.gridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
    try {
      const res = await this.newsService.syncAllDueSources();
      this.snack.open(
        `Synced ${res.sourcesSynced}/${res.sourcesChecked} source(s): ${res.totalPublished} published, ${res.totalQueued} queued.`,
        'OK',
        { duration: 4000 }
      );
      await this.loadAll({ silent: true, forceRefresh: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Bulk sync failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.syncingAll = false;
      this.gridApi?.refreshCells({ force: true });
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

  async retryValidateSource(src: PublisherSource): Promise<void> {
    this.retryingSourceId = src.id;
    this.gridApi?.refreshCells({ force: true });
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
      this.gridApi?.refreshCells({ force: true });
      this.cdr.detectChanges();
    }
  }

  async toggleAutoSync(src: PublisherSource): Promise<void> {
    const nextAuto = !src.autoSyncEnabled;
    try {
      await this.newsService.updateSource(src.id, { autoSyncEnabled: nextAuto });
      this.snack.open(
        nextAuto
          ? `Enabled automated cron sync for "${src.title}".`
          : `Switched "${src.title}" to Manual Only — run it anytime via Sync Now.`,
        'OK',
        { duration: 3500 }
      );
      await this.loadAll({ silent: true, forceRefresh: true });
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
