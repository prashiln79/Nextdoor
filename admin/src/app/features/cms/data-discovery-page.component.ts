import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  OnInit,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatExpansionModule } from '@angular/material/expansion';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { RouterLink } from '@angular/router';
import { AgGridAngular } from 'ag-grid-angular';
import type { ColDef, GridApi, GridReadyEvent, RowSelectionOptions } from 'ag-grid-community';
import {
  AdminActionButtonsCellComponent,
  AdminAutoGridHeightDirective,
  GOA_AG_GRID_THEME,
  GOA_DEFAULT_COL_DEF,
  GOA_PAGINATION_PAGE_SIZE,
  GOA_PAGINATION_SIZE_SELECTOR,
  createGridPill,
} from '../../shared/components/admin-ag-grid';
import { CmsFoundationService } from '../../core/services/cms-foundation.service';
import {
  GOA_LOCALITIES_SEED,
  resolveCanonicalLocalityId,
  type BusinessProfile,
  type MarketplaceListing,
} from '../../shared';
import {
  buildCmsContentDedupeKeys,
  buildCmsEventSeriesDedupeKeys,
  buildLocalFavDedupeKeys,
  buildMarketplaceDedupeKeys,
  findDuplicateMatch,
} from '../../core/services/admin-firestore-helpers';
import {
  DATA_COLLECTOR_CATALOG,
  buildDiscoveryExistingIndex,
  buildDiscoveryNewsDedupeKeys,
  buildDiscoverySampleJson,
  parseDataDiscoveryJson,
  type DataCollectorId,
  type DataCollectorMeta,
  type DataCollectorMode,
  type DiscoveryExistingIndex,
  type DiscoveryParseSummary,
  type DiscoveryPreviewRow,
} from '../../core/services/data-discovery-engine';

interface ImportExecutionSummary {
  collector: DataCollectorId;
  label: string;
  imported: number;
  skippedDuplicate: number;
  failed: number;
  notes: string[];
}

interface SavedAiSource {
  id: string;
  label: string;
  url: string;
  collector: DataCollectorMode;
}

const AI_SAVED_SOURCES_KEY = 'goa_connect_ai_saved_sources_v1';

