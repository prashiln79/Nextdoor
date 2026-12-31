import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AgGridAngular } from 'ag-grid-angular';
import type { ColDef, GridApi, GridReadyEvent } from 'ag-grid-community';
import { getDocs, limit, orderBy, query, updateDoc } from 'firebase/firestore';
import { FirebaseService } from '../../core/firebase/firebase.service';
import { adminCollection, adminDoc } from '../../core/firebase/firestore-paths';
import {
  AdminActionButtonsCellComponent,
  AdminAutoGridHeightDirective,
  GOA_AG_GRID_THEME,
  GOA_DATE_FILTER_PARAMS,
  GOA_DEFAULT_COL_DEF,
  GOA_PAGINATION_PAGE_SIZE,
  GOA_PAGINATION_SIZE_SELECTOR,
  createGridPill,
  type AdminGridAction,
} from '../../shared/components/admin-ag-grid';

export type AppIssueStatus = 'open' | 'in_progress' | 'resolved' | 'closed';

export interface AppIssueRow {
  id: string;
  userId: string;
  userName: string;
  userEmail: string | null;
  localityName: string | null;
  category: string;
  title: string;
  description: string;
  status: AppIssueStatus;
  platform: string;
  appVersion: string;
  osVersion: string | null;
  adminReply: string | null;
  adminRepliedAt: number | null;
  adminRepliedBy: string | null;
  createdAt: number;
  updatedAt: number;
}

const STATUS_LABELS: Record<AppIssueStatus, string> = {
  open: 'Open',
  in_progress: 'In Progress',
  resolved: 'Resolved',
  closed: 'Closed',
};

const CATEGORY_LABELS: Record<string, string> = {
  bug: 'Bug',
  crash: 'Crash',
  ui: 'UI / Display',
  performance: 'Slow / Lag',
  notifications: 'Notifications',
  account: 'Account / Login',
  feature_request: 'Suggestion',
  other: 'Other',
};

