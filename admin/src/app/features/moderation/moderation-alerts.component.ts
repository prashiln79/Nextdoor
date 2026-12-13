import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  ALERT_SEVERITIES,
  GOA_LOCALITIES_SEED,
  formatIndianDateTime,
  type AlertSeverity,
  type ContentReport,
  type LocalityAlert,
  type ModerationLog,
  type ModerationStatus,
  type Post,
} from '../../shared';
import { AdminDataService } from '../../core/firebase/admin-data.service';

@Component({
  selector: 'app-moderation-alerts',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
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
          @for (post of posts; track post.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div>
                  <span class="pill">{{ post.moderationStatus }}</span>
                  <span class="pill">{{ post.type }}</span>
                  <span class="pill">{{ post.visibility }}</span>
                  <span class="pill">{{ post.localitySnapshot.name }}</span>
                  <div class="muted">
                    By <strong>{{ post.authorSnapshot.displayName }}</strong> ·
                    {{ formatTime(post.createdAt) }} · Likes {{ post.engagement.likeCount }} ·
                    Comments {{ post.engagement.commentCount }} · Photos {{ post.media.length }}
                  </div>
                  <p>{{ post.body }}</p>
                </div>
                <div class="action-row" style="border-top: 0; margin-top: 0; padding-top: 0;">
                  @if (post.moderationStatus === 'active') {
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
                </div>
              </div>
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
                <mat-label>Expires in (hours, optional)</mat-label>
                <input matInput type="number" [(ngModel)]="alertHours" />
              </mat-form-field>

              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Alert Details</mat-label>
                <textarea matInput rows="3" [(ngModel)]="alertBody"></textarea>
              </mat-form-field>
            </div>
            <button mat-flat-button color="warn" type="button" (click)="broadcastAlert()">
              Publish Locality Alert
            </button>
          </mat-card>

          @for (alert of alerts; track alert.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div>
                  <span class="pill">{{ alert.severity | uppercase }}</span>
                  <span class="pill">{{ alert.active ? 'ACTIVE' : 'INACTIVE' }}</span>
                  <span class="pill">{{ alert.localitySnapshot.name }}</span>
                  <h3>{{ alert.title }}</h3>
                  <p>{{ alert.body }}</p>
                  <div class="muted">Created {{ formatTime(alert.createdAt) }}</div>
                </div>
                @if (alert.active) {
                  <button mat-stroked-button type="button" (click)="deactivate(alert)">
                    Deactivate Alert
                  </button>
                }
              </div>
            </mat-card>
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
  readonly localityOptions = GOA_LOCALITIES_SEED.filter(
    (l) => l.level === 'state' || l.level === 'district' || l.level === 'taluka' || l.level === 'city_village'
  );

  contentReports: ContentReport[] = [];
  posts: Post[] = [];
  alerts: LocalityAlert[] = [];
  logs: ModerationLog[] = [];
  resolutionNotes: Record<string, string> = {};
  viewedContent: Record<string, Record<string, unknown> | null> = {};
  loadingReportId: string | null = null;

  alertLocalityId = 'loc_in_ga';
  alertSeverity: AlertSeverity = 'warning';
  alertTitle = '';
  alertBody = '';
  alertHours: number | null = 24;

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
      const [cr, rp, al, overview] = await Promise.all([
        this.adminData.fetchContentReports(),
        this.adminData.fetchRecentPosts(),
        this.adminData.fetchLocalityAlerts(),
        this.adminData.fetchOverviewStats(),
      ]);
      this.contentReports = cr;
      this.posts = rp;
      this.alerts = al;
      this.logs = overview.recentLogs;
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed loading moderation queue', 'Close', {
        duration: 4000,
      });
    } finally {
      this.cdr.detectChanges();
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
    await this.adminData.publishLocalityAlert({
      localityId: this.alertLocalityId,
      title: this.alertTitle,
      body: this.alertBody,
      severity: this.alertSeverity,
      expiresInHours: this.alertHours,
    });
    this.alertTitle = '';
    this.alertBody = '';
    this.snack.open('Locality alert published!', 'OK', { duration: 3000 });
    await this.load();
  }

  async deactivate(alert: LocalityAlert): Promise<void> {
    await this.adminData.deactivateLocalityAlert(alert);
    this.snack.open('Alert deactivated.', 'OK', { duration: 2500 });
    await this.load();
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }
}