@Component({
  selector: 'app-data-discovery-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatButtonModule,
    MatCardModule,
    MatCheckboxModule,
    MatExpansionModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatSnackBarModule,
    MatTabsModule,
    AgGridAngular,
    AdminAutoGridHeightDirective,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="page-stack">
      <div class="page-header">
        <div>
          <h1>Goa Data Discovery &amp; Import Engine</h1>
          <p class="subtitle">
            One unified JSON ingestion hub with multi-collector routing across Local Faves, Goa Events,
            Public Info / Civic Notices, Guides, and Marketplace — reusing Firestore duplicate guards across every collector.
            (News RSS &amp; Publishers remain separate under News Management.)
          </p>
        </div>
        <div class="header-actions">
          <button mat-stroked-button type="button" (click)="reloadExistingIndex(true)" [disabled]="loadingIndex || importing">
            <mat-icon>sync</mat-icon>
            {{ loadingIndex ? 'Refreshing Index...' : 'Refresh Existing Index' }}
          </button>
          <a mat-stroked-button routerLink="/dashboard/cms/content">Content Management</a>
          <a mat-stroked-button routerLink="/dashboard/cms/events">Events Calendar</a>
        </div>
      </div>

      @if (loadingIndex) {
        <mat-progress-bar mode="indeterminate" />
      }

      <!-- Collector Cards -->
      <div class="collector-grid">
        @for (c of collectors; track c.id) {
          <mat-card
            class="collector-card"
            [class.selected]="collectorMode === c.id"
            (click)="selectCollectorFilter(c.id)"
          >
            <div class="collector-head">
              <strong>{{ c.label }}</strong>
              <span class="pill" [class.ok]="c.accentTone === 'ok'" [class.warn]="c.accentTone === 'warn'">
                {{ c.targetCollection }}
              </span>
            </div>
            <p class="muted">{{ c.description }}</p>
            <div class="collector-foot">
              <span class="count-line">
                Existing: <strong>{{ existingCounts[c.id] }}</strong>
                @if (parseSummary.byCollector[c.id].total > 0) {
                  · Parsed: <strong>{{ parseSummary.byCollector[c.id].ready }}</strong> ready
                  ({{ parseSummary.byCollector[c.id].duplicate }} dup)
                }
              </span>
              <button
                mat-button
                color="primary"
                type="button"
                (click)="$event.stopPropagation(); loadSample(c.id)"
              >
                Sample
              </button>
            </div>
          </mat-card>
        }
      </div>

      <!-- Discovery Composer -->
      <mat-card class="composer-card">
        <div class="composer-controls">
          <mat-form-field appearance="outline">
            <mat-label>Collector Mode</mat-label>
            <mat-select [(ngModel)]="collectorMode" (selectionChange)="parseInputJson()">
              <mat-option value="auto">Auto-Detect / Mixed Bundle (Recommended)</mat-option>
              @for (c of collectors; track c.id) {
                <mat-option [value]="c.id">{{ c.label }} ({{ c.targetCollection }})</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Fallback Goa Locality</mat-label>
            <mat-select [(ngModel)]="defaultLocalityId" (selectionChange)="parseInputJson()">
              <mat-option value="all">Auto-Detect from Item Text / Locality Field</mat-option>
              @for (loc of goaLocalities; track loc.id) {
                <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <div class="toggle-col">
            <mat-checkbox [(ngModel)]="publishImmediately">
              Publish / Activate immediately (skip draft where allowed)
            </mat-checkbox>
            <mat-checkbox [(ngModel)]="verifyPublicInfo">
              Mark Public Info notices &amp; Local Faves verified
            </mat-checkbox>
          </div>
        </div>

        <div class="toolbar-row">
          <div class="btn-row">
            <button mat-flat-button color="primary" type="button" (click)="openAiModal()">
              <mat-icon>psychology</mat-icon>
              Discover with AI
            </button>
            <button
              mat-stroked-button
              color="primary"
              type="button"
              (click)="verifyCurrentJsonWithAi()"
              [disabled]="!rawJson.trim() || verifyingWithAi || loadingIndex || importing"
            >
              <mat-icon>{{ verifyingWithAi ? 'hourglass_top' : 'fact_check' }}</mat-icon>
              {{ verifyingWithAi ? 'Verifying with AI...' : 'Verify with AI' }}
            </button>
            <button mat-stroked-button color="primary" type="button" (click)="loadSample('auto')">
              <mat-icon>auto_awesome</mat-icon>
              Load Full Multi-Collector Goa Bundle
            </button>
            <label class="file-btn">
              <input type="file" accept=".json,application/json" (change)="onJsonFileSelected($event)" hidden />
              <span class="mat-mdc-outlined-button mdc-button mdc-button--outlined">
                <mat-icon>upload_file</mat-icon>
                Upload .json File
              </span>
            </label>
            <button
              mat-stroked-button
              color="primary"
              type="button"
              (click)="previewItems()"
              [disabled]="!rawJson.trim() || loadingIndex || importing"
            >
              <mat-icon>{{ loadingIndex ? 'hourglass_top' : 'preview' }}</mat-icon>
              {{ loadingIndex ? 'Checking Firestore...' : 'Preview & Check Duplicates' }}
            </button>
            @if (rawJson.trim()) {
              <button mat-button type="button" (click)="clearJson()">Clear</button>
            }
          </div>

          <div class="import-cta">
            @if (parseSummary.totalParsed > 0) {
              <span class="summary-chip ok">{{ parseSummary.readyCount }} Ready</span>
              @if (parseSummary.duplicateCount > 0) {
                <span class="summary-chip warn">{{ parseSummary.duplicateCount }} Duplicate (Skipped)</span>
              }
              @if (parseSummary.errorCount > 0) {
                <span class="summary-chip err">{{ parseSummary.errorCount }} Invalid</span>
              }
            }
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="importing || loadingIndex || parseSummary.readyCount === 0"
              (click)="importReadyItems()"
            >
              <mat-icon>{{ importing ? 'hourglass_top' : 'publish' }}</mat-icon>
              {{ importing ? importProgressLabel : 'Import All Ready Items (' + parseSummary.readyCount + ')' }}
            </button>
          </div>
        </div>

        <mat-form-field appearance="outline" class="json-field">
          <mat-label>Paste JSON Array or Multi-Collector Goa Bundle (local_faves, events, public_info, cms_content, marketplace, news)</mat-label>
          <textarea
            matInput
            rows="9"
            [(ngModel)]="rawJson"
            (ngModelChange)="onRawJsonChange()"
            placeholder='{"local_faves": [...], "events": [...], "public_info": [...], "cms_content": [...], "marketplace": [...], "news": [...]}'
          ></textarea>
        </mat-form-field>

        @if (parseError) {
          <div class="error-box">{{ parseError }}</div>
        }

        @if (importResults.length > 0) {
          <div class="results-banner">
            <strong>Last Import Run Summary</strong>
            <div class="results-chips">
              @for (res of importResults; track res.collector) {
                <span class="pill" [class.ok]="res.imported > 0" [class.err]="res.failed > 0">
                  {{ res.label }}: {{ res.imported }} imported
                  @if (res.skippedDuplicate > 0) { · {{ res.skippedDuplicate }} dup skipped }
                  @if (res.failed > 0) { · {{ res.failed }} failed }
                </span>
              }
            </div>
            @for (res of importResults; track res.collector) {
              @for (note of res.notes; track note) {
                <div class="muted note-line">{{ res.label }}: {{ note }}</div>
              }
            }
          </div>
        }
      </mat-card>

      <!-- Unified AG Grid Preview -->
      <mat-card class="grid-card" id="discovery-preview-grid">
        @if (aiStageCounts; as sc) {
          <div class="ai-funnel-bar">
            <span class="ai-funnel-title">AI Discovery Funnel</span>
            <span class="ai-funnel-pill">Returned <strong>{{ sc.returned }}</strong></span>
            <span class="ai-funnel-arrow">→</span>
            <span class="ai-funnel-pill">Parsed <strong>{{ sc.parsed }}</strong></span>
            <span class="ai-funnel-arrow">→</span>
            <span class="ai-funnel-pill">Valid URL <strong>{{ sc.validUrl }}</strong></span>
            <span class="ai-funnel-arrow">→</span>
            <span class="ai-funnel-pill ok">Passed score <strong>{{ sc.passedScore }}</strong></span>
            @if (aiNeedsReviewCount > 0) {
              <span class="ai-funnel-pill warn">Needs review <strong>{{ aiNeedsReviewCount }}</strong></span>
            }
            <span class="ai-funnel-arrow">→</span>
            <span class="ai-funnel-pill ok">Not duplicate <strong>{{ sc.notDuplicate }}</strong></span>
            @if (aiGroundingSourcesCount > 0) {
              <span class="ai-funnel-meta">{{ aiGroundingSourcesCount }} grounding source(s)</span>
            }
            @if (aiFallbackFromGrounded) {
              <span class="ai-funnel-pill warn">Search grounding fell back to ungrounded</span>
            }
          </div>
        }
        <div class="table-toolbar">
          <mat-form-field appearance="outline" class="quick-filter-field">
            <mat-label>Search discovered items, collectors, localities, or duplicate status</mat-label>
            <input
              matInput
              [(ngModel)]="quickFilterText"
              (ngModelChange)="onQuickFilterChanged()"
              placeholder="Filter rows..."
            />
          </mat-form-field>
          <span class="muted">
            Showing <strong>{{ previewRows.length }}</strong> discovered items
            @if (selectedReadyRows.length > 0) {
              · <strong>{{ selectedReadyRows.length }}</strong> selected
            }
          </span>
          @if (selectedReadyRows.length > 0) {
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="importing || loadingIndex"
              (click)="importSelectedRows()"
            >
              <mat-icon>playlist_add_check</mat-icon>
              Import Selected ({{ selectedReadyRows.length }})
            </button>
          }
          <button mat-stroked-button type="button" (click)="resetGridFilters()">
            Reset Filters
          </button>
        </div>

        <ag-grid-angular
          class="ag-theme-quartz discovery-grid"
          appAutoGridHeight
          [theme]="gridTheme"
          [rowData]="previewRows"
          [columnDefs]="columnDefs"
          [defaultColDef]="defaultColDef"
          [rowSelection]="rowSelection"
          [pagination]="true"
          [paginationPageSize]="pageSize"
          [paginationPageSizeSelector]="pageSizeSelector"
          [animateRows]="true"
          [rowHeight]="54"
          (gridReady)="onGridReady($event)"
          (selectionChanged)="onSelectionChanged()"
        />
      </mat-card>
    </div>

    <!-- Centered Row Inspector Modal -->
    @if (inspectedRow; as row) {
      <div class="drawer-backdrop" (click)="inspectedRow = null">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <h2>{{ row.title }}</h2>
              <div class="muted">
                Collector: <strong>{{ row.collectorLabel }}</strong> ({{ row.subTypeLabel }}) ·
                Status: <strong>{{ row.status.toUpperCase() }}</strong>
              </div>
            </div>
            <button mat-icon-button type="button" (click)="inspectedRow = null" aria-label="Close">
              <mat-icon>close</mat-icon>
            </button>
          </div>

          <div class="drawer-body">
            @if (row.error) {
              <div class="error-box">{{ row.error }}</div>
            }
            @if (row.duplicateOf) {
              <div class="warn-box">
                Skipped as duplicate ({{ row.duplicateSource === 'existing' ? 'Already in Firestore' : 'Earlier in JSON batch' }}):
                <strong>{{ row.duplicateOf }}</strong>
              </div>
            }

            <div class="inspect-meta">
              <div><strong>Target Localities:</strong> {{ row.localityDisplay }}</div>
              <div><strong>Category / Tag:</strong> {{ row.categoryLabel }}</div>
              @if (row.dedupeKeys.length > 0) {
                <div><strong>Dedupe Keys:</strong> <code>{{ row.dedupeKeys.join(', ') }}</code></div>
              }
            </div>

            <h3>Normalized Collector Payload</h3>
            <pre class="json-pre">{{ formatPrettyJson(getNormalizedPayload(row)) }}</pre>

            <h3>Raw JSON Input</h3>
            <pre class="json-pre">{{ formatPrettyJson(row.rawEntry) }}</pre>
          </div>

          <div class="drawer-foot">
            @if (row.status === 'ready') {
              <button
                mat-flat-button
                color="primary"
                type="button"
                [disabled]="importing || loadingIndex || isRowImporting(row)"
                (click)="importSingleRow(row, true)"
              >
                <mat-icon>{{ isRowImporting(row) ? 'hourglass_top' : 'publish' }}</mat-icon>
                {{ isRowImporting(row) ? 'Importing...' : 'Import This Item' }}
              </button>
            } @else if (row.status === 'duplicate' && row.duplicateSource === 'existing') {
              <button
                mat-flat-button
                color="primary"
                type="button"
                [disabled]="importing || loadingIndex || isRowImporting(row)"
                (click)="updateDuplicateRow(row, true)"
              >
                <mat-icon>{{ isRowImporting(row) ? 'hourglass_top' : 'sync' }}</mat-icon>
                {{ isRowImporting(row) ? 'Updating...' : 'Update Existing' }}
              </button>
            }
            <button mat-stroked-button type="button" (click)="inspectedRow = null">
              Close
            </button>
          </div>
        </div>
      </div>
    }

    @if (aiModalOpen) {
      <div class="drawer-backdrop" (click)="!aiLoading && closeAiModal()">
        <div class="ai-modal-shell" (click)="$event.stopPropagation()">
          <!-- Fixed Header -->
          <div class="ai-modal-header">
            <div class="ai-modal-title-group">
              <div class="ai-icon-badge">
                <mat-icon>psychology</mat-icon>
              </div>
              <div>
                <h2 class="ai-modal-title">Discover with AI (Gemini)</h2>
                <p class="ai-modal-subtitle">
                  Pick a category and Goa locality to generate verified, schema-validated JSON.
                </p>
              </div>
            </div>
            <button mat-icon-button type="button" [disabled]="aiLoading" (click)="closeAiModal()" aria-label="Close modal">
              <mat-icon>close</mat-icon>
            </button>
          </div>

          <!-- Tabs: Discover vs Convert Raw Text -->
          <div class="ai-modal-body ai-modal-body-tabbed">
            <mat-tab-group [(selectedIndex)]="aiModalTabIndex" animationDuration="120ms">
              <!-- Tab 1: Simplified Discovery -->
              <mat-tab label="Discover">
                <div class="ai-tab-content">
                  <div class="ai-section">
                    <div class="ai-section-label">Category</div>
                    <div class="ai-chip-row">
                      @for (chip of aiCategoryChips; track chip.value) {
                        <button
                          mat-stroked-button
                          type="button"
                          class="ai-preset-btn"
                          [class.ai-preset-tab-active]="aiCollector === chip.value"
                          [disabled]="aiLoading"
                          (click)="selectAiCollector(chip.value)"
                        >
                          {{ chip.label }}
                        </button>
                      }
                    </div>
                  </div>

                  <div class="ai-simple-row">
                    <mat-form-field appearance="outline" subscriptSizing="dynamic" class="ai-locality-field">
                      <mat-label>Goa Locality</mat-label>
                      <mat-select [(ngModel)]="aiLocalityId" (ngModelChange)="buildStructuredAiPrompt()" [disabled]="aiLoading">
                        @for (loc of goaLocalities; track loc.id) {
                          <mat-option [value]="loc.id">{{ loc.name }}</mat-option>
                        }
                      </mat-select>
                    </mat-form-field>

                    <div class="ai-nearby-wrap">
                      <mat-checkbox
                        [checked]="aiLocalityMode !== 'strict'"
                        (change)="onIncludeNearbyChange($event.checked)"
                        [disabled]="aiLoading"
                      >
                        Include nearby areas
                      </mat-checkbox>
                      <span class="ai-helper-text">
                        @if (aiLocalityMode === 'district') {
                          District-wide (preferred locality)
                        } @else if (aiLocalityMode === 'nearby') {
                          Preferred locality + surrounding areas
                        } @else {
                          Strict — selected locality only
                        }
                      </span>
                    </div>
                  </div>

                  <div class="ai-section">
                    <div class="ai-source-head">
                      <label class="ai-section-label" style="margin:0;">Source URL(s) (optional, one per line)</label>
                      <div class="ai-source-actions">
                        <span class="muted" style="font-size:12px;">{{ parsedAiSourceUrls.length }} / 5 URL(s)</span>
                        <button
                          mat-stroked-button
                          type="button"
                          class="ai-mini-btn"
                          [disabled]="aiLoading || parsedAiSourceUrls.length === 0"
                          (click)="saveCurrentUrlsToList()"
                        >
                          Save to list
                        </button>
                        <button
                          mat-stroked-button
                          type="button"
                          class="ai-mini-btn"
                          [disabled]="aiLoading"
                          (click)="aiAddSourceOpen = !aiAddSourceOpen"
                        >
                          {{ aiAddSourceOpen ? 'Close' : '+ Add' }}
                        </button>
                      </div>
                    </div>

                    @if (aiAddSourceOpen) {
                      <div class="ai-add-source-row">
                        <mat-form-field appearance="outline" subscriptSizing="dynamic">
                          <mat-label>Label (optional)</mat-label>
                          <input matInput [(ngModel)]="aiNewSourceLabel" placeholder="e.g. Goa PWD Notices" />
                        </mat-form-field>
                        <mat-form-field appearance="outline" subscriptSizing="dynamic">
                          <mat-label>Source URL</mat-label>
                          <input matInput [(ngModel)]="aiNewSourceUrl" placeholder="https://goa.gov.in/..." />
                        </mat-form-field>
                        <button
                          mat-flat-button
                          color="primary"
                          type="button"
                          class="ai-mini-btn"
                          [disabled]="!isValidHttpUrl(aiNewSourceUrl)"
                          (click)="addSavedAiSource()"
                        >
                          Save
                        </button>
                      </div>
                    }

                    <mat-form-field appearance="outline" class="ai-prompt-field" subscriptSizing="dynamic">
                      <textarea
                        matInput
                        rows="2"
                        [(ngModel)]="aiSourceUrlsText"
                        [disabled]="aiLoading"
                        placeholder="https://goa.gov.in/... (leave blank to search the web automatically)"
                      ></textarea>
                    </mat-form-field>

                    @if (savedAiSources.length > 0) {
                      <div class="ai-saved-sources">
                        <span class="ai-saved-label">Saved sources (click to use):</span>
                        <div class="ai-chip-row">
                          @for (src of savedAiSources; track src.id) {
                            <span
                              class="ai-saved-chip"
                              [class.active]="isSourceUrlSelected(src.url)"
                              [title]="src.url"
                              (click)="toggleSavedAiSource(src)"
                            >
                              <span>{{ src.label }}</span>
                              <button
                                type="button"
                                class="ai-saved-remove"
                                aria-label="Remove saved source"
                                (click)="removeSavedAiSource(src.id, $event)"
                              >
                                ×
                              </button>
                            </span>
                          }
                        </div>
                      </div>
                    }

                    @if (parsedAiSourceUrls.length > 0) {
                      <span class="muted" style="font-size:12px;">
                        Gemini will fetch {{ parsedAiSourceUrls.length }} source page(s) directly and extract structured items from them.
                      </span>
                    }
                  </div>

                  <mat-expansion-panel
                    class="ai-advanced-panel"
                    [expanded]="aiAdvancedOpen"
                    (opened)="aiAdvancedOpen = true"
                    (closed)="aiAdvancedOpen = false"
                  >
                    <mat-expansion-panel-header>
                      <mat-panel-title>Advanced</mat-panel-title>
                      <mat-panel-description>
                        Up to {{ aiItemCount }} items · {{ aiRecency === 'any' ? 'No recency limit' : aiRecency.replace('_', ' ') }}
                      </mat-panel-description>
                    </mat-expansion-panel-header>

                    <div class="ai-advanced-body">
                      <div class="ai-section">
                        <div class="ai-section-label">Quick Presets</div>
                        <div class="ai-chip-row">
                          <button
                            mat-stroked-button
                            type="button"
                            class="ai-preset-btn"
                            [class.ai-preset-tab-active]="aiActivePresetGroup === 'Featured'"
                            [disabled]="aiLoading"
                            (click)="aiActivePresetGroup = 'Featured'"
                          >
                            Featured
                          </button>
                          @for (group of aiPresetGroups; track group.name) {
                            <button
                              mat-stroked-button
                              type="button"
                              class="ai-preset-btn"
                              [class.ai-preset-tab-active]="aiActivePresetGroup === group.name"
                              [disabled]="aiLoading"
                              (click)="aiActivePresetGroup = group.name"
                            >
                              {{ group.name }}
                            </button>
                          }
                        </div>
                        <div class="ai-preset-panel">
                          <div class="ai-chip-row">
                            @for (chip of activePresetList; track chip.label) {
                              <button
                                mat-stroked-button
                                type="button"
                                class="ai-preset-btn"
                                [disabled]="aiLoading"
                                (click)="applyAiQuickPrompt(chip)"
                              >
                                {{ chip.label }}
                              </button>
                            }
                          </div>
                        </div>
                      </div>

                      <div class="ai-builder-box">
                        <div class="ai-builder-head">
                          <span class="ai-section-label" style="margin:0;">Discovery Settings</span>
                          <button
                            mat-stroked-button
                            color="primary"
                            type="button"
                            class="ai-build-btn"
                            [disabled]="aiLoading"
                            (click)="buildStructuredAiPrompt()"
                          >
                            <mat-icon>auto_fix_high</mat-icon>
                            Rebuild Prompt
                          </button>
                        </div>

                        <div class="ai-form-grid">
                          <mat-form-field appearance="outline" subscriptSizing="dynamic">
                            <mat-label>Maximum Items</mat-label>
                            <mat-select [(ngModel)]="aiItemCount" (ngModelChange)="buildStructuredAiPrompt()" [disabled]="aiLoading">
                              <mat-option [value]="3">Up to 3 items</mat-option>
                              <mat-option [value]="5">Up to 5 items</mat-option>
                              <mat-option [value]="8">Up to 8 items</mat-option>
                              <mat-option [value]="12">Up to 12 items</mat-option>
                            </mat-select>
                          </mat-form-field>

                          <mat-form-field appearance="outline" subscriptSizing="dynamic">
                            <mat-label>Recency / Timeframe</mat-label>
                            <mat-select [(ngModel)]="aiRecency" (ngModelChange)="buildStructuredAiPrompt()" [disabled]="aiLoading">
                              <mat-option value="any">No limit / Evergreen</mat-option>
                              <mat-option value="last_24h">Last 24 hours</mat-option>
                              <mat-option value="last_7d">Last 7 days</mat-option>
                              <mat-option value="last_30d">Last 30 days</mat-option>
                              <mat-option value="last_90d">Last 90 days</mat-option>
                              <mat-option value="upcoming">Upcoming only</mat-option>
                            </mat-select>
                          </mat-form-field>

                          <mat-form-field appearance="outline" subscriptSizing="dynamic">
                            <mat-label>Locality Matching</mat-label>
                            <mat-select [(ngModel)]="aiLocalityMode" (ngModelChange)="buildStructuredAiPrompt()" [disabled]="aiLoading">
                              <mat-option value="nearby">Preferred — include nearby areas</mat-option>
                              <mat-option value="strict">Strict — selected locality only</mat-option>
                              <mat-option value="district">District-wide</mat-option>
                            </mat-select>
                          </mat-form-field>

                          <mat-form-field appearance="outline" subscriptSizing="dynamic">
                            <mat-label>Evidence Requirement</mat-label>
                            <mat-select [(ngModel)]="aiEvidenceMode" (ngModelChange)="buildStructuredAiPrompt()" [disabled]="aiLoading">
                              <mat-option value="original_required">Original source page required</mat-option>
                              <mat-option value="official_preferred">Official / primary preferred</mat-option>
                              <mat-option value="allow_secondary">Allow credible secondary</mat-option>
                            </mat-select>
                          </mat-form-field>

                          <mat-form-field appearance="outline" subscriptSizing="dynamic">
                            <mat-label>Min Quality Score</mat-label>
                            <mat-select [(ngModel)]="aiMinQualityScore" (ngModelChange)="buildStructuredAiPrompt()" [disabled]="aiLoading">
                              <mat-option [value]="60">60 / 100 (Broad)</mat-option>
                              <mat-option [value]="70">70 / 100 (Balanced)</mat-option>
                              <mat-option [value]="75">75 / 100 (Recommended)</mat-option>
                              <mat-option [value]="85">85 / 100 (Strict)</mat-option>
                            </mat-select>
                          </mat-form-field>
                        </div>

                        <div class="ai-checks-row">
                          <mat-checkbox [(ngModel)]="aiUseGrounding" (ngModelChange)="buildStructuredAiPrompt()" [disabled]="aiLoading">
                            Live Google Search grounding
                          </mat-checkbox>
                          <mat-checkbox [checked]="true" [disabled]="true">
                            Verifiable source URLs (mandatory)
                          </mat-checkbox>
                          <mat-checkbox [(ngModel)]="aiSkipExisting" (ngModelChange)="buildStructuredAiPrompt()" [disabled]="aiLoading">
                            URL + content similarity dedupe
                          </mat-checkbox>
                        </div>
                      </div>

                      <div class="ai-section">
                        <div style="display:flex; justify-content:space-between; align-items:center;">
                          <label class="ai-section-label" style="margin:0;">Final Prompt</label>
                          <span class="muted" style="font-size:12px;">{{ aiPrompt.length }} / 4000 chars</span>
                        </div>
                        <mat-form-field appearance="outline" class="ai-prompt-field" subscriptSizing="dynamic">
                          <textarea
                            matInput
                            rows="8"
                            [(ngModel)]="aiPrompt"
                            [disabled]="aiLoading"
                            placeholder="Your discovery prompt updates here automatically. You can customize it before running."
                          ></textarea>
                        </mat-form-field>
                      </div>
                    </div>
                  </mat-expansion-panel>
                </div>
              </mat-tab>

              <!-- Tab 2: Raw Text Conversion -->
              <mat-tab label="Convert Raw Text">
                <div class="ai-tab-content">
                  <div class="ai-simple-row">
                    <mat-form-field appearance="outline" subscriptSizing="dynamic">
                      <mat-label>Target Category</mat-label>
                      <mat-select [(ngModel)]="aiCollector" [disabled]="aiLoading">
                        @for (chip of aiCategoryChips; track chip.value) {
                          <mat-option [value]="chip.value">{{ chip.label }}</mat-option>
                        }
                      </mat-select>
                    </mat-form-field>

                    <mat-form-field appearance="outline" subscriptSizing="dynamic">
                      <mat-label>Default Goa Locality</mat-label>
                      <mat-select [(ngModel)]="aiLocalityId" [disabled]="aiLoading">
                        @for (loc of goaLocalities; track loc.id) {
                          <mat-option [value]="loc.id">{{ loc.name }}</mat-option>
                        }
                      </mat-select>
                    </mat-form-field>
                  </div>

                  <div class="ai-section">
                    <div style="display:flex; justify-content:space-between; align-items:center;">
                      <label class="ai-section-label" style="margin:0;">Paste Raw Text / Notes / Article</label>
                      <span class="muted" style="font-size:12px;">{{ aiRawText.length }} / 4000 chars</span>
                    </div>
                    <mat-form-field appearance="outline" class="ai-prompt-field" subscriptSizing="dynamic">
                      <textarea
                        matInput
                        rows="10"
                        [(ngModel)]="aiRawText"
                        [disabled]="aiLoading"
                        placeholder="Paste raw text, a WhatsApp forward, directory listing, notice, or article excerpt here to convert it into structured Goa Connect JSON..."
                      ></textarea>
                    </mat-form-field>
                  </div>
                </div>
              </mat-tab>
            </mat-tab-group>

            @if (aiLoading) {
              <div class="ai-status-bar">
                <mat-progress-bar mode="indeterminate" />
                <span class="muted" style="font-size:12px;">Querying Gemini 3.5 Flash-Lite{{ aiModalTabIndex === 0 && aiUseGrounding ? ' with Google Search' : '' }}…</span>
              </div>
            }
            @if (aiError) {
              <div class="error-box">{{ aiError }}</div>
            }
          </div>

          <!-- Fixed Footer -->
          <div class="ai-modal-footer">
            <span class="ai-footer-note">
              <mat-icon>verified_user</mat-icon>
              Nothing is saved to Firestore until you review duplicates &amp; click Import.
            </span>
            <div style="display:flex; gap:8px;">
              <button mat-stroked-button type="button" [disabled]="aiLoading" (click)="closeAiModal()">
                Cancel
              </button>
              <button
                mat-flat-button
                color="primary"
                type="button"
                [disabled]="aiLoading || (aiModalTabIndex === 1 && aiRawText.trim().length < 5)"
                (click)="aiModalTabIndex === 1 ? convertRawTextWithAi() : runAiDiscovery()"
              >
                <mat-icon>{{ aiLoading ? 'hourglass_top' : 'psychology' }}</mat-icon>
                {{
                  aiLoading
                    ? 'Generating JSON…'
                    : aiModalTabIndex === 1
                      ? 'Convert & Preview'
                      : 'Generate & Preview'
                }}
              </button>
            </div>
          </div>
        </div>
      </div>
    }
    @if (aiVerifyModalOpen) {
      <div class="drawer-backdrop" (click)="closeAiVerifyModal()">
        <div class="drawer-modal ai-verify-modal" (click)="$event.stopPropagation()">
          <div class="ai-modal-header">
            <div>
              <h2>AI JSON Verification Report</h2>
              @if (aiVerifyResult) {
                <p class="ai-verify-sub">
                  {{ aiVerifyResult.model }} · {{ aiVerifyResult.verificationSummary.total }} checked ·
                  {{ aiVerifyResult.verificationSummary.verified }} verified ·
                  {{ aiVerifyResult.verificationSummary.needsReview }} review ·
                  {{ aiVerifyResult.verificationSummary.rejected }} rejected
                </p>
              }
            </div>
            <button mat-icon-button type="button" (click)="closeAiVerifyModal()" aria-label="Close">
              <mat-icon>close</mat-icon>
            </button>
          </div>

          <div class="ai-verify-body">
            @if (verifyingWithAi) {
              <div class="ai-verify-loading">
                <mat-icon>hourglass_top</mat-icon>
                <span>Checking schema, categories, localities, and live URLs with Gemini...</span>
              </div>
            } @else if (aiVerifyError) {
              <div class="ai-verify-error">{{ aiVerifyError }}</div>
            } @else if (aiVerifyResult) {
              <div class="ai-verify-summary" [class]="'ai-status-' + aiVerifyResult.overallStatus">
                <strong>{{ aiVerifyResult.overallStatus.replace('_', ' ').toUpperCase() }}</strong>
                <span>{{ aiVerifyResult.summary }}</span>
              </div>

              @if (aiVerifyResult.issues.length > 0) {
                <div class="ai-verify-section">
                  <h3>Findings ({{ aiVerifyResult.issues.length }})</h3>
                  @for (iss of aiVerifyResult.issues; track $index) {
                    <div class="ai-issue-row" [class]="'ai-sev-' + iss.severity">
                      <div class="ai-issue-head">
                        <span class="ai-sev-pill">{{ iss.severity.toUpperCase() }}</span>
                        <strong>{{ iss.itemTitle || iss.collector }}</strong>
                        <span class="ai-issue-field">{{ iss.field }}</span>
                      </div>
                      <div class="ai-issue-msg">{{ iss.message }}</div>
                      @if (iss.suggestion) {
                        <div class="ai-issue-sug">Suggestion: {{ iss.suggestion }}</div>
                      }
                    </div>
                  }
                </div>
              } @else {
                <div class="ai-verify-ok">No schema, category, or locality issues flagged by AI.</div>
              }

              @if (aiVerifyResult.verification.length > 0) {
                <div class="ai-verify-section">
                  <h3>Live URL Checks ({{ aiVerifyResult.verification.length }})</h3>
                  @for (v of aiVerifyResult.verification; track $index) {
                    <div class="ai-url-row">
                      <div class="ai-url-main">
                        <strong>{{ v.title }}</strong>
                        <span class="ai-url-meta">{{ v.collector }} · Score {{ v.score }}/100 · {{ v.status }}</span>
                        @if (v.url) {
                          <div class="ai-url-link">{{ v.url }}</div>
                        }
                      </div>
                      <span class="ai-sev-pill">{{ v.sourceReachable === true ? 'LIVE' : v.sourceReachable === false ? 'DOWN' : 'N/A' }}</span>
                    </div>
                  }
                </div>
              }
            }
          </div>

          <div class="ai-modal-footer">
            <button mat-stroked-button type="button" (click)="closeAiVerifyModal()">Close</button>
            @if (aiVerifyResult?.fixedJsonText) {
              <button mat-flat-button color="primary" type="button" (click)="applyAiFixedJson()">
                <mat-icon>auto_fix_high</mat-icon>
                Apply Fixed JSON
              </button>
            }
          </div>
        </div>
      </div>
    }

  `,
  styles: [
    `
      .page-stack {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .ai-modal-shell {
        width: min(720px, 95vw);
        max-height: 90vh;
        background: #ffffff;
        border-radius: 16px;
        border: 1px solid #e5e7eb;
        box-shadow: 0 24px 64px rgba(15, 23, 42, 0.22);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .ai-modal-body-tabbed {
        padding: 8px 24px 20px;
      }
      .ai-tab-content {
        display: flex;
        flex-direction: column;
        gap: 16px;
        padding-top: 16px;
      }
      .ai-simple-row {
        display: grid;
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        gap: 14px;
        align-items: center;
      }
      @media (max-width: 600px) {
        .ai-simple-row {
          grid-template-columns: 1fr;
        }
      }
      .ai-locality-field {
        width: 100%;
      }
      .ai-nearby-wrap {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .ai-helper-text {
        font-size: 12px;
        color: #6b7280;
        padding-left: 32px;
      }
      .ai-advanced-panel {
        border: 1px solid #e5e7eb;
        border-radius: 12px !important;
        box-shadow: none !important;
        background: #ffffff;
      }
      .ai-advanced-body {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding-top: 6px;
      }
      .ai-source-head {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 8px;
      }
      .ai-source-actions {
        display: flex;
        align-items: center;
        gap: 6px;
      }
      .ai-mini-btn {
        height: 28px !important;
        min-height: 28px !important;
        font-size: 12px !important;
        padding: 0 10px !important;
        line-height: 26px !important;
      }
      .ai-add-source-row {
        display: grid;
        grid-template-columns: minmax(0, 0.8fr) minmax(0, 1.4fr) auto;
        gap: 8px;
        align-items: center;
        padding: 10px;
        border: 1px solid #e5e7eb;
        border-radius: 10px;
        background: #f9fafb;
      }
      @media (max-width: 600px) {
        .ai-add-source-row {
          grid-template-columns: 1fr;
        }
      }
      .ai-saved-sources {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ai-saved-label {
        font-size: 11.5px;
        font-weight: 600;
        color: #64748b;
      }
      .ai-saved-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid #cbd5e1;
        background: #f8fafc;
        color: #1e293b;
        font-size: 12px;
        cursor: pointer;
        user-select: none;
      }
      .ai-saved-chip.active {
        background: #e6f4eb;
        border-color: #16834a;
        color: #0d6538;
        font-weight: 600;
      }
      .ai-saved-remove {
        border: none;
        background: transparent;
        color: #64748b;
        font-size: 15px;
        line-height: 1;
        padding: 0 2px;
        cursor: pointer;
      }
      .ai-saved-remove:hover {
        color: #b91c1c;
      }
      .ai-funnel-bar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 8px;
        padding: 10px 14px;
        border-radius: 10px;
        background: #f8faf8;
        border: 1px solid #dbe4de;
        font-size: 13px;
      }
      .ai-funnel-title {
        font-weight: 700;
        color: #14532d;
        margin-right: 4px;
      }
      .ai-funnel-pill {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        padding: 3px 10px;
        border-radius: 999px;
        background: #eef2ee;
        color: #1e293b;
        font-size: 12.5px;
      }
      .ai-funnel-pill.ok {
        background: #dcfce7;
        color: #14532d;
      }
      .ai-funnel-pill.warn {
        background: #fff3e0;
        color: #a15500;
      }
      .ai-funnel-arrow {
        color: #94a3b8;
        font-weight: 600;
      }
      .ai-funnel-meta {
        margin-left: auto;
        font-size: 12px;
        color: #64748b;
      }
      .ai-two-col {
        display: grid;
        grid-template-columns: minmax(0, 1.05fr) minmax(0, 0.95fr);
        gap: 20px;
        align-items: start;
      }
      .ai-col-left,
      .ai-col-right {
        display: flex;
        flex-direction: column;
        gap: 14px;
        min-width: 0;
      }
      .ai-prompt-field {
        width: 100%;
      }
      .ai-prompt-field textarea {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 13px;
        line-height: 1.55;
      }
      @media (max-width: 840px) {
        .ai-two-col {
          grid-template-columns: 1fr;
        }
      }
      .ai-modal-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
        padding: 18px 24px;
        border-bottom: 1px solid #e5e7eb;
        background: #f9fafb;
      }
      .ai-modal-title-group {
        display: flex;
        align-items: flex-start;
        gap: 12px;
      }
      .ai-icon-badge {
        width: 40px;
        height: 40px;
        border-radius: 12px;
        background: #e6f4eb;
        color: #0d6538;
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .ai-modal-title {
        margin: 0;
        font-size: 19px;
        font-weight: 700;
        color: #111827;
        line-height: 1.3;
      }
      .ai-modal-subtitle {
        margin: 3px 0 0;
        font-size: 13px;
        color: #6b7280;
        line-height: 1.45;
      }
      .ai-modal-body {
        padding: 20px 24px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .ai-section {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ai-section-label {
        font-size: 12px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #4b5563;
      }
      .ai-chip-row {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }
      .ai-preset-tab-active {
        background: #e6f4eb !important;
        color: #0d6538 !important;
        border-color: #16834a !important;
        font-weight: 600;
      }
      .ai-preset-panel {
        margin-top: 6px;
        padding: 10px 12px;
        border: 1px solid #e5e7eb;
        border-radius: 10px;
        background: #ffffff;
      }
      .ai-verify-modal {
        width: min(760px, 100%);
        max-height: 86vh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .ai-verify-sub {
        margin: 4px 0 0;
        font-size: 12px;
        color: #64748b;
      }
      .ai-verify-body {
        padding: 16px 20px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .ai-verify-loading {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 20px;
        color: #475569;
        font-size: 14px;
      }
      .ai-verify-error {
        padding: 12px 14px;
        border-radius: 10px;
        background: #fef2f2;
        border: 1px solid #fecaca;
        color: #991b1b;
        font-size: 13px;
      }
      .ai-verify-summary {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 12px 14px;
        border-radius: 10px;
        border: 1px solid #e2e8f0;
        font-size: 13px;
      }
      .ai-status-verified {
        background: #f0fdf4;
        border-color: #bbf7d0;
        color: #166534;
      }
      .ai-status-needs_review {
        background: #fffbeb;
        border-color: #fde68a;
        color: #92400e;
      }
      .ai-status-issues_found {
        background: #fef2f2;
        border-color: #fecaca;
        color: #991b1b;
      }
      .ai-verify-section h3 {
        margin: 0 0 8px;
        font-size: 14px;
      }
      .ai-issue-row {
        padding: 10px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        margin-bottom: 8px;
        font-size: 13px;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .ai-sev-error {
        border-left: 3px solid #dc2626;
      }
      .ai-sev-warning {
        border-left: 3px solid #d97706;
      }
      .ai-sev-info {
        border-left: 3px solid #2563eb;
      }
      .ai-issue-head {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }
      .ai-sev-pill {
        font-size: 11px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 999px;
        background: #e2e8f0;
        color: #0f172a;
      }
      .ai-issue-field {
        font-family: monospace;
        font-size: 12px;
        color: #475569;
      }
      .ai-issue-sug {
        font-size: 12px;
        color: #166534;
      }
      .ai-verify-ok {
        padding: 12px 14px;
        border-radius: 10px;
        background: #f0fdf4;
        color: #166534;
        font-size: 13px;
      }
      .ai-url-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        margin-bottom: 8px;
      }
      .ai-url-main {
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 2px;
        font-size: 13px;
      }
      .ai-url-meta {
        font-size: 12px;
        color: #64748b;
      }
      .ai-url-link {
        font-size: 12px;
        color: #2563eb;
        word-break: break-all;
      }
      .ai-preset-btn {
        font-size: 12px;
        line-height: 1;
        height: 32px;
        padding: 0 12px;
        border-radius: 999px;
      }
      .ai-builder-box {
        border: 1px solid #e5e7eb;
        border-radius: 12px;
        padding: 16px;
        background: #f9fafb;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .ai-builder-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
      }
      .ai-build-btn {
        height: 34px;
        font-size: 13px;
      }
      .ai-form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }
      @media (max-width: 600px) {
        .ai-form-grid {
          grid-template-columns: 1fr;
        }
      }
      .ai-checks-row {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 4px 12px;
      }
      @media (max-width: 600px) {
        .ai-checks-row {
          grid-template-columns: 1fr;
        }
      }
      .ai-status-bar {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .ai-modal-footer {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 14px 24px;
        border-top: 1px solid #e5e7eb;
        background: #f9fafb;
      }
      .ai-footer-note {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        font-size: 12px;
        color: #6b7280;
      }
      .ai-footer-note mat-icon {
        font-size: 16px;
        width: 16px;
        height: 16px;
        color: #16834a;
      }
      .page-header {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
      }
      .page-header h1 {
        margin: 0;
        font-size: 24px;
        font-weight: 700;
      }
      .subtitle {
        margin: 4px 0 0;
        color: #475569;
        max-width: 820px;
      }
      .header-actions {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
      }
      .collector-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 12px;
      }
      .collector-card {
        padding: 14px;
        cursor: pointer;
        border: 1px solid #e2e8f0;
        display: flex;
        flex-direction: column;
        justify-content: space-between;
        gap: 8px;
        transition: border-color 140ms ease, box-shadow 140ms ease;
      }
      .collector-card.selected {
        border-color: #16834a;
        box-shadow: 0 0 0 2px rgba(22, 131, 74, 0.14);
      }
      .collector-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 8px;
      }
      .collector-foot {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 6px;
      }
      .count-line {
        font-size: 13px;
        color: #334155;
      }
      .composer-card,
      .grid-card {
        padding: 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .composer-controls {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(240px, 1fr));
        gap: 12px;
        align-items: center;
      }
      .toggle-col {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .toolbar-row {
        display: flex;
        flex-wrap: wrap;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
      }
      .btn-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .file-btn {
        cursor: pointer;
      }
      .import-cta {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        align-items: center;
      }
      .json-field {
        width: 100%;
      }
      .json-field textarea {
        font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
        font-size: 13px;
        line-height: 1.45;
      }
      .table-toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        align-items: center;
      }
      .quick-filter-field {
        flex: 1 1 320px;
      }
      .discovery-grid {
        width: 100%;
        min-height: 360px;
      }
      .pill {
        display: inline-flex;
        align-items: center;
        padding: 2px 9px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        background: #eef2ee;
        color: #1e293b;
      }
      .pill.ok,
      .summary-chip.ok {
        background: #dcfce7;
        color: #14532d;
      }
      .pill.warn,
      .summary-chip.warn {
        background: #fff3e0;
        color: #9a3412;
      }
      .pill.err,
      .summary-chip.err {
        background: #fee2e2;
        color: #991b1b;
      }
      .summary-chip {
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 13px;
        font-weight: 600;
      }
      .results-banner {
        background: #f8fafc;
        border: 1px solid #cbd5e1;
        border-radius: 10px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .results-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .note-line {
        font-size: 13px;
      }
      .error-box {
        background: #fef2f2;
        border: 1px solid #fecaca;
        color: #991b1b;
        border-radius: 8px;
        padding: 10px 12px;
      }
      .warn-box {
        background: #fff7ed;
        border: 1px solid #fed7aa;
        color: #9a3412;
        border-radius: 8px;
        padding: 10px 12px;
      }
      .muted {
        color: #64748b;
        margin: 0;
        font-size: 13px;
      }
      .drawer-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.55);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        z-index: 1200;
      }
      .drawer-modal {
        background: #fff;
        border-radius: 14px;
        width: min(860px, 100%);
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        box-shadow: 0 24px 60px rgba(15, 23, 42, 0.25);
      }
      .drawer-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        padding: 16px 20px;
        border-bottom: 1px solid #e2e8f0;
      }
      .drawer-head h2 {
        margin: 0 0 4px;
        font-size: 19px;
      }
      .drawer-body {
        padding: 16px 20px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .drawer-foot {
        padding: 12px 20px;
        border-top: 1px solid #e2e8f0;
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        background: #f8fafc;
      }
      .inspect-meta {
        display: grid;
        gap: 6px;
        background: #f8fafc;
        border-radius: 8px;
        padding: 10px 12px;
        font-size: 14px;
      }
      .json-pre {
        background: #0f172a;
        color: #e2e8f0;
        border-radius: 8px;
        padding: 12px;
        font-size: 12px;
        overflow-x: auto;
        margin: 0;
      }
  `,
  ],
})
export class DataDiscoveryPageComponent implements OnInit {
  private readonly cms = inject(CmsFoundationService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly collectors: readonly DataCollectorMeta[] = DATA_COLLECTOR_CATALOG;
  readonly goaLocalities = [...GOA_LOCALITIES_SEED].sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
  );

  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly pageSize = GOA_PAGINATION_PAGE_SIZE;
  readonly pageSizeSelector = GOA_PAGINATION_SIZE_SELECTOR;
  readonly rowSelection: RowSelectionOptions<DiscoveryPreviewRow> = {
    mode: 'multiRow',
    checkboxes: true,
    headerCheckbox: true,
    enableClickSelection: false,
    isRowSelectable: (node) => node.data?.status === 'ready',
  };

  private gridApi: GridApi<DiscoveryPreviewRow> | null = null;
  private existingIndex: DiscoveryExistingIndex = buildDiscoveryExistingIndex({});
  private readonly importingRowKeys = new Set<string>();
  selectedReadyRows: DiscoveryPreviewRow[] = [];

  collectorMode: DataCollectorMode = 'auto';
  defaultLocalityId = 'all';
  publishImmediately = true;
  verifyPublicInfo = true;
  rawJson = '';
  quickFilterText = '';
  parseError: string | null = null;
  loadingIndex = false;
  importing = false;
  previewFresh = false;
  importProgressLabel = 'Importing...';
  inspectedRow: DiscoveryPreviewRow | null = null;
  aiModalOpen = false;
  aiLoading = false;
  aiError: string | null = null;
  aiStageCounts: {
    returned: number;
    parsed: number;
    validUrl: number;
    passedScore: number;
    notDuplicate: number;
  } | null = null;
  aiNeedsReviewCount = 0;
  aiGroundingSourcesCount = 0;
  aiFallbackFromGrounded = false;

  verifyingWithAi = false;
  aiVerifyModalOpen = false;
  aiVerifyError: string | null = null;
  aiVerifyResult: {
    overallStatus: 'verified' | 'needs_review' | 'issues_found';
    summary: string;
    issues: Array<{
      severity: 'error' | 'warning' | 'info';
      collector: string;
      itemTitle: string;
      field: string;
      message: string;
      suggestion?: string;
    }>;
    fixedJsonText: string | null;
    model: string;
    verification: Array<{
      title: string;
      collector: string;
      url: string | null;
      score: number;
      status: 'verified' | 'needs_review' | 'low_confidence' | 'rejected';
      reasons: string[];
      sourceReachable: boolean | null;
      localityConfirmed: boolean | null;
    }>;
    verificationSummary: {
      total: number;
      verified: number;
      needsReview: number;
      lowConfidence: number;
      rejected: number;
    };
  } | null = null;
  aiCollector: DataCollectorMode = 'auto';
  aiLocalityId = 'loc_in_ga';
  aiItemCount = 12;
  aiRecency: 'last_24h' | 'last_7d' | 'last_30d' | 'last_90d' | 'upcoming' | 'any' = 'any';
  aiLocalityMode: 'strict' | 'nearby' | 'district' = 'nearby';
  aiEvidenceMode: 'original_required' | 'official_preferred' | 'allow_secondary' = 'original_required';
  aiMinQualityScore = 75;
  aiPrompt = '';
  aiRawText = '';
  aiSourceUrlsText = '';
  aiAddSourceOpen = false;
  aiNewSourceLabel = '';
  aiNewSourceUrl = '';
  savedAiSources: SavedAiSource[] = this.loadSavedAiSources();
  aiModalTabIndex = 0;

  get parsedAiSourceUrls(): string[] {
    return this.aiSourceUrlsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => /^https?:\/\/.+/i.test(line))
      .slice(0, 5);
  }

  isValidHttpUrl(raw: string): boolean {
    return /^https?:\/\/[^\s]+$/i.test(raw.trim());
  }

  isSourceUrlSelected(url: string): boolean {
    const target = url.trim().toLowerCase();
    return this.parsedAiSourceUrls.some((u) => u.toLowerCase() === target);
  }

  private loadSavedAiSources(): SavedAiSource[] {
    try {
      const raw = localStorage.getItem(AI_SAVED_SOURCES_KEY);
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? parsed.filter((s) => s?.url && s?.label) : [];
    } catch {
      return [];
    }
  }

  private persistSavedAiSources(): void {
    try {
      localStorage.setItem(AI_SAVED_SOURCES_KEY, JSON.stringify(this.savedAiSources));
    } catch {
      // ignore storage quota errors
    }
  }

  private deriveSourceLabel(url: string): string {
    try {
      const u = new URL(url);
      return u.hostname.replace(/^www\./i, '');
    } catch {
      return url.slice(0, 32);
    }
  }

  addSavedAiSource(): void {
    const url = this.aiNewSourceUrl.trim();
    if (!this.isValidHttpUrl(url)) return;
    if (this.savedAiSources.some((s) => s.url.toLowerCase() === url.toLowerCase())) {
      this.snack.open('Source URL is already in your saved list.', 'OK', { duration: 2500 });
      return;
    }
    const label = this.aiNewSourceLabel.trim() || this.deriveSourceLabel(url);
    this.savedAiSources = [
      ...this.savedAiSources,
      { id: `src_${Date.now()}`, label, url, collector: this.aiCollector },
    ];
    this.persistSavedAiSources();
    this.aiNewSourceLabel = '';
    this.aiNewSourceUrl = '';
    this.aiAddSourceOpen = false;
    this.cdr.detectChanges();
  }

  saveCurrentUrlsToList(): void {
    const urls = this.parsedAiSourceUrls;
    if (urls.length === 0) return;
    let added = 0;
    const next = [...this.savedAiSources];
    for (const url of urls) {
      if (next.some((s) => s.url.toLowerCase() === url.toLowerCase())) continue;
      next.push({
        id: `src_${Date.now()}_${added}`,
        label: this.deriveSourceLabel(url),
        url,
        collector: this.aiCollector,
      });
      added++;
    }
    if (added > 0) {
      this.savedAiSources = next;
      this.persistSavedAiSources();
      this.snack.open(`Saved ${added} source URL(s) to list.`, 'OK', { duration: 2500 });
    } else {
      this.snack.open('All URLs are already saved.', 'OK', { duration: 2500 });
    }
    this.cdr.detectChanges();
  }

  toggleSavedAiSource(src: SavedAiSource): void {
    const current = this.aiSourceUrlsText
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    const exists = current.some((u) => u.toLowerCase() === src.url.toLowerCase());
    if (exists) {
      this.aiSourceUrlsText = current
        .filter((u) => u.toLowerCase() !== src.url.toLowerCase())
        .join('\n');
    } else if (current.length >= 5) {
      this.snack.open('Maximum 5 source URLs can be used at once.', 'OK', { duration: 2500 });
      return;
    } else {
      this.aiSourceUrlsText = [...current, src.url].join('\n');
    }
    this.cdr.detectChanges();
  }

  removeSavedAiSource(id: string, event: Event): void {
    event.stopPropagation();
    this.savedAiSources = this.savedAiSources.filter((s) => s.id !== id);
    this.persistSavedAiSources();
    this.cdr.detectChanges();
  }
  aiAdvancedOpen = false;
  private aiCustomFocus = '';
  aiUseGrounding = true;
  aiSkipExisting = true;
  aiActivePresetGroup = 'Featured';

  readonly aiCategoryChips: ReadonlyArray<{ value: DataCollectorMode; label: string }> = [
    { value: 'auto', label: 'Auto-detect' },
    { value: 'local_faves', label: 'Local Faves' },
    { value: 'events', label: 'Events' },
    { value: 'public_info', label: 'Public Info' },
    { value: 'cms_content', label: 'Guides' },
    { value: 'news', label: 'News & Video' },
    { value: 'marketplace', label: 'Marketplace' },
  ];

  get activePresetList() {
    if (this.aiActivePresetGroup === 'Featured') return this.aiFeaturedPresets;
    return this.aiPresetGroups.find((g) => g.name === this.aiActivePresetGroup)?.presets ?? this.aiFeaturedPresets;
  }
  readonly aiFeaturedPresets: ReadonlyArray<{
    label: string;
    collector: DataCollectorMode;
    localityId: string;
    localityMode?: 'strict' | 'nearby' | 'district';
    recency?: 'last_24h' | 'last_7d' | 'last_30d' | 'last_90d' | 'upcoming' | 'any';
    evidenceMode?: 'original_required' | 'official_preferred' | 'allow_secondary';
    prompt: string;
  }> = [
    {
      label: 'All Types – Full Bundle',
      collector: 'auto',
      localityId: 'loc_in_ga',
      localityMode: 'nearby',
      recency: 'last_7d',
      evidenceMode: 'original_required',
      prompt:
        'Return a balanced multi-collector JSON bundle covering ALL Goa Connect types for this locality: "news" (latest verified articles with sourceUrl & sourceName), "public_info" (official notices & advisories), "events" (upcoming events with startDateIso & venue), "local_faves" (notable businesses, places & services with addresses), "cms_content" (local guides or YouTube travel/culture videos), and "marketplace" (genuine Goa classifieds/listings if available). Omit any collector key that has no qualifying real items.',
    },
    {
      label: 'Goa News – Last 7 Days',
      collector: 'news',
      localityId: 'loc_in_ga',
      recency: 'last_7d',
      evidenceMode: 'original_required',
      prompt: 'Find recent verified Goa news stories covering roads, infrastructure, tourism, and government updates with real sourceUrl and sourceName.',
    },
    {
      label: 'Ponda Civic Notices',
      collector: 'public_info',
      localityId: 'loc_in_ga_sg_ponda',
      localityMode: 'strict',
      recency: 'last_30d',
      evidenceMode: 'official_preferred',
      prompt: 'Find official Goa government, electricity, or water maintenance notices relevant to Ponda with issuing department and helpline.',
    },
    {
      label: 'Cafes & Restaurants – Panaji',
      collector: 'local_faves',
      localityId: 'loc_in_ga_ng_panaji',
      localityMode: 'strict',
      recency: 'any',
      prompt: 'Find well-known cafes, restaurants, and heritage bakeries in Fontainhas and Panaji with exact addresses, services, and descriptions.',
    },
    {
      label: 'Healthcare – South Goa',
      collector: 'local_faves',
      localityId: 'loc_in_ga_sg_margao',
      localityMode: 'district',
      recency: 'any',
      prompt: 'Find clinics, hospitals, and pharmacies in Margao and South Goa using category "healthcare" with addresses and opening hours.',
    },
    {
      label: 'Upcoming Events & Festivals',
      collector: 'events',
      localityId: 'loc_in_ga',
      recency: 'upcoming',
      prompt: 'Find upcoming Goa cultural festivals, music gigs, food fairs, and community workshops with start dates, venues, and descriptions. Exclude past events.',
    },
    {
      label: 'Goa News Videos – YouTube',
      collector: 'news',
      localityId: 'loc_in_ga',
      recency: 'last_30d',
      evidenceMode: 'original_required',
      prompt: 'Find recent YouTube news videos from Goan channels covering local news, tourism, or civic issues with real YouTube watch URLs and sourceName.',
    },
    {
      label: 'North Goa Alerts',
      collector: 'public_info',
      localityId: 'loc_in_ga_ng_calangute',
      localityMode: 'district',
      recency: 'last_7d',
      evidenceMode: 'official_preferred',
      prompt: 'Find recent traffic diversions, beach safety advisories, or planned power/water shutdowns affecting North Goa with official department attribution.',
    },
    {
      label: 'Goa Heritage & Places',
      collector: 'local_faves',
      localityId: 'loc_in_ga',
      recency: 'any',
      prompt: 'Find notable heritage sites, forts, and museums across Goa using categories "heritage" or "museums" with visitor info and opening hours.',
    },
  ];

  readonly aiPresetGroups: ReadonlyArray<{
    name: string;
    presets: ReadonlyArray<{
      label: string;
      collector: DataCollectorMode;
      localityId: string;
      localityMode?: 'strict' | 'nearby' | 'district';
      recency?: 'last_24h' | 'last_7d' | 'last_30d' | 'last_90d' | 'upcoming' | 'any';
      evidenceMode?: 'original_required' | 'official_preferred' | 'allow_secondary';
      prompt: string;
    }>;
  }> = [
    {
      name: 'Local Faves & Places',
      presets: [
        { label: 'Restaurants & Cafes', collector: 'local_faves', localityId: 'loc_in_ga', recency: 'any', prompt: 'Find popular restaurants and cafes with real Goa addresses and services.' },
        { label: 'Local Shops', collector: 'local_faves', localityId: 'loc_in_ga', recency: 'any', prompt: 'Find local retail shops and markets with real Goa locations and descriptions.' },
        { label: 'Local Home Services', collector: 'local_faves', localityId: 'loc_in_ga_ng_mapusa', recency: 'any', prompt: 'Find reliable electricians, plumbers, and mechanics with exact locality and services.' },
        { label: 'Healthcare & Clinics', collector: 'local_faves', localityId: 'loc_in_ga_sg_margao', recency: 'any', prompt: 'Find hospitals, clinics, and diagnostic centres with real addresses.' },
        { label: 'Hotels & Stays', collector: 'local_faves', localityId: 'loc_in_ga', recency: 'any', prompt: 'Find homestays, guesthouses, and hotels across Goa using category "hotels".' },
        { label: 'Tourist Attractions', collector: 'local_faves', localityId: 'loc_in_ga', recency: 'any', prompt: 'Find notable beaches, viewpoints, waterfalls, and attractions in Goa.' },
        { label: 'Government Services', collector: 'local_faves', localityId: 'loc_in_ga', recency: 'any', prompt: 'Find key Goa government offices and public services using category "public_services".' },
      ],
    },
    {
      name: 'News & YouTube',
      presets: [
        { label: 'Ponda Local News', collector: 'news', localityId: 'loc_in_ga_sg_ponda', localityMode: 'strict', recency: 'last_7d', prompt: 'Find recent verified news articles directly concerning Ponda, Goa.' },
        { label: 'North Goa News', collector: 'news', localityId: 'loc_in_ga_ng', localityMode: 'district', recency: 'last_7d', prompt: 'Find recent verified news articles from North Goa.' },
        { label: 'South Goa News', collector: 'news', localityId: 'loc_in_ga_sg', localityMode: 'district', recency: 'last_7d', prompt: 'Find recent verified news articles from South Goa.' },
        { label: 'Government News', collector: 'news', localityId: 'loc_in_ga', recency: 'last_7d', prompt: 'Find recent Goa government, policy, and assembly news with original source URLs.' },
        { label: 'Goa YouTube Channels', collector: 'cms_content', localityId: 'loc_in_ga', recency: 'last_30d', prompt: 'Find recent Goa travel guide and culture YouTube videos with creator sourceAttribution and sourceUrl.' },
        { label: 'Dodamarg News', collector: 'news', localityId: 'loc_in_ga_ng_pernem', localityMode: 'nearby', recency: 'last_30d', prompt: 'Find recent verified news relevant to Dodamarg and Pernem border areas.' },
      ],
    },
    {
      name: 'Public Information',
      presets: [
        { label: 'Electricity Notices', collector: 'public_info', localityId: 'loc_in_ga', recency: 'last_7d', evidenceMode: 'official_preferred', prompt: 'Find official Goa Electricity Department maintenance or outage notices.' },
        { label: 'Water Supply Updates', collector: 'public_info', localityId: 'loc_in_ga', recency: 'last_7d', evidenceMode: 'official_preferred', prompt: 'Find official PWD water supply disruption or restoration notices in Goa.' },
        { label: 'Road Closures', collector: 'public_info', localityId: 'loc_in_ga', recency: 'last_7d', evidenceMode: 'official_preferred', prompt: 'Find recent Goa traffic police diversions and road closure advisories.' },
        { label: 'Government Circulars', collector: 'public_info', localityId: 'loc_in_ga', recency: 'last_30d', evidenceMode: 'official_preferred', prompt: 'Find official Goa government circulars and citizen deadlines.' },
        { label: 'Panchayat Notices', collector: 'public_info', localityId: 'loc_in_ga', recency: 'last_30d', evidenceMode: 'official_preferred', prompt: 'Find local village panchayat or municipal council public notices in Goa.' },
        { label: 'Transport Updates', collector: 'public_info', localityId: 'loc_in_ga', recency: 'last_30d', evidenceMode: 'official_preferred', prompt: 'Find KTCL bus, ferry, or Konkan Railway schedule and service advisories for Goa.' },
      ],
    },
    {
      name: 'Events & Heritage',
      presets: [
        { label: 'Festivals & Jatras', collector: 'events', localityId: 'loc_in_ga', recency: 'upcoming', prompt: 'Find upcoming Goa festivals, Shigmo, Carnival, São João, and village zatras.' },
        { label: 'Music & Cultural Events', collector: 'events', localityId: 'loc_in_ga', recency: 'upcoming', prompt: 'Find upcoming concerts, theatre, art, and cultural events in Goa.' },
        { label: 'Sports Events', collector: 'events', localityId: 'loc_in_ga', recency: 'upcoming', prompt: 'Find upcoming football, marathon, and sports events in Goa.' },
        { label: 'Temples & Churches', collector: 'cms_content', localityId: 'loc_in_ga', recency: 'any', prompt: 'Create accurate local guides for historic Goan temples, churches, and heritage landmarks.' },
        { label: 'Restaurants, Bakeries & Food', collector: 'cms_content', localityId: 'loc_in_ga_ng_panaji', recency: 'any', prompt: 'Create local guides on traditional Goan fish thalis, bakeries, and coastal walks.' },
        { label: 'Village Attractions', collector: 'cms_content', localityId: 'loc_in_ga', recency: 'any', prompt: 'Create short guides on quieter Goan villages, backwaters, and hidden gems.' },
      ],
    },
    {
      name: 'Marketplace',
      presets: [
        { label: 'Used Vehicles', collector: 'marketplace', localityId: 'loc_in_ga', recency: 'last_30d', prompt: 'Create sample used scooter, bike, or car listings in Goa with realistic INR prices.' },
        { label: 'Furniture', collector: 'marketplace', localityId: 'loc_in_ga_sg_margao', recency: 'last_30d', prompt: 'Create sample household furniture listings in Goa with realistic INR prices.' },
        { label: 'Electronics', collector: 'marketplace', localityId: 'loc_in_ga_ng_panaji', recency: 'last_30d', prompt: 'Create sample electronics listings in Goa with realistic INR prices.' },
        { label: 'Free Items', collector: 'marketplace', localityId: 'loc_in_ga', recency: 'last_30d', prompt: 'Create sample free giveaway community items in Goa (priceInr: 0).' },
      ],
    },
  ];

  private defaultRecencyForCollector(
    collector: DataCollectorMode
  ): 'last_24h' | 'last_7d' | 'last_30d' | 'last_90d' | 'upcoming' | 'any' {
    if (collector === 'local_faves' || collector === 'cms_content' || collector === 'auto') {
      return 'any';
    }
    if (collector === 'events') return 'upcoming';
    if (collector === 'news') return 'last_7d';
    return 'last_30d';
  }

  selectAiCollector(collector: DataCollectorMode): void {
    this.aiCollector = collector;
    this.aiRecency = this.defaultRecencyForCollector(collector);
    this.aiCustomFocus = '';
    this.buildStructuredAiPrompt();
  }

  onIncludeNearbyChange(checked: boolean): void {
    this.aiLocalityMode = checked ? 'nearby' : 'strict';
    this.buildStructuredAiPrompt();
  }

  openAiModal(): void {
    this.aiError = null;
    this.aiModalTabIndex = 0;
    this.aiAdvancedOpen = false;
    this.aiCollector = this.collectorMode;
    this.aiLocalityId = this.defaultLocalityId || 'loc_in_ga';
    this.aiItemCount = 12;
    this.aiLocalityMode = 'nearby';
    this.aiRecency = this.defaultRecencyForCollector(this.aiCollector);
    this.aiCustomFocus = '';
    this.buildStructuredAiPrompt();
    this.aiModalOpen = true;
    this.cdr.detectChanges();
  }

  closeAiModal(): void {
    if (this.aiLoading) return;
    this.aiModalOpen = false;
    this.aiError = null;
    this.cdr.detectChanges();
  }

  async verifyCurrentJsonWithAi(): Promise<void> {
    if (this.verifyingWithAi || !this.rawJson.trim()) return;
    this.verifyingWithAi = true;
    this.aiVerifyError = null;
    this.aiVerifyResult = null;
    this.aiVerifyModalOpen = true;
    this.cdr.detectChanges();
    try {
      const res = await this.cms.verifyJsonWithAi({
        jsonText: this.rawJson.trim(),
        targetCollector: this.collectorMode,
      });
      this.aiVerifyResult = res;
    } catch (err) {
      this.aiVerifyError = err instanceof Error ? err.message : 'AI verification failed.';
    } finally {
      this.verifyingWithAi = false;
      this.cdr.detectChanges();
    }
  }

  closeAiVerifyModal(): void {
    if (this.verifyingWithAi) return;
    this.aiVerifyModalOpen = false;
    this.cdr.detectChanges();
  }

  applyAiFixedJson(): void {
    if (!this.aiVerifyResult?.fixedJsonText) return;
    this.rawJson = this.aiVerifyResult.fixedJsonText;
    this.aiVerifyModalOpen = false;
    this.snack.open('Applied AI-fixed JSON. Click "Preview & Check Duplicates" to inspect.', 'OK', {
      duration: 4000,
    });
    this.cdr.detectChanges();
  }

  applyAiQuickPrompt(chip: {
    collector: DataCollectorMode;
    localityId: string;
    localityMode?: 'strict' | 'nearby' | 'district';
    recency?: 'last_24h' | 'last_7d' | 'last_30d' | 'last_90d' | 'upcoming' | 'any';
    evidenceMode?: 'original_required' | 'official_preferred' | 'allow_secondary';
    prompt: string;
  }): void {
    this.aiCollector = chip.collector;
    this.aiLocalityId = chip.localityId;
    if (chip.localityMode) this.aiLocalityMode = chip.localityMode;
    if (chip.recency) this.aiRecency = chip.recency;
    if (chip.evidenceMode) this.aiEvidenceMode = chip.evidenceMode;
    this.aiCustomFocus = chip.prompt;
    this.buildStructuredAiPrompt();
  }

  buildStructuredAiPrompt(): void {
    const locMeta = this.goaLocalities.find((l) => l.id === this.aiLocalityId);
    const locName = locMeta?.name ?? 'Goa';
    const collectorMap: Record<DataCollectorMode, string> = {
      auto: 'items across all matching Goa Connect types (news, public_info, events, local_faves, cms_content, marketplace)',
      local_faves: 'verified local businesses, cafes, shops, services, or attractions',
      events: 'upcoming cultural events, festivals, meetups, or workshops',
      public_info: 'official government notices, civic updates, or public safety advisories',
      cms_content: 'local guides or editorial stories (include YouTube video links if relevant)',
      news: 'verified local news articles or YouTube news videos',
      marketplace: 'sample Goa For Sale & Free marketplace listings',
    };
    const recencyMap: Record<typeof this.aiRecency, string> = {
      last_24h: 'published or updated in the last 24 hours',
      last_7d: 'published or updated in the last 7 days',
      last_30d: 'published or updated in the last 30 days',
      last_90d: 'published or updated in the last 90 days',
      upcoming: 'upcoming future dates only (exclude past/expired events)',
      any: 'evergreen or currently active/open',
    };
    const modeLabel =
      this.aiLocalityMode === 'strict'
        ? `STRICT — only items located in or directly affecting ${locName}`
        : this.aiLocalityMode === 'nearby'
          ? `NEARBY — ${locName} and immediately surrounding areas`
          : `DISTRICT-WIDE — matching district covering ${locName}`;

    const lines = [
      `Find up to ${this.aiItemCount} ${collectorMap[this.aiCollector]} for ${locName} (localityId: "${this.aiLocalityId}"), Goa, India. Return fewer if fewer genuinely qualify.`,
      `Timeframe: ${recencyMap[this.aiRecency]}.`,
      `Locality matching: ${modeLabel}.`,
      `Evidence requirement: ${this.aiEvidenceMode.replace(/_/g, ' ')} (min score ${this.aiMinQualityScore}/100).`,
      'Mandatory rule: include only real, verifiable http(s) URLs. Never fabricate URLs, phone numbers, dates, or reference numbers.',
    ];
    if (this.aiSkipExisting) {
      lines.push('Deduplication rule: avoid repeating already-imported URLs or near-duplicate stories.');
    }
    const rawTrimmed = this.aiPrompt.trim();
    if (!this.aiCustomFocus && rawTrimmed && !rawTrimmed.startsWith('Find ')) {
      this.aiCustomFocus = rawTrimmed;
    }
    if (this.aiCustomFocus) {
      lines.push(`Focus: ${this.aiCustomFocus}`);
    }
    this.aiPrompt = lines.join('\n');
    this.aiError = null;
    this.cdr.detectChanges();
  }

  async runAiDiscovery(): Promise<void> {
    if (this.aiLoading) return;
    if (this.aiPrompt.trim().length < 5) {
      this.buildStructuredAiPrompt();
    }
    if (this.aiPrompt.trim().length < 5) return;
    this.aiLoading = true;
    this.aiError = null;
    this.cdr.detectChanges();
    try {
      const locMeta = this.goaLocalities.find((l) => l.id === this.aiLocalityId);
      const ancestorNodes = (locMeta?.ancestors ?? [])
        .map((id) => this.goaLocalities.find((l) => l.id === id))
        .filter((l): l is NonNullable<typeof l> => Boolean(l));
      const talukaNode =
        locMeta?.level === 'taluka'
          ? locMeta
          : ancestorNodes.find((l) => l.level === 'taluka');
      const districtNode =
        locMeta?.level === 'district'
          ? locMeta
          : ancestorNodes.find((l) => l.level === 'district');
      const sourceUrls = this.parsedAiSourceUrls;
      const res = await this.cms.discoverWithAi({
        prompt: this.aiPrompt.trim(),
        targetCollector: this.aiCollector,
        useSearchGrounding: sourceUrls.length > 0 ? false : this.aiUseGrounding,
        sourceUrls: sourceUrls.length > 0 ? sourceUrls : undefined,
        localityMode: this.aiLocalityMode,
        localityId: this.aiLocalityId,
        localityName: locMeta?.name,
        talukaName: talukaNode?.name,
        districtName: districtNode?.name,
        recency: this.aiRecency === 'any' ? undefined : this.aiRecency,
        maxItems: this.aiItemCount,
        evidenceMode: this.aiEvidenceMode,
        minQualityScore: this.aiMinQualityScore,
      });
      this.rawJson = res.jsonText;
      this.collectorMode = this.aiCollector;
      this.aiStageCounts = res.stageCounts ?? null;
      this.aiNeedsReviewCount =
        (res.verificationSummary?.needsReview ?? 0) +
        (res.verificationSummary?.lowConfidence ?? 0);
      this.aiGroundingSourcesCount = res.groundingSources?.length ?? 0;
      this.aiFallbackFromGrounded = Boolean(res.fallbackFromGrounded);
      this.aiModalOpen = false;
      const vs = res.verificationSummary;
      const verText = vs
        ? ` · ${vs.verified} verified, ${vs.needsReview} needs review, ${vs.rejected} rejected`
        : '';
      this.snack.open(
        `AI generated JSON (${res.model}${res.grounded ? ' + web search' : ''})${verText}`,
        'OK',
        { duration: 5500 }
      );
      await this.previewItems();
      if (this.aiStageCounts) {
        this.aiStageCounts = {
          ...this.aiStageCounts,
          notDuplicate: Math.max(0, this.parseSummary.totalParsed - this.parseSummary.duplicateCount),
        };
      }
    } catch (err) {
      this.aiError =
        err instanceof Error ? err.message : 'AI discovery failed. Please try again.';
    } finally {
      this.aiLoading = false;
      this.cdr.detectChanges();
    }
  }

  async convertRawTextWithAi(): Promise<void> {
    if (this.aiLoading || this.aiRawText.trim().length < 5) return;
    this.aiLoading = true;
    this.aiError = null;
    this.cdr.detectChanges();
    try {
      const locMeta = this.goaLocalities.find((l) => l.id === this.aiLocalityId);
      const ancestorNodes = (locMeta?.ancestors ?? [])
        .map((id) => this.goaLocalities.find((l) => l.id === id))
        .filter((l): l is NonNullable<typeof l> => Boolean(l));
      const talukaNode =
        locMeta?.level === 'taluka'
          ? locMeta
          : ancestorNodes.find((l) => l.level === 'taluka');
      const districtNode =
        locMeta?.level === 'district'
          ? locMeta
          : ancestorNodes.find((l) => l.level === 'district');
      const res = await this.cms.discoverWithAi({
        prompt: `Convert the following raw text into strict Goa Connect JSON for "${this.aiCollector}" (default localityId: "${this.aiLocalityId}", ${locMeta?.name ?? 'Goa'}):\n\n${this.aiRawText.trim()}`.slice(0, 4000),
        targetCollector: this.aiCollector,
        useSearchGrounding: false,
        localityMode: this.aiLocalityMode,
        localityId: this.aiLocalityId,
        localityName: locMeta?.name,
        talukaName: talukaNode?.name,
        districtName: districtNode?.name,
        maxItems: this.aiItemCount,
        evidenceMode: this.aiEvidenceMode,
        minQualityScore: this.aiMinQualityScore,
      });
      this.rawJson = res.jsonText;
      this.collectorMode = this.aiCollector;
      this.aiStageCounts = res.stageCounts ?? null;
      this.aiNeedsReviewCount =
        (res.verificationSummary?.needsReview ?? 0) +
        (res.verificationSummary?.lowConfidence ?? 0);
      this.aiGroundingSourcesCount = res.groundingSources?.length ?? 0;
      this.aiFallbackFromGrounded = Boolean(res.fallbackFromGrounded);
      this.aiModalOpen = false;
      const vs = res.verificationSummary;
      const verText = vs
        ? ` · ${vs.verified} verified, ${vs.needsReview} needs review, ${vs.rejected} rejected`
        : '';
      this.snack.open(`Converted raw text to JSON (${res.model})${verText}`, 'OK', {
        duration: 5500,
      });
      await this.previewItems();
      if (this.aiStageCounts) {
        this.aiStageCounts = {
          ...this.aiStageCounts,
          notDuplicate: Math.max(0, this.parseSummary.totalParsed - this.parseSummary.duplicateCount),
        };
      }
    } catch (err) {
      this.aiError =
        err instanceof Error ? err.message : 'Raw text conversion failed. Please try again.';
    } finally {
      this.aiLoading = false;
      this.cdr.detectChanges();
    }
  }

  existingCounts: Record<DataCollectorId, number> = {
    local_faves: 0,
    events: 0,
    public_info: 0,
    cms_content: 0,
    marketplace: 0,
    news: 0,
  };

  previewRows: DiscoveryPreviewRow[] = [];
  parseSummary: DiscoveryParseSummary = {
    totalParsed: 0,
    readyCount: 0,
    duplicateCount: 0,
    errorCount: 0,
    byCollector: {
      local_faves: { total: 0, ready: 0, duplicate: 0, error: 0 },
      events: { total: 0, ready: 0, duplicate: 0, error: 0 },
      public_info: { total: 0, ready: 0, duplicate: 0, error: 0 },
      cms_content: { total: 0, ready: 0, duplicate: 0, error: 0 },
      marketplace: { total: 0, ready: 0, duplicate: 0, error: 0 },
      news: { total: 0, ready: 0, duplicate: 0, error: 0 },
    },
  };
  importResults: ImportExecutionSummary[] = [];

  readonly columnDefs: ColDef<DiscoveryPreviewRow>[] = [
    {
      headerName: '#',
      field: 'index',
      width: 76,
      minWidth: 70,
      filter: false,
      valueFormatter: (p) => String((p.value ?? 0) + 1),
    },
    {
      headerName: 'Collector',
      field: 'collectorLabel',
      width: 155,
      minWidth: 140,
      cellRenderer: (p: { data?: DiscoveryPreviewRow }) => {
        const row = p.data;
        if (!row) return '';
        const tone =
          row.collector === 'public_info'
            ? 'warn'
            : row.collector === 'local_faves' || row.collector === 'events'
              ? 'ok'
              : 'neutral';
        return createGridPill(row.collectorLabel, tone);
      },
    },
    {
      headerName: 'Type / Format',
      field: 'subTypeLabel',
      width: 150,
      minWidth: 130,
    },
    {
      headerName: 'Item / Title',
      field: 'title',
      width: 320,
      minWidth: 240,
    },
    {
      headerName: 'Locality',
      field: 'localityDisplay',
      width: 190,
      minWidth: 150,
    },
    {
      headerName: 'Category',
      field: 'categoryLabel',
      width: 155,
      minWidth: 130,
    },
    {
      headerName: 'Discovery Status',
      field: 'status',
      width: 240,
      minWidth: 200,
      cellRenderer: (p: { data?: DiscoveryPreviewRow }) => {
        const row = p.data;
        if (!row) return '';
        if (row.status === 'ready') return createGridPill('Ready to import', 'ok');
        if (row.status === 'duplicate') {
          return createGridPill(
            row.duplicateSource === 'existing' ? 'Duplicate (Firestore)' : 'Duplicate (Batch)',
            'warn'
          );
        }
        return createGridPill(row.error || 'Invalid item', 'err');
      },
    },
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 220,
      minWidth: 205,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (row: DiscoveryPreviewRow) => {
          const actions = [
            {
              label: 'Preview',
              onClick: () => {
                this.inspectedRow = row;
                this.cdr.detectChanges();
              },
            },
          ];
          if (row.status === 'ready') {
            actions.push({
              label: this.isRowImporting(row) ? 'Importing...' : 'Import',
              tone: 'primary',
              flat: true,
              loading: this.isRowImporting(row),
              disabled: this.importing || this.loadingIndex || this.isRowImporting(row),
              onClick: () => {
                void this.importSingleRow(row, false);
              },
            } as any);
          } else if (row.status === 'duplicate' && row.duplicateSource === 'existing') {
            actions.push({
              label: this.isRowImporting(row) ? 'Updating...' : 'Update',
              tone: 'primary',
              loading: this.isRowImporting(row),
              disabled: this.importing || this.loadingIndex || this.isRowImporting(row),
              onClick: () => {
                void this.updateDuplicateRow(row, false);
              },
            } as any);
          }
          return actions;
        },
      },
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.reloadExistingIndex();
  }

  onGridReady(event: GridReadyEvent<DiscoveryPreviewRow>): void {
    this.gridApi = event.api;
    if (this.quickFilterText) {
      this.gridApi.setGridOption('quickFilterText', this.quickFilterText);
    }
    this.onSelectionChanged();
  }

  onSelectionChanged(): void {
    const selected = this.gridApi?.getSelectedRows() ?? [];
    this.selectedReadyRows = selected.filter((r) => r.status === 'ready');
    this.cdr.detectChanges();
  }

  isRowImporting(row: DiscoveryPreviewRow): boolean {
    return this.importingRowKeys.has(row.rowKey);
  }

  async importSelectedRows(): Promise<void> {
    const chosen = this.selectedReadyRows.filter((r) => r.status === 'ready');
    if (chosen.length === 0 || this.importing || this.loadingIndex) return;
    await this.importReadyItems(new Set(chosen.map((r) => r.rowKey)));
  }

  async importSingleRow(row: DiscoveryPreviewRow, closeModalAfter: boolean): Promise<void> {
    if (row.status !== 'ready' || this.importing || this.loadingIndex || this.isRowImporting(row)) {
      return;
    }
    this.importingRowKeys.add(row.rowKey);
    this.gridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
    try {
      await this.importReadyItems(new Set([row.rowKey]));
      if (closeModalAfter) {
        this.inspectedRow = null;
      }
    } finally {
      this.importingRowKeys.delete(row.rowKey);
      this.gridApi?.refreshCells({ force: true });
      this.cdr.detectChanges();
    }
  }

  async updateDuplicateRow(row: DiscoveryPreviewRow, closeModalAfter: boolean): Promise<void> {
    if (
      row.status !== 'duplicate' ||
      row.duplicateSource !== 'existing' ||
      this.importing ||
      this.loadingIndex ||
      this.isRowImporting(row)
    ) {
      return;
    }
    const payload = this.getNormalizedPayload(row) as Record<string, unknown>;
    if (!payload || typeof payload !== 'object') return;

    this.importingRowKeys.add(row.rowKey);
    this.gridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
    try {
      const res = await this.cms.updateExistingDiscoveryRecord({
        collector: row.collector,
        explicitId: row.explicitId,
        matchTitle: row.title,
        patch: payload,
      });
      this.snack.open(
        `Updated existing "${row.title}" in ${res.targetCollection}.`,
        'OK',
        { duration: 3500 }
      );
      if (closeModalAfter) {
        this.inspectedRow = null;
      }
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Update failed',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.importingRowKeys.delete(row.rowKey);
      this.gridApi?.refreshCells({ force: true });
      this.cdr.detectChanges();
    }
  }

  onQuickFilterChanged(): void {
    this.gridApi?.setGridOption('quickFilterText', this.quickFilterText);
  }

  resetGridFilters(): void {
    this.quickFilterText = '';
    this.gridApi?.setGridOption('quickFilterText', '');
    this.gridApi?.setFilterModel(null);
  }

  private existingIndexLoadedAt = 0;
  private readonly INDEX_CACHE_TTL_MS = 5 * 60 * 1000;

  async reloadExistingIndex(force = false): Promise<void> {
    if (
      !force &&
      this.existingIndexLoadedAt > 0 &&
      Date.now() - this.existingIndexLoadedAt < this.INDEX_CACHE_TTL_MS
    ) {
      if (this.rawJson.trim()) {
        this.parseInputJson();
      }
      return;
    }
    this.loadingIndex = true;
    this.cdr.detectChanges();
    try {
      const [businesses, eventsRes, cmsItems, marketplaceListings, newsItems] = await Promise.all([
        this.cms.fetchBusinessesForCms(500).catch(() => [] as BusinessProfile[]),
        this.cms.fetchEvents().catch(() => ({ series: [] as Record<string, unknown>[], occurrences: [] })),
        this.cms.fetchContentList().catch(() => [] as Record<string, unknown>[]),
        this.cms.fetchMarketplaceListingsForCms(500).catch(() => [] as MarketplaceListing[]),
        this.cms.fetchExistingNewsForDedupe(300).catch(() => [] as Record<string, unknown>[]),
      ]);

      const publicInfoCount = cmsItems.filter((item) => {
        const ct = String(item['contentType'] ?? '');
        return (
          ct === 'official_notice' ||
          ct === 'public_alert' ||
          ct === 'service_update' ||
          ct === 'community_update'
        );
      }).length;

      this.existingCounts = {
        local_faves: businesses.length,
        events: eventsRes.series.length,
        public_info: publicInfoCount,
        cms_content: Math.max(0, cmsItems.length - publicInfoCount),
        marketplace: marketplaceListings.length,
        news: newsItems.length,
      };

      this.existingIndex = buildDiscoveryExistingIndex({
        businesses,
        events: eventsRes.series,
        cmsContent: cmsItems,
        marketplaceListings,
        newsItems,
      });
      this.existingIndexLoadedAt = Date.now();

      if (this.rawJson.trim()) {
        this.parseInputJson();
      }
    } finally {
      this.loadingIndex = false;
      this.cdr.detectChanges();
    }
  }

  async previewItems(): Promise<void> {
    if (!this.rawJson.trim() || this.loadingIndex || this.importing) return;
    await this.reloadExistingIndex();
    this.previewFresh = !this.parseError;
    this.cdr.detectChanges();

    if (!this.parseError) {
      this.snack.open(
        `Preview ready: ${this.parseSummary.readyCount} new, ${this.parseSummary.duplicateCount} duplicate(s) skipped, ${this.parseSummary.errorCount} invalid.`,
        'OK',
        { duration: 4000 }
      );
      if (typeof document !== 'undefined') {
        document
          .getElementById('discovery-preview-grid')
          ?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }
    }
  }

  selectCollectorFilter(collectorId: DataCollectorId): void {
    this.collectorMode = this.collectorMode === collectorId ? 'auto' : collectorId;
    if (this.rawJson.trim()) {
      this.previewFresh = false;
      this.parseInputJson();
    }
    this.cdr.detectChanges();
  }

  loadSample(mode: DataCollectorMode): void {
    this.collectorMode = mode;
    this.rawJson = buildDiscoverySampleJson(mode);
    void this.previewItems();
  }

  clearJson(): void {
    this.rawJson = '';
    this.parseError = null;
    this.previewFresh = false;
    this.previewRows = [];
    this.importResults = [];
    this.parseSummary = {
      totalParsed: 0,
      readyCount: 0,
      duplicateCount: 0,
      errorCount: 0,
      byCollector: {
        local_faves: { total: 0, ready: 0, duplicate: 0, error: 0 },
        events: { total: 0, ready: 0, duplicate: 0, error: 0 },
        public_info: { total: 0, ready: 0, duplicate: 0, error: 0 },
        cms_content: { total: 0, ready: 0, duplicate: 0, error: 0 },
        marketplace: { total: 0, ready: 0, duplicate: 0, error: 0 },
        news: { total: 0, ready: 0, duplicate: 0, error: 0 },
      },
    };
    this.cdr.detectChanges();
  }

  onJsonFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;
    if (file.size > 512_000) {
      this.snack.open('JSON file must be 500 KB or smaller.', 'OK', { duration: 4000 });
      input.value = '';
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      this.rawJson = typeof reader.result === 'string' ? reader.result : '';
      this.previewFresh = false;
      void this.previewItems();
    };
    reader.readAsText(file);
    input.value = '';
  }

  onRawJsonChange(): void {
    this.previewFresh = false;
    if (!this.rawJson.trim()) {
      this.clearJson();
      return;
    }
    this.parseInputJson();
  }

  parseInputJson(): void {
    const result = parseDataDiscoveryJson({
      rawJson: this.rawJson,
      mode: this.collectorMode,
      defaultLocalityId: this.defaultLocalityId,
      existingIndex: this.existingIndex,
    });
    this.parseError = result.error;
    this.previewRows = result.rows;
    this.parseSummary = result.summary;
    this.cdr.detectChanges();
  }

  async importReadyItems(targetRowKeys?: ReadonlySet<string>): Promise<void> {
    if (this.importing || this.loadingIndex) return;

    this.importing = true;
    this.importResults = [];
    this.importProgressLabel = 'Verifying duplicates...';
    this.cdr.detectChanges();

    try {
      // Always re-fetch the latest Firestore index right before writing so duplicates cannot slip in
      await this.reloadExistingIndex();
      this.previewFresh = !this.parseError;
      const readyRows = this.previewRows.filter(
        (r) => r.status === 'ready' && (!targetRowKeys || targetRowKeys.has(r.rowKey))
      );
      if (readyRows.length === 0) {
        this.snack.open(
          'No new items to import — all selected entries already exist in Firestore.',
          'OK',
          { duration: 4500 }
        );
        return;
      }

      const byCollector: Record<DataCollectorId, DiscoveryPreviewRow[]> = {
        local_faves: [],
        events: [],
        public_info: [],
        cms_content: [],
        marketplace: [],
        news: [],
      };
      for (const r of readyRows) {
        byCollector[r.collector].push(r);
      }

      const runtimeImportedKeys: Record<DataCollectorId, Map<string, string>> = {
        local_faves: new Map(),
        events: new Map(),
        public_info: new Map(),
        cms_content: new Map(),
        marketplace: new Map(),
        news: new Map(),
      };

      const runs: ImportExecutionSummary[] = [];
      let totalDone = 0;

      // 1. Local Faves (bulk writeBatch)
      if (byCollector.local_faves.length > 0) {
        const res: ImportExecutionSummary = {
          collector: 'local_faves',
          label: 'Local Faves',
          imported: 0,
          skippedDuplicate: this.parseSummary.byCollector.local_faves.duplicate,
          failed: 0,
          notes: [],
        };
        const batchPayloads: Record<string, unknown>[] = [];
        for (const row of byCollector.local_faves) {
          const profile = row.localFavProfile;
          if (!profile) continue;
          const keys = buildLocalFavDedupeKeys({
            id: row.explicitId,
            name: profile.name,
            localityId: resolveCanonicalLocalityId(profile.localityId),
            contactPhone: profile.contactPhone,
          });
          if (findDuplicateMatch(keys, this.existingIndex.localFavKeys, runtimeImportedKeys.local_faves)) {
            res.skippedDuplicate += 1;
            continue;
          }
          for (const k of keys) runtimeImportedKeys.local_faves.set(k, profile.name);
          batchPayloads.push({
            id: row.explicitId,
            name: profile.name,
            category: profile.category,
            description: profile.description,
            serviceAreaText: profile.serviceAreaText,
            address: profile.address,
            services: profile.services,
            localityId: resolveCanonicalLocalityId(profile.localityId),
            contactPhone: profile.contactPhone,
            websiteUrl: profile.websiteUrl,
            openingHours: profile.openingHours,
            logoUrl: profile.logoUrl,
            coverUrl: profile.coverUrl,
          });
        }
        this.importProgressLabel = `Bulk importing ${batchPayloads.length} Local Fave(s)...`;
        this.cdr.detectChanges();
        if (batchPayloads.length > 0) {
          try {
            const out = await this.cms.bulkSaveLocalFavBusinesses(batchPayloads, {
              activateNow: this.publishImmediately,
              verifyNow: this.verifyPublicInfo,
            });
            res.imported = out.createdCount;
            res.failed = out.failedCount;
            res.notes.push(...out.errors);
          } catch (err) {
            res.failed = batchPayloads.length;
            res.notes.push(err instanceof Error ? err.message : 'Local Faves bulk import failed');
          }
        }
        totalDone += byCollector.local_faves.length;
        runs.push(res);
      }

      // 2. Goa Events
      if (byCollector.events.length > 0) {
        const res: ImportExecutionSummary = {
          collector: 'events',
          label: 'Events',
          imported: 0,
          skippedDuplicate: this.parseSummary.byCollector.events.duplicate,
          failed: 0,
          notes: [],
        };
        this.importProgressLabel = `Importing ${byCollector.events.length} event(s)...`;
        this.cdr.detectChanges();
        try {
          const batchPayloads: Record<string, unknown>[] = [];
          for (const row of byCollector.events) {
            if (!row.eventRaw) continue;
            const keys = buildCmsEventSeriesDedupeKeys({
              id: row.explicitId,
              name: row.eventSummary?.name ?? row.title,
              typicalMonth: row.eventSummary?.typicalMonth,
              startDateIso: row.eventSummary?.startDateIso,
            });
            if (findDuplicateMatch(keys, this.existingIndex.eventKeys, runtimeImportedKeys.events)) {
              res.skippedDuplicate += 1;
              continue;
            }
            for (const k of keys) runtimeImportedKeys.events.set(k, row.title);
            batchPayloads.push(row.eventRaw);
          }
          if (batchPayloads.length > 0) {
            const evtOut = await this.cms.importEventsFromJson(batchPayloads);
            res.imported = evtOut.createdCount;
            res.skippedDuplicate += evtOut.skippedDuplicateCount;
            if (evtOut.occurrencesCreatedCount > 0) {
              res.notes.push(`${evtOut.occurrencesCreatedCount} calendar occurrence(s) created.`);
            }
          }
        } catch (err) {
          res.failed = byCollector.events.length;
          res.notes.push(err instanceof Error ? err.message : 'Events import failed');
        }
        totalDone += byCollector.events.length;
        runs.push(res);
      }

      // 3 & 4. Public Info & CMS Content Guides/Stories (bulk writeBatch)
      for (const collectorId of ['public_info', 'cms_content'] as const) {
        const rows = byCollector[collectorId];
        if (rows.length === 0) continue;
        const label = collectorId === 'public_info' ? 'Public Info' : 'Guides & Stories';
        const res: ImportExecutionSummary = {
          collector: collectorId,
          label,
          imported: 0,
          skippedDuplicate: this.parseSummary.byCollector[collectorId].duplicate,
          failed: 0,
          notes: [],
        };
        const batchPayloads: Record<string, unknown>[] = [];
        for (const row of rows) {
          const c = row.cmsPayload;
          if (!c) continue;
          const keys = buildCmsContentDedupeKeys({
            id: c.id,
            title: c.title,
            contentType: c.contentType,
            primaryLocalityId: c.primaryLocalityId,
            localityIds: c.localityIds,
            sourceUrl: c.sourceUrl,
          });
          if (findDuplicateMatch(keys, this.existingIndex.cmsKeys, runtimeImportedKeys[collectorId])) {
            res.skippedDuplicate += 1;
            continue;
          }
          for (const k of keys) runtimeImportedKeys[collectorId].set(k, c.title);
          batchPayloads.push({
            ...(c.id ? { id: c.id } : {}),
            contentType: c.contentType,
            title: c.title,
            summary: c.summary,
            body: c.body,
            mappedFeedCategory: c.mappedFeedCategory,
            language: c.language,
            primaryLocalityId: c.primaryLocalityId,
            localityIds: c.localityIds,
            sourceAttribution: c.sourceAttribution,
            sourceUrl: c.sourceUrl,
            verificationChecklist: c.verificationChecklist,
            templateFields: {
              ...(c.department ? { department: c.department } : {}),
              ...(c.referenceNumber ? { referenceNumber: c.referenceNumber } : {}),
              ...(c.helpline ? { helpline: c.helpline } : {}),
              ...(c.severity ? { severity: c.severity } : {}),
            },
          });
        }
        this.importProgressLabel = `Bulk importing ${batchPayloads.length} ${label} item(s)...`;
        this.cdr.detectChanges();
        if (batchPayloads.length > 0) {
          try {
            const out = await this.cms.bulkSaveCmsContent(batchPayloads, {
              publishImmediately: this.publishImmediately,
              verifyNow: this.verifyPublicInfo,
              label,
            });
            res.imported = out.createdCount;
            res.failed = out.failedCount;
            res.notes.push(...out.errors);
          } catch (err) {
            res.failed = batchPayloads.length;
            res.notes.push(err instanceof Error ? err.message : `${label} bulk import failed`);
          }
        }
        totalDone += rows.length;
        runs.push(res);
      }

      // 5. Marketplace (bulk writeBatch)
      if (byCollector.marketplace.length > 0) {
        const res: ImportExecutionSummary = {
          collector: 'marketplace',
          label: 'Marketplace',
          imported: 0,
          skippedDuplicate: this.parseSummary.byCollector.marketplace.duplicate,
          failed: 0,
          notes: [],
        };
        const batchPayloads: Record<string, unknown>[] = [];
        for (const row of byCollector.marketplace) {
          const listing = row.marketplaceListing;
          if (!listing) continue;
          const keys = buildMarketplaceDedupeKeys({
            id: row.explicitId,
            title: listing.title,
            localityId: resolveCanonicalLocalityId(listing.localityId),
            priceInr: listing.priceInr,
            isFree: listing.isFree,
            description: listing.description,
          });
          if (findDuplicateMatch(keys, this.existingIndex.marketplaceKeys, runtimeImportedKeys.marketplace)) {
            res.skippedDuplicate += 1;
            continue;
          }
          for (const k of keys) runtimeImportedKeys.marketplace.set(k, listing.title);
          batchPayloads.push({
            id: row.explicitId,
            title: listing.title,
            description: listing.description,
            category: listing.category,
            priceInr: listing.priceInr,
            originalPriceInr: listing.originalPriceInr,
            isFree: listing.isFree,
            condition: listing.condition,
            contactPreference: listing.contactPreference,
            localityId: resolveCanonicalLocalityId(listing.localityId),
            media: listing.media,
          });
        }
        this.importProgressLabel = `Bulk importing ${batchPayloads.length} Marketplace listing(s)...`;
        this.cdr.detectChanges();
        if (batchPayloads.length > 0) {
          try {
            const out = await this.cms.bulkSaveMarketplaceListings(batchPayloads, {
              status: this.publishImmediately ? 'active' : 'reserved',
            });
            res.imported = out.createdCount;
            res.failed = out.failedCount;
            res.notes.push(...out.errors);
          } catch (err) {
            res.failed = batchPayloads.length;
            res.notes.push(err instanceof Error ? err.message : 'Marketplace bulk import failed');
          }
        }
        totalDone += byCollector.marketplace.length;
        runs.push(res);
      }

      // 6. News & YouTube Videos (bulk writeBatch + R2 published snapshot rebuild)
      if (byCollector.news.length > 0) {
        const res: ImportExecutionSummary = {
          collector: 'news',
          label: 'News & Video',
          imported: 0,
          skippedDuplicate: this.parseSummary.byCollector.news.duplicate,
          failed: 0,
          notes: [],
        };
        const batchPayloads: Record<string, unknown>[] = [];
        const existingNewsKeys = this.existingIndex.newsKeys ?? new Map<string, string>();
        for (const row of byCollector.news) {
          const item = row.newsPayload;
          if (!item) continue;
          const keys = buildDiscoveryNewsDedupeKeys({
            id: row.explicitId,
            sourceUrl: item.sourceUrl,
            canonicalUrl: item.canonicalUrl,
            headline: item.headline,
            sourceName: item.sourceName,
          });
          if (findDuplicateMatch(keys, existingNewsKeys, runtimeImportedKeys.news)) {
            res.skippedDuplicate += 1;
            continue;
          }
          for (const k of keys) runtimeImportedKeys.news.set(k, item.headline);
          batchPayloads.push(item as unknown as Record<string, unknown>);
        }
        this.importProgressLabel = `Bulk importing ${batchPayloads.length} News / Video item(s)...`;
        this.cdr.detectChanges();
        if (batchPayloads.length > 0) {
          try {
            const out = await this.cms.bulkSaveNewsItems(batchPayloads, {
              publishImmediately: this.publishImmediately,
            });
            res.imported = out.createdCount;
            res.failed = out.failedCount;
            res.notes.push(...out.errors);
          } catch (err) {
            res.failed = batchPayloads.length;
            res.notes.push(err instanceof Error ? err.message : 'News bulk import failed');
          }
        }
        totalDone += byCollector.news.length;
        runs.push(res);
      }

      this.importResults = runs;
      const importedSum = runs.reduce((acc, r) => acc + r.imported, 0);
      const dupSum = runs.reduce((acc, r) => acc + r.skippedDuplicate, 0);
      const failedSum = runs.reduce((acc, r) => acc + r.failed, 0);
      this.snack.open(
        `Discovery import finished: ${importedSum} imported${dupSum ? `, ${dupSum} duplicate(s) skipped` : ''}${failedSum ? `, ${failedSum} failed` : ''}.`,
        'OK',
        { duration: 5000 }
      );
      await this.reloadExistingIndex();
    } finally {
      this.importing = false;
      this.importProgressLabel = 'Importing...';
      this.cdr.detectChanges();
    }
  }

  getNormalizedPayload(row: DiscoveryPreviewRow): unknown {
    return (
      row.localFavProfile ??
      row.eventSummary ??
      row.cmsPayload ??
      row.marketplaceListing ??
      row.newsPayload ??
      row.rawEntry
    );
  }

  formatPrettyJson(val: unknown): string {
    try {
      return JSON.stringify(val, null, 2);
    } catch {
      return String(val ?? '');
    }
  }
}