@Component({
  selector: 'app-issues-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    AgGridAngular,
    AdminAutoGridHeightDirective,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSnackBarModule,
  ],
  template: `
    <div class="page-wrap">
      <div class="page-header">
        <div>
          <h1>App Issues &amp; Feedback</h1>
          <p class="subtitle">
            View bugs, crashes, and suggestions submitted from the mobile app and send replies.
          </p>
        </div>
        <div class="header-actions">
          <button
            mat-stroked-button
            type="button"
            [disabled]="loading"
            (click)="loadIssues()"
          >
            @if (loading) {
              <mat-spinner diameter="16" class="btn-spin"></mat-spinner>
            } @else {
              <mat-icon>refresh</mat-icon>
            }
            Refresh
          </button>
        </div>
      </div>

      <div class="grid-toolbar">
        <input
          type="text"
          class="quick-filter-input"
          placeholder="Search issues, users, platform, replies..."
          [(ngModel)]="quickFilter"
          (ngModelChange)="onQuickFilterChange($event)"
        />
        <span class="meta-count">
          {{ rows.length }} issue(s) · {{ openCount }} open
        </span>
        <button
          mat-stroked-button
          type="button"
          (click)="resetFilters()"
        >
          Reset Filters
        </button>
      </div>

      <div class="grid-shell" appAutoGridHeight>
        <ag-grid-angular
          style="width: 100%; height: 100%;"
          [theme]="gridTheme"
          [rowData]="rows"
          [columnDefs]="columnDefs"
          [defaultColDef]="defaultColDef"
          [pagination]="true"
          [paginationPageSize]="pageSize"
          [paginationPageSizeSelector]="pageSizeSelector"
          [quickFilterText]="quickFilter"
          [rowHeight]="54"
          [animateRows]="true"
          (gridReady)="onGridReady($event)"
          (rowDoubleClicked)="openModal($event.data)"
        />
      </div>
    </div>

    @if (selectedIssue) {
      <div class="drawer-backdrop" (click)="closeModal()">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="modal-header">
            <div>
              <h2>{{ selectedIssue.title }}</h2>
              <div class="modal-meta">
                <span>{{ formatCategory(selectedIssue.category) }}</span>
                <span>·</span>
                <span>{{ selectedIssue.userName }}</span>
                @if (selectedIssue.userEmail) {
                  <span>({{ selectedIssue.userEmail }})</span>
                }
              </div>
            </div>
            <button mat-icon-button type="button" (click)="closeModal()" aria-label="Close">
              <mat-icon>close</mat-icon>
            </button>
          </div>

          <div class="modal-body">
            <div class="detail-strip">
              <div class="detail-item">
                <span class="detail-label">Platform</span>
                <span class="detail-value">
                  {{ selectedIssue.platform }} {{ selectedIssue.osVersion || '' }}
                </span>
              </div>
              <div class="detail-item">
                <span class="detail-label">App Version</span>
                <span class="detail-value">{{ selectedIssue.appVersion || '—' }}</span>
              </div>
              <div class="detail-item">
                <span class="detail-label">Locality</span>
                <span class="detail-value">{{ selectedIssue.localityName || '—' }}</span>
              </div>
              <div class="detail-item">
                <span class="detail-label">Submitted</span>
                <span class="detail-value">{{ formatDateTime(selectedIssue.createdAt) }}</span>
              </div>
            </div>

            <div class="section-block">
              <div class="section-label">User Report</div>
              <div class="report-text">{{ selectedIssue.description }}</div>
            </div>

            <div class="form-row">
              <mat-form-field appearance="outline" class="status-field">
                <mat-label>Status</mat-label>
                <mat-select [(ngModel)]="draftStatus" [disabled]="saving">
                  <mat-option value="open">Open</mat-option>
                  <mat-option value="in_progress">In Progress</mat-option>
                  <mat-option value="resolved">Resolved</mat-option>
                  <mat-option value="closed">Closed</mat-option>
                </mat-select>
              </mat-form-field>
            </div>

            <mat-form-field appearance="outline" class="full-width">
              <mat-label>Admin Reply (visible to user in app)</mat-label>
              <textarea
                matInput
                rows="4"
                maxlength="2000"
                [(ngModel)]="draftReply"
                [disabled]="saving"
                placeholder="Write a helpful update or fix note for the user..."
              ></textarea>
              <mat-hint>{{ draftReply.length }} / 2000</mat-hint>
            </mat-form-field>

            @if (selectedIssue.adminRepliedAt) {
              <div class="last-reply-meta">
                Last replied {{ formatDateTime(selectedIssue.adminRepliedAt) }}
                @if (selectedIssue.adminRepliedBy) {
                  by {{ selectedIssue.adminRepliedBy }}
                }
              </div>
            }
          </div>

          <div class="modal-footer">
            <button mat-stroked-button type="button" [disabled]="saving" (click)="closeModal()">
              Cancel
            </button>
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="saving"
              (click)="saveReply()"
            >
              @if (saving) {
                <mat-spinner diameter="16" class="btn-spin-light"></mat-spinner>
              }
              Save &amp; Reply
            </button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .page-wrap {
        display: flex;
        flex-direction: column;
        gap: 12px;
        width: 100%;
      }
      .page-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
      }
      .page-header h1 {
        margin: 0;
        font-size: 22px;
        font-weight: 700;
      }
      .subtitle {
        margin: 4px 0 0;
        color: #64748b;
        font-size: 14px;
      }
      .grid-toolbar {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }
      .quick-filter-input {
        flex: 1;
        min-width: 240px;
        max-width: 420px;
        height: 38px;
        padding: 0 12px;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        font-size: 14px;
        background: #fff;
      }
      .meta-count {
        color: #475569;
        font-size: 13px;
        font-weight: 500;
      }
      .grid-shell {
        width: 100%;
        min-height: 420px;
      }
      .drawer-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.45);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1200;
        padding: 20px;
      }
      .drawer-modal {
        width: min(680px, 100%);
        max-height: 88vh;
        display: flex;
        flex-direction: column;
        background: #fff;
        border-radius: 16px;
        box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
        overflow: hidden;
      }
      .modal-header {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        padding: 18px 22px;
        border-bottom: 1px solid #e2e8f0;
      }
      .modal-header h2 {
        margin: 0;
        font-size: 18px;
        font-weight: 700;
      }
      .modal-meta {
        margin-top: 4px;
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        color: #64748b;
        font-size: 13px;
      }
      .modal-body {
        padding: 18px 22px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .detail-strip {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(140px, 1fr));
        gap: 10px;
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 12px;
      }
      .detail-item {
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .detail-label {
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #64748b;
      }
      .detail-value {
        font-size: 13px;
        font-weight: 600;
        color: #0f172a;
      }
      .section-label {
        font-size: 12px;
        font-weight: 600;
        color: #475569;
        margin-bottom: 6px;
      }
      .report-text {
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 12px 14px;
        font-size: 14px;
        line-height: 1.5;
        white-space: pre-wrap;
        color: #1e293b;
      }
      .status-field {
        width: 220px;
      }
      .full-width {
        width: 100%;
      }
      .last-reply-meta {
        font-size: 12px;
        color: #64748b;
      }
      .modal-footer {
        display: flex;
        align-items: center;
        justify-content: flex-end;
        gap: 10px;
        padding: 14px 22px;
        border-top: 1px solid #e2e8f0;
      }
      .btn-spin {
        display: inline-block;
        margin-right: 6px;
      }
      .btn-spin-light {
        display: inline-block;
        margin-right: 8px;
      }
    `,
  ],
})
export class AppIssuesPageComponent implements OnInit {
  private readonly fb = inject(FirebaseService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly pageSize = GOA_PAGINATION_PAGE_SIZE;
  readonly pageSizeSelector = GOA_PAGINATION_SIZE_SELECTOR;

  private gridApi: GridApi<AppIssueRow> | null = null;

  rows: AppIssueRow[] = [];
  quickFilter = '';
  loading = false;
  saving = false;

  selectedIssue: AppIssueRow | null = null;
  draftStatus: AppIssueStatus = 'open';
  draftReply = '';

  get openCount(): number {
    return this.rows.filter((r) => r.status === 'open').length;
  }

  readonly columnDefs: ColDef<AppIssueRow>[] = [
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 130,
      minWidth: 120,
      sortable: false,
      filter: false,
      floatingFilter: false,
      pinned: 'left',
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (row: AppIssueRow): AdminGridAction[] => [
          {
            label: row.adminReply ? 'View / Edit' : 'View / Reply',
            tone: row.status === 'open' ? 'primary' : 'default',
            flat: row.status === 'open',
            onClick: () => this.openModal(row),
          },
        ],
      },
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 135,
      valueFormatter: (p) => STATUS_LABELS[(p.value as AppIssueStatus) ?? 'open'] ?? String(p.value ?? ''),
      cellRenderer: (p: { value?: AppIssueStatus }) => {
        const s = p.value ?? 'open';
        const tone =
          s === 'resolved'
            ? 'ok'
            : s === 'open'
              ? 'warn'
              : 'neutral';
        return createGridPill(STATUS_LABELS[s] ?? s, tone);
      },
    },
    {
      headerName: 'Category',
      field: 'category',
      width: 145,
      valueFormatter: (p) => this.formatCategory(String(p.value ?? '')),
    },
    {
      headerName: 'Title',
      field: 'title',
      width: 280,
      minWidth: 200,
    },
    {
      headerName: 'Description',
      field: 'description',
      width: 320,
      minWidth: 200,
    },
    {
      headerName: 'User',
      field: 'userName',
      width: 200,
      minWidth: 150,
    },
    {
      headerName: 'Locality',
      field: 'localityName',
      width: 145,
      valueFormatter: (p) => (p.value ? String(p.value) : '—'),
    },
    {
      headerName: 'Platform / Version',
      colId: 'platformVersion',
      width: 165,
      valueGetter: (p) =>
        p.data ? `${p.data.platform} · ${p.data.appVersion || '—'}` : '',
    },
    {
      headerName: 'Admin Reply',
      field: 'adminReply',
      width: 260,
      minWidth: 180,
      valueFormatter: (p) => (p.value ? String(p.value) : '—'),
    },
    {
      headerName: 'Submitted',
      field: 'createdAt',
      width: 165,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatDateTime(Number(p.value ?? 0)),
    },
  ];

  ngOnInit(): void {
    void this.loadIssues();
  }

  onGridReady(event: GridReadyEvent<AppIssueRow>): void {
    this.gridApi = event.api;
  }

  onQuickFilterChange(value: string): void {
    this.gridApi?.setGridOption('quickFilterText', value);
  }

  resetFilters(): void {
    this.quickFilter = '';
    this.gridApi?.setFilterModel(null);
    this.gridApi?.setGridOption('quickFilterText', '');
  }

  async loadIssues(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const q = query(
        adminCollection(this.fb.db, 'appIssues'),
        orderBy('createdAt', 'desc'),
        limit(200)
      );
      const snap = await getDocs(q);
      this.rows = snap.docs.map((d) => ({
        ...(d.data() as AppIssueRow),
        id: d.id,
      }));
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Failed to load app issues.',
        'OK',
        { duration: 4000 }
      );
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  openModal(row: AppIssueRow | undefined): void {
    if (!row) return;
    this.selectedIssue = row;
    this.draftStatus = row.status || 'open';
    this.draftReply = row.adminReply ?? '';
    this.cdr.detectChanges();
  }

  closeModal(): void {
    if (this.saving) return;
    this.selectedIssue = null;
    this.cdr.detectChanges();
  }

  async saveReply(): Promise<void> {
    if (!this.selectedIssue || this.saving) return;
    this.saving = true;
    this.cdr.detectChanges();
    const issue = this.selectedIssue;
    const now = Date.now();
    const trimmedReply = this.draftReply.trim().slice(0, 2000);
    const adminEmail = (this.fb.auth.currentUser?.email ?? 'Admin').slice(0, 160);
    const nextReply = trimmedReply.length > 0 ? trimmedReply : null;
    const isCleared = nextReply === null;
    const didReply = nextReply !== null && nextReply !== (issue.adminReply ?? null);
    const nextRepliedAt = isCleared
      ? null
      : didReply
        ? now
        : issue.adminRepliedAt ?? null;
    const nextRepliedBy = isCleared
      ? null
      : didReply
        ? adminEmail
        : issue.adminRepliedBy ?? null;

    try {
      await updateDoc(adminDoc(this.fb.db, 'appIssues', issue.id), {
        status: this.draftStatus,
        adminReply: nextReply,
        adminRepliedAt: nextRepliedAt,
        adminRepliedBy: nextRepliedBy,
        updatedAt: now,
      });

      const updated: AppIssueRow = {
        ...issue,
        status: this.draftStatus,
        adminReply: nextReply,
        adminRepliedAt: nextRepliedAt,
        adminRepliedBy: nextRepliedBy,
        updatedAt: now,
      };
      this.rows = this.rows.map((r) => (r.id === issue.id ? updated : r));
      this.selectedIssue = null;
      this.snack.open('Issue status and reply saved.', 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Failed to save reply.',
        'OK',
        { duration: 4000 }
      );
    } finally {
      this.saving = false;
      this.cdr.detectChanges();
    }
  }

  formatCategory(cat: string): string {
    return CATEGORY_LABELS[cat] ?? cat;
  }

  formatDateTime(ts: number): string {
    if (!ts) return '—';
    return new Date(ts).toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  }
}
