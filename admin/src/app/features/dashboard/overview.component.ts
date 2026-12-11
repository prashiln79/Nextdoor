import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { formatIndianDateTime } from '../../shared';
import {
  AdminDataService,
  type OverviewStats,
} from '../../core/firebase/admin-data.service';

@Component({
  selector: 'app-overview',
  standalone: true,
  imports: [
    CommonModule,
    RouterLink,
    MatCardModule,
    MatButtonModule,
    MatIconModule,
    MatProgressSpinnerModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Community Operations Overview</h1>
        <p>Live snapshot from Firestore namespace <code>nextdoor/data/</code>.</p>
      </div>
      <button mat-stroked-button type="button" (click)="load()" [disabled]="loading">
        <mat-icon>refresh</mat-icon>
        Refresh
      </button>
    </div>

    @if (loading) {
      <div class="center-pad"><mat-spinner diameter="32"></mat-spinner></div>
    } @else if (errorMsg) {
      <mat-card class="panel error-card">{{ errorMsg }}</mat-card>
    } @else if (stats) {
      <div class="kpi-grid">
        <mat-card class="kpi-card">
          <div class="kpi-label">Active Users</div>
          <div class="kpi-value">{{ stats.totalUsersLoaded }}</div>
          <a routerLink="../users" class="kpi-link">Manage users →</a>
        </mat-card>
        <mat-card class="kpi-card">
          <div class="kpi-label">Active Localities</div>
          <div class="kpi-value">{{ stats.activeLocalitiesLoaded }}</div>
          <a routerLink="../localities" class="kpi-link">Edit hierarchy →</a>
        </mat-card>
        <mat-card class="kpi-card">
          <div class="kpi-label">Community Posts</div>
          <div class="kpi-value">{{ stats.activePostsCount }}</div>
          <a routerLink="../moderation" class="kpi-link">Review posts →</a>
        </mat-card>
        <mat-card class="kpi-card">
          <div class="kpi-label">Published News</div>
          <div class="kpi-value">{{ stats.publishedNewsCount }}</div>
          <a routerLink="../news" class="kpi-link">Manage news →</a>
        </mat-card>
        <mat-card class="kpi-card">
          <div class="kpi-label">Open Citizen Reports</div>
          <div class="kpi-value">{{ stats.openCitizenReportsCount }}</div>
          <a routerLink="../reports" class="kpi-link">Triage reports →</a>
        </mat-card>
        <mat-card class="kpi-card warn">
          <div class="kpi-label">Pending Verifications</div>
          <div class="kpi-value">{{ stats.pendingVerificationsCount }}</div>
          <a routerLink="../users" class="kpi-link">Review proofs →</a>
        </mat-card>
        <mat-card class="kpi-card alert">
          <div class="kpi-label">Pending Content Flags</div>
          <div class="kpi-value">{{ stats.pendingContentReportsCount }}</div>
          <a routerLink="../moderation" class="kpi-link">Moderate queue →</a>
        </mat-card>
        <mat-card class="kpi-card">
          <div class="kpi-label">Active Locality Alerts</div>
          <div class="kpi-value">{{ stats.activeAlertsCount }}</div>
          <a routerLink="../moderation" class="kpi-link">Broadcast alert →</a>
        </mat-card>
      </div>

      <mat-card class="panel">
        <h2>Recent Moderation & Admin Audit Log</h2>
        @if (stats.recentLogs.length === 0) {
          <p class="muted">No staff audit entries logged yet.</p>
        } @else {
          <div class="log-list">
            @for (log of stats.recentLogs; track log.id) {
              <div class="log-row">
                <div>
                  <span class="action-pill">{{ log.action }}</span>
                  <strong>{{ log.targetType }}</strong> · <code>{{ log.targetId }}</code>
                  <div class="muted">{{ log.note }}</div>
                </div>
                <div class="log-meta">
                  <span>{{ log.actorRole }}</span>
                  <span>{{ formatTime(log.createdAt) }}</span>
                </div>
              </div>
            }
          </div>
        }
      </mat-card>
    }
  `,
  styles: [
    `
      .page-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        margin-bottom: 20px;
      }
      .page-head h1 {
        margin: 0;
        font-size: 22px;
      }
      .page-head p {
        margin: 4px 0 0;
        color: var(--gc-text-secondary);
        font-size: 13px;
      }
      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 14px;
        margin-bottom: 24px;
      }
      .kpi-card {
        padding: 18px;
        border-radius: 14px;
        border: 1px solid var(--gc-border);
      }
      .kpi-label {
        font-size: 13px;
        color: var(--gc-text-secondary);
      }
      .kpi-value {
        font-size: 30px;
        font-weight: 700;
        margin: 6px 0;
        color: var(--gc-text);
      }
      .kpi-link {
        font-size: 13px;
        color: var(--gc-primary);
        text-decoration: none;
        font-weight: 500;
      }
      .panel {
        padding: 20px;
        border-radius: 14px;
        border: 1px solid var(--gc-border);
      }
      .panel h2 {
        margin: 0 0 14px;
        font-size: 17px;
      }
      .log-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .log-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        padding: 10px 12px;
        background: var(--gc-bg);
        border-radius: 10px;
      }
      .action-pill {
        background: var(--gc-primary-light);
        color: var(--gc-primary-dark);
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        margin-right: 8px;
      }
      .muted {
        color: var(--gc-text-secondary);
        font-size: 12px;
        margin-top: 4px;
      }
      .log-meta {
        text-align: right;
        font-size: 12px;
        color: var(--gc-text-secondary);
        display: flex;
        flex-direction: column;
      }
      .center-pad {
        padding: 40px;
        display: flex;
        justify-content: center;
      }
      .error-card {
        color: #b71c1c;
        background: #fdecec;
      }
    `,
  ],
})
export class OverviewComponent implements OnInit {
  private readonly adminData = inject(AdminDataService);
  private readonly cdr = inject(ChangeDetectorRef);

  loading = false;
  errorMsg = '';
  stats: OverviewStats | null = null;

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    this.loading = true;
    this.errorMsg = '';
    this.cdr.detectChanges();
    try {
      this.stats = await this.adminData.fetchOverviewStats();
    } catch (err) {
      this.errorMsg = err instanceof Error ? err.message : 'Could not load overview metrics.';
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }
}
