import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AgGridAngular } from 'ag-grid-angular';
import type { ColDef } from 'ag-grid-community';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import type {
  NewsImportJob,
  NewsImportLog,
  PublisherAdminNotification,
  PublisherAuditLog,
} from '../../shared';
import {
  AdminAutoGridHeightDirective,
  GOA_AG_GRID_THEME,
  GOA_DATE_FILTER_PARAMS,
  GOA_DEFAULT_COL_DEF,
  createGridPill,
} from '../../shared/components/admin-ag-grid';
import { AdminNewsService } from './admin-news.service';
import { formatTimestampSafe } from './news-ui-helpers';

@Component({
  selector: 'app-news-logs-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatTabsModule,
    AgGridAngular,
    AdminAutoGridHeightDirective,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatIconModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Import Logs, Jobs & Alerts</h1>
        <p class="muted">
          Track scheduled Cloudflare Cron sync runs, duplicate spikes, reliability auto-pauses, and
          every editorial or administrative action.
        </p>
      </div>
      <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading">
        <mat-icon>refresh</mat-icon>
        Refresh
      </button>
    </div>

    @if (loading) {
      <div class="center-loader"><mat-spinner diameter="36" /></div>
    } @else {
      <!-- Admin Alerts -->
      <mat-card class="panel">
        <div class="panel-head">
          <h2>System Alerts ({{ unreadCount() }} unread)</h2>
        </div>
        @if (notifications.length === 0) {
          <div class="muted">No publisher alerts recorded.</div>
        } @else {
          <div class="alert-list">
            @for (alert of notifications; track alert.id) {
              <div class="alert-row" [class]="'sev-' + alert.severity" [class.read]="alert.isRead">
                <div>
                  <div class="alert-title">
                    <span class="badge" [class]="'sev-' + alert.severity">{{ alert.severity }}</span>
                    <span class="badge neutral">{{ alert.type }}</span>
                    <strong>{{ alert.title }}</strong>
                  </div>
                  <p class="alert-msg">{{ alert.message }}</p>
                  <div class="muted small-meta">
                    {{ alert.publisherName || alert.publisherId || 'System' }} ·
                    {{ formatTime(alert.createdAt) }}
                  </div>
                </div>
                @if (!alert.isRead) {
                  <button mat-stroked-button type="button" (click)="markRead(alert)">
                    Mark Read
                  </button>
                } @else {
                  <span class="muted small-meta">Read</span>
                }
              </div>
            }
          </div>
        }
      </mat-card>

      <mat-tab-group>
        <!-- Sync Execution Logs -->
        <mat-tab [label]="'Import Logs (' + filteredLogs.length + ')'">
          <div class="tab-body">
            <div class="filters-row">
              <mat-form-field appearance="outline" class="search-field">
                <mat-label>Search publisher, source URL, or error</mat-label>
                <input matInput [(ngModel)]="logSearch" (ngModelChange)="applyLogFilter()" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Execution Status</mat-label>
                <mat-select [(ngModel)]="logStatusFilter" (ngModelChange)="applyLogFilter()">
                  <mat-option value="ALL">All Statuses</mat-option>
                  <mat-option value="success">Success</mat-option>
                  <mat-option value="partial">Partial</mat-option>
                  <mat-option value="failed">Failed</mat-option>
                  <mat-option value="skipped_backoff">Skipped (Backoff)</mat-option>
                  <mat-option value="skipped_paused">Skipped (Paused)</mat-option>
                </mat-select>
              </mat-form-field>
            </div>

            <ag-grid-angular
              class="logs-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="filteredLogs"
              [columnDefs]="logColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="100"
              [paginationPageSizeSelector]="[25, 50, 100, 250]"
              [rowHeight]="50"
              [headerHeight]="44"
            ></ag-grid-angular>
          </div>
        </mat-tab>

        <!-- Import Jobs -->
        <mat-tab [label]="'Import Jobs (' + jobs.length + ')'">
          <div class="tab-body">
            <ag-grid-angular
              class="logs-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="jobs"
              [columnDefs]="jobColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="100"
              [paginationPageSizeSelector]="[25, 50, 100, 250]"
              [rowHeight]="48"
              [headerHeight]="44"
            ></ag-grid-angular>
          </div>
        </mat-tab>

        <!-- Audit Log -->
        <mat-tab [label]="'Audit Trail (' + auditLogs.length + ')'">
          <div class="tab-body">
            <ag-grid-angular
              class="logs-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="auditLogs"
              [columnDefs]="auditColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="100"
              [paginationPageSizeSelector]="[25, 50, 100, 250]"
              [rowHeight]="50"
              [headerHeight]="44"
            ></ag-grid-angular>
          </div>
        </mat-tab>
      </mat-tab-group>
    }
  `,
  styles: [
    `
      .page-head {
        display: flex; justify-content: space-between; align-items: flex-start;
        gap: 16px; margin-bottom: 16px; flex-wrap: wrap;
      }
      .page-head h1 { margin: 0 0 4px; font-size: 24px; font-weight: 700; }
      .muted { color: #64748b; }
      .center-loader { display: flex; justify-content: center; padding: 48px; }
      .panel { padding: 16px; margin-bottom: 16px; }
      .panel h2 { margin: 0 0 12px; font-size: 17px; }
      .alert-list { display: flex; flex-direction: column; gap: 8px; }
      .alert-row {
        display: flex; justify-content: space-between; align-items: center; gap: 12px;
        padding: 10px 12px; border-radius: 10px; border: 1px solid #e2e8f0; background: #fff;
      }
      .alert-row.read { opacity: 0.68; background: #f8fafc; }
      .alert-title { display: flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .alert-msg { margin: 4px 0; font-size: 13px; color: #1e293b; }
      .tab-body { padding-top: 14px; }
      .filters-row { display: flex; gap: 12px; flex-wrap: wrap; }
      .search-field { flex: 1; min-width: 240px; }
      .logs-ag-grid { width: 100%; height: 500px; display: block; }
      .small-meta { font-size: 12px; }
      .badge {
        display: inline-block; padding: 2px 8px; border-radius: 999px;
        font-size: 11px; font-weight: 600;
      }
      .badge.neutral { background: #f1f5f9; color: #334155; }
      .sev-critical, .exec-failed { background: #fee2e2; color: #991b1b; }
      .sev-warning, .exec-partial, .exec-skipped_backoff, .exec-skipped_paused {
        background: #fef3c7; color: #92400e;
      }
      .sev-info, .exec-success { background: #dcfce7; color: #166534; }
    `,
  ],
})
export class NewsLogsPageComponent implements OnInit {
  private readonly newsService = inject(AdminNewsService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  loading = true;
  logs: NewsImportLog[] = [];
  filteredLogs: NewsImportLog[] = [];
  jobs: NewsImportJob[] = [];
  auditLogs: PublisherAuditLog[] = [];
  notifications: PublisherAdminNotification[] = [];

  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;

  readonly logColDefs: ColDef<NewsImportLog>[] = [
    {
      headerName: 'Started At',
      field: 'startedAt',
      width: 205,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(p.value),
    },
    {
      headerName: 'Publisher',
      minWidth: 190,
      flex: 1,
      valueGetter: (p) => p.data?.publisherName || p.data?.publisherId || '',
    },
    {
      headerName: 'Status',
      field: 'executionStatus',
      width: 140,
      cellRenderer: (p: { value?: string }) => {
        const tone =
          p.value === 'success' ? 'ok' : p.value === 'failed' ? 'err' : 'warn';
        return createGridPill(p.value ?? 'unknown', tone);
      },
    },
    { headerName: 'Discovered', field: 'articlesDiscovered', width: 115 },
    { headerName: 'Imported', field: 'articlesImported', width: 105 },
    { headerName: 'Published', field: 'articlesPublished', width: 110 },
    { headerName: 'Queued', field: 'articlesQueuedForReview', width: 100 },
    { headerName: 'Dupes', field: 'duplicatesSkipped', width: 95 },
    {
      headerName: 'Source URL',
      minWidth: 240,
      flex: 1.2,
      valueGetter: (p) => p.data?.sourceUrl || p.data?.sourceId || '',
    },
    {
      headerName: 'Errors',
      minWidth: 260,
      flex: 1.4,
      valueGetter: (p) => p.data?.errors?.join(' | ') || '—',
      tooltipValueGetter: (p) => p.data?.errors?.join('\n') || '',
    },
    { headerName: 'Job ID', field: 'jobId', width: 175 },
  ];

  readonly jobColDefs: ColDef<NewsImportJob>[] = [
    {
      headerName: 'Started At',
      field: 'startedAt',
      width: 205,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(p.value),
    },
    { headerName: 'Job ID', field: 'id', minWidth: 195, flex: 1 },
    {
      headerName: 'Trigger',
      field: 'triggerType',
      width: 130,
      cellRenderer: (p: { value?: string }) => createGridPill(p.value ?? 'cron', 'neutral'),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 125,
      cellRenderer: (p: { value?: string }) => {
        const tone = p.value === 'success' ? 'ok' : p.value === 'failed' ? 'err' : 'warn';
        return createGridPill(p.value ?? 'unknown', tone);
      },
    },
    { headerName: 'Discovered', field: 'articlesDiscovered', width: 115 },
    { headerName: 'Imported', field: 'articlesImported', width: 105 },
    { headerName: 'Published', field: 'articlesPublished', width: 110 },
    { headerName: 'Queued', field: 'articlesQueuedForReview', width: 100 },
    { headerName: 'Dupes', field: 'duplicatesSkipped', width: 95 },
    { headerName: 'Errors', field: 'errorCount', width: 95 },
  ];

  readonly auditColDefs: ColDef<PublisherAuditLog>[] = [
    {
      headerName: 'Time',
      field: 'createdAt',
      width: 205,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(p.value),
    },
    {
      headerName: 'Action',
      field: 'action',
      minWidth: 180,
      cellRenderer: (p: { value?: string }) => createGridPill(p.value ?? '', 'neutral'),
    },
    {
      headerName: 'Target',
      minWidth: 210,
      valueGetter: (p) => (p.data ? `${p.data.targetType}: ${p.data.targetId}` : ''),
    },
    {
      headerName: 'Actor',
      minWidth: 200,
      valueGetter: (p) => (p.data ? `${p.data.actorRole} (${p.data.actorId})` : ''),
    },
    {
      headerName: 'Details',
      field: 'details',
      minWidth: 320,
      flex: 1.5,
      tooltipField: 'details',
    },
  ];

  logSearch = '';
  logStatusFilter = 'ALL';

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const data = await this.newsService.fetchLogsAndAlerts();
      this.logs = data.logs;
      this.jobs = data.jobs;
      this.auditLogs = data.auditLogs;
      this.notifications = data.notifications;
      this.applyLogFilter();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to load logs', 'Close', {
        duration: 4000,
      });
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  applyLogFilter(): void {
    const q = this.logSearch.trim().toLowerCase();
    this.filteredLogs = this.logs.filter((log) => {
      if (this.logStatusFilter !== 'ALL' && log.executionStatus !== this.logStatusFilter) {
        return false;
      }
      if (!q) return true;
      return (
        (log.publisherName ?? log.publisherId).toLowerCase().includes(q) ||
        (log.sourceUrl ?? '').toLowerCase().includes(q) ||
        log.errors.some((e) => e.toLowerCase().includes(q))
      );
    });
  }

  unreadCount(): number {
    return this.notifications.filter((n) => !n.isRead).length;
  }

  async markRead(alert: PublisherAdminNotification): Promise<void> {
    try {
      await this.newsService.markAlertRead(alert.id);
      alert.isRead = true;
      this.cdr.detectChanges();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to mark alert read', 'Close', {
        duration: 3000,
      });
    }
  }

  formatTime(ts: number | null | undefined): string {
    return formatTimestampSafe(ts);
  }
}
