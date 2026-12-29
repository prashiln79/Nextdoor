import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AgGridAngular } from 'ag-grid-angular';
import type {
  ColDef,
  GridApi,
  GridReadyEvent,
  ModelUpdatedEvent,
  RowSelectionOptions,
  SelectionChangedEvent,
} from 'ag-grid-community';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import {
  AdminActionButtonsCellComponent,
  AdminAutoGridHeightDirective,
  GOA_AG_GRID_THEME,
  GOA_DATE_FILTER_PARAMS,
  GOA_DEFAULT_COL_DEF,
  createGridPill,
  createNewsHeadlineCell,
  type AdminGridAction,
} from '../../shared/components/admin-ag-grid';
import {
  YouTubeIconComponent,
  formatEpochToLocalDateInput,
  formatEpochToLocalTimeInput,
  fromDatePickerValue,
  getDeterministicPublisherAlertId,
  getDeterministicPublisherEventId,
  inferAlertSeverityFromText,
  inferEventCategoryFromText,
  isExpiredTimestamp,
  isYouTubeSourceRecord,
  resolveEventTimestampFromDate,
  resolveExpiryTimestampFromDate,
  toDatePickerValue,
  type AlertSeverity,
  type EventCategory,
  type EventItem,
  type LocalityAlert,
  type NewsArticle,
  type NewsCategory,
  type Publisher,
} from '../../shared';
import { AdminNewsService } from './admin-news.service';
import {
  EVENT_CATEGORY_OPTIONS,
  GOA_ASSIGNABLE_LOCALITIES,
  NEWS_CATEGORY_OPTIONS,
  formatLocalityLabel,
  formatTimestampSafe,
} from './news-ui-helpers';

