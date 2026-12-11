import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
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
    MatSnackBarModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Citizen Reporting & Civic Triage</h1>
        <p class="muted">
          Enforces the 7-stage lifecycle (Submitted -> Under Review -> Verified -> Forwarded ->
          Action Taken -> Resolved / Rejected) with immutable statusHistory audit records.
        </p>
      </div>
      <mat-form-field appearance="outline">
        <mat-label>Filter by Status</mat-label>
        <mat-select [(ngModel)]="statusFilter">
          <mat-option value="all">All Statuses</mat-option>
          @for (st of allStatuses; track st) {
            <mat-option [value]="st">{{ st }}</mat-option>
          }
        </mat-select>
      </mat-form-field>
    </div>

    <div class="stack">
      @for (report of filteredReports(); track report.id) {
        <mat-card class="panel">
          <div class="row-between">
            <div class="flex-1">
              <span class="pill">{{ report.status }}</span>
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

          @if (allowedNext(report.status).length > 0) {
            <div class="triage-bar">
              <mat-form-field appearance="outline" class="status-select">
                <mat-label>Transition to</mat-label>
                <mat-select [(ngModel)]="selectedNext[report.id]">
                  @for (opt of allowedNext(report.status); track opt) {
                    <mat-option [value]="opt">{{ opt }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline" class="note-input">
                <mat-label>Moderator Verification / Authority Note</mat-label>
                <input
                  matInput
                  [(ngModel)]="transitionNotes[report.id]"
                  placeholder="Verified location photo / forwarded to PWD..."
                />
              </mat-form-field>

              <button
                mat-flat-button
                color="primary"
                type="button"
                (click)="applyTransition(report)"
              >
                Update Status
              </button>
            </div>
          }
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
        width: 210px;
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
  statusFilter: CitizenReportStatus | 'all' = 'all';
  selectedNext: Record<string, CitizenReportStatus | undefined> = {};
  transitionNotes: Record<string, string> = {};

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    try {
      this.reports = await this.adminData.fetchCitizenReports();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to load citizen reports', 'Close', {
        duration: 4000,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  filteredReports(): CitizenReport[] {
    if (this.statusFilter === 'all') return this.reports;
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

    try {
      await this.adminData.transitionCitizenReport({ report, toStatus, note });
      this.snack.open(`Report moved to ${toStatus}`, 'OK', { duration: 3000 });
      await this.load();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Transition failed', 'Close', {
        duration: 4000,
      });
    }
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }
}
