import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  ALERT_SEVERITIES,
  GOA_LOCALITIES_SEED,
  combineDateAndTimeLocal,
  extractDateFromLocalDateTime,
  extractTimeFromLocalDateTime,
  formatIndianDateTime,
  fromDatePickerValue,
  isExpiredTimestamp,
  resolveExpiryTimestampFromDate,
  toDatePickerValue,
  type AlertSeverity,
  type Comment,
  type ContentReport,
  type LocalityAlert,
  type ModerationLog,
  type ModerationStatus,
  type Post,
  type MediaAttachment,
} from '../../shared';
import { AdminDataService, type CommunityIdentityOption } from '../../core/firebase/admin-data.service';

@Component({
  selector: 'app-moderation-alerts',
  standalone: true,
  providers: [provideNativeDateAdapter()],
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatTabsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSnackBarModule,
  ],
  template: `
    <h1>Content Moderation, Emergency Alerts & Audit Trail</h1>

    <mat-tab-group>
      <mat-tab label="Reported Content ({{ pendingReportsCount }} pending)">
        <div class="tab-body stack">
          @for (rep of contentReports; track rep.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div>
                  <span class="pill">{{ rep.status }}</span>
                  <span class="pill">{{ rep.targetType }}</span>
                  <span class="pill">{{ rep.reason }}</span>
                  <div class="muted">
                    Target: <code>{{ rep.targetPath }}</code> · Reported
                    {{ formatTime(rep.createdAt) }}
                  </div>
                  @if (rep.details) {
                    <p>{{ rep.details }}</p>
                  }
              <div class="action-row">
                <button mat-stroked-button type="button" [disabled]="loadingReportId === rep.id" (click)="viewReportedContent(rep)">
                  {{ loadingReportId === rep.id ? 'Loading content…' : 'View reported content' }}
                </button>
              </div>
              @if (viewedContent[rep.id]; as content) {
                <mat-card class="reported-preview">
                  <strong>{{ previewTitle(rep, content) }}</strong>
                  <p>{{ previewBody(rep, content) || 'No text content is available for this record.' }}</p>
                  @if (content['createdAt']) {
                    <div class="muted">Content created {{ formatTime(asTimestamp(content['createdAt'])) }}</div>
                  }
                </mat-card>
              }
                </div>
              </div>

              @if (rep.status === 'pending' || rep.status === 'reviewing') {
                <div class="action-row">
                  <mat-form-field appearance="outline" class="note-input">
                    <mat-label>Moderation note</mat-label>
                    <input matInput [(ngModel)]="resolutionNotes[rep.id]" />
                  </mat-form-field>
                  <button
                    mat-flat-button
                    color="warn"
                    type="button"
                    (click)="resolve(rep, 'action_taken', true)"
                  >
                    Remove Content & Close
                  </button>
                  <button
                    mat-stroked-button
                    type="button"
                    (click)="resolve(rep, 'dismissed', false)"
                  >
                    Dismiss Flag
                  </button>
                </div>
              }
            </mat-card>
          } @empty {
            <mat-card class="panel">No reported content in queue.</mat-card>
          }
        </div>
      </mat-tab>

      <mat-tab label="Community Posts ({{ posts.length }})">
        <div class="tab-body stack">
          <div class="row-between">
            <h2>Community Management</h2>
            <div class="action-row">
              <button mat-stroked-button type="button" (click)="openCommunityBulkComposer()">Bulk Create from JSON</button>
              <button mat-flat-button color="primary" type="button" (click)="openCommunityComposer()">Create Community Post</button>
            </div>
          </div>
          @if (communityBulkOpen) {
            <mat-card class="panel stack">
              <h3>Bulk Create Community Posts</h3>
              <p class="muted">Paste a JSON array of up to 10 text posts. Choose one publishing account and status for the batch. Each item needs a body; category and location can be set per post.</p>
              <div class="form-grid">
                <mat-form-field appearance="outline">
                  <mat-label>Publish as (required)</mat-label>
                  <mat-select [(ngModel)]="communityBulkIdentityId" (ngModelChange)="resetCommunityBulkPreview()">
                    @for (identity of communityIdentities; track identity.id) { <mat-option [value]="identity.id">{{ identity.label }}</mat-option> }
                    @empty { <mat-option disabled>{{ communityBulkLoadingIdentities ? 'Loading accounts…' : 'No authorized accounts available' }}</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Publishing status for batch</mat-label>
                  <mat-select [(ngModel)]="communityBulkWorkflowState" (ngModelChange)="resetCommunityBulkPreview()">
                    <mat-option value="draft">Draft</mat-option>
                    <mat-option value="pending_approval">Pending Approval</mat-option>
                    <mat-option value="published">Publish Now</mat-option>
                  </mat-select>
                </mat-form-field>
              </div>
              @if (communityBulkLoadingIdentities) { <p class="muted">Loading authorized publishing accounts…</p> }
              @if (communityBulkIdentityWarning) { <p class="muted">{{ communityBulkIdentityWarning }}</p> }
              @if (!communityBulkLoadingIdentities && !communityIdentities.length) { <p class="muted">No authorized publishing account is available for your admin account. Ask an administrator to grant publishing permission or authorize a publisher identity.</p> }
              <mat-form-field appearance="outline">
                <mat-label>Posts JSON</mat-label>
                <textarea matInput rows="12" [(ngModel)]="communityBulkJson" (ngModelChange)="resetCommunityBulkPreview()" placeholder='[{"body":"Welcome to Goa Connect!","categoryTag":"community_announcements","locationId":"loc_in_ga"}]'></textarea>
              </mat-form-field>
              <p class="muted">Allowed fields: <code>body</code> (required), <code>categoryTag</code>, <code>locationId</code>, <code>externalLinks</code> (array of up to 5 URLs). Missing category/location use the defaults below.</p>
              <div class="form-grid">
                <mat-form-field appearance="outline">
                  <mat-label>Default category</mat-label>
                  <mat-select [(ngModel)]="communityBulkDefaultCategory" (ngModelChange)="resetCommunityBulkPreview()">
                    @for (category of communityCategories; track category.id) { <mat-option [value]="category.id">{{ category.label }}</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Default location</mat-label>
                  <mat-select [(ngModel)]="communityBulkDefaultLocationId" (ngModelChange)="resetCommunityBulkPreview()">
                    @for (loc of communityLocations; track loc.id) { <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level.replace('_', ' ') }})</mat-option> }
                  </mat-select>
                </mat-form-field>
              </div>
              @if (communityBulkValidationMessage) { <p class="muted">{{ communityBulkValidationMessage }}</p> }
              @if (communityBulkResults.length) { <div class="stack"><strong>Import results</strong>@for (result of communityBulkResults; track $index) { <p class="muted">{{ result }}</p> }</div> }
              <div class="action-row">
                <button mat-stroked-button type="button" [disabled]="savingCommunityBulk" (click)="validateCommunityBulkJson()">Validate JSON</button>
                @if (communityBulkRows.length) {
                  <button mat-flat-button color="primary" type="button" [disabled]="savingCommunityBulk || !communityBulkIdentityId" (click)="createCommunityBulkPosts()">
                    {{ savingCommunityBulk ? 'Creating…' : 'Create ' + communityBulkRows.length + ' Posts' }}
                  </button>
                }
                <button mat-stroked-button type="button" [disabled]="savingCommunityBulk" (click)="closeCommunityBulkComposer()">Close</button>
              </div>
            </mat-card>
          }
          @if (communityComposerOpen) {
            <mat-card class="panel stack">
              <h3>{{ editingCommunityPost ? 'Edit Community Post' : 'Create Community Post' }}</h3>
              <p class="muted">Posts display the selected publishing account. Organization and government accounts require verified authorization.</p>
              <div class="form-grid">
                <mat-form-field appearance="outline">
                  <mat-label>Publish as</mat-label>
                  <mat-select [(ngModel)]="communityIdentityId">
                    @for (identity of communityIdentities; track identity.id) { <mat-option [value]="identity.id">{{ identity.label }}</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Category</mat-label>
                  <mat-select [(ngModel)]="communityCategory">
                    @for (category of communityCategories; track category.id) { <mat-option [value]="category.id">{{ category.label }}</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Location audience</mat-label>
                  <mat-select [(ngModel)]="communityLocationId" (ngModelChange)="communityVisibility = $event === 'loc_in_ga' ? 'public' : 'locality'">
                    @for (loc of communityLocations; track loc.id) { <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level.replace('_', ' ') }})</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Publishing status</mat-label>
                  <mat-select [(ngModel)]="communityWorkflowState">
                    <mat-option value="draft">Draft</mat-option>
                    <mat-option value="pending_approval">Pending Approval</mat-option>
                    <mat-option value="published">Publish Now</mat-option>
                    @if (communityPostSchedulingEnabled) { <mat-option value="scheduled">Scheduled</mat-option> }
                  </mat-select>
                </mat-form-field>
                @if (communityPostSchedulingEnabled && communityWorkflowState === 'scheduled') {
                  <mat-form-field appearance="outline">
                    <mat-label>Publish Date</mat-label>
                    <input
                      matInput
                      [matDatepicker]="scheduleDatePicker"
                      [ngModel]="toDatePickerValue(extractDateFromLocalDateTime(communityScheduledAtInput))"
                      (ngModelChange)="onScheduleDateChange($event)"
                      (click)="scheduleDatePicker.open()"
                      placeholder="MM/DD/YYYY"
                    />
                    <mat-datepicker-toggle matIconSuffix [for]="scheduleDatePicker"></mat-datepicker-toggle>
                    <mat-datepicker #scheduleDatePicker></mat-datepicker>
                  </mat-form-field>
                  <mat-form-field appearance="outline">
                    <mat-label>Publish Time</mat-label>
                    <input
                      matInput
                      type="time"
                      [ngModel]="extractTimeFromLocalDateTime(communityScheduledAtInput, '09:00')"
                      (ngModelChange)="onScheduleTimeChange($event)"
                    />
                  </mat-form-field>
                  <p class="muted">Scheduled posts are checked once per day, so publication may be delayed by up to one day.</p>
                }
              </div>
              <mat-form-field appearance="outline">
                <mat-label>Post text</mat-label>
                <textarea matInput rows="5" maxlength="3000" [(ngModel)]="communityBody"></textarea>
                <mat-hint align="end">{{ communityBody.length }}/3000</mat-hint>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>External links (optional, one per line)</mat-label>
                <textarea matInput rows="2" [(ngModel)]="communityLinksText"></textarea>
              </mat-form-field>
              <label class="file-picker">Images (up to 10, max 10 MB each)
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple (change)="onCommunityImageFiles($event)" />
              </label>
              @if (selectedCommunityImages.length || communityMedia.length) { <p class="muted">{{ communityMedia.length }} attached · {{ selectedCommunityImages.length }} new image(s) selected</p> }
              <div class="action-row">
                <button mat-flat-button color="primary" type="button" [disabled]="savingCommunityPost || !communityBody.trim() || !communityIdentityId" (click)="saveCommunityPost()">
                  {{ savingCommunityPost ? 'Saving…' : communityWorkflowState === 'published' ? 'Publish Post' : communityWorkflowState === 'scheduled' ? 'Schedule Post' : 'Save Post' }}
                </button>
                <button mat-stroked-button type="button" (click)="closeCommunityComposer()">Cancel</button>
              </div>
            </mat-card>
          }
          @for (post of posts; track post.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div>
                  <span class="pill">{{ post.moderationStatus }}</span>
                  <span class="pill">{{ post.type }}</span>
                  <span class="pill">{{ post.visibility }}</span>
                  <span class="pill">{{ post.localitySnapshot.name }}</span>
                  @if (post.workflowState) { <span class="pill">{{ post.workflowState.replace('_', ' ') }}</span> }
                  <div class="muted">
                    By <strong>{{ post.authorSnapshot.displayName }}</strong> ·
                    {{ formatTime(post.createdAt) }} · Likes {{ post.engagement.likeCount }} ·
                    Comments {{ post.engagement.commentCount }} · Photos {{ post.media.length }}
                  </div>
                  <p>{{ post.body }}</p>
                  @if (post.publisherIdentity) { <div class="muted">Published as {{ post.publisherIdentity.label }}</div> }
                </div>
                <div class="action-row" style="border-top: 0; margin-top: 0; padding-top: 0;">
                  @if (post.publisherIdentity && post.workflowState !== 'archived') {
                    <button mat-stroked-button type="button" (click)="editCommunityPost(post)">Edit</button>
                    @if (post.workflowState !== 'published') { <button mat-stroked-button color="primary" type="button" (click)="transitionCommunityPost(post, 'published')">Publish now</button> }
                    <button mat-stroked-button type="button" (click)="transitionCommunityPost(post, 'archived')">Archive</button>
                  }
                  @if (post.publisherIdentity) {
                    @if (post.workflowState === 'published') {
                      <button mat-stroked-button color="warn" type="button" (click)="setPostStatus(post, 'hidden')">Hide Post</button>
                    } @else if (post.workflowState === 'hidden') {
                      <button mat-stroked-button color="primary" type="button" (click)="transitionCommunityPost(post, 'published')">Restore Published</button>
                    }
                  } @else if (post.moderationStatus === 'active') {
                    <button
                      mat-stroked-button
                      color="warn"
                      type="button"
                      (click)="setPostStatus(post, 'hidden')"
                    >
                      Hide Post
                    </button>
                  } @else {
                    <button
                      mat-stroked-button
                      color="primary"
                      type="button"
                      (click)="setPostStatus(post, 'active')"
                    >
                      Restore Active
                    </button>
                  }
                  <button
                    mat-stroked-button
                    type="button"
                    (click)="togglePostComments(post)"
                  >
                    {{
                      expandedCommentPostIds[post.id]
                        ? 'Hide Replies'
                        : 'Replies (' + (postCommentsByPostId[post.id]?.length ?? post.engagement.commentCount) + ')'
                    }}
                  </button>
                </div>
              </div>

              @if (expandedCommentPostIds[post.id]) {
                <div class="reported-preview stack">
                  @if (loadingCommentsPostId === post.id) {
                    <div class="muted">Loading comments…</div>
                  } @else {
                    @for (comment of (postCommentsByPostId[post.id] ?? []); track comment.id) {
                      <div>
                        <strong>{{ comment.authorSnapshot.displayName }}</strong>
                        @if (comment.moderationStatus !== 'active') {
                          <span class="pill">{{ comment.moderationStatus }}</span>
                        }
                        <span class="muted"> · {{ formatTime(comment.createdAt) }}</span>
                        <div>{{ comment.body }}</div>
                      </div>
                    } @empty {
                      <div class="muted">No comments on this post yet.</div>
                    }
                  }

                  @if (isAdminUser) {
                    @if (post.moderationStatus === 'active') {
                      <div class="action-row">
                        <span class="pill" style="background: #dcfce7; color: #166534;">
                          Admin-only reply
                        </span>
                        <mat-form-field appearance="outline" class="note-input">
                          <mat-label>Reply as Admin (visible in feed)</mat-label>
                          <textarea
                            matInput
                            rows="2"
                            maxlength="1000"
                            [(ngModel)]="adminReplyDrafts[post.id]"
                            placeholder="Write an official admin reply to this post..."
                          ></textarea>
                        </mat-form-field>
                        <button
                          mat-flat-button
                          color="primary"
                          type="button"
                          [disabled]="replyingPostId === post.id || !(adminReplyDrafts[post.id] || '').trim()"
                          (click)="replyAsAdmin(post)"
                        >
                          {{ replyingPostId === post.id ? 'Posting…' : 'Reply as Admin' }}
                        </button>
                      </div>
                    } @else {
                      <div class="muted">
                        Restore this post to active before posting an Admin reply.
                      </div>
                    }
                  } @else {
                    <div class="muted">
                      Replying inside Moderation is restricted to Administrators.
                    </div>
                  }
                </div>
              }
            </mat-card>
          } @empty {
            <mat-card class="panel">No community posts synced yet.</mat-card>
          }
        </div>
      </mat-tab>

      <mat-tab label="Locality Emergency Alerts ({{ alerts.length }})">
        <div class="tab-body stack">
          <mat-card class="panel">
            <h2>Broadcast Official Locality Alert</h2>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Target Goa Locality</mat-label>
                <mat-select [(ngModel)]="alertLocalityId">
                  @for (loc of localityOptions; track loc.id) {
                    <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Severity</mat-label>
                <mat-select [(ngModel)]="alertSeverity">
                  @for (sev of severities; track sev) {
                    <mat-option [value]="sev">{{ sev }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Title</mat-label>
                <input matInput [(ngModel)]="alertTitle" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Hide after Date (optional)</mat-label>
                <input
                  matInput
                  [matDatepicker]="modAlertExpiresPicker"
                  [ngModel]="toDatePickerValue(alertExpiresDate)"
                  (ngModelChange)="alertExpiresDate = fromDatePickerValue($event)"
                  (click)="modAlertExpiresPicker.open()"
                  placeholder="MM/DD/YYYY"
                />
                <mat-datepicker-toggle matIconSuffix [for]="modAlertExpiresPicker"></mat-datepicker-toggle>
                <mat-datepicker #modAlertExpiresPicker></mat-datepicker>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Hide at Time (optional, default 23:59)</mat-label>
                <input matInput type="time" [(ngModel)]="alertExpiresTime" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Or Expires in Hours (if no date set)</mat-label>
                <input matInput type="number" min="1" [(ngModel)]="alertHours" />
              </mat-form-field>

              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Alert Details</mat-label>
                <textarea matInput rows="3" [(ngModel)]="alertBody"></textarea>
              </mat-form-field>
            </div>
            <div class="action-row" style="border-top: none; padding-top: 0;">
              <button mat-flat-button color="warn" type="button" (click)="broadcastAlert()">
                Publish Locality Alert
              </button>
              <mat-checkbox [(ngModel)]="hideExpiredAlerts">
                Hide expired / inactive alerts ({{ expiredOrInactiveAlertsCount }})
              </mat-checkbox>
              @if (expiredActiveAlertsCount > 0) {
                <button mat-stroked-button type="button" (click)="deactivateAllExpired()">
                  Deactivate Expired ({{ expiredActiveAlertsCount }})
                </button>
              }
            </div>
          </mat-card>

          @for (alert of visibleAlerts; track alert.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div>
                  <span class="pill">{{ alert.severity | uppercase }}</span>
                  @if (!alert.active) {
                    <span class="pill">INACTIVE · Hidden</span>
                  } @else if (isAlertExpired(alert)) {
                    <span class="pill" style="background: #fee2e2; color: #991b1b;">EXPIRED · Auto-Hidden</span>
                  } @else {
                    <span class="pill" style="background: #dcfce7; color: #166534;">ACTIVE</span>
                  }
                  <span class="pill">{{ alert.localitySnapshot.name }}</span>
                  <h3>{{ alert.title }}</h3>
                  <p>{{ alert.body }}</p>
                  <div class="muted">
                    Created {{ formatTime(alert.createdAt) }}
                    @if (alert.expiresAt) {
                      · {{ isAlertExpired(alert) ? 'Hidden since' : 'Visible until' }} {{ formatTime(alert.expiresAt) }}
                    } @else {
                      · No expiry date
                    }
                  </div>
                </div>
                @if (alert.active) {
                  <button mat-stroked-button type="button" (click)="deactivate(alert)">
                    Hide / Deactivate Alert
                  </button>
                }
              </div>
            </mat-card>
          } @empty {
            <mat-card class="panel">No alerts match the current filter.</mat-card>
          }
        </div>
      </mat-tab>

      <mat-tab label="Audit Logs ({{ logs.length }})">
        <div class="tab-body stack">
          @for (log of logs; track log.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div>
                  <span class="pill">{{ log.action }}</span>
                  <strong>{{ log.targetType }}</strong> · <code>{{ log.targetId }}</code>
                  <div class="muted">{{ log.note }}</div>
                </div>
                <div class="muted">
                  {{ log.actorRole }} ({{ log.actorId }}) · {{ formatTime(log.createdAt) }}
                </div>
              </div>
            </mat-card>
          }
        </div>
      </mat-tab>
    </mat-tab-group>
  `,
  styles: [
    `
      h1 {
        margin: 0 0 16px;
        font-size: 22px;
      }
      .tab-body {
        padding-top: 16px;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .panel {
        padding: 16px;
        border-radius: 12px;
        border: 1px solid var(--gc-border);
      }
      .row-between {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        flex-wrap: wrap;
      }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 10px;
        margin-top: 10px;
      }
      .span-2 {
        grid-column: span 2;
      }
      .action-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--gc-border);
      }
      .note-input {
        flex: 1;
        min-width: 220px;
      }
      .file-picker { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--gc-text-secondary); }
      .reported-preview {
        margin-top: 10px;
        padding: 12px;
        background: #f8faf8;
        overflow-wrap: anywhere;
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: #eef2ee;
        margin-right: 6px;
      }
      .muted {
        font-size: 12px;
        color: var(--gc-text-secondary);
        margin-top: 4px;
      }
    `,
  ],
})
export class ModerationAlertsComponent implements OnInit {
  private readonly adminData = inject(AdminDataService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly severities = ALERT_SEVERITIES;
  readonly toDatePickerValue = toDatePickerValue;
  readonly fromDatePickerValue = fromDatePickerValue;
  readonly extractDateFromLocalDateTime = extractDateFromLocalDateTime;
  readonly extractTimeFromLocalDateTime = extractTimeFromLocalDateTime;

  onScheduleDateChange(val: Date | string | null): void {
    const ymd = fromDatePickerValue(val);
    const time = extractTimeFromLocalDateTime(this.communityScheduledAtInput, '09:00');
    this.communityScheduledAtInput = combineDateAndTimeLocal(ymd, time, '09:00');
  }

  onScheduleTimeChange(time: string): void {
    const ymd =
      extractDateFromLocalDateTime(this.communityScheduledAtInput) ||
      fromDatePickerValue(new Date());
    this.communityScheduledAtInput = combineDateAndTimeLocal(ymd, time, '09:00');
  }
  readonly localityOptions = GOA_LOCALITIES_SEED.filter(
    (l) => l.isActive && ['state', 'district', 'taluka', 'city_village', 'ward'].includes(l.level)
  );
  readonly communityLocations = this.localityOptions;
  readonly communityCategories = [
    { id: 'local_updates', label: 'Local Updates' },
    { id: 'community_announcements', label: 'Community Announcements' },
    { id: 'public_information', label: 'Public Information' },
    { id: 'lost_found', label: 'Lost & Found' },
    { id: 'events', label: 'Events' },
    { id: 'infrastructure_issues', label: 'Infrastructure Issues' },
    { id: 'water_electricity', label: 'Water & Electricity' },
    { id: 'traffic_transport', label: 'Traffic & Transport' },
    { id: 'public_safety', label: 'Public Safety' },
    { id: 'general_community', label: 'General Community' },
  ];

  communityComposerOpen = false;
  savingCommunityPost = false;
  communityIdentities: CommunityIdentityOption[] = [];
  communityIdentityId = '';
  communityCategory = 'general_community';
  communityLocationId = 'loc_in_ga';
  communityVisibility: 'public' | 'locality' = 'public';
  communityWorkflowState: NonNullable<Post['workflowState']> = 'draft';
  communityPostSchedulingEnabled = false;
  communityScheduledAtInput = '';
  communityBody = '';
  communityLinksText = '';
  selectedCommunityImages: File[] = [];
  communityMedia: MediaAttachment[] = [];
  editingCommunityPost: Post | null = null;
  communityDraftPostId = '';
  communityBulkOpen = false;
  communityBulkLoadingIdentities = false;
  communityBulkIdentityWarning = '';
  savingCommunityBulk = false;
  communityBulkJson = '';
  communityBulkIdentityId = '';
  communityBulkDefaultCategory = 'community_announcements';
  communityBulkDefaultLocationId = 'loc_in_ga';
  communityBulkWorkflowState: 'draft' | 'pending_approval' | 'published' = 'draft';
  communityBulkRows: Array<{ body: string; categoryTag: string; locationId: string; externalLinks: string[]; postId: string }> = [];
  communityBulkValidationMessage = '';
  communityBulkResults: string[] = [];

  contentReports: ContentReport[] = [];
  posts: Post[] = [];
  alerts: LocalityAlert[] = [];
  logs: ModerationLog[] = [];
  resolutionNotes: Record<string, string> = {};
  viewedContent: Record<string, Record<string, unknown> | null> = {};
  loadingReportId: string | null = null;
  isAdminUser = false;
  expandedCommentPostIds: Record<string, boolean> = {};
  loadingCommentsPostId: string | null = null;
  replyingPostId: string | null = null;
  postCommentsByPostId: Record<string, Comment[] | undefined> = {};
  adminReplyDrafts: Record<string, string> = {};

  alertLocalityId = 'loc_in_ga';
  alertSeverity: AlertSeverity = 'warning';
  alertTitle = '';
  alertBody = '';
  alertExpiresDate = '';
  alertExpiresTime = '';
  alertHours: number | null = 24;
  hideExpiredAlerts = false;

  get visibleAlerts(): LocalityAlert[] {
    if (!this.hideExpiredAlerts) return this.alerts;
    const now = Date.now();
    return this.alerts.filter((a) => a.active && !isExpiredTimestamp(a.expiresAt, now));
  }

  get expiredActiveAlertsCount(): number {
    const now = Date.now();
    return this.alerts.filter((a) => a.active && isExpiredTimestamp(a.expiresAt, now)).length;
  }

  get expiredOrInactiveAlertsCount(): number {
    const now = Date.now();
    return this.alerts.filter((a) => !a.active || isExpiredTimestamp(a.expiresAt, now)).length;
  }

  isAlertExpired(alert: LocalityAlert): boolean {
    return isExpiredTimestamp(alert.expiresAt);
  }

  get pendingReportsCount(): number {
    return this.contentReports.filter(
      (r) => r.status === 'pending' || r.status === 'reviewing'
    ).length;
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    try {
      const [cr, rp, al, overview, staff] = await Promise.all([
        this.adminData.fetchContentReports(),
        this.adminData.fetchRecentPosts(),
        this.adminData.fetchLocalityAlerts(),
        this.adminData.fetchOverviewStats(),
        this.adminData.fetchCurrentStaffContext(),
      ]);
      this.contentReports = cr;
      this.posts = rp;
      this.alerts = al;
      this.logs = overview.recentLogs;
      this.isAdminUser = Boolean(staff?.isAdmin);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed loading moderation queue', 'Close', {
        duration: 4000,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  openCommunityComposer(): void {
    this.editingCommunityPost = null;
    this.communityBody = '';
    this.communityLinksText = '';
    this.communityCategory = 'general_community';
    this.communityLocationId = 'loc_in_ga';
    this.communityVisibility = 'public';
    this.communityWorkflowState = 'draft';
    this.communityScheduledAtInput = '';
    this.selectedCommunityImages = [];
    this.communityMedia = [];
    this.communityDraftPostId = `post_admin_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
    this.communityComposerOpen = true;
    this.communityIdentityId = this.communityIdentities[0]?.id ?? '';
    void Promise.all([
      this.adminData.fetchCommunityPostIdentities(),
      this.adminData.fetchAdminCommunityPosts(),
    ]).then(([identityResult, managedPosts]) => {
        this.communityIdentities = identityResult.identities;
        this.communityPostSchedulingEnabled = identityResult.communityPostSchedulingEnabled;
        if (!identityResult.identities.some((identity) => identity.id === this.communityIdentityId)) {
          this.communityIdentityId = identityResult.identities[0]?.id ?? '';
        }
        const managedById = new Map(managedPosts.map((post) => [post.id, post]));
        this.posts = [...managedById.values(), ...this.posts.filter((post) => !managedById.has(post.id))];
        this.cdr.detectChanges();
      }).catch((err) => this.snack.open(err instanceof Error ? err.message : 'Could not load authorized publishing accounts.', 'Close', { duration: 4500 }));
  }

  openCommunityBulkComposer(): void {
    this.communityBulkOpen = true;
    this.communityBulkLoadingIdentities = true;
    this.communityBulkIdentityWarning = '';
    this.communityBulkRows = [];
    this.communityBulkValidationMessage = '';
    this.communityBulkResults = [];
    void this.adminData.fetchCommunityPostIdentities().then((result) => {
      this.communityIdentities = result.identities;
      this.communityPostSchedulingEnabled = result.communityPostSchedulingEnabled;
      this.communityBulkIdentityWarning = result.warnings?.join(' ') ?? '';
      if (!result.identities.some((identity) => identity.id === this.communityBulkIdentityId)) {
        this.communityBulkIdentityId = result.identities[0]?.id ?? '';
      }
      this.cdr.detectChanges();
    }).catch((err) => {
      this.communityBulkIdentityWarning = err instanceof Error ? err.message : 'Could not load authorized publishing accounts.';
      this.snack.open(this.communityBulkIdentityWarning, 'Close', { duration: 4500 });
    })
      .finally(() => {
        this.communityBulkLoadingIdentities = false;
        this.cdr.detectChanges();
      });
  }

  resetCommunityBulkPreview(): void {
    this.communityBulkRows = [];
    this.communityBulkValidationMessage = '';
  }

  closeCommunityBulkComposer(): void {
    this.communityBulkOpen = false;
    this.communityBulkRows = [];
  }

  async validateCommunityBulkJson(): Promise<void> {
    this.resetCommunityBulkPreview();
    try {
      if (!this.communityBulkIdentityId || !this.communityIdentities.some((identity) => identity.id === this.communityBulkIdentityId)) {
        throw new Error(this.communityIdentities.length ? 'Select an authorized publishing account before validating.' : 'No authorized publishing account is available for your admin account.');
      }
      if (this.communityBulkJson.length > 100_000) throw new Error('JSON must be 100 KB or smaller.');
      const parsed: unknown = JSON.parse(this.communityBulkJson);
      if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 10) {
        throw new Error('Paste a JSON array containing between 1 and 10 posts.');
      }
      const allowedKeys = new Set(['body', 'categoryTag', 'locationId', 'externalLinks']);
      const categoryIds = new Set(this.communityCategories.map((item) => item.id));
      const locationIds = new Set(this.communityLocations.map((item) => item.id));
      const rows = await Promise.all(parsed.map(async (value, index) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Post ${index + 1} must be a JSON object.`);
        const item = value as Record<string, unknown>;
        const unexpected = Object.keys(item).find((key) => !allowedKeys.has(key));
        if (unexpected) throw new Error(`Post ${index + 1} has unsupported field: ${unexpected}.`);
        const body = typeof item['body'] === 'string' ? item['body'].trim() : '';
        if (!body || body.length > 3000) throw new Error(`Post ${index + 1} needs body text up to 3,000 characters.`);
        const categoryTag = typeof item['categoryTag'] === 'string' ? item['categoryTag'] : this.communityBulkDefaultCategory;
        if (!categoryIds.has(categoryTag)) throw new Error(`Post ${index + 1} has an unknown category.`);
        const locationId = typeof item['locationId'] === 'string' ? item['locationId'] : this.communityBulkDefaultLocationId;
        if (!locationIds.has(locationId)) throw new Error(`Post ${index + 1} has an unknown Goa location.`);
        const linksValue = item['externalLinks'] ?? [];
        if (!Array.isArray(linksValue) || linksValue.length > 5 || linksValue.some((link) => typeof link !== 'string')) {
          throw new Error(`Post ${index + 1} externalLinks must be an array of up to 5 URLs.`);
        }
        const externalLinks = linksValue.map((link) => (link as string).trim()).filter(Boolean);
        const stableData = JSON.stringify({ body, categoryTag, locationId, externalLinks, identity: this.communityBulkIdentityId });
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stableData));
        const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 24);
        return { body, categoryTag, locationId, externalLinks, postId: `post_admin_bulk_${hash}` };
      }));
      if (new Set(rows.map((row) => row.postId)).size !== rows.length) throw new Error('Two posts have identical content and metadata; remove or change the duplicate before importing.');
      this.communityBulkRows = rows;
      this.communityBulkValidationMessage = `${rows.length} posts validated. Create will use the selected publisher and status. Repeating this same import is idempotent.`;
    } catch (err) {
      this.communityBulkValidationMessage = err instanceof Error ? err.message : 'Invalid JSON input.';
    }
  }

  async createCommunityBulkPosts(): Promise<void> {
    if (this.savingCommunityBulk || !this.communityBulkRows.length || !this.communityBulkIdentityId) return;
    this.savingCommunityBulk = true;
    this.communityBulkResults = [];
    let succeeded = 0;
    try {
      for (let index = 0; index < this.communityBulkRows.length; index += 1) {
        const row = this.communityBulkRows[index]!;
        try {
          await this.adminData.saveAdminCommunityPost({
            postId: row.postId,
            body: row.body,
            locationId: row.locationId,
            categoryTag: row.categoryTag,
            externalLinks: row.externalLinks,
            media: [],
            visibility: row.locationId === 'loc_in_ga' ? 'public' : 'locality',
            workflowState: this.communityBulkWorkflowState,
            scheduledAt: null,
            publisherIdentityId: this.communityBulkIdentityId,
          });
          succeeded += 1;
          this.communityBulkResults.push(`Post ${index + 1}: created or already imported.`);
        } catch (err) {
          this.communityBulkResults.push(`Post ${index + 1}: ${err instanceof Error ? err.message : 'failed to create.'}`);
        }
        this.cdr.detectChanges();
      }
      this.communityBulkValidationMessage = `${succeeded} of ${this.communityBulkRows.length} posts created or already existed. You can retry safely; previously completed posts use stable IDs.`;
      if (succeeded) await this.load();
    } finally {
      this.savingCommunityBulk = false;
      this.cdr.detectChanges();
    }
  }

  editCommunityPost(post: Post): void {
    if (!post.publisherIdentity) return;
    this.editingCommunityPost = post;
    this.communityDraftPostId = post.id;
    this.communityIdentityId = post.publisherIdentity.id;
    this.communityBody = post.body;
    this.communityCategory = post.categoryTag ?? 'general_community';
    this.communityLocationId = post.localityId;
    this.communityVisibility = post.visibility === 'public' ? 'public' : 'locality';
    this.communityWorkflowState = post.workflowState === 'scheduled' && !this.communityPostSchedulingEnabled
      ? 'draft'
      : post.workflowState ?? (post.moderationStatus === 'active' ? 'published' : 'draft');
    this.communityScheduledAtInput = post.scheduledAt
      ? new Date(post.scheduledAt - new Date(post.scheduledAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
      : '';
    this.communityLinksText = (post.externalLinks ?? []).join('\n');
    this.communityMedia = post.media;
    this.selectedCommunityImages = [];
    this.communityComposerOpen = true;
  }

  onCommunityImageFiles(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.selectedCommunityImages = Array.from(input.files ?? []).slice(0, Math.max(0, 10 - this.communityMedia.length));
    if ((input.files?.length ?? 0) > this.selectedCommunityImages.length) {
      this.snack.open('A post can include up to 10 images.', 'OK', { duration: 3000 });
    }
  }

  closeCommunityComposer(): void {
    this.communityComposerOpen = false;
    this.editingCommunityPost = null;
    this.selectedCommunityImages = [];
    this.communityDraftPostId = '';
  }

  async saveCommunityPost(): Promise<void> {
    if (this.savingCommunityPost) return;
    const editing = this.editingCommunityPost;
    const postId = editing?.id ?? (this.communityDraftPostId || `post_admin_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`);
    const scheduleAt = this.communityWorkflowState === 'scheduled' && this.communityScheduledAtInput
      ? new Date(this.communityScheduledAtInput).getTime()
      : null;
    if (this.communityWorkflowState === 'scheduled' && (!scheduleAt || !Number.isFinite(scheduleAt))) {
      this.snack.open('Choose a valid scheduled date and time.', 'Close', { duration: 3500 });
      return;
    }
    if (this.communityMedia.length + this.selectedCommunityImages.length > 10) {
      this.snack.open('A post can include up to 10 images.', 'Close', { duration: 3500 });
      return;
    }
    this.savingCommunityPost = true;
    try {
      while (this.selectedCommunityImages.length) {
        const file = this.selectedCommunityImages[0]!;
        this.communityMedia.push(await this.adminData.uploadAdminPostImage(postId, file));
        this.selectedCommunityImages = this.selectedCommunityImages.slice(1);
      }
      const post = await this.adminData.saveAdminCommunityPost({
        postId,
        body: this.communityBody,
        locationId: this.communityLocationId,
        categoryTag: this.communityCategory,
        externalLinks: this.communityLinksText.split('\n').map((link) => link.trim()).filter(Boolean),
        media: this.communityMedia,
        visibility: this.communityVisibility,
        workflowState: this.communityWorkflowState,
        scheduledAt: scheduleAt,
        publisherIdentityId: this.communityIdentityId,
      }, editing?.id);
      this.snack.open(this.communityWorkflowState === 'published' ? 'Community post published.' : this.communityWorkflowState === 'scheduled' ? 'Community post scheduled.' : 'Community post saved.', 'OK', { duration: 3000 });
      this.closeCommunityComposer();
      await this.load();
      if (!this.posts.some((item) => item.id === post.id)) this.posts = [post, ...this.posts];
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not save community post.', 'Close', { duration: 5000 });
    } finally {
      this.savingCommunityPost = false;
      this.cdr.detectChanges();
    }
  }

  async transitionCommunityPost(post: Post, state: NonNullable<Post['workflowState']>): Promise<void> {
    try {
      await this.adminData.transitionAdminCommunityPost(post.id, state);
      this.snack.open(state === 'published' ? 'Community post published.' : 'Community post archived.', 'OK', { duration: 2500 });
      await this.load();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not update community post.', 'Close', { duration: 4000 });
    }
  }

  async setPostStatus(post: Post, moderationStatus: ModerationStatus): Promise<void> {
    await this.adminData.updatePostModerationStatus({
      post,
      moderationStatus,
      note: `Admin set post status to ${moderationStatus}`,
    });
    this.snack.open(`Post marked ${moderationStatus}`, 'OK', { duration: 2500 });
    await this.load();
  }

  async togglePostComments(post: Post): Promise<void> {
    const nextOpen = !this.expandedCommentPostIds[post.id];
    this.expandedCommentPostIds = {
      ...this.expandedCommentPostIds,
      [post.id]: nextOpen,
    };
    if (!nextOpen) {
      return;
    }
    this.loadingCommentsPostId = post.id;
    try {
      const comments = await this.adminData.fetchPostCommentsForModeration(post.id);
      this.postCommentsByPostId = {
        ...this.postCommentsByPostId,
        [post.id]: comments,
      };
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not load post comments.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.loadingCommentsPostId = null;
      this.cdr.detectChanges();
    }
  }

  async replyAsAdmin(post: Post): Promise<void> {
    if (!this.isAdminUser || this.replyingPostId) return;
    const draft = (this.adminReplyDrafts[post.id] ?? '').trim();
    if (!draft) {
      this.snack.open('Enter a reply before posting.', 'Close', { duration: 3000 });
      return;
    }
    this.replyingPostId = post.id;
    try {
      const created = await this.adminData.replyToCommunityPostAsAdmin({
        post,
        body: draft,
      });
      const existing = this.postCommentsByPostId[post.id] ?? [];
      this.postCommentsByPostId = {
        ...this.postCommentsByPostId,
        [post.id]: [...existing, created],
      };
      this.posts = this.posts.map((item) =>
        item.id === post.id
          ? {
              ...item,
              engagement: {
                ...item.engagement,
                commentCount: (item.engagement?.commentCount ?? 0) + 1,
              },
            }
          : item
      );
      this.adminReplyDrafts = { ...this.adminReplyDrafts, [post.id]: '' };
      this.snack.open('Admin reply posted.', 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not post admin reply.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.replyingPostId = null;
      this.cdr.detectChanges();
    }
  }

  async resolve(
    rep: ContentReport,
    status: 'action_taken' | 'dismissed',
    hideTargetContent: boolean
  ): Promise<void> {
    await this.adminData.resolveContentReport({
      report: rep,
      status,
      hideTargetContent,
      note: this.resolutionNotes[rep.id] || `Resolved as ${status}`,
    });
    this.snack.open(`Report marked ${status}`, 'OK', { duration: 2500 });
    await this.load();
  }

  async viewReportedContent(report: ContentReport): Promise<void> {
    if (Object.prototype.hasOwnProperty.call(this.viewedContent, report.id)) {
      if (!this.viewedContent[report.id]) {
        this.snack.open('The reported content no longer exists.', 'Dismiss', { duration: 4000 });
      }
      return;
    }
    this.loadingReportId = report.id;
    try {
      const content = await this.adminData.fetchReportedContent(report);
      this.viewedContent = { ...this.viewedContent, [report.id]: content };
      if (!content) {
        this.snack.open('The reported content no longer exists.', 'Dismiss', { duration: 4000 });
      }
    } catch (error) {
      this.snack.open(error instanceof Error ? error.message : 'Could not load reported content.', 'Dismiss', {
        duration: 6000,
      });
    } finally {
      this.loadingReportId = null;
      this.cdr.detectChanges();
    }
  }

  previewTitle(report: ContentReport, content: Record<string, unknown>): string {
    const value = content['headline'] ?? content['title'] ?? content['name'] ?? content['displayName'];
    return typeof value === 'string' && value.trim() ? value : `${report.targetType} · ${report.targetId}`;
  }

  previewBody(report: ContentReport, content: Record<string, unknown>): string {
    const value = content['body'] ?? content['excerpt'] ?? content['description'] ?? content['text'];
    if (typeof value === 'string') return value;
    return report.targetType === 'user' ? 'User profile reported.' : '';
  }

  asTimestamp(value: unknown): number {
    if (typeof value === 'number') return value;
    if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
      return value.toMillis();
    }
    return Date.now();
  }

  async broadcastAlert(): Promise<void> {
    if (this.alertTitle.trim().length < 5 || this.alertBody.trim().length < 10) {
      this.snack.open('Enter title (5+ chars) and alert body (10+ chars).', 'Close', {
        duration: 3000,
      });
      return;
    }
    const explicitExpiresAt = resolveExpiryTimestampFromDate(
      this.alertExpiresDate,
      this.alertExpiresTime
    );
    await this.adminData.publishLocalityAlert({
      localityId: this.alertLocalityId,
      title: this.alertTitle,
      body: this.alertBody,
      severity: this.alertSeverity,
      ...(explicitExpiresAt !== null
        ? { expiresAt: explicitExpiresAt }
        : { expiresInHours: this.alertHours }),
    });
    this.alertTitle = '';
    this.alertBody = '';
    this.alertExpiresDate = '';
    this.alertExpiresTime = '';
    this.snack.open('Locality alert published!', 'OK', { duration: 3000 });
    await this.load();
  }

  async deactivate(alert: LocalityAlert): Promise<void> {
    await this.adminData.deactivateLocalityAlert(alert);
    this.snack.open('Alert deactivated.', 'OK', { duration: 2500 });
    await this.load();
  }

  async deactivateAllExpired(): Promise<void> {
    const count = await this.adminData.deactivateExpiredLocalityAlerts();
    this.snack.open(
      count > 0 ? `Deactivated ${count} expired alert(s).` : 'No active expired alerts found.',
      'OK',
      { duration: 3000 }
    );
    await this.load();
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }
}
