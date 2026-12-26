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
import { AdminDataService } from '../../core/firebase/admin-data.service';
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
  type NewsItem,
  type NewsSourceType,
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
  selector: 'app-published-news-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatCheckboxModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatIconModule,
    YouTubeIconComponent,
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
            <input matInput type="date" [(ngModel)]="manualForm.expiresDate" />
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
                <input matInput type="date" [(ngModel)]="manualForm.eventStartDate" />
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
            <mat-option value="expired">Expired (Hidden)</mat-option>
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

        <div style="display: flex; align-items: center;">
          <mat-checkbox [(ngModel)]="hideExpired" (ngModelChange)="applyFilter()">
            Hide expired items
          </mat-checkbox>
        </div>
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
                  @if (isYouTubeArticle(art)) {
                    <span class="badge yt-badge"><app-youtube-icon [size]="12" /> YouTube</span>
                  }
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
                  @if (art.expiresAt) {
                    <span class="badge" [class]="isExpired(art.expiresAt) ? 'withdrawn' : 'status-corrected'">
                      {{ isExpired(art.expiresAt) ? 'EXPIRED · Hidden since ' + formatTime(art.expiresAt) : 'Hides after ' + formatTime(art.expiresAt) }}
                    </span>
                  }
                  @if (getAlertForArticle(art.id); as linkedAlert) {
                    @if (!linkedAlert.active) {
                      <span class="badge neutral">Alert Deactivated</span>
                    } @else if (isExpired(linkedAlert.expiresAt)) {
                      <span class="badge withdrawn">Alert Expired (Hidden)</span>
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
                      <span class="badge withdrawn">Event Cancelled</span>
                    } @else {
                      <span class="badge verified">
                        Event: {{ linkedEvent.category }} ({{ formatTime(linkedEvent.startAt) }})
                      </span>
                    }
                  }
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

                  <mat-form-field appearance="outline">
                    <mat-label>Hide after Date (optional)</mat-label>
                    <input matInput type="date" [(ngModel)]="editDraft.expiresDate" />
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
                    <input matInput type="date" [(ngModel)]="alertDraft.expiresDate" />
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
                  <span class="badge" [class]="item.status === 'published' || item.status === 'corrected' ? 'status-published' : 'status-unpublished'">
                    {{ item.status }}
                  </span>
                  @if (item.expiresAt) {
                    · {{ isExpired(item.expiresAt) ? 'EXPIRED (Hidden)' : 'Hides ' + formatTime(item.expiresAt) }}
                  }
                  · {{ formatTime(item.sourcePublishedAt) }}
                </div>
              </div>
              <div class="btn-row">
                @if (item.status === 'published' || item.status === 'corrected') {
                  <button
                    mat-stroked-button
                    color="warn"
                    type="button"
                    [disabled]="busy"
                    (click)="setLegacyStatus(item, 'removed')"
                  >
                    Unpublish
                  </button>
                } @else {
                  <button
                    mat-stroked-button
                    color="primary"
                    type="button"
                    [disabled]="busy"
                    (click)="setLegacyStatus(item, 'published')"
                  >
                    Republish
                  </button>
                }
                <a [href]="item.sourceUrl" target="_blank" rel="noopener noreferrer">Source</a>
              </div>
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
  backfillingLocalities = false;
  showManualForm = false;

  articles: NewsArticle[] = [];
  filteredArticles: NewsArticle[] = [];
  legacyPublicItems: NewsItem[] = [];
  publishers: Publisher[] = [];
  linkedAlerts: Record<string, LocalityAlert> = {};
  linkedEvents: Record<string, EventItem> = {};

  searchText = '';
  statusFilter = 'ACTIVE';
  publisherFilter = 'ALL';
  hideExpired = false;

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

  async ngOnInit(): Promise<void> {
    await this.loadAll();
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

  applyFilter(): void {
    const q = this.searchText.trim().toLowerCase();
    const now = Date.now();
    this.filteredArticles = this.articles.filter((a) => {
      const articleExpired = isExpiredTimestamp(a.expiresAt, now);
      if (this.hideExpired && articleExpired) return false;
      if (this.statusFilter === 'expired') {
        if (!articleExpired) return false;
      } else if (this.statusFilter === 'ACTIVE') {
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
    this.alertingId = null;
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
        label:
          this.manualForm.sourceType === 'official' || this.manualForm.sourceType === 'admin'
            ? 'official_update'
            : 'verified_news',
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
