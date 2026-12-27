import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import {
  CITIZEN_REPORT_STATUSES,
  CITIZEN_REPORT_TRANSITIONS,
  formatIndianDateTime,
  type CitizenReport,
  type CitizenReportStatus,
} from '../../shared';
import { AdminDataService } from '../../core/firebase/admin-data.service';

const REPORT_STATUS_LABELS: Record<CitizenReportStatus, string> = {
  submitted: 'Submitted',
  under_review: 'Under Review',
  verified: 'Verified',
  forwarded_to_authority: 'Forwarded to Authority',
  action_taken: 'Action Taken',
  resolved: 'Resolved (Closed)',
  rejected: 'Rejected (Closed)',
};

@Component({
  selector: 'app-citizen-reports',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatIconModule,
    MatSnackBarModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Citizen Reporting &amp; Civic Triage</h1>
        <p class="muted">
          7-stage civic lifecycle (Submitted &rarr; Under Review &rarr; Verified &rarr; Forwarded &rarr;
          Action Taken &rarr; Resolved / Rejected) with immutable statusHistory audit records.
          Open issues: <strong>{{ openCount }}</strong> · Closed issues: <strong>{{ closedCount }}</strong>
        </p>
      </div>
      <mat-form-field appearance="outline">
        <mat-label>Filter by Status</mat-label>
        <mat-select [(ngModel)]="statusFilter">
          <mat-option value="all">All Statuses ({{ reports.length }})</mat-option>
          <mat-option value="open">Open Issues Only ({{ openCount }})</mat-option>
          <mat-option value="closed">Closed Issues Only ({{ closedCount }})</mat-option>
          @for (st of allStatuses; track st) {
            <mat-option [value]="st">{{ formatStatus(st) }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>

    <div class="stack">
      @for (report of filteredReports(); track report.id) {
        <mat-card class="panel">
          <div class="row-between">
            <div class="flex-1">
              <span
                class="pill"
                [class.pill-resolved]="report.status === 'resolved'"
                [class.pill-rejected]="report.status === 'rejected'"
              >
                {{ formatStatus(report.status) }}
              </span>
              <span class="pill">{{ report.category }}</span>
              <span class="pill">{{ report.localitySnapshot.name }}</span>
              <h3>{{ report.title }}</h3>
              <p>{{ report.description }}</p>
              <div class="muted">
                Reporter: {{ report.reporterDisplay.displayName }} · Photos:
                {{ report.media.length }} · Incident: {{ formatTime(report.incidentAt) }}
                @if (report.incidentCoords) {
                  · Coords: {{ report.incidentCoords.lat }}, {{ report.incidentCoords.lng }}
                }
              </div>
              @if (report.media.length > 0) {
                <div class="media-strip">
                  @for (img of report.media; track img.mediaId) {
                    <a [href]="img.url" target="_blank" rel="noopener">
                      <img [src]="img.thumbUrl || img.url" class="evidence-thumb" alt="Evidence" />
                    </a>
                  }
                </div>
              }
            </div>
          </div>

          <div class="triage-bar">
            @if (allowedNext(report.status).length > 0) {
              <mat-form-field appearance="outline" class="status-select">
                <mat-label>Transition to</mat-label>
                <mat-select [(ngModel)]="selectedNext[report.id]">
                  @for (opt of allowedNext(report.status); track opt) {
                    <mat-option [value]="opt">{{ formatStatus(opt) }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline" class="note-input">
                <mat-label>Moderator Verification / Closure Note</mat-label>
                <input
                  matInput
                  [(ngModel)]="transitionNotes[report.id]"
                  placeholder="Optional for quick close, required (3+ chars) for custom transitions..."
                />
              </mat-form-field>

              <button
                mat-stroked-button
                color="primary"
                type="button"
                [disabled]="busyReportId === report.id"
                (click)="applyTransition(report)"
              >
                Update Status
              </button>
            }

            @if (!isClosed(report.status)) {
              <button
                mat-flat-button
                color="primary"
                type="button"
                [disabled]="busyReportId === report.id"
                (click)="closeReport(report, 'resolved')"
              >
                <mat-icon>check_circle</mat-icon>
                Close as Resolved
              </button>
              <button
                mat-stroked-button
                color="warn"
                type="button"
                [disabled]="busyReportId === report.id"
                (click)="closeReport(report, 'rejected')"
              >
                <mat-icon>cancel</mat-icon>
                Close / Reject
              </button>
            } @else if (report.status === 'rejected') {
              <button
                mat-stroked-button
                type="button"
                [disabled]="busyReportId === report.id"
                (click)="reopenRejected(report)"
              >
                <mat-icon>refresh</mat-icon>
                Reopen for Review
              </button>
            } @else {
              <span class="closed-note">Issue closed (Resolved)</span>
            }

            <button
              mat-button
              color="warn"
              type="button"
              [disabled]="busyReportId === report.id"
              (click)="deleteReport(report)"
            >
              Delete
            </button>
          </div>
        </mat-card>
      } @empty {
        <mat-card class="panel">No citizen reports match this filter.</mat-card>
      }
    </div>
  `,
  styles: [
    `
      .page-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        flex-wrap: wrap;
        gap: 12px;
        margin-bottom: 16px;
      }
      .page-head h1 {
        margin: 0;
        font-size: 22px;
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
      .panel h3 {
        margin: 8px 0 6px;
      }
      .row-between {
        display: flex;
        justify-content: space-between;
        gap: 12px;
      }
      .flex-1 {
        flex: 1;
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
      .pill-resolved {
        background: #e6f4eb;
        color: #0d6538;
      }
      .pill-rejected {
        background: #fee2e2;
        color: #b91c1c;
      }
      .closed-note {
        font-size: 12px;
        font-weight: 600;
        color: #0d6538;
        margin-right: auto;
      }
      .muted {
        font-size: 12px;
        color: var(--gc-text-secondary);
      }
      .media-strip {
        display: flex;
        gap: 8px;
        margin-top: 10px;
        flex-wrap: wrap;
      }
      .evidence-thumb {
        width: 84px;
        height: 64px;
        object-fit: cover;
        border-radius: 8px;
        border: 1px solid var(--gc-border);
      }
      .triage-bar {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--gc-border);
      }
      .status-select {
        width: 220px;
      }
      .note-input {
        flex: 1;
        min-width: 240px;
      }
    `,
  ],
})
export class CitizenReportsComponent implements OnInit {
  private readonly adminData = inject(AdminDataService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly allStatuses = CITIZEN_REPORT_STATUSES;
  reports: CitizenReport[] = [];
  statusFilter: CitizenReportStatus | 'all' | 'open' | 'closed' = 'all';
  selectedNext: Record<string, CitizenReportStatus | undefined> = {};
  transitionNotes: Record<string, string> = {};
  busyReportId: string | null = null;

  get openCount(): number {
    return this.reports.filter((r) => !this.isClosed(r.status)).length;
  }

  get closedCount(): number {
    return this.reports.filter((r) => this.isClosed(r.status)).length;
  }

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    try {
      this.reports = await this.adminData.fetchCitizenReports();
      for (const report of this.reports) {
        const nextOpts = this.allowedNext(report.status);
        if (!this.selectedNext[report.id] && nextOpts.length > 0) {
          this.selectedNext[report.id] = nextOpts[0];
        }
      }
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to load citizen reports', 'Close', {
        duration: 4000,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  isClosed(status: CitizenReportStatus): boolean {
    return status === 'resolved' || status === 'rejected';
  }

  formatStatus(status: CitizenReportStatus): string {
    return REPORT_STATUS_LABELS[status] ?? status;
  }

  filteredReports(): CitizenReport[] {
    if (this.statusFilter === 'all') return this.reports;
    if (this.statusFilter === 'open') {
      return this.reports.filter((r) => !this.isClosed(r.status));
    }
    if (this.statusFilter === 'closed') {
      return this.reports.filter((r) => this.isClosed(r.status));
    }
    return this.reports.filter((r) => r.status === this.statusFilter);
  }

  allowedNext(status: CitizenReportStatus): readonly CitizenReportStatus[] {
    return CITIZEN_REPORT_TRANSITIONS[status] ?? [];
  }

  async applyTransition(report: CitizenReport): Promise<void> {
    const toStatus = this.selectedNext[report.id];
    const note = (this.transitionNotes[report.id] || '').trim();
    if (!toStatus || note.length < 3) {
      this.snack.open('Choose a next status and enter a 3+ char note.', 'Close', {
        duration: 3000,
      });
      return;
    }

    this.busyReportId = report.id;
    this.cdr.detectChanges();
    try {
      await this.adminData.transitionCitizenReport({ report, toStatus, note });
      this.transitionNotes[report.id] = '';
      this.snack.open(`Report moved to ${this.formatStatus(toStatus)}`, 'OK', { duration: 3000 });
      await this.load();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Transition failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busyReportId = null;
      this.cdr.detectChanges();
    }
  }

  async closeReport(report: CitizenReport, resolution: 'resolved' | 'rejected'): Promise<void> {
    this.busyReportId = report.id;
    this.cdr.detectChanges();
    try {
      const finalStatus = await this.adminData.closeCitizenReport({
        report,
        resolution,
        note: this.transitionNotes[report.id],
      });
      this.transitionNotes[report.id] = '';
      this.snack.open(`Issue closed (${this.formatStatus(finalStatus)}).`, 'OK', {
        duration: 3000,
      });
      await this.load();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not close issue', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busyReportId = null;
      this.cdr.detectChanges();
    }
  }

  async reopenRejected(report: CitizenReport): Promise<void> {
    const note = (this.transitionNotes[report.id] || '').trim() || 'Reopened by moderator review.';
    this.busyReportId = report.id;
    this.cdr.detectChanges();
    try {
      await this.adminData.transitionCitizenReport({
        report,
        toStatus: 'under_review',
        note,
      });
      this.transitionNotes[report.id] = '';
      this.snack.open('Report reopened for review.', 'OK', { duration: 3000 });
      await this.load();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not reopen report', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busyReportId = null;
      this.cdr.detectChanges();
    }
  }

  async deleteReport(report: CitizenReport): Promise<void> {
    const confirmed = window.confirm(
      `Permanently delete citizen report "${report.title}"? This action cannot be undone.`
    );
    if (!confirmed) return;

    this.busyReportId = report.id;
    this.cdr.detectChanges();
    try {
      await this.adminData.deleteCitizenReport(report.id, report.title);
      this.reports = this.reports.filter((item) => item.id !== report.id);
      this.snack.open('Citizen report deleted.', 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Delete failed (Admin only)', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busyReportId = null;
      this.cdr.detectChanges();
    }
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }
}
