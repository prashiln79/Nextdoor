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
import { AdminDataService } from '../../core/firebase/admin-data.service';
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
  type NewsItem,
  type NewsLabel,
  type NewsSourceType,
  type Publisher,
} from '../../shared';
import {
  AdminNewsService,
  DEFAULT_NEWS_RETENTION_MS,
} from './admin-news.service';
import {
  EVENT_CATEGORY_OPTIONS,
  GOA_ASSIGNABLE_LOCALITIES,
  NEWS_CATEGORY_OPTIONS,
  filterAndSortPublishedArticles,
  formatLocalityLabel,
  formatTimestampSafe,
  groupPublishedArticles,
  isArticleLiveOnFeed,
  summarizePublishedArticles,
  type PublishedNewsGroup,
  type PublishedNewsGroupBy,
  type PublishedNewsLinkedFilter,
  type PublishedNewsMediaFilter,
  type PublishedNewsSortBy,
  type PublishedNewsStatusTab,
  type PublishedNewsSummaryStats,
} from './news-ui-helpers';

@Component({
  selector: 'app-published-news-page',
  standalone: true,
  providers: [provideNativeDateAdapter()],
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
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
            <mat-select [(ngModel)]="manualForm.category" (ngModelChange)="onManualCategoryChange($event)">
              @for (c of categoryOptions; track c.value) {
                <mat-option [value]="c.value">{{ c.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>News Label / Badge</mat-label>
            <mat-select [(ngModel)]="manualForm.label">
              <mat-option value="official_update">Official Update</mat-option>
              <mat-option value="global_advisory">Global Advisory (COVID / WHO / Public Health)</mat-option>
              <mat-option value="verified_news">Verified News</mat-option>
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
            <mat-label>Onboarded Publisher (optional)</mat-label>
            <mat-select [(ngModel)]="manualForm.publisherId" (ngModelChange)="onManualPublisherChange($event)">
              <mat-option value="">Custom / Goa Connect Official Desk</mat-option>
              @for (pub of publishers; track pub.id) {
                <mat-option [value]="pub.id">{{ pub.name }}</mat-option>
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

          <mat-form-field appearance="outline">
            <mat-label>Hide after Date (optional)</mat-label>
            <input
              matInput
              [matDatepicker]="manualExpiresPicker"
              [ngModel]="toDatePickerValue(manualForm.expiresDate)"
              (ngModelChange)="manualForm.expiresDate = fromDatePickerValue($event)"
              (click)="manualExpiresPicker.open()"
              placeholder="MM/DD/YYYY"
            />
            <mat-datepicker-toggle matIconSuffix [for]="manualExpiresPicker"></mat-datepicker-toggle>
            <mat-datepicker #manualExpiresPicker></mat-datepicker>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Hide at Time (default 23:59)</mat-label>
            <input matInput type="time" [(ngModel)]="manualForm.expiresTime" />
          </mat-form-field>

          <div class="span-2" style="display: flex; gap: 16px; align-items: center; flex-wrap: wrap;">
            <mat-checkbox [(ngModel)]="manualForm.alsoPublishAlert">
              Also publish to Alerts &amp; Civic Advisories
            </mat-checkbox>
            @if (manualForm.alsoPublishAlert) {
              <mat-form-field appearance="outline" style="min-width: 220px;">
                <mat-label>Alert Severity</mat-label>
                <mat-select [(ngModel)]="manualForm.alertSeverity">
                  <mat-option value="advisory">Advisory</mat-option>
                  <mat-option value="warning">Warning</mat-option>
                  <mat-option value="emergency">Emergency</mat-option>
                </mat-select>
              </mat-form-field>
            }
          </div>

          <div class="span-2" style="display: flex; gap: 12px; align-items: center; flex-wrap: wrap;">
            <mat-checkbox [(ngModel)]="manualForm.alsoPublishEvent">
              Also create Community Event
            </mat-checkbox>
            @if (manualForm.alsoPublishEvent) {
              <mat-form-field appearance="outline" style="min-width: 190px;">
                <mat-label>Event Category</mat-label>
                <mat-select [(ngModel)]="manualForm.eventCategory">
                  @for (ec of eventCategoryOptions; track ec.value) {
                    <mat-option [value]="ec.value">{{ ec.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline" style="min-width: 200px;">
                <mat-label>Event Venue</mat-label>
                <input matInput [(ngModel)]="manualForm.eventVenue" placeholder="e.g. Panaji, Goa" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Event Start Date</mat-label>
                <input
                  matInput
                  [matDatepicker]="manualEventPicker"
                  [ngModel]="toDatePickerValue(manualForm.eventStartDate)"
                  (ngModelChange)="manualForm.eventStartDate = fromDatePickerValue($event)"
                  (click)="manualEventPicker.open()"
                  placeholder="MM/DD/YYYY"
                />
                <mat-datepicker-toggle matIconSuffix [for]="manualEventPicker"></mat-datepicker-toggle>
                <mat-datepicker #manualEventPicker></mat-datepicker>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Event Start Time</mat-label>
                <input matInput type="time" [(ngModel)]="manualForm.eventStartTime" />
              </mat-form-field>
            }
          </div>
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

    <!-- Quick Overview & Status Strip -->
    @if (!loading) {
      <div class="stats-strip">
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'LIVE' && mediaFormat === 'ALL' && linkedFilter === 'ALL'"
          (click)="applyQuickTab('LIVE')"
        >
          <span class="dot dot-green"></span>
          Live on Feed <strong>{{ summaryStats.liveCount }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'ALL' && mediaFormat === 'ALL' && linkedFilter === 'ALL'"
          (click)="applyQuickTab('ALL')"
        >
          All Stories <strong>{{ summaryStats.total }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="mediaFormat === 'youtube'"
          (click)="toggleQuickYoutube()"
        >
          <app-youtube-icon [size]="13" />
          YouTube <strong>{{ summaryStats.youtubeCount }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="linkedFilter === 'with_alert'"
          (click)="toggleQuickLinked('with_alert')"
        >
          With Alert <strong>{{ summaryStats.withAlertCount }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="linkedFilter === 'with_event'"
          (click)="toggleQuickLinked('with_event')"
        >
          With Event <strong>{{ summaryStats.withEventCount }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'expired'"
          (click)="applyQuickTab('expired')"
        >
          Expired <strong>{{ summaryStats.expiredCount }}</strong>
        </button>
        <button
          type="button"
          class="stat-pill"
          [class.active]="statusFilter === 'unpublished' || statusFilter === 'archived'"
          (click)="applyQuickTab('unpublished')"
        >
          Hidden / Archived <strong>{{ summaryStats.unpublishedOrArchivedCount }}</strong>
        </button>
      </div>
    }

    @if (!loading && selectedArticleIds.size > 0) {
      <div class="bulk-bar" style="margin-bottom: 12px;">
        <strong>{{ selectedArticleIds.size }} selected</strong>
        <div class="btn-row">
          <button
            mat-stroked-button
            type="button"
            [disabled]="busy"
            (click)="applyBulkAction('unpublish')"
          >
            Unpublish Selected
          </button>
          <button
            mat-stroked-button
            type="button"
            [disabled]="busy"
            (click)="applyBulkAction('archive')"
          >
            Archive Selected
          </button>
          <button
            mat-flat-button
            color="primary"
            type="button"
            [disabled]="busy"
            (click)="applyBulkAction('approve_publish')"
          >
            Republish Selected
          </button>
          <button mat-button type="button" [disabled]="busy" (click)="clearSelection()">
            Clear
          </button>
        </div>
      </div>
    }

    <ng-template #articleDrawers let-art>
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

            <mat-form-field appearance="outline">
              <mat-label>Hide after Date (optional)</mat-label>
              <input
                matInput
                [matDatepicker]="editExpiresPicker"
                [ngModel]="toDatePickerValue(editDraft.expiresDate)"
                (ngModelChange)="editDraft.expiresDate = fromDatePickerValue($event)"
                (click)="editExpiresPicker.open()"
                placeholder="MM/DD/YYYY"
              />
              <mat-datepicker-toggle matIconSuffix [for]="editExpiresPicker"></mat-datepicker-toggle>
              <mat-datepicker #editExpiresPicker></mat-datepicker>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Hide at Time (default 23:59)</mat-label>
              <input matInput type="time" [(ngModel)]="editDraft.expiresTime" />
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
            <button mat-button type="button" [disabled]="busy" (click)="editingId = null">
              Close
            </button>
          </div>
        </div>
      }

      @if (alertingId === art.id) {
        <div class="editor-box">
          <h3 style="margin: 0 0 10px; font-size: 15px;">
            {{ getAlertForArticle(art.id) ? 'Update Alerts & Civic Advisory' : 'Create Alert & Civic Advisory from Published Story' }}
          </h3>
          <div class="grid-form">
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
                  <mat-option [value]="loc.id">{{ loc.name }}</mat-option>
                }
              </mat-select>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Hide after Date (optional)</mat-label>
              <input
                matInput
                [matDatepicker]="alertExpiresPicker"
                [ngModel]="toDatePickerValue(alertDraft.expiresDate)"
                (ngModelChange)="alertDraft.expiresDate = fromDatePickerValue($event)"
                (click)="alertExpiresPicker.open()"
                placeholder="MM/DD/YYYY"
              />
              <mat-datepicker-toggle matIconSuffix [for]="alertExpiresPicker"></mat-datepicker-toggle>
              <mat-datepicker #alertExpiresPicker></mat-datepicker>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Hide at Time (default 23:59)</mat-label>
              <input matInput type="time" [(ngModel)]="alertDraft.expiresTime" />
            </mat-form-field>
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
              Publish / Update Advisory Alert
            </button>
            @if (getAlertForArticle(art.id)?.active) {
              <button mat-stroked-button type="button" [disabled]="busy" (click)="hideLinkedAlert(art)">
                Hide Alert Now
              </button>
            }
            <button mat-button type="button" [disabled]="busy" (click)="alertingId = null">
              Cancel
            </button>
          </div>
        </div>
      }

      @if (eventingId === art.id) {
        <div class="editor-box">
          <h3 style="margin: 0 0 10px; font-size: 15px;">
            {{ getEventForArticle(art.id) ? 'Update Community Event from Published Story' : 'Create Event from Published Story' }}
          </h3>
          <div class="grid-form">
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
                  <mat-option [value]="loc.id">{{ loc.name }}</mat-option>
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
                [matDatepicker]="eventStartPicker"
                [ngModel]="toDatePickerValue(eventDraft.startDate)"
                (ngModelChange)="eventDraft.startDate = fromDatePickerValue($event)"
                (click)="eventStartPicker.open()"
                placeholder="MM/DD/YYYY"
              />
              <mat-datepicker-toggle matIconSuffix [for]="eventStartPicker"></mat-datepicker-toggle>
              <mat-datepicker #eventStartPicker></mat-datepicker>
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Start Time (default 09:00)</mat-label>
              <input matInput type="time" [(ngModel)]="eventDraft.startTime" />
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>End Date (optional)</mat-label>
              <input
                matInput
                [matDatepicker]="eventEndPicker"
                [ngModel]="toDatePickerValue(eventDraft.endDate)"
                (ngModelChange)="eventDraft.endDate = fromDatePickerValue($event)"
                (click)="eventEndPicker.open()"
                placeholder="MM/DD/YYYY"
              />
              <mat-datepicker-toggle matIconSuffix [for]="eventEndPicker"></mat-datepicker-toggle>
              <mat-datepicker #eventEndPicker></mat-datepicker>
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

          <div class="btn-row">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="busy || !eventDraft.title.trim() || !eventDraft.startDate"
              (click)="publishAsEvent(art)"
            >
              <mat-icon>event</mat-icon>
              Publish / Update Community Event
            </button>
            @if (isEventActive(art.id)) {
              <button mat-stroked-button type="button" [disabled]="busy" (click)="cancelLinkedEvent(art)">
                Cancel Event Now
              </button>
            }
            <button mat-button type="button" [disabled]="busy" (click)="eventingId = null">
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
              placeholder="Quick filter across all columns (headline, category, locality, publisher, status)..."
            />
            <span class="muted small-meta">
              Showing <strong>{{ gridDisplayedCount }}</strong> of
              <strong>{{ filteredArticles.length }}</strong> matching
              ({{ articles.length }} total synced)
            </span>
            <div class="btn-row">
              @if (hasActiveFilters) {
                <button mat-stroked-button type="button" (click)="resetFilters()">
                  Reset Filters
                </button>
              }
              <button
                mat-stroked-button
                type="button"
                (click)="toggleSelectAllVisible()"
                [disabled]="filteredArticles.length === 0"
              >
                {{ allVisibleSelected ? 'Unselect All' : 'Select All' }}
              </button>
              <button mat-stroked-button type="button" (click)="toggleViewMode()">
                <mat-icon>view_agenda</mat-icon>
                Cards View
              </button>
            </div>
          </div>

          <ag-grid-angular
            class="news-ag-grid"
            appAutoGridHeight
            [theme]="gridTheme"
            [rowData]="filteredArticles"
            [columnDefs]="newsColDefs"
            [defaultColDef]="defaultColDef"
            [quickFilterText]="quickFilterText"
            [rowSelection]="rowSelectionConfig"
            [pagination]="true"
            [paginationPageSize]="100"
            [paginationPageSizeSelector]="[25, 50, 100, 250]"
            [rowHeight]="142"
            [headerHeight]="50"
            [getRowId]="getArticleRowId"
            (gridReady)="onNewsGridReady($event)"
            (modelUpdated)="onNewsModelUpdated($event)"
            (selectionChanged)="onGridSelectionChanged($event)"
            (rowDoubleClicked)="openPreviewModal($event.data)"
          ></ag-grid-angular>
        </mat-card>

        @if (previewArticle; as prevArt) {
          <div class="drawer-backdrop" (click)="closePreviewModal()">
            <mat-card class="drawer-modal preview-card-modal" (click)="$event.stopPropagation()">
              <div class="drawer-head">
                <div style="display:flex; align-items:center; gap:8px; flex-wrap:wrap;">
                  <span class="badge" [class]="isArticleLive(prevArt) ? 'status-published' : isExpired(prevArt.expiresAt) ? 'withdrawn' : 'status-' + prevArt.publishingStatus">
                    {{ isArticleLive(prevArt) ? 'LIVE' : isExpired(prevArt.expiresAt) ? 'EXPIRED' : (prevArt.publishingStatus | uppercase) }}
                  </span>
                  <span class="badge">{{ prevArt.categoryLabel }}</span>
                  @if (prevArt.expiresAt === null) {
                    <span class="badge status-published">PINNED</span>
                  }
                  <span class="muted small-meta">{{ prevArt.publisherName }}</span>
                </div>
                <button mat-icon-button type="button" (click)="closePreviewModal()" aria-label="Close preview">
                  <mat-icon>close</mat-icon>
                </button>
              </div>
              <div class="drawer-body" style="display:flex; flex-direction:column; gap:14px;">
                @if (prevArt.thumbnailUrl) {
                  <img
                    [src]="prevArt.thumbnailUrl"
                    [alt]="prevArt.title"
                    style="width:100%; aspect-ratio:16/9; object-fit:cover; border-radius:12px; border:1px solid #e5e7eb;"
                  />
                }
                <h2 style="margin:0; font-size:21px; line-height:1.35; font-weight:700; color:#111827;">
                  {{ prevArt.title }}
                </h2>
                @if (prevArt.description) {
                  <p style="margin:0; font-size:15px; line-height:1.6; color:#374151; white-space:pre-line;">
                    {{ prevArt.description }}
                  </p>
                }
                <div style="display:flex; flex-wrap:wrap; gap:12px; font-size:13px; color:#6b7280; border-top:1px solid #e5e7eb; padding-top:12px;">
                  <span><strong>Published:</strong> {{ formatTime(prevArt.originalPublishedAt) }}</span>
                  @if (prevArt.expiresAt) {
                    <span><strong>Expires:</strong> {{ formatTime(prevArt.expiresAt) }}</span>
                  }
                  @if (prevArt.localityIds.length) {
                    <span><strong>Localities:</strong> {{ formatLocalities(prevArt.localityIds) }}</span>
                  }
                </div>
                <div style="display:flex; flex-wrap:wrap; gap:8px; justify-content:flex-end; padding-top:4px;">
                  @if (prevArt.originalUrl) {
                    <a mat-flat-button color="primary" [href]="prevArt.originalUrl" target="_blank" rel="noopener noreferrer">
                      Open Original ↗
                    </a>
                  }
                  <button mat-stroked-button type="button" (click)="closePreviewModal()">Close</button>
                </div>
              </div>
            </mat-card>
          </div>
        }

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
                  [ngTemplateOutlet]="articleDrawers"
                  [ngTemplateOutletContext]="{ $implicit: drawerArt }"
                ></ng-container>
              </div>
            </mat-card>
          </div>
        }
      } @else {
      <mat-card class="filters-card">
        <div class="toolbar-subrow">
          <div class="btn-row">
            <mat-form-field appearance="outline" style="min-width: 190px;">
              <mat-label>Sort By</mat-label>
              <mat-select [(ngModel)]="sortBy" (ngModelChange)="applyFilter()">
                <mat-option value="published_desc">Newest on Goa Connect</mat-option>
                <mat-option value="original_desc">Newest Source Date</mat-option>
                <mat-option value="expiring_asc">Expiring Soonest</mat-option>
                <mat-option value="oldest_asc">Oldest First</mat-option>
                <mat-option value="publisher_asc">Publisher (A–Z)</mat-option>
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline" style="min-width: 180px;">
              <mat-label>Group By</mat-label>
              <mat-select [(ngModel)]="groupBy" (ngModelChange)="applyFilter()">
                <mat-option value="day">Day Published</mat-option>
                <mat-option value="category">Category</mat-option>
                <mat-option value="publisher">Publisher</mat-option>
                <mat-option value="none">No Grouping (Flat)</mat-option>
              </mat-select>
            </mat-form-field>
          </div>
          <div class="btn-row">
            <button mat-stroked-button type="button" (click)="toggleCompactMode()">
              <mat-icon>{{ compactMode ? 'view_agenda' : 'view_headline' }}</mat-icon>
              {{ compactMode ? 'Detailed Cards' : 'Compact View' }}
            </button>
            <button mat-stroked-button type="button" (click)="toggleViewMode()">
              <mat-icon>table_chart</mat-icon>
              Table View (AG Grid)
            </button>
          </div>
        </div>
      </mat-card>

      <div class="list-col">
        @for (grp of visibleGroups; track grp.key) {
          @if (groupBy !== 'none') {
            <div class="group-header">
              <span>{{ grp.label }}</span>
              <span class="badge neutral">{{ grp.articles.length }}</span>
            </div>
          }

          @for (art of grp.articles; track art.id) {
            <mat-card class="article-card" [class.compact-card]="compactMode" [class.selected-card]="selectedArticleIds.has(art.id)">
              <div class="card-top">
                <div class="pub-meta">
                  <div class="pub-row">
                    <mat-checkbox
                      [checked]="selectedArticleIds.has(art.id)"
                      (change)="toggleSelectArticle(art.id, $event.checked)"
                    />
                    @if (art.publisherLogoUrl) {
                      <img [src]="art.publisherLogoUrl" alt="Logo" class="pub-logo" />
                    }
                    <strong>{{ art.publisherName }}</strong>
                    @if (isYouTubeArticle(art)) {
                      <span class="badge yt-badge"><app-youtube-icon [size]="12" /> YouTube</span>
                    }
                    <span class="badge" [class]="isArticleLive(art) ? 'status-published' : isExpired(art.expiresAt) ? 'withdrawn' : 'status-' + art.publishingStatus">
                      {{ isArticleLive(art) ? 'LIVE' : isExpired(art.expiresAt) ? 'EXPIRED' : (art.publishingStatus | uppercase) }}
                    </span>
                    <span class="badge neutral">{{ art.categoryLabel }}</span>
                    <span class="badge neutral">{{ formatLocalities(art.localityIds) }}</span>
                    @if (art.isWithdrawn) {
                      <span class="badge withdrawn">WITHDRAWN</span>
                    }
                    @if (art.expiresAt && !isExpired(art.expiresAt)) {
                      <span class="badge status-corrected">Hides {{ formatTime(art.expiresAt) }}</span>
                    }
                    @if (getAlertForArticle(art.id); as linkedAlert) {
                      @if (linkedAlert.active && !isExpired(linkedAlert.expiresAt)) {
                        <span class="badge verified">Alert: {{ linkedAlert.severity | uppercase }}</span>
                      }
                    }
                    @if (getEventForArticle(art.id); as linkedEvent) {
                      @if (linkedEvent.status !== 'cancelled') {
                        <span class="badge verified">Event: {{ linkedEvent.category }}</span>
                      }
                    }
                  </div>
                  @if (!compactMode) {
                    <div class="muted small-meta">
                      Goa Connect: {{ formatTime(art.publishedAt) }} ·
                      Source: {{ formatTime(art.originalPublishedAt) }}
                      @if (art.revisionCount && art.revisionCount > 1) {
                        · Rev {{ art.revisionCount }}
                      }
                    </div>
                  }
                </div>

                <div class="btn-row">
                  <button mat-stroked-button type="button" (click)="openUrl(art.originalUrl)">
                    <mat-icon>open_in_new</mat-icon>
                    Source
                  </button>
                  <button mat-stroked-button type="button" (click)="toggleEdit(art)">
                    {{ editingId === art.id ? 'Close' : 'Edit' }}
                  </button>
                </div>
              </div>

              @if (compactMode) {
                <div class="compact-headline-row">
                  <h3>{{ art.title }}</h3>
                  <span class="muted small-meta">{{ formatTime(art.publishedAt) }}</span>
                </div>
              } @else {
                <div class="article-body">
                  @if (art.thumbnailUrl) {
                    <img [src]="art.thumbnailUrl" alt="Thumbnail" class="thumb-img" loading="lazy" />
                  }
                  <div class="content-col">
                    <h3>{{ art.title }}</h3>
                    <p class="excerpt">{{ art.description }}</p>
                    @if (art.rejectionReason) {
                      <div class="note-line">Audit note: {{ art.rejectionReason }}</div>
                    }
                  </div>
                </div>
              }

            <ng-container
              [ngTemplateOutlet]="articleDrawers"
              [ngTemplateOutletContext]="{ $implicit: art }"
            ></ng-container>

            <div class="card-actions">
              <button
                mat-stroked-button
                color="warn"
                type="button"
                [disabled]="busy"
                (click)="toggleAlertPanel(art)"
              >
                <mat-icon>notifications_active</mat-icon>
                {{ getAlertForArticle(art.id)?.active ? 'Edit Advisory Alert' : 'Create Alert / Advisory' }}
              </button>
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
          }
        } @empty {
          <mat-card class="empty-card">
            <div>No stories match the current filters.</div>
            @if (hasActiveFilters) {
              <div style="margin-top: 10px;">
                <button mat-stroked-button type="button" (click)="resetFilters()">
                  Reset Filters
                </button>
              </div>
            }
          </mat-card>
        }
      </div>

      @if (filteredArticles.length > visibleLimit) {
        <div class="load-more-row">
          <button mat-stroked-button type="button" (click)="showMore()">
            Load More ({{ filteredArticles.length - visibleLimit }} remaining)
          </button>
        </div>
      }
      }

      <!-- Collapsible Public Mobile Feed Projection Overview -->
      @if (legacyPublicItems.length > 0) {
        <div class="legacy-toggle-row">
          <h2 class="subhead" style="margin: 0;">
            Public Feed Projection (<code>news/</code> — {{ legacyPublicItems.length }})
          </h2>
          <button
            mat-stroked-button
            type="button"
            (click)="toggleLegacyProjection()"
          >
            {{ showLegacyProjection ? 'Hide Projection List' : 'Show Projection List' }}
          </button>
        </div>
        @if (showLegacyProjection) {
          <mat-card class="panel table-card">
            <ag-grid-angular
              class="legacy-ag-grid"
              [theme]="gridTheme"
              [rowData]="legacyPublicItems"
              [columnDefs]="legacyColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="100"
              [paginationPageSizeSelector]="[25, 50, 100, 250]"
              [rowHeight]="52"
              [headerHeight]="44"
            ></ag-grid-angular>
          </mat-card>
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
      .panel, .filters-card { padding: 16px; margin-bottom: 16px; }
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
      .grid-quick-input:focus {
        border-color: #16834a;
      }
      .news-ag-grid { width: 100%; height: 520px; display: block; }
      .legacy-ag-grid { width: 100%; height: calc(100vh - 300px); min-height: 400px; max-height: 680px; display: block; }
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
      .dot {
        width: 8px;
        height: 8px;
        border-radius: 999px;
        display: inline-block;
      }
      .dot-green { background: #16a34a; }
      .filters-row { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-start; }
      .toolbar-subrow {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
        margin-top: 4px;
      }
      .bulk-bar {
        margin-top: 10px;
        padding: 10px 12px;
        border-radius: 10px;
        background: #f0fdf4;
        border: 1px solid #bbf7d0;
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }
      .group-header {
        display: flex;
        align-items: center;
        gap: 8px;
        font-size: 14px;
        font-weight: 700;
        color: #0d6538;
        padding: 8px 2px 2px;
        border-bottom: 1px solid #e2e8f0;
      }
      .search-field { flex: 1; min-width: 240px; }
      .grid-form { display: grid; grid-template-columns: repeat(2, minmax(220px, 1fr)); gap: 10px; }
      .span-2 { grid-column: span 2; }
      .center-loader { display: flex; justify-content: center; padding: 48px; }
      .list-col { display: flex; flex-direction: column; gap: 10px; }
      .article-card { padding: 14px 16px; }
      .compact-card { padding: 10px 14px; }
      .selected-card { border: 1.5px solid #16834a; background: #fbfefc; }
      .compact-headline-row {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        gap: 12px;
        margin-top: 4px;
        flex-wrap: wrap;
      }
      .compact-headline-row h3 { margin: 0; font-size: 14px; font-weight: 600; flex: 1; min-width: 240px; }
      .load-more-row {
        display: flex;
        justify-content: center;
        margin-top: 16px;
      }
      .legacy-toggle-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        margin: 22px 0 10px;
        flex-wrap: wrap;
      }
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
      .drawer-body .editor-box {
        margin-top: 14px;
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
      .badge.yt-badge {
        display: inline-flex; align-items: center; gap: 4px;
        background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca;
      }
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
  readonly eventCategoryOptions = EVENT_CATEGORY_OPTIONS;
  readonly goaLocalities = GOA_ASSIGNABLE_LOCALITIES;

  loading = true;
  busy = false;
  busyActionKey: string | null = null;
  backfillingLocalities = false;
  showManualForm = false;

  articles: NewsArticle[] = [];
  filteredArticles: NewsArticle[] = [];
  visibleArticles: NewsArticle[] = [];
  visibleGroups: PublishedNewsGroup[] = [];
  summaryStats: PublishedNewsSummaryStats = {
    total: 0,
    liveCount: 0,
    expiredCount: 0,
    unpublishedOrArchivedCount: 0,
    withdrawnCount: 0,
    youtubeCount: 0,
    withAlertCount: 0,
    withEventCount: 0,
  };
  legacyPublicItems: NewsItem[] = [];
  publishers: Publisher[] = [];
  linkedAlerts: Record<string, LocalityAlert> = {};
  linkedEvents: Record<string, EventItem> = {};

  searchText = '';
  quickFilterText = '';
  gridDisplayedCount = 0;
  statusFilter: PublishedNewsStatusTab = 'LIVE';
  categoryFilter: 'ALL' | NewsCategory = 'ALL';
  localityFilter = 'ALL';
  publisherFilter = 'ALL';
  mediaFormat: PublishedNewsMediaFilter = 'ALL';
  linkedFilter: PublishedNewsLinkedFilter = 'ALL';
  hideExpired = false;
  sortBy: PublishedNewsSortBy = 'published_desc';
  groupBy: PublishedNewsGroupBy = 'day';
  viewMode: 'table' | 'cards' = 'table';
  compactMode = false;
  showLegacyProjection = false;
  visibleLimit = 30;
  selectedArticleIds = new Set<string>();
  previewArticle: NewsArticle | null = null;

  openPreviewModal(article: NewsArticle | undefined | null): void {
    if (!article) return;
    this.previewArticle = article;
    this.cdr.detectChanges();
  }

  closePreviewModal(): void {
    this.previewArticle = null;
    this.cdr.detectChanges();
  }
  private newsGridApi: GridApi<NewsArticle> | null = null;

  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly rowSelectionConfig: RowSelectionOptions = {
    mode: 'multiRow',
    checkboxes: true,
    headerCheckbox: true,
    enableClickSelection: false,
  };
  readonly getArticleRowId = (params: { data: NewsArticle }): string => params.data.id;

  readonly newsColDefs: ColDef<NewsArticle>[] = [
    {
      colId: 'headline',
      headerName: 'Headline',
      field: 'title',
      width: 740,
      minWidth: 580,
      pinned: typeof window !== 'undefined' && window.innerWidth >= 1600 ? 'left' : undefined,
      tooltipValueGetter: (p) =>
        p.data ? `${p.data.title}${p.data.description ? '\n\n' + p.data.description : ''}` : '',
      cellRenderer: (p: { data?: NewsArticle }) =>
        p.data ? createNewsHeadlineCell(p.data) : '',
    },
    {
      headerName: 'Publisher',
      field: 'publisherName',
      minWidth: 195,
      cellRenderer: (p: { data?: NewsArticle }) => {
        const art = p.data;
        if (!art) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'inline-flex';
        wrap.style.alignItems = 'center';
        wrap.style.gap = '6px';
        const name = document.createElement('span');
        name.textContent = art.publisherName;
        wrap.appendChild(name);
        if (this.isYouTubeArticle(art)) {
          wrap.appendChild(createGridPill('YT', 'yt'));
        }
        return wrap;
      },
    },
    {
      headerName: 'Format',
      width: 130,
      valueGetter: (p) => (p.data && this.isYouTubeArticle(p.data) ? 'YouTube' : 'Article'),
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? 'Article', p.value === 'YouTube' ? 'yt' : 'neutral'),
    },
    {
      headerName: 'Status',
      width: 140,
      valueGetter: (p) => {
        const art = p.data;
        if (!art) return '';
        if (this.isArticleLive(art)) return 'LIVE';
        if (this.isExpired(art.expiresAt)) return 'EXPIRED';
        return art.publishingStatus.toUpperCase();
      },
      cellRenderer: (p: { data?: NewsArticle; value?: string }) => {
        const art = p.data;
        const v = p.value ?? '';
        const tone =
          v === 'LIVE' ? 'ok' : v === 'EXPIRED' || art?.isWithdrawn ? 'err' : 'warn';
        const wrap = document.createElement('div');
        wrap.style.display = 'inline-flex';
        wrap.style.alignItems = 'center';
        wrap.style.gap = '4px';
        wrap.style.flexWrap = 'wrap';
        wrap.appendChild(createGridPill(v, tone));
        if (art?.expiresAt === null) {
          wrap.appendChild(createGridPill('PINNED', 'ok'));
        }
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
      headerName: 'Published',
      field: 'publishedAt',
      sort: 'desc',
      width: 215,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(p.value),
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
      headerName: 'Linked Alert / Event',
      width: 165,
      valueGetter: (p) => {
        const art = p.data;
        if (!art) return '';
        const parts: string[] = [];
        const alert = this.getAlertForArticle(art.id);
        if (alert?.active && !this.isExpired(alert.expiresAt)) {
          parts.push(`Alert: ${alert.severity}`);
        }
        const ev = this.getEventForArticle(art.id);
        if (ev && ev.status !== 'cancelled') {
          parts.push(`Event: ${ev.category}`);
        }
        return parts.join(', ') || '—';
      },
      cellRenderer: (p: { data?: NewsArticle }) => {
        const art = p.data;
        if (!art) return '—';
        const wrap = document.createElement('div');
        wrap.style.display = 'inline-flex';
        wrap.style.gap = '4px';
        const alert = this.getAlertForArticle(art.id);
        if (alert?.active && !this.isExpired(alert.expiresAt)) {
          wrap.appendChild(createGridPill(`Alert: ${alert.severity}`, 'warn'));
        }
        const ev = this.getEventForArticle(art.id);
        if (ev && ev.status !== 'cancelled') {
          wrap.appendChild(createGridPill(`Event: ${ev.category}`, 'ok'));
        }
        if (wrap.childElementCount === 0) {
          wrap.textContent = '—';
        }
        return wrap;
      },
    },
    {
      colId: 'actions',
      headerName: 'Actions',
      width: 315,
      minWidth: 280,
      sortable: false,
      filter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        wrap: true,
        getActions: (art: NewsArticle): AdminGridAction[] => {
          const isPinned = art.expiresAt === null;
          const actions: AdminGridAction[] = [
            {
              label: this.editingId === art.id ? 'Close Edit' : 'Edit',
              onClick: () => this.toggleEdit(art),
            },
            {
              label: isPinned ? 'Unpin' : 'Pin',
              tone: isPinned ? 'default' : 'primary',
              disabled: this.busy,
              onClick: () => void this.togglePin(art),
            },
            {
              label: '+30d',
              disabled: this.busy,
              onClick: () => void this.extendRetention(art, 30),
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
              label: 'Source',
              href: /^https?:\/\//i.test(art.originalUrl) ? art.originalUrl : undefined,
              onClick: /^https?:\/\//i.test(art.originalUrl)
                ? undefined
                : () => this.openUrl(art.originalUrl),
            },
          ];
          if (art.publishingStatus === 'published') {
            actions.push(
              {
                label: this.busyActionKey === `${art.id}:unpublish` ? 'Unpublishing…' : 'Unpublish',
                disabled: this.busy,
                loading: this.busyActionKey === `${art.id}:unpublish`,
                onClick: () => void this.applyAction(art, 'unpublish', false),
              },
              {
                label: this.busyActionKey === `${art.id}:archive` ? 'Archiving…' : 'Archive',
                disabled: this.busy,
                loading: this.busyActionKey === `${art.id}:archive`,
                onClick: () => void this.applyAction(art, 'archive', false),
              },
              {
                label: 'Withdraw',
                tone: 'warn',
                disabled: this.busy,
                onClick: () => void this.applyAction(art, 'withdraw', false),
              }
            );
          } else {
            actions.push({
              label: 'Republish',
              tone: 'primary',
              flat: true,
              disabled: this.busy,
              onClick: () => void this.applyAction(art, 'approve_publish', false),
            });
          }
          return actions;
        },
      },
    },
  ];

  readonly legacyColDefs: ColDef<NewsItem>[] = [
    { headerName: 'Headline', field: 'headline', minWidth: 280, flex: 1.6 },
    {
      headerName: 'Publisher',
      minWidth: 165,
      valueGetter: (p) => p.data?.publisherSnapshot.name ?? '',
    },
    {
      headerName: 'Locality',
      minWidth: 150,
      valueGetter: (p) => p.data?.localitySnapshot.name ?? '',
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 130,
      cellRenderer: (p: { value?: string }) =>
        createGridPill(
          p.value ?? '',
          p.value === 'published' || p.value === 'corrected' ? 'ok' : 'warn'
        ),
    },
    {
      headerName: 'Expiry',
      width: 175,
      valueGetter: (p) => {
        const exp = p.data?.expiresAt;
        if (!exp) return 'No expiry';
        return this.isExpired(exp) ? 'EXPIRED (Hidden)' : `Hides ${this.formatTime(exp)}`;
      },
    },
    {
      headerName: 'Source Date',
      field: 'sourcePublishedAt',
      width: 195,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(p.value),
    },
    {
      headerName: 'Actions',
      minWidth: 205,
      sortable: false,
      filter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (item: NewsItem): AdminGridAction[] => [
          item.status === 'published' || item.status === 'corrected'
            ? {
                label: 'Unpublish',
                tone: 'warn',
                disabled: this.busy,
                onClick: () => void this.setLegacyStatus(item, 'removed'),
              }
            : {
                label: 'Republish',
                tone: 'primary',
                disabled: this.busy,
                onClick: () => void this.setLegacyStatus(item, 'published'),
              },
          {
            label: 'Source',
            href: /^https?:\/\//i.test(item.sourceUrl) ? item.sourceUrl : undefined,
          },
        ],
      },
    },
  ];

  editingId: string | null = null;
  editDraft = {
    title: '',
    description: '',
    categoryId: 'goa_news' as NewsCategory,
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
  };

  manualForm = {
    headline: '',
    excerpt: '',
    category: 'goa_news' as NewsCategory,
    label: 'official_update' as NewsLabel,
    sourceType: 'official' as NewsSourceType,
    publisherId: '',
    localityId: 'loc_in_ga',
    sourceName: 'Goa Connect Official Desk',
    sourceUrl: 'https://goa.gov.in',
    expiresDate: '',
    expiresTime: '',
    alsoPublishAlert: false,
    alertSeverity: 'advisory' as AlertSeverity,
    alsoPublishEvent: false,
    eventCategory: 'cultural' as EventCategory,
    eventVenue: '',
    eventStartDate: '',
    eventStartTime: '09:00',
  };

  readonly toDatePickerValue = toDatePickerValue;
  readonly fromDatePickerValue = fromDatePickerValue;

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async togglePin(art: NewsArticle): Promise<void> {
    const nextExpiresAt =
      art.expiresAt === null ? Date.now() + DEFAULT_NEWS_RETENTION_MS : null;
    this.busy = true;
    try {
      await this.newsService.updateNewsRetention(art, nextExpiresAt);
      this.articles = this.articles.map((item) =>
        item.id === art.id
          ? {
              ...item,
              expiresAt: nextExpiresAt,
              publishingStatus: 'published',
              isWithdrawn: false,
              updatedAt: Date.now(),
            }
          : item
      );
      this.newsGridApi?.refreshCells({ force: true });
      this.snack.open(
        nextExpiresAt === null
          ? 'Pinned — stays visible without auto-expiry.'
          : 'Unpinned — expires in 30 days.',
        'Close',
        { duration: 3000 }
      );
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not update pin status.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async extendRetention(art: NewsArticle, days: number): Promise<void> {
    const now = Date.now();
    const base =
      typeof art.expiresAt === 'number' && art.expiresAt > now ? art.expiresAt : now;
    const nextExpiresAt = base + days * 24 * 60 * 60 * 1000;
    this.busy = true;
    try {
      await this.newsService.updateNewsRetention(art, nextExpiresAt);
      this.articles = this.articles.map((item) =>
        item.id === art.id
          ? {
              ...item,
              expiresAt: nextExpiresAt,
              publishingStatus: 'published',
              isWithdrawn: false,
              updatedAt: now,
            }
          : item
      );
      this.newsGridApi?.refreshCells({ force: true });
      this.snack.open(`Extended visibility by ${days} days.`, 'Close', { duration: 3000 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not extend visibility.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async loadAll(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const [articles, publishers, legacy, alerts, events] = await Promise.all([
        this.newsService.fetchArticles(),
        this.newsService.fetchPublishers(),
        this.newsService.fetchLegacyPublicNews(),
        this.newsService.fetchPublisherLinkedAlerts().catch(() => ({} as Record<string, LocalityAlert>)),
        this.newsService.fetchPublisherLinkedEvents().catch(() => ({} as Record<string, EventItem>)),
      ]);
      this.articles = articles;
      this.publishers = publishers;
      this.legacyPublicItems = legacy;
      this.linkedAlerts = alerts;
      this.linkedEvents = events;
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

  get hasActiveFilters(): boolean {
    return (
      Boolean(this.quickFilterText.trim()) ||
      Boolean(this.searchText.trim()) ||
      Boolean(this.newsGridApi?.isAnyFilterPresent()) ||
      this.statusFilter !== 'LIVE' ||
      this.categoryFilter !== 'ALL' ||
      this.localityFilter !== 'ALL' ||
      this.publisherFilter !== 'ALL' ||
      this.mediaFormat !== 'ALL' ||
      this.linkedFilter !== 'ALL' ||
      this.hideExpired
    );
  }

  get activeDrawerArticle(): NewsArticle | null {
    const id = this.editingId ?? this.alertingId ?? this.eventingId;
    if (!id) return null;
    return this.articles.find((a) => a.id === id) ?? null;
  }

  get allVisibleSelected(): boolean {
    if (this.viewMode === 'table') {
      return (
        this.filteredArticles.length > 0 &&
        this.filteredArticles.every((a) => this.selectedArticleIds.has(a.id))
      );
    }
    return (
      this.visibleArticles.length > 0 &&
      this.visibleArticles.every((a) => this.selectedArticleIds.has(a.id))
    );
  }

  onNewsGridReady(event: GridReadyEvent<NewsArticle>): void {
    this.newsGridApi = event.api;
    queueMicrotask(() => {
      this.gridDisplayedCount = event.api.getDisplayedRowCount();
      this.cdr.detectChanges();
    });
  }

  onNewsModelUpdated(event: ModelUpdatedEvent<NewsArticle>): void {
    const count = event.api.getDisplayedRowCount();
    if (count === this.gridDisplayedCount) return;
    queueMicrotask(() => {
      this.gridDisplayedCount = count;
      this.cdr.detectChanges();
    });
  }

  onGridSelectionChanged(event: SelectionChangedEvent<NewsArticle>): void {
    this.selectedArticleIds = new Set(event.api.getSelectedRows().map((row) => row.id));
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
    this.newsGridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
  }

  isArticleLive(art: NewsArticle): boolean {
    return isArticleLiveOnFeed(art);
  }

  applyQuickTab(tab: PublishedNewsStatusTab): void {
    this.statusFilter = tab;
    this.mediaFormat = 'ALL';
    this.linkedFilter = 'ALL';
    this.applyFilter();
  }

  toggleQuickYoutube(): void {
    this.mediaFormat = this.mediaFormat === 'youtube' ? 'ALL' : 'youtube';
    if (this.mediaFormat === 'youtube' && this.statusFilter !== 'ALL' && this.statusFilter !== 'LIVE') {
      this.statusFilter = 'LIVE';
    }
    this.applyFilter();
  }

  toggleQuickLinked(kind: PublishedNewsLinkedFilter): void {
    this.linkedFilter = this.linkedFilter === kind ? 'ALL' : kind;
    this.statusFilter = 'ALL';
    this.applyFilter();
  }

  resetFilters(): void {
    this.searchText = '';
    this.quickFilterText = '';
    this.statusFilter = 'LIVE';
    this.categoryFilter = 'ALL';
    this.localityFilter = 'ALL';
    this.publisherFilter = 'ALL';
    this.mediaFormat = 'ALL';
    this.linkedFilter = 'ALL';
    this.hideExpired = false;
    this.sortBy = 'published_desc';
    this.visibleLimit = 30;
    this.newsGridApi?.setFilterModel(null);
    this.applyFilter();
  }

  showMore(): void {
    this.visibleLimit += 30;
    this.updateVisibleSlice();
  }

  toggleCompactMode(): void {
    this.compactMode = !this.compactMode;
    this.cdr.detectChanges();
  }

  toggleLegacyProjection(): void {
    this.showLegacyProjection = !this.showLegacyProjection;
    this.cdr.detectChanges();
  }

  toggleSelectArticle(id: string, checked: boolean): void {
    const next = new Set(this.selectedArticleIds);
    if (checked) next.add(id);
    else next.delete(id);
    this.selectedArticleIds = next;
  }

  toggleSelectAllVisible(): void {
    if (this.viewMode === 'table' && this.newsGridApi) {
      if (this.allVisibleSelected) {
        this.newsGridApi.deselectAll();
      } else {
        this.newsGridApi.selectAllFiltered();
      }
      return;
    }
    if (this.allVisibleSelected) {
      this.selectedArticleIds = new Set<string>();
      return;
    }
    this.selectedArticleIds = new Set(this.visibleArticles.map((a) => a.id));
  }

  clearSelection(): void {
    this.newsGridApi?.deselectAll();
    this.selectedArticleIds = new Set<string>();
  }

  async applyBulkAction(action: 'unpublish' | 'archive' | 'approve_publish'): Promise<void> {
    if (this.selectedArticleIds.size === 0 || this.busy) return;
    const ids = Array.from(this.selectedArticleIds);
    this.busy = true;
    this.cdr.detectChanges();
    let updatedCount = 0;
    try {
      for (const id of ids) {
        const updated = await this.newsService.decideArticle(id, { action });
        this.articles = this.articles.map((item) => (item.id === updated.id ? updated : item));
        updatedCount += 1;
      }
      this.selectedArticleIds = new Set<string>();
      this.applyFilter();
      this.snack.open(`Updated ${updatedCount} story(ies) (${action}).`, 'OK', { duration: 3500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Bulk action failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  applyFilter(): void {
    const now = Date.now();
    this.summaryStats = summarizePublishedArticles(
      this.articles,
      this.linkedAlerts,
      this.linkedEvents,
      now
    );
    this.filteredArticles = filterAndSortPublishedArticles(
      this.articles,
      {
        searchText: this.searchText,
        statusFilter: this.statusFilter,
        categoryFilter: this.categoryFilter,
        localityFilter: this.localityFilter,
        publisherFilter: this.publisherFilter,
        mediaFormat: this.mediaFormat,
        linkedFilter: this.linkedFilter,
        hideExpired: this.hideExpired,
        sortBy: this.sortBy,
      },
      this.linkedAlerts,
      this.linkedEvents,
      now
    );
    this.updateVisibleSlice();
  }

  private updateVisibleSlice(): void {
    this.visibleArticles = this.filteredArticles.slice(0, this.visibleLimit);
    this.visibleGroups = groupPublishedArticles(this.visibleArticles, this.groupBy);
    queueMicrotask(() => this.newsGridApi?.refreshCells({ force: true }));
    this.cdr.detectChanges();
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
      this.newsGridApi?.refreshCells({ force: true });
      this.cdr.detectChanges();
      return;
    }
    this.alertingId = null;
    this.eventingId = null;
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
      expiresDate: formatEpochToLocalDateInput(art.expiresAt),
      expiresTime: formatEpochToLocalTimeInput(art.expiresAt),
      note: '',
    };
    this.newsGridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
  }

  isExpired(ms: number | null | undefined): boolean {
    return isExpiredTimestamp(ms);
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

  onManualCategoryChange(category: NewsCategory): void {
    if (category === 'global_emergency') {
      this.manualForm.label = 'global_advisory';
    } else if (this.manualForm.label === 'global_advisory') {
      this.manualForm.label =
        this.manualForm.sourceType === 'official' || this.manualForm.sourceType === 'admin'
          ? 'official_update'
          : 'verified_news';
    }
  }

  onManualPublisherChange(pubId: string): void {
    const pub = this.publishers.find((p) => p.id === pubId);
    if (!pub) return;
    this.manualForm.sourceName = pub.name;
    if (pub.websiteUrl) this.manualForm.sourceUrl = pub.websiteUrl;
    if (pub.allowedLocalities?.length) this.manualForm.localityId = pub.allowedLocalities[0];
    if (pub.type === 'government_department' || pub.type === 'local_authority' || pub.type === 'official') {
      this.manualForm.sourceType = 'official';
    } else {
      this.manualForm.sourceType = 'publisher';
    }
  }

  toggleAlertPanel(art: NewsArticle): void {
    if (this.alertingId === art.id) {
      this.alertingId = null;
      this.newsGridApi?.refreshCells({ force: true });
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
    };
    this.newsGridApi?.refreshCells({ force: true });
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
      this.newsGridApi?.refreshCells({ force: true });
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
    };
    this.newsGridApi?.refreshCells({ force: true });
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
    this.busyActionKey = `${art.id}:${action}`;
    this.newsGridApi?.refreshCells({ columns: ['actions'], force: true });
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
      this.articles = this.articles.map((item) => (item.id === updated.id ? updated : item));
      this.applyFilter();
      this.editingId = null;
      const [legacy, alerts, events] = await Promise.all([
        this.newsService.fetchLegacyPublicNews().catch(() => this.legacyPublicItems),
        this.newsService.fetchPublisherLinkedAlerts().catch(() => this.linkedAlerts),
        this.newsService.fetchPublisherLinkedEvents().catch(() => this.linkedEvents),
      ]);
      this.legacyPublicItems = legacy;
      this.linkedAlerts = alerts;
      this.linkedEvents = events;
      this.snack.open(`Story updated (${action}).`, 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Operation failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.busyActionKey = null;
      this.newsGridApi?.refreshCells({ columns: ['actions'], force: true });
      this.cdr.detectChanges();
    }
  }

  async publishManualStory(): Promise<void> {
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const expiresAt = resolveExpiryTimestampFromDate(
        this.manualForm.expiresDate,
        this.manualForm.expiresTime
      );
      await this.adminData.publishNewsItem({
        headline: this.manualForm.headline.trim(),
        excerpt: this.manualForm.excerpt.trim(),
        category: this.manualForm.category,
        label: this.manualForm.label,
        sourceType: this.manualForm.sourceType,
        publisherId: this.manualForm.publisherId || null,
        localityId: this.manualForm.localityId,
        sourceName: this.manualForm.sourceName.trim(),
        sourceUrl: this.manualForm.sourceUrl.trim(),
        thumbnailUrl: null,
        expiresAt,
        alsoPublishAlert: this.manualForm.alsoPublishAlert
          ? {
              severity: this.manualForm.alertSeverity,
              expiresAt,
            }
          : null,
        alsoPublishEvent: this.manualForm.alsoPublishEvent
          ? {
              category: this.manualForm.eventCategory,
              venue: this.manualForm.eventVenue,
              startAt:
                resolveEventTimestampFromDate(
                  this.manualForm.eventStartDate,
                  this.manualForm.eventStartTime
                ) ?? Date.now() + 86_400_000,
              endAt: expiresAt,
            }
          : null,
      });
      const publishedAlert = this.manualForm.alsoPublishAlert;
      const publishedEvent = this.manualForm.alsoPublishEvent;
      this.manualForm.headline = '';
      this.manualForm.excerpt = '';
      this.manualForm.expiresDate = '';
      this.manualForm.expiresTime = '';
      this.manualForm.alsoPublishAlert = false;
      this.manualForm.alsoPublishEvent = false;
      this.manualForm.eventVenue = '';
      this.manualForm.eventStartDate = '';
      this.showManualForm = false;
      const extraMsg = [publishedAlert ? 'Alert' : '', publishedEvent ? 'Event' : ''].filter(Boolean).join(' & ');
      this.snack.open(
        extraMsg ? `Story & ${extraMsg} published.` : 'Manual story published.',
        'OK',
        { duration: 3000 }
      );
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

  async setLegacyStatus(item: NewsItem, nextStatus: NewsItem['status']): Promise<void> {
    this.busy = true;
    this.cdr.detectChanges();
    try {
      await this.adminData.updateNewsStatus(
        item,
        nextStatus,
        nextStatus === 'removed' ? 'Unpublished from Published News' : 'Republished from Published News'
      );
      this.snack.open(
        nextStatus === 'removed' ? 'Story unpublished and hidden from feed.' : 'Story republished.',
        'OK',
        { duration: 3000 }
      );
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Status update failed', 'Close', {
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