@Component({
  selector: 'app-news-import-queue-page',
  standalone: true,
  providers: [provideNativeDateAdapter()],
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatCheckboxModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatIconModule,
    YouTubeIconComponent,
    AgGridAngular,
    AdminAutoGridHeightDirective,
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

    <!-- Queue Quick-Filter Status Strip -->
    @if (!loading) {
      <div class="stats-strip">
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'queued'"
          (click)="setQueueTab('queued')"
        >
          Awaiting Review <strong>{{ statusCount('queued') }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'imported_draft'"
          (click)="setQueueTab('imported_draft')"
        >
          Import Draft <strong>{{ statusCount('imported_draft') }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'rejected'"
          (click)="setQueueTab('rejected')"
        >
          Rejected / Failed <strong>{{ statusCount('rejected') }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'duplicate'"
          (click)="setQueueTab('duplicate')"
        >
          Duplicates <strong>{{ statusCount('duplicate') }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'archived'"
          (click)="setQueueTab('archived')"
        >
          Archived / Ignored <strong>{{ statusCount('archived') }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'all_reviewable'"
          (click)="setQueueTab('all_reviewable')"
        >
          All Non-Published <strong>{{ statusCount('all_reviewable') }}</strong>
        </button>
      </div>
    }

    @if (!loading && (selectedCount() > 0 || pendingBulkAction)) {
      <div class="bulk-action-banner">
        <div class="bulk-left">
          <span class="selected-pill">{{ selectedCount() }} selected</span>
          <div class="btn-row">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="selectedCount() === 0 || busy"
              (click)="requestBulkAction('approve_publish')"
            >
              Bulk Approve &amp; Publish ({{ selectedCount() }})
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
            <button
              mat-flat-button
              color="warn"
              type="button"
              [disabled]="selectedCount() === 0 || busy"
              (click)="requestBulkAction('delete')"
            >
              Bulk Delete ({{ selectedCount() }})
            </button>
            <button mat-button type="button" [disabled]="busy" (click)="clearSelection()">
              Clear
            </button>
          </div>
        </div>

        @if (pendingBulkAction) {
          <div class="confirm-banner">
            <div>
              <strong>
                Confirm {{
                  pendingBulkAction === 'approve_publish'
                    ? 'Bulk Approve & Publish'
                    : pendingBulkAction === 'delete'
                      ? 'Bulk Permanent Delete'
                      : 'Bulk Reject'
                }}
              </strong>
              for {{ selectedCount() }} selected article(s)?
              @if (pendingBulkAction === 'delete') {
                <span class="muted"> (Removes non-published records permanently from the queue.)</span>
              }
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
                <span class="btn-inline">
                  @if (busy) {
                    <mat-spinner diameter="16" class="btn-spinner-light"></mat-spinner>
                    <span>Processing...</span>
                  } @else {
                    <span>Confirm Execute</span>
                  }
                </span>
              </button>
            </div>
          </div>
        }
      </div>
    }

    <ng-template #queueDrawers let-art>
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

            <mat-form-field appearance="outline">
              <mat-label>Hide after Date (optional)</mat-label>
              <input
                matInput
                [matDatepicker]="queueEditExpiresPicker"
                [ngModel]="toDatePickerValue(editDraft.expiresDate)"
                (ngModelChange)="editDraft.expiresDate = fromDatePickerValue($event)"
                (click)="queueEditExpiresPicker.open()"
                placeholder="MM/DD/YYYY"
              />
              <mat-datepicker-toggle matIconSuffix [for]="queueEditExpiresPicker"></mat-datepicker-toggle>
              <mat-datepicker #queueEditExpiresPicker></mat-datepicker>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Hide at Time (optional, default 23:59)</mat-label>
              <input matInput type="time" [(ngModel)]="editDraft.expiresTime" />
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
              <span class="btn-inline">
                @if (busyArticleId === art.id && busyAction === 'approve_publish') {
                  <mat-spinner diameter="16" class="btn-spinner-light"></mat-spinner>
                  <span>Publishing...</span>
                } @else {
                  <span>Save &amp; Approve Publish</span>
                }
              </span>
            </button>
            <button mat-button type="button" [disabled]="busy" (click)="closeDrawers()">
              Close
            </button>
          </div>
        </div>
      }

      <!-- Inline Alert / Civic Advisory Publisher Panel -->
      @if (alertingId === art.id) {
        <div class="editor-box">
          <h3 style="margin: 0 0 10px; font-size: 15px;">
            {{ getAlertForArticle(art.id) ? 'Update Alerts & Civic Advisory' : 'Create Alert & Civic Advisory from News' }}
          </h3>
          <div class="editor-grid">
            <mat-form-field appearance="outline" class="span-2">
              <mat-label>Alert Title (5-140 chars)</mat-label>
              <input matInput [(ngModel)]="alertDraft.title" maxlength="140" />
            </mat-form-field>

            <mat-form-field appearance="outline" class="span-2">
              <mat-label>Advisory Details (10-1000 chars)</mat-label>
              <textarea matInput rows="2" [(ngModel)]="alertDraft.body" maxlength="950"></textarea>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Severity</mat-label>
              <mat-select [(ngModel)]="alertDraft.severity">
                <mat-option value="advisory">Advisory (Info / Schedule)</mat-option>
                <mat-option value="warning">Warning (Disruption / Outage / Road)</mat-option>
                <mat-option value="emergency">Emergency (Urgent Safety Alert)</mat-option>
              </mat-select>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Target Goa Locality</mat-label>
              <mat-select [(ngModel)]="alertDraft.localityId">
                @for (loc of goaLocalities; track loc.id) {
                  <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                }
              </mat-select>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Hide after Date (optional)</mat-label>
              <input
                matInput
                [matDatepicker]="queueAlertExpiresPicker"
                [ngModel]="toDatePickerValue(alertDraft.expiresDate)"
                (ngModelChange)="alertDraft.expiresDate = fromDatePickerValue($event)"
                (click)="queueAlertExpiresPicker.open()"
                placeholder="MM/DD/YYYY"
              />
              <mat-datepicker-toggle matIconSuffix [for]="queueAlertExpiresPicker"></mat-datepicker-toggle>
              <mat-datepicker #queueAlertExpiresPicker></mat-datepicker>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Hide at Time (default 23:59)</mat-label>
              <input matInput type="time" [(ngModel)]="alertDraft.expiresTime" />
            </mat-form-field>
          </div>

          <div style="margin-bottom: 10px;">
            <mat-checkbox [(ngModel)]="alertDraft.approveArticle">
              Also approve &amp; publish this story to Local News feed
            </mat-checkbox>
          </div>

          <div class="btn-row">
            <button
              mat-flat-button
              color="warn"
              type="button"
              [disabled]="busy"
              (click)="publishAsAlert(art)"
            >
              <mat-icon>campaign</mat-icon>
              Publish to Alerts &amp; Civic Advisories
            </button>
            <button mat-stroked-button type="button" [disabled]="busy" (click)="closeDrawers()">
              Cancel
            </button>
          </div>
        </div>
      }

      <!-- Inline Event Publisher Panel -->
      @if (eventingId === art.id) {
        <div class="editor-box">
          <h3 style="margin: 0 0 10px; font-size: 15px;">
            {{ getEventForArticle(art.id) ? 'Update Community Event from News' : 'Create Event from News' }}
          </h3>
          <div class="editor-grid">
            <mat-form-field appearance="outline" class="span-2">
              <mat-label>Event Title (3-140 chars)</mat-label>
              <input matInput [(ngModel)]="eventDraft.title" maxlength="140" />
            </mat-form-field>

            <mat-form-field appearance="outline" class="span-2">
              <mat-label>Event Description (5-2500 chars)</mat-label>
              <textarea matInput rows="2" [(ngModel)]="eventDraft.description" maxlength="2400"></textarea>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Event Category</mat-label>
              <mat-select [(ngModel)]="eventDraft.category">
                @for (ec of eventCategoryOptions; track ec.value) {
                  <mat-option [value]="ec.value">{{ ec.label }}</mat-option>
                }
              </mat-select>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Target Goa Locality</mat-label>
              <mat-select [(ngModel)]="eventDraft.localityId">
                @for (loc of goaLocalities; track loc.id) {
                  <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                }
              </mat-select>
            </mat-form-field>

            <mat-form-field appearance="outline" class="span-2">
              <mat-label>Venue / Location (2-200 chars)</mat-label>
              <input matInput [(ngModel)]="eventDraft.venue" maxlength="200" placeholder="e.g. Kala Academy, Panaji" />
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Start Date *</mat-label>
              <input
                matInput
                [matDatepicker]="queueEventStartPicker"
                [ngModel]="toDatePickerValue(eventDraft.startDate)"
                (ngModelChange)="eventDraft.startDate = fromDatePickerValue($event)"
                (click)="queueEventStartPicker.open()"
                placeholder="MM/DD/YYYY"
              />
              <mat-datepicker-toggle matIconSuffix [for]="queueEventStartPicker"></mat-datepicker-toggle>
              <mat-datepicker #queueEventStartPicker></mat-datepicker>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Start Time (default 09:00)</mat-label>
              <input matInput type="time" [(ngModel)]="eventDraft.startTime" />
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>End Date (optional)</mat-label>
              <input
                matInput
                [matDatepicker]="queueEventEndPicker"
                [ngModel]="toDatePickerValue(eventDraft.endDate)"
                (ngModelChange)="eventDraft.endDate = fromDatePickerValue($event)"
                (click)="queueEventEndPicker.open()"
                placeholder="MM/DD/YYYY"
              />
              <mat-datepicker-toggle matIconSuffix [for]="queueEventEndPicker"></mat-datepicker-toggle>
              <mat-datepicker #queueEventEndPicker></mat-datepicker>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>End Time (optional)</mat-label>
              <input matInput type="time" [(ngModel)]="eventDraft.endTime" />
            </mat-form-field>

            <mat-form-field appearance="outline" class="span-2">
              <mat-label>Cover Image URL (optional)</mat-label>
              <input matInput [(ngModel)]="eventDraft.coverUrl" placeholder="https://..." />
            </mat-form-field>
          </div>

          <div style="margin-bottom: 10px;">
            <mat-checkbox [(ngModel)]="eventDraft.approveArticle">
              Also approve &amp; publish this story to Local News feed
            </mat-checkbox>
          </div>

          <div class="btn-row">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="busy || !eventDraft.title.trim() || !eventDraft.startDate"
              (click)="publishAsEvent(art)"
            >
              <mat-icon>event</mat-icon>
              Publish to Events &amp; Festivals
            </button>
            <button mat-stroked-button type="button" [disabled]="busy" (click)="closeDrawers()">
              Cancel
            </button>
          </div>
        </div>
      }
    </ng-template>

    @if (loading) {
      <div class="center-loader"><mat-spinner diameter="36" /></div>
    } @else {
      @if (viewMode === 'table') {
        <mat-card class="panel table-card">
          <div class="grid-toolbar">
            <input
              type="search"
              class="grid-quick-input"
              [(ngModel)]="quickFilterText"
              placeholder="Quick filter across all columns (headline, publisher, category, locality, validation)..."
            />
            <select
              class="grid-publisher-select"
              [(ngModel)]="publisherFilter"
              (ngModelChange)="applyFilter()"
              aria-label="Filter by publisher"
            >
              <option value="ALL">All Publishers</option>
              @for (pub of availableQueuePublishers; track pub.id) {
                <option [value]="pub.id">{{ pub.name }} ({{ pub.count }})</option>
              }
            </select>
            <span class="muted small-meta">
              Showing <strong>{{ gridDisplayedCount }}</strong> of
              <strong>{{ filtered.length }}</strong> matching
            </span>
            <div class="btn-row">
              @if (hasActiveGridFilters) {
                <button mat-stroked-button type="button" (click)="resetGridFilters()">
                  Reset Filters
                </button>
              }
              <button
                mat-stroked-button
                type="button"
                (click)="toggleSelectAllVisible(!allVisibleSelected())"
                [disabled]="filtered.length === 0"
              >
                {{ allVisibleSelected() ? 'Unselect All' : 'Select All' }}
              </button>
              <button mat-stroked-button type="button" (click)="toggleViewMode()">
                <mat-icon>view_agenda</mat-icon>
                Cards View
              </button>
            </div>
          </div>

          <ag-grid-angular
            class="queue-ag-grid"
            appAutoGridHeight
            [theme]="gridTheme"
            [rowData]="filtered"
            [columnDefs]="queueColDefs"
            [defaultColDef]="defaultColDef"
            [quickFilterText]="quickFilterText"
            [rowSelection]="rowSelectionConfig"
            [pagination]="true"
            [paginationPageSize]="100"
            [paginationPageSizeSelector]="[25, 50, 100, 250]"
            [rowHeight]="142"
            [headerHeight]="50"
            [getRowId]="getArticleRowId"
            (gridReady)="onQueueGridReady($event)"
            (modelUpdated)="onQueueModelUpdated($event)"
            (selectionChanged)="onGridSelectionChanged($event)"
          ></ag-grid-angular>
        </mat-card>

        @if (activeDrawerArticle; as drawerArt) {
          <div class="drawer-backdrop" (click)="closeDrawers()">
            <mat-card class="drawer-modal" (click)="$event.stopPropagation()">
              <div class="drawer-head">
                <div>
                  <div class="muted small-meta">{{ drawerArt.publisherName }}</div>
                  <h2 style="margin: 2px 0 0; font-size: 18px;">{{ drawerArt.title }}</h2>
                </div>
                <button mat-icon-button type="button" (click)="closeDrawers()" aria-label="Close panel">
                  <mat-icon>close</mat-icon>
                </button>
              </div>
              <div class="drawer-body">
                <ng-container
                  [ngTemplateOutlet]="queueDrawers"
                  [ngTemplateOutletContext]="{ $implicit: drawerArt }"
                ></ng-container>
              </div>
            </mat-card>
          </div>
        }
      } @else {
      <mat-card class="filters-card">
        <div class="filters-row" style="justify-content: space-between; align-items: center;">
          <span class="muted small-meta">Showing {{ filtered.length }} article(s)</span>
          <div class="btn-row">
            <button
              mat-stroked-button
              type="button"
              (click)="toggleSelectAllVisible(!allVisibleSelected())"
              [disabled]="filtered.length === 0"
            >
              {{ allVisibleSelected() ? 'Unselect All' : 'Select All' }}
            </button>
            <button mat-stroked-button type="button" (click)="toggleViewMode()">
              <mat-icon>table_chart</mat-icon>
              Table View (AG Grid)
            </button>
          </div>
        </div>
      </mat-card>

      @if (filtered.length === 0) {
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
                    @if (isYouTubeArticle(art)) {
                      <span class="badge yt-badge"><app-youtube-icon [size]="12" /> YouTube</span>
                    } @else {
                      <span class="badge neutral">{{ art.sourceType }}</span>
                    }
                    <span class="badge" [class]="'status-' + art.publishingStatus">
                      {{ art.publishingStatus }}
                    </span>
                    <span class="badge" [class]="'val-' + art.validationStatus">
                      validation: {{ art.validationStatus }}
                    </span>
                    @if (getAlertForArticle(art.id); as linkedAlert) {
                      @if (!linkedAlert.active) {
                        <span class="badge neutral">Alert Deactivated</span>
                      } @else if (isExpired(linkedAlert.expiresAt)) {
                        <span class="badge status-rejected">Alert Expired (Hidden)</span>
                      } @else {
                        <span class="badge verified">
                          Alert: {{ linkedAlert.severity | uppercase }}
                          @if (linkedAlert.expiresAt) {
                            (until {{ formatTime(linkedAlert.expiresAt) }})
                          }
                        </span>
                      }
                    }
                    @if (getEventForArticle(art.id); as linkedEvent) {
                      @if (linkedEvent.status === 'cancelled') {
                        <span class="badge status-rejected">Event Cancelled</span>
                      } @else {
                        <span class="badge verified">
                          Event: {{ linkedEvent.category }} ({{ formatTime(linkedEvent.startAt) }})
                        </span>
                      }
                    }
                    @if (art.expiresAt) {
                      <span class="badge" [class]="isExpired(art.expiresAt) ? 'status-rejected' : 'status-draft'">
                        {{ isExpired(art.expiresAt) ? 'Expired (Hidden)' : 'Hides ' + formatTime(art.expiresAt) }}
                      </span>
                    }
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

            <ng-container
              [ngTemplateOutlet]="queueDrawers"
              [ngTemplateOutletContext]="{ $implicit: art }"
            ></ng-container>

            <!-- Quick Row Actions -->
            <div class="card-actions">
              <button
                mat-flat-button
                color="primary"
                type="button"
                [disabled]="busy"
                (click)="decide(art, 'approve_publish', editingId === art.id)"
              >
                <span class="btn-inline">
                  @if (busyArticleId === art.id && busyAction === 'approve_publish') {
                    <mat-spinner diameter="16" class="btn-spinner-light"></mat-spinner>
                    <span>Publishing...</span>
                  } @else {
                    <span>Approve &amp; Publish</span>
                  }
                </span>
              </button>
              <button
                mat-stroked-button
                color="warn"
                type="button"
                [disabled]="busy"
                (click)="toggleAlertPanel(art)"
              >
                <mat-icon>notifications_active</mat-icon>
                {{ getAlertForArticle(art.id)?.active ? 'Edit Alert' : 'Create Alert / Advisory' }}
              </button>
              @if (getAlertForArticle(art.id)?.active) {
                <button mat-button type="button" [disabled]="busy" (click)="hideLinkedAlert(art)">
                  Hide Alert
                </button>
              }
              <button
                mat-stroked-button
                color="primary"
                type="button"
                [disabled]="busy"
                (click)="toggleEventPanel(art)"
              >
                <mat-icon>event</mat-icon>
                {{ isEventActive(art.id) ? 'Edit Event' : 'Create Event' }}
              </button>
              @if (isEventActive(art.id)) {
                <button mat-button type="button" [disabled]="busy" (click)="cancelLinkedEvent(art)">
                  Cancel Event
                </button>
              }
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
      .btn-inline { display: inline-flex; align-items: center; gap: 6px; }
      .btn-spinner-light { --mdc-circular-progress-active-indicator-color: currentColor; }
      .stats-strip {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 12px;
      }
      .stat-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 7px 14px;
        border-radius: 999px;
        border: 1px solid #d1d5db;
        background: #ffffff;
        color: #1f2937;
        font-size: 13.5px;
        font-weight: 600;
        cursor: pointer;
      }
      .stat-pill.active {
        background: #e6f4eb;
        border-color: #16834a;
        color: #0d6538;
      }
      .bulk-action-banner {
        margin-bottom: 12px;
        padding: 10px 14px;
        border-radius: 10px;
        background: #f0fdf4;
        border: 1px solid #bbf7d0;
      }
      .table-card { padding: 0; overflow: hidden; width: 100%; }
      .grid-toolbar {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        padding: 10px 14px;
        border-bottom: 1px solid #e2e8f0;
        background: #fafcfa;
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
      .grid-publisher-select {
        height: 40px;
        min-width: 190px;
        max-width: 260px;
        padding: 0 12px;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        font-size: 14px;
        background: #ffffff;
        color: #0f172a;
        outline: none;
        cursor: pointer;
      }
      .grid-publisher-select:focus { border-color: #16834a; }
      .queue-ag-grid { width: 100%; height: 520px; display: block; }
      .filters-card { padding: 14px; margin-bottom: 16px; }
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
        max-width: 780px;
        max-height: 90vh;
        overflow-y: auto;
        padding: 20px;
        border-radius: 16px;
        background: #ffffff;
        box-shadow: 0 24px 48px rgba(15, 23, 42, 0.22);
      }
      .drawer-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        padding-bottom: 10px;
        border-bottom: 1px solid #e2e8f0;
      }
      .drawer-body .editor-box { margin-top: 14px; }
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
      .yt-badge {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        background: #fef2f2;
        color: #b91c1c;
        border: 1px solid #fecaca;
      }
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
  readonly eventCategoryOptions = EVENT_CATEGORY_OPTIONS;
  readonly goaLocalities = GOA_ASSIGNABLE_LOCALITIES;
  readonly toDatePickerValue = toDatePickerValue;
  readonly fromDatePickerValue = fromDatePickerValue;

  loading = true;
  busy = false;
  busyArticleId: string | null = null;
  busyAction: string | null = null;
  backfillingLocalities = false;
  articles: NewsArticle[] = [];
  filtered: NewsArticle[] = [];
  publishers: Publisher[] = [];
  linkedAlerts: Record<string, LocalityAlert> = {};
  linkedEvents: Record<string, EventItem> = {};

  searchText = '';
  quickFilterText = '';
  gridDisplayedCount = 0;
  viewMode: 'table' | 'cards' = 'table';
  statusFilter = 'queued';
  publisherFilter = 'ALL';
  private queueGridApi: GridApi<NewsArticle> | null = null;

  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly rowSelectionConfig: RowSelectionOptions = {
    mode: 'multiRow',
    checkboxes: true,
    headerCheckbox: true,
    enableClickSelection: false,
  };
  readonly getArticleRowId = (params: { data: NewsArticle }): string => params.data.id;

  readonly queueColDefs: ColDef<NewsArticle>[] = [
    {
      colId: 'headline',
      headerName: 'Headline',
      field: 'title',
      width: 680,
      minWidth: 500,
      wrapText: true,
      autoHeight: true,
      pinned: typeof window !== 'undefined' && window.innerWidth >= 1600 ? 'left' : undefined,
      filterValueGetter: (p) => {
        const d = p.data;
        if (!d) return '';
        return `${d.title} ${d.publisherName} ${d.sourceType}`.trim();
      },
      tooltipValueGetter: (p) => {
        const d = p.data;
        if (!d) return '';
        const errs = d.validationErrors?.length ? `\n\nValidation: ${d.validationErrors.join(', ')}` : '';
        return `${d.title}\nPublisher: ${d.publisherName} (${d.sourceType})${d.description ? '\n\n' + d.description : ''}${errs}`;
      },
      cellRenderer: (p: { data?: NewsArticle; api?: { onRowHeightChanged: () => void } }) =>
        p.data
          ? createNewsHeadlineCell({
              ...p.data,
              publisherName: p.data.publisherName,
              sourceBadgeLabel: this.isYouTubeArticle(p.data) ? 'YT' : p.data.sourceType,
              sourceBadgeTone: this.isYouTubeArticle(p.data) ? 'yt' : 'neutral',
              onToggleExpand: () => requestAnimationFrame(() => p.api?.onRowHeightChanged()),
            })
          : '',
    },
    {
      headerName: 'Status',
      field: 'publishingStatus',
      width: 145,
      cellRenderer: (p: { value?: string }) => {
        const v = p.value ?? 'queued';
        const tone = v === 'rejected' ? 'err' : v === 'queued' ? 'warn' : 'neutral';
        return createGridPill(v, tone);
      },
    },
    {
      headerName: 'Validation',
      field: 'validationStatus',
      width: 320,
      minWidth: 250,
      wrapText: false,
      filterValueGetter: (p) => {
        const d = p.data;
        if (!d) return '';
        const reasons = [
          ...(d.validationErrors ?? []),
          ...(d.rejectionReason ? [d.rejectionReason] : []),
        ];
        return `${d.validationStatus ?? 'valid'} ${reasons.join(' ')}`.trim();
      },
      tooltipValueGetter: (p) => {
        const d = p.data;
        if (!d) return '';
        const lines = [
          ...(d.validationErrors ?? []),
          ...(d.rejectionReason ? [`Reason: ${d.rejectionReason}`] : []),
        ];
        return lines.join('\n');
      },
      cellRenderer: (p: { data?: NewsArticle; value?: string }) => {
        const d = p.data;
        const v = p.value ?? 'valid';
        const errs = d?.validationErrors ?? [];
        const rejection = d?.rejectionReason?.trim() ?? '';
        const reasons = [...errs, ...(rejection && !errs.includes(rejection) ? [rejection] : [])];
        const label = errs.length > 0 ? `${v} (${errs.length})` : v;
        const tone = v === 'valid' && !rejection ? 'ok' : v === 'valid' ? 'warn' : 'err';

        if (reasons.length === 0) {
          return createGridPill(label, tone);
        }

        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.alignItems = 'flex-start';
        wrap.style.justifyContent = 'center';
        wrap.style.gap = '3px';
        wrap.style.padding = '4px 0';
        wrap.style.minWidth = '0';
        wrap.style.width = '100%';
        wrap.style.lineHeight = '1.25';

        wrap.appendChild(createGridPill(label, tone));

        const reasonEl = document.createElement('div');
        reasonEl.textContent = reasons.join(' · ');
        reasonEl.style.fontSize = '11.5px';
        reasonEl.style.color = tone === 'warn' ? '#92400e' : '#991b1b';
        reasonEl.style.whiteSpace = 'nowrap';
        reasonEl.style.overflow = 'hidden';
        reasonEl.style.textOverflow = 'ellipsis';
        reasonEl.style.maxWidth = '100%';
        wrap.appendChild(reasonEl);

        return wrap;
      },
    },
    {
      headerName: 'Category',
      field: 'categoryLabel',
      width: 205,
      cellRenderer: (p: { value?: string }) => createGridPill(p.value ?? '', 'neutral'),
    },
    {
      headerName: 'Localities',
      minWidth: 185,
      valueGetter: (p) => (p.data ? this.formatLocalities(p.data.localityIds) : ''),
    },
    {
      headerName: 'Source Date',
      field: 'originalPublishedAt',
      width: 215,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(p.value),
    },
    {
      headerName: 'Imported',
      field: 'importedAt',
      sort: 'desc',
      width: 215,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(p.value),
    },
    {
      colId: 'actions',
      headerName: 'Actions',
      width: 315,
      minWidth: 290,
      autoHeight: true,
      sortable: false,
      filter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        wrap: true,
        getActions: (art: NewsArticle): AdminGridAction[] => {
          const isRowBusy = this.busyArticleId === art.id;
          const isAction = (name: string) => isRowBusy && this.busyAction === name;
          return [
            {
              label: isAction('approve_publish') ? 'Publishing...' : 'Approve & Publish',
              tone: 'primary',
              flat: true,
              loading: isAction('approve_publish'),
              disabled: this.busy,
              onClick: () => void this.decide(art, 'approve_publish', this.editingId === art.id),
            },
            {
              label: this.editingId === art.id ? 'Close Edit' : 'Edit Metadata',
              disabled: this.busy,
              onClick: () => this.toggleEdit(art),
            },
            {
              label: this.getAlertForArticle(art.id)?.active ? 'Edit Alert' : 'Alert',
              tone: 'warn',
              disabled: this.busy,
              onClick: () => this.toggleAlertPanel(art),
            },
            {
              label: this.isEventActive(art.id) ? 'Edit Event' : 'Event',
              tone: 'primary',
              disabled: this.busy,
              onClick: () => this.toggleEventPanel(art),
            },
            {
              label: 'Original',
              href: /^https?:\/\//i.test(art.originalUrl) ? art.originalUrl : undefined,
              onClick: /^https?:\/\//i.test(art.originalUrl)
                ? undefined
                : () => this.openOriginal(art.originalUrl),
            },
            {
              label: isAction('reject') ? 'Rejecting...' : 'Reject',
              tone: 'warn',
              loading: isAction('reject'),
              disabled: this.busy,
              onClick: () => void this.decide(art, 'reject', this.editingId === art.id),
            },
            {
              label: isAction('ignore') ? 'Ignoring...' : 'Ignore',
              loading: isAction('ignore'),
              disabled: this.busy,
              onClick: () => void this.decide(art, 'ignore', false),
            },
            {
              label: isAction('mark_duplicate') ? 'Updating...' : 'Duplicate',
              loading: isAction('mark_duplicate'),
              disabled: this.busy,
              onClick: () => void this.decide(art, 'mark_duplicate', false),
            },
            {
              label: isAction('flag_source') ? 'Flagging...' : 'Flag Source',
              tone: 'warn',
              loading: isAction('flag_source'),
              disabled: this.busy,
              onClick: () => void this.decide(art, 'flag_source', false),
            },
          ];
        },
      },
    },
  ];

  selectedMap: Record<string, boolean> = {};
  pendingBulkAction: 'approve_publish' | 'reject' | 'delete' | null = null;
  bulkNote = '';

  editingId: string | null = null;
  editDraft = {
    title: '',
    description: '',
    categoryId: 'local_news' as NewsCategory,
    localityIds: ['loc_in_ga'] as string[],
    expiresDate: '',
    expiresTime: '',
    note: '',
  };

  alertingId: string | null = null;
  alertDraft = {
    title: '',
    body: '',
    severity: 'advisory' as AlertSeverity,
    localityId: 'loc_in_ga',
    expiresDate: '',
    expiresTime: '',
    approveArticle: true,
  };

  eventingId: string | null = null;
  eventDraft = {
    title: '',
    description: '',
    category: 'cultural' as EventCategory,
    venue: '',
    localityId: 'loc_in_ga',
    startDate: '',
    startTime: '09:00',
    endDate: '',
    endTime: '',
    coverUrl: '',
    approveArticle: true,
  };

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const [articles, publishers, alerts, events] = await Promise.all([
        this.newsService.fetchQueueArticles(),
        this.newsService.fetchPublishers(),
        this.newsService.fetchPublisherLinkedAlerts().catch(() => ({} as Record<string, LocalityAlert>)),
        this.newsService.fetchPublisherLinkedEvents().catch(() => ({} as Record<string, EventItem>)),
      ]);
      this.articles = articles;
      this.publishers = publishers;
      this.linkedAlerts = alerts;
      this.linkedEvents = events;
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
      const result = await this.newsService.backfillExistingNewsLocalities({
        scope: 'queued',
      });
      await this.loadAll();
      const msg =
        result.updatedArticles > 0
          ? `Updated localities & categories for ${result.updatedArticles} queued article(s) across ${result.scannedArticles} scanned.`
          : `All ${result.scannedArticles} scanned queued news articles already have matching localities & categories.`;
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
    queueMicrotask(() => this.queueGridApi?.refreshCells({ force: true }));
  }

  get activeDrawerArticle(): NewsArticle | null {
    const id = this.editingId ?? this.alertingId ?? this.eventingId;
    if (!id) return null;
    return this.articles.find((a) => a.id === id) ?? null;
  }

  get availableQueuePublishers(): Array<{ id: string; name: string; count: number }> {
    const counts = new Map<string, { id: string; name: string; count: number }>();
    for (const a of this.articles) {
      if (this.statusFilter === 'all_reviewable') {
        if (a.publishingStatus === 'published') continue;
      } else if (a.publishingStatus !== this.statusFilter) {
        continue;
      }
      const existing = counts.get(a.publisherId);
      if (existing) {
        existing.count += 1;
      } else {
        counts.set(a.publisherId, {
          id: a.publisherId,
          name: a.publisherName || a.publisherId,
          count: 1,
        });
      }
    }
    return [...counts.values()].sort((x, y) => x.name.localeCompare(y.name));
  }

  get hasActiveGridFilters(): boolean {
    return (
      Boolean(this.quickFilterText.trim()) ||
      Boolean(this.queueGridApi?.isAnyFilterPresent()) ||
      this.publisherFilter !== 'ALL' ||
      this.statusFilter !== 'queued'
    );
  }

  statusCount(tab: string): number {
    if (tab === 'all_reviewable') {
      return this.articles.filter((a) => a.publishingStatus !== 'published').length;
    }
    return this.articles.filter((a) => a.publishingStatus === tab).length;
  }

  setQueueTab(tab: string): void {
    this.statusFilter = tab;
    if (
      this.publisherFilter !== 'ALL' &&
      !this.availableQueuePublishers.some((p) => p.id === this.publisherFilter)
    ) {
      this.publisherFilter = 'ALL';
    }
    this.selectedMap = {};
    this.queueGridApi?.deselectAll();
    this.applyFilter();
  }

  onQueueGridReady(event: GridReadyEvent<NewsArticle>): void {
    this.queueGridApi = event.api;
    queueMicrotask(() => {
      this.gridDisplayedCount = event.api.getDisplayedRowCount();
      this.cdr.detectChanges();
    });
  }

  onQueueModelUpdated(event: ModelUpdatedEvent<NewsArticle>): void {
    const count = event.api.getDisplayedRowCount();
    if (count === this.gridDisplayedCount) return;
    queueMicrotask(() => {
      this.gridDisplayedCount = count;
      this.cdr.detectChanges();
    });
  }

  onGridSelectionChanged(event: SelectionChangedEvent<NewsArticle>): void {
    const next: Record<string, boolean> = {};
    for (const row of event.api.getSelectedRows()) {
      next[row.id] = true;
    }
    this.selectedMap = next;
    this.cdr.detectChanges();
  }

  toggleViewMode(): void {
    this.viewMode = this.viewMode === 'table' ? 'cards' : 'table';
    this.cdr.detectChanges();
  }

  closeDrawers(): void {
    this.editingId = null;
    this.alertingId = null;
    this.eventingId = null;
    this.queueGridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
  }

  resetGridFilters(): void {
    this.quickFilterText = '';
    this.searchText = '';
    this.publisherFilter = 'ALL';
    this.statusFilter = 'queued';
    this.queueGridApi?.setFilterModel(null);
    this.applyFilter();
  }

  clearSelection(): void {
    this.selectedMap = {};
    this.pendingBulkAction = null;
    this.queueGridApi?.deselectAll();
    this.cdr.detectChanges();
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
    if (this.viewMode === 'table' && this.queueGridApi) {
      if (checked) {
        this.queueGridApi.selectAllFiltered();
      } else {
        this.queueGridApi.deselectAll();
      }
      return;
    }
    for (const art of this.filtered) {
      this.selectedMap[art.id] = checked;
    }
  }

  requestBulkAction(action: 'approve_publish' | 'reject' | 'delete'): void {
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
      if (action === 'delete') {
        const nonPublishedIds = ids.filter((id) => {
          const art = this.articles.find((a) => a.id === id);
          return art && art.publishingStatus !== 'published';
        });
        if (nonPublishedIds.length === 0) {
          this.snack.open('Only non-published articles can be bulk deleted here.', 'Close', {
            duration: 3500,
          });
          return;
        }
        const res = await this.newsService.bulkDeleteArticles(
          nonPublishedIds,
          this.bulkNote.trim() || undefined
        );
        const deletedSet = new Set(res.deletedIds);
        this.articles = this.articles.filter((article) => !deletedSet.has(article.id));
        this.selectedMap = {};
        this.queueGridApi?.deselectAll();
        this.applyFilter();
        this.pendingBulkAction = null;
        this.bulkNote = '';
        this.snack.open(`Deleted ${res.count} article(s).`, 'OK', { duration: 3500 });
        return;
      }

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
      this.queueGridApi?.refreshCells({ force: true });
      this.cdr.detectChanges();
      return;
    }
    this.alertingId = null;
    this.eventingId = null;
    this.editingId = art.id;
    this.editDraft = {
      title: art.title,
      description: art.description,
      categoryId: art.categoryId,
      localityIds: [...(art.localityIds?.length ? art.localityIds : ['loc_in_ga'])],
      expiresDate: formatEpochToLocalDateInput(art.expiresAt),
      expiresTime: formatEpochToLocalTimeInput(art.expiresAt),
      note: art.rejectionReason ?? '',
    };
    this.queueGridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
  }

  getAlertForArticle(articleId: string): LocalityAlert | null {
    return this.linkedAlerts[getDeterministicPublisherAlertId(articleId)] ?? null;
  }

  getEventForArticle(articleId: string): EventItem | null {
    return this.linkedEvents[getDeterministicPublisherEventId(articleId)] ?? null;
  }

  isEventActive(articleId: string): boolean {
    const ev = this.getEventForArticle(articleId);
    return Boolean(ev && ev.status !== 'cancelled');
  }

  isExpired(ms: number | null | undefined): boolean {
    return isExpiredTimestamp(ms);
  }

  toggleAlertPanel(art: NewsArticle): void {
    if (this.alertingId === art.id) {
      this.alertingId = null;
      this.queueGridApi?.refreshCells({ force: true });
      this.cdr.detectChanges();
      return;
    }
    this.editingId = null;
    this.eventingId = null;
    this.alertingId = art.id;
    const existingAlert = this.getAlertForArticle(art.id);
    const baseExpiry = existingAlert?.expiresAt ?? art.expiresAt ?? null;
    this.alertDraft = {
      title: existingAlert?.title ?? art.title.slice(0, 140),
      body: existingAlert?.body ?? (art.description || art.title),
      severity:
        existingAlert?.severity ??
        inferAlertSeverityFromText(`${art.title} ${art.description}`),
      localityId: existingAlert?.localityId ?? art.localityIds?.[0] ?? 'loc_in_ga',
      expiresDate: formatEpochToLocalDateInput(baseExpiry),
      expiresTime: formatEpochToLocalTimeInput(baseExpiry),
      approveArticle: true,
    };
    this.queueGridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
  }

  async publishAsAlert(art: NewsArticle): Promise<void> {
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const expiresAt = resolveExpiryTimestampFromDate(
        this.alertDraft.expiresDate,
        this.alertDraft.expiresTime
      );
      const res = await this.newsService.publishArticleAsAlert(art.id, {
        approveArticle: this.alertDraft.approveArticle,
        title: this.alertDraft.title,
        body: this.alertDraft.body,
        severity: this.alertDraft.severity,
        localityId: this.alertDraft.localityId,
        expiresAt,
        newsExpiresAt: expiresAt,
      });
      this.linkedAlerts = { ...this.linkedAlerts, [res.alert.id]: res.alert };
      this.articles = this.articles.map((item) =>
        item.id === res.article.id ? res.article : item
      );
      this.applyFilter();
      this.alertingId = null;
      this.snack.open('Published to Alerts & Civic Advisories.', 'OK', { duration: 3500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Alert publish failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async hideLinkedAlert(art: NewsArticle): Promise<void> {
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const deactivated = await this.newsService.deactivateArticleAlert(art.id);
      if (deactivated) {
        this.linkedAlerts = { ...this.linkedAlerts, [deactivated.id]: deactivated };
      }
      this.snack.open('Alert hidden from Alerts & Civic Advisories.', 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not hide alert', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  toggleEventPanel(art: NewsArticle): void {
    if (this.eventingId === art.id) {
      this.eventingId = null;
      this.queueGridApi?.refreshCells({ force: true });
      this.cdr.detectChanges();
      return;
    }
    this.editingId = null;
    this.alertingId = null;
    this.eventingId = art.id;
    const existingEvent = this.getEventForArticle(art.id);
    const defaultStartMs = existingEvent?.startAt ?? Date.now() + 86_400_000;
    const localityId = existingEvent?.localityId ?? art.localityIds?.[0] ?? 'loc_in_ga';
    this.eventDraft = {
      title: existingEvent?.title ?? art.title.slice(0, 140),
      description: existingEvent?.description ?? (art.description || art.title),
      category:
        existingEvent?.category ??
        inferEventCategoryFromText(`${art.title} ${art.description}`),
      venue: existingEvent?.venue ?? formatLocalityLabel(localityId).replace(/\s*\([^)]+\)$/, ''),
      localityId,
      startDate: formatEpochToLocalDateInput(defaultStartMs),
      startTime: formatEpochToLocalTimeInput(defaultStartMs) || '09:00',
      endDate: formatEpochToLocalDateInput(existingEvent?.endAt ?? null),
      endTime: formatEpochToLocalTimeInput(existingEvent?.endAt ?? null),
      coverUrl: existingEvent?.coverUrl ?? art.thumbnailUrl ?? '',
      approveArticle: true,
    };
    this.queueGridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
  }

  async publishAsEvent(art: NewsArticle): Promise<void> {
    const startAt = resolveEventTimestampFromDate(
      this.eventDraft.startDate,
      this.eventDraft.startTime
    );
    if (!startAt) {
      this.snack.open('Select a valid Start Date for the event.', 'Close', { duration: 3500 });
      return;
    }
    const endAt = this.eventDraft.endDate
      ? resolveEventTimestampFromDate(
          this.eventDraft.endDate,
          this.eventDraft.endTime || this.eventDraft.startTime,
          18
        )
      : null;
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const res = await this.newsService.publishArticleAsEvent(art.id, {
        approveArticle: this.eventDraft.approveArticle,
        title: this.eventDraft.title,
        description: this.eventDraft.description,
        category: this.eventDraft.category,
        venue: this.eventDraft.venue,
        localityId: this.eventDraft.localityId,
        startAt,
        endAt,
        coverUrl: this.eventDraft.coverUrl.trim() || null,
      });
      this.linkedEvents = { ...this.linkedEvents, [res.event.id]: res.event };
      this.articles = this.articles.map((item) =>
        item.id === res.article.id ? res.article : item
      );
      this.applyFilter();
      this.eventingId = null;
      this.snack.open('Published to Events & Festivals.', 'OK', { duration: 3500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Event publish failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async cancelLinkedEvent(art: NewsArticle): Promise<void> {
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const cancelled = await this.newsService.cancelArticleEvent(art.id);
      if (cancelled) {
        this.linkedEvents = { ...this.linkedEvents, [cancelled.id]: cancelled };
      }
      this.snack.open('Event cancelled and removed from Upcoming Events.', 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not cancel event', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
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
    this.busyArticleId = art.id;
    this.busyAction = action;
    this.queueGridApi?.refreshCells({ columns: ['actions'], force: true });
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
              expiresAt: resolveExpiryTimestampFromDate(
                this.editDraft.expiresDate,
                this.editDraft.expiresTime
              ),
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
      this.busyArticleId = null;
      this.busyAction = null;
      this.queueGridApi?.refreshCells({ columns: ['actions'], force: true });
      this.cdr.detectChanges();
    }
  }

  openOriginal(url: string): void {
    if (url) window.open(url, '_blank', 'noopener,noreferrer');
  }

  isYouTubeArticle(art: Pick<NewsArticle, 'originalUrl' | 'canonicalUrl'>): boolean {
    return isYouTubeSourceRecord({
      originalUrl: art.originalUrl,
      canonicalUrl: art.canonicalUrl,
    });
  }

  formatLocalities(ids: string[] | undefined): string {
    if (!ids || ids.length === 0) return 'Goa';
    return ids.map((id) => formatLocalityLabel(id)).join(', ');
  }

  formatTime(ts: number | null | undefined): string {
    return formatTimestampSafe(ts);
  }
}
