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
import {
  YouTubeIconComponent,
  formatEpochToLocalDateInput,
  formatEpochToLocalTimeInput,
  getDeterministicPublisherAlertId,
  getDeterministicPublisherEventId,
  inferAlertSeverityFromText,
  inferEventCategoryFromText,
  isExpiredTimestamp,
  isYouTubeSourceRecord,
  resolveEventTimestampFromDate,
  resolveExpiryTimestampFromDate,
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
    YouTubeIconComponent,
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
                    <input matInput type="date" [(ngModel)]="editDraft.expiresDate" />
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
                    Save & Approve Publish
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
                    <input matInput type="date" [(ngModel)]="alertDraft.expiresDate" />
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
                  <button mat-stroked-button type="button" [disabled]="busy" (click)="alertingId = null">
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
                    <input matInput type="date" [(ngModel)]="eventDraft.startDate" />
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>Start Time (default 09:00)</mat-label>
                    <input matInput type="time" [(ngModel)]="eventDraft.startTime" />
                  </mat-form-field>

                  <mat-form-field appearance="outline">
                    <mat-label>End Date (optional)</mat-label>
                    <input matInput type="date" [(ngModel)]="eventDraft.endDate" />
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
                  <button mat-stroked-button type="button" [disabled]="busy" (click)="eventingId = null">
                    Cancel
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

  loading = true;
  busy = false;
  backfillingLocalities = false;
  articles: NewsArticle[] = [];
  filtered: NewsArticle[] = [];
  publishers: Publisher[] = [];
  linkedAlerts: Record<string, LocalityAlert> = {};
  linkedEvents: Record<string, EventItem> = {};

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
        this.newsService.fetchArticles(),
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
