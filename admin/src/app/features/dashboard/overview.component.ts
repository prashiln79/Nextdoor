import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatIconModule } from '@angular/material/icon';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { formatIndianDateTime, type PublisherSource, type UserPublic } from '../../shared';
import {
  AdminDataService,
  type LocalityUserCount,
  type OverviewStats,
} from '../../core/firebase/admin-data.service';
import { AdminNewsService } from '../news/admin-news.service';

interface AttentionItem {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  icon: string;
  title: string;
  count: number;
  summary: string;
  route: string;
  queryParams?: Record<string, string>;
  actionLabel: string;
}

const STALE_NEWS_SYNC_MS = 24 * 60 * 60 * 1000;
const OVERVIEW_SNAPSHOT_STORAGE_KEY = 'goa_connect_overview_kpi_history_v1';

type KpiMetricKey =
  | 'totalUsersLoaded'
  | 'activePostsCount'
  | 'publishedNewsCount'
  | 'activeAlertsCount'
  | 'totalLikesCount'
  | 'totalCommentsCount'
  | 'totalBookmarksCount'
  | 'activeUsers7dCount';

type KpiSnapshotMap = Record<string, Partial<Record<KpiMetricKey, number>>>;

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
        <p>
          Health check, items needing attention, and live snapshot from
          <code>nextdoor/data/</code>.
          @if (lastUpdatedAt) {
            <span> · Updated {{ formatTime(lastUpdatedAt) }}</span>
          }
        </p>
      </div>
      <button mat-stroked-button type="button" (click)="load(true)" [disabled]="loading">
        <mat-icon>{{ loading ? 'hourglass_top' : 'refresh' }}</mat-icon>
        {{ loading ? 'Checking…' : 'Refresh' }}
      </button>
    </div>

    @if (loading && !stats) {
      <div class="center-pad"><mat-spinner diameter="32"></mat-spinner></div>
    } @else if (errorMsg) {
      <mat-card class="panel error-card">{{ errorMsg }}</mat-card>
    } @else if (stats) {
      <!-- System Health Banner -->
      <div
        class="health-banner"
        [class.health-ok]="attentionItems.length === 0"
        [class.health-warn]="attentionItems.length > 0 && criticalCount === 0"
        [class.health-crit]="criticalCount > 0"
      >
        <mat-icon class="health-icon">
          {{
            attentionItems.length === 0
              ? 'check_circle'
              : criticalCount > 0
                ? 'error'
                : 'warning_amber'
          }}
        </mat-icon>
        <div class="health-copy">
          @if (attentionItems.length === 0) {
            <strong>All systems healthy</strong>
            <span>
              No failing feeds, stale news sync, pending reports, expired alerts, or waiting editorial queue.
            </span>
          } @else {
            <strong>
              {{ attentionItems.length }} area{{ attentionItems.length === 1 ? '' : 's' }} need{{ attentionItems.length === 1 ? 's' : '' }} attention
              @if (criticalCount > 0) {
                ({{ criticalCount }} critical)
              }
            </strong>
            <span>
              {{ totalActionCount }} total item{{ totalActionCount === 1 ? '' : 's' }} waiting for review or fix across feeds, moderation, and queues.
            </span>
          }
        </div>
        <div class="health-pills">
          @if (activeSourcesCount > 0) {
            <div class="health-pill" [class.pill-warn]="failingSources.length > 0">
              Feeds: {{ healthySourcesCount }}/{{ activeSourcesCount }} OK
            </div>
          }
          <div class="health-pill" [class.pill-warn]="queueTotal > 0">
            Queue: {{ queueTotal }}
          </div>
          <div class="health-pill" [class.pill-warn]="isNewsSyncStale">
            Last sync: {{ lastNewsSyncLabel }}
          </div>
        </div>
      </div>

      <!-- Needs Attention Grid -->
      @if (attentionItems.length > 0) {
        <div class="section-head">
          <h2>Needs Attention</h2>
          <span class="section-sub">Prioritized issues &amp; pending queues</span>
        </div>
        <div class="attention-grid">
          @for (item of attentionItems; track item.id) {
            <mat-card class="attn-card" [class]="'attn-' + item.severity">
              <div class="attn-top">
                <div class="attn-title-row">
                  <mat-icon class="attn-icon">{{ item.icon }}</mat-icon>
                  <span class="attn-title">{{ item.title }}</span>
                </div>
                <span class="attn-count" [class]="'count-' + item.severity">{{ item.count }}</span>
              </div>
              <p class="attn-summary">{{ item.summary }}</p>
              <a
                class="attn-cta"
                [routerLink]="item.route"
                [queryParams]="item.queryParams ?? null"
              >
                {{ item.actionLabel }} →
              </a>
            </mat-card>
          }
        </div>
      }

      <!-- Failing News Sources Detail -->
      @if (failingSources.length > 0) {
        <mat-card class="panel failing-panel">
          <div class="panel-head-row">
            <h2>Failing News Feeds ({{ failingSources.length }})</h2>
            <a routerLink="../news/sources" class="kpi-link">Open Sources &amp; Feeds →</a>
          </div>
          <div class="log-list">
            @for (src of failingSources; track src.id) {
              <div class="log-row fail-row">
                <div style="min-width: 0;">
                  <div class="fail-title">
                    <span class="fail-pill">{{ src.consecutiveFailures }} fail{{ src.consecutiveFailures === 1 ? '' : 's' }}</span>
                    <strong>{{ src.publisherName || src.publisherId }}</strong> · {{ src.title }}
                  </div>
                  @if (src.lastError) {
                    <div class="fail-err">{{ src.lastError }}</div>
                  }
                </div>
                <div class="log-meta">
                  <span>{{ src.sourceType }}</span>
                  @if (src.lastSuccessfulSyncAt) {
                    <span>Last OK: {{ formatTime(src.lastSuccessfulSyncAt) }}</span>
                  } @else {
                    <span>Never synced OK</span>
                  }
                </div>
              </div>
            }
          </div>
        </mat-card>
      }

      <!-- Platform Snapshot KPIs -->
      <div class="section-head">
        <h2>Platform Snapshot</h2>
        <span class="section-sub">Core community &amp; publishing totals</span>
      </div>
      <div class="kpi-grid">
        <mat-card class="kpi-card" [class.kpi-changed-up]="getDelta('totalUsersLoaded') > 0" [class.kpi-changed-down]="getDelta('totalUsersLoaded') < 0">
          <div class="kpi-label-row">
            <div class="kpi-label">Active Users</div>
            @if (getDeltaLabel('totalUsersLoaded'); as d) {
              <span class="delta-pill" [class.delta-up]="getDelta('totalUsersLoaded') > 0" [class.delta-down]="getDelta('totalUsersLoaded') < 0">{{ d }}</span>
            }
          </div>
          <div class="kpi-value">{{ stats.totalUsersLoaded }}</div>
          <a routerLink="../users" class="kpi-link">Manage users →</a>
        </mat-card>
        <mat-card class="kpi-card">
          <div class="kpi-label">Active Localities</div>
          <div class="kpi-value">{{ stats.activeLocalitiesLoaded }}</div>
          <a routerLink="../localities" class="kpi-link">Edit hierarchy →</a>
        </mat-card>
        <mat-card class="kpi-card" [class.kpi-changed-up]="getDelta('activePostsCount') > 0" [class.kpi-changed-down]="getDelta('activePostsCount') < 0">
          <div class="kpi-label-row">
            <div class="kpi-label">Community Posts</div>
            @if (getDeltaLabel('activePostsCount'); as d) {
              <span class="delta-pill" [class.delta-up]="getDelta('activePostsCount') > 0" [class.delta-down]="getDelta('activePostsCount') < 0">{{ d }}</span>
            }
          </div>
          <div class="kpi-value">{{ stats.activePostsCount }}</div>
          <a routerLink="../moderation" class="kpi-link">Review posts →</a>
        </mat-card>
        <mat-card class="kpi-card" [class.kpi-changed-up]="getDelta('publishedNewsCount') > 0" [class.kpi-changed-down]="getDelta('publishedNewsCount') < 0">
          <div class="kpi-label-row">
            <div class="kpi-label">Published News</div>
            @if (getDeltaLabel('publishedNewsCount'); as d) {
              <span class="delta-pill" [class.delta-up]="getDelta('publishedNewsCount') > 0" [class.delta-down]="getDelta('publishedNewsCount') < 0">{{ d }}</span>
            }
          </div>
          <div class="kpi-value">{{ stats.publishedNewsCount }}</div>
          <a routerLink="../news/published" class="kpi-link">Manage news →</a>
        </mat-card>
        <mat-card class="kpi-card" [class.kpi-changed-up]="getDelta('activeAlertsCount') > 0" [class.kpi-changed-down]="getDelta('activeAlertsCount') < 0">
          <div class="kpi-label-row">
            <div class="kpi-label">Active Alerts</div>
            @if (getDeltaLabel('activeAlertsCount'); as d) {
              <span class="delta-pill" [class.delta-up]="getDelta('activeAlertsCount') > 0" [class.delta-down]="getDelta('activeAlertsCount') < 0">{{ d }}</span>
            }
          </div>
          <div class="kpi-value">{{ stats.activeAlertsCount }}</div>
          <a routerLink="../moderation" [queryParams]="{ tab: 'alerts' }" class="kpi-link">
            Manage alerts →
          </a>
        </mat-card>
        <mat-card class="kpi-card">
          <div class="kpi-label">Active News Feeds</div>
          <div class="kpi-value">{{ healthySourcesCount }} / {{ activeSourcesCount }}</div>
          <a routerLink="../news/sources" class="kpi-link">Check sources →</a>
        </mat-card>
        <mat-card class="kpi-card" [class.kpi-changed-up]="getDelta('totalLikesCount') > 0" [class.kpi-changed-down]="getDelta('totalLikesCount') < 0">
          <div class="kpi-label-row">
            <div class="kpi-label">User Likes</div>
            @if (getDeltaLabel('totalLikesCount'); as d) {
              <span class="delta-pill" [class.delta-up]="getDelta('totalLikesCount') > 0" [class.delta-down]="getDelta('totalLikesCount') < 0">{{ d }}</span>
            }
          </div>
          <div class="kpi-value">{{ stats.totalLikesCount }}</div>
          <span class="kpi-sub">Posts &amp; news combined</span>
        </mat-card>
        <mat-card class="kpi-card" [class.kpi-changed-up]="getDelta('totalCommentsCount') > 0" [class.kpi-changed-down]="getDelta('totalCommentsCount') < 0">
          <div class="kpi-label-row">
            <div class="kpi-label">User Comments</div>
            @if (getDeltaLabel('totalCommentsCount'); as d) {
              <span class="delta-pill" [class.delta-up]="getDelta('totalCommentsCount') > 0" [class.delta-down]="getDelta('totalCommentsCount') < 0">{{ d }}</span>
            }
          </div>
          <div class="kpi-value">{{ stats.totalCommentsCount }}</div>
          <span class="kpi-sub">Posts &amp; news combined</span>
        </mat-card>
        <mat-card class="kpi-card" [class.kpi-changed-up]="getDelta('totalBookmarksCount') > 0" [class.kpi-changed-down]="getDelta('totalBookmarksCount') < 0">
          <div class="kpi-label-row">
            <div class="kpi-label">Saved Bookmarks</div>
            @if (getDeltaLabel('totalBookmarksCount'); as d) {
              <span class="delta-pill" [class.delta-up]="getDelta('totalBookmarksCount') > 0" [class.delta-down]="getDelta('totalBookmarksCount') < 0">{{ d }}</span>
            }
          </div>
          <div class="kpi-value">{{ stats.totalBookmarksCount }}</div>
          <span class="kpi-sub">Posts &amp; news combined</span>
        </mat-card>
        <mat-card class="kpi-card" [class.kpi-changed-up]="getDelta('activeUsers7dCount') > 0" [class.kpi-changed-down]="getDelta('activeUsers7dCount') < 0">
          <div class="kpi-label-row">
            <div class="kpi-label">Active Users (7d)</div>
            @if (getDeltaLabel('activeUsers7dCount'); as d) {
              <span class="delta-pill" [class.delta-up]="getDelta('activeUsers7dCount') > 0" [class.delta-down]="getDelta('activeUsers7dCount') < 0">{{ d }}</span>
            }
          </div>
          <div class="kpi-value">{{ stats.activeUsers7dCount }}</div>
          <span class="kpi-sub">Of {{ stats.totalUsersLoaded }} loaded users</span>
        </mat-card>
      </div>

      <!-- Users by Locality -->
      <mat-card class="panel locality-panel">
        <div class="panel-head-row">
          <div>
            <h2>Users by Locality</h2>
            <span class="section-sub">
              Based on {{ stats.totalUsersLoaded }} loaded user{{ stats.totalUsersLoaded === 1 ? '' : 's' }} · focus content on top localities
            </span>
          </div>
          <a routerLink="../users" class="kpi-link">View all users →</a>
        </div>
        @if (stats.localityUserCounts.length === 0) {
          <p class="muted">No user locality data loaded yet.</p>
        } @else {
          <div class="loc-list">
            @for (loc of stats.localityUserCounts; track loc.localityId) {
              <div class="loc-row">
                <div class="loc-info">
                  <div class="loc-name-row">
                    <strong>{{ loc.localityName }}</strong>
                    @if (loc.talukaName || loc.districtName) {
                      <span class="loc-sub">
                        {{ loc.talukaName }}{{ loc.talukaName && loc.districtName ? ' · ' : '' }}{{ loc.districtName }}
                      </span>
                    }
                  </div>
                  <div class="loc-bar-track">
                    <div
                      class="loc-bar-fill"
                      [style.width.%]="getLocalityBarPercent(loc.count)"
                    ></div>
                  </div>
                </div>
                <div class="loc-metrics">
                  <span class="loc-count">{{ loc.count }}</span>
                  <span class="loc-pct">{{ getLocalitySharePercent(loc.count) }}%</span>
                  <button
                    mat-stroked-button
                    color="primary"
                    type="button"
                    class="loc-analytics-btn"
                    (click)="openLocalityAnalytics(loc)"
                  >
                    Analytics
                  </button>
                </div>
              </div>
            }
          </div>
        }
      </mat-card>

      <!-- Recent Moderation & Admin Audit Log (Collapsible, default collapsed) -->
      <mat-card class="panel">
        <button
          type="button"
          class="panel-toggle-head"
          (click)="auditLogExpanded = !auditLogExpanded"
          [attr.aria-expanded]="auditLogExpanded"
        >
          <div class="toggle-title-group">
            <mat-icon class="toggle-chevron">
              {{ auditLogExpanded ? 'expand_less' : 'expand_more' }}
            </mat-icon>
            <h2>Recent Moderation &amp; Admin Audit Log</h2>
            <span class="count-chip">{{ stats.recentLogs.length }}</span>
          </div>
          <a
            routerLink="../moderation"
            class="kpi-link"
            (click)="$event.stopPropagation()"
          >
            View full log →
          </a>
        </button>
        @if (auditLogExpanded) {
          <div class="collapsible-body">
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
          </div>
        }
      </mat-card>
    }

    @if (selectedAnalyticsLocality) {
      <div class="drawer-backdrop" (click)="closeLocalityAnalytics()">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="modal-head">
            <div>
              <h2>{{ selectedAnalyticsLocality.localityName }} — User Analytics</h2>
              <div class="muted">
                @if (selectedAnalyticsLocality.localityId !== '__none__') {
                  <code>{{ selectedAnalyticsLocality.localityId }}</code>
                }
                @if (selectedAnalyticsLocality.talukaName || selectedAnalyticsLocality.districtName) {
                  <span>
                    · {{ selectedAnalyticsLocality.talukaName }}{{ selectedAnalyticsLocality.talukaName && selectedAnalyticsLocality.districtName ? ' · ' : '' }}{{ selectedAnalyticsLocality.districtName }}
                  </span>
                }
              </div>
            </div>
            <button mat-stroked-button type="button" (click)="closeLocalityAnalytics()">
              Close
            </button>
          </div>

          <div class="modal-body">
            <div class="modal-kpi-grid">
              <div class="modal-kpi">
                <span class="kpi-label">Users</span>
                <strong>{{ selectedAnalytics.total }}</strong>
              </div>
              <div class="modal-kpi">
                <span class="kpi-label">Verified Residents</span>
                <strong>{{ selectedAnalytics.verified }}</strong>
              </div>
              <div class="modal-kpi">
                <span class="kpi-label">Registered</span>
                <strong>{{ selectedAnalytics.registered }}</strong>
              </div>
              <div class="modal-kpi">
                <span class="kpi-label">Guests</span>
                <strong>{{ selectedAnalytics.guests }}</strong>
              </div>
              <div class="modal-kpi">
                <span class="kpi-label">Active (7d)</span>
                <strong>{{ selectedAnalytics.active7d }}</strong>
              </div>
              <div class="modal-kpi">
                <span class="kpi-label">Total Posts</span>
                <strong>{{ selectedAnalytics.totalPosts }}</strong>
              </div>
              <div class="modal-kpi">
                <span class="kpi-label">Suspended</span>
                <strong>{{ selectedAnalytics.suspended }}</strong>
              </div>
            </div>

            <div class="modal-user-list">
              <h3>Users in {{ selectedAnalyticsLocality.localityName }} ({{ selectedAnalytics.users.length }})</h3>
              @if (selectedAnalytics.users.length === 0) {
                <p class="muted">No loaded users belong to this locality yet.</p>
              } @else {
                @for (u of selectedAnalytics.users; track u.id) {
                  <div class="modal-user-row">
                    <div>
                      <strong>{{ u.displayName || 'Unnamed user' }}</strong>
                      @if (u.handle) {
                        <span class="muted"> @{{ u.handle }}</span>
                      }
                      <div class="muted">
                        {{ u.isGuest ? 'Guest' : 'Registered' }}
                        · {{ u.badges.verifiedResident ? 'Verified' : 'Unverified' }}
                        · {{ u.postCount || 0 }} post{{ (u.postCount || 0) === 1 ? '' : 's' }}
                      </div>
                    </div>
                    <span
                      class="action-pill"
                      [class.status-inactive]="u.accountStatus !== 'active'"
                    >
                      {{ u.accountStatus || 'active' }}
                    </span>
                  </div>
                }
              }
            </div>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .page-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 18px;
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
      .health-banner {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 16px 20px;
        border-radius: 14px;
        border: 1px solid var(--gc-border);
        margin-bottom: 22px;
      }
      .health-ok {
        background: #f0fdf4;
        border-color: #bbf7d0;
        color: #14532d;
      }
      .health-warn {
        background: #fffbeb;
        border-color: #fde68a;
        color: #78350f;
      }
      .health-crit {
        background: #fef2f2;
        border-color: #fecaca;
        color: #7f1d1d;
      }
      .health-icon {
        font-size: 28px;
        width: 28px;
        height: 28px;
        flex-shrink: 0;
      }
      .health-copy {
        display: flex;
        flex-direction: column;
        gap: 2px;
        flex: 1;
        min-width: 0;
      }
      .health-copy strong {
        font-size: 15px;
      }
      .health-copy span {
        font-size: 13px;
        opacity: 0.9;
      }
      .health-pills {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 8px;
        justify-content: flex-end;
      }
      .health-pill {
        font-size: 12px;
        font-weight: 700;
        padding: 5px 12px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.78);
        border: 1px solid rgba(15, 23, 42, 0.12);
        white-space: nowrap;
      }
      .health-pill.pill-warn {
        background: #fef3c7;
        border-color: #f59e0b;
        color: #92400e;
      }
      .section-head {
        display: flex;
        align-items: baseline;
        gap: 10px;
        margin: 0 0 10px;
      }
      .section-head h2 {
        margin: 0;
        font-size: 16px;
      }
      .section-sub {
        font-size: 12px;
        color: var(--gc-text-secondary);
      }
      .attention-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));
        gap: 14px;
        margin-bottom: 22px;
      }
      .attn-card {
        padding: 16px 18px;
        border-radius: 14px;
        border: 1px solid var(--gc-border);
        border-left-width: 4px;
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .attn-critical {
        border-left-color: #dc2626;
        background: #fffafa;
      }
      .attn-warning {
        border-left-color: #d97706;
        background: #fffdf5;
      }
      .attn-info {
        border-left-color: #2563eb;
        background: #f8fbff;
      }
      .attn-top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .attn-title-row {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .attn-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
        flex-shrink: 0;
        color: #334155;
      }
      .attn-title {
        font-size: 14px;
        font-weight: 700;
        color: #0f172a;
      }
      .attn-count {
        font-size: 13px;
        font-weight: 700;
        color: #fff;
        padding: 2px 10px;
        border-radius: 999px;
        min-width: 24px;
        text-align: center;
      }
      .count-critical {
        background: #dc2626;
      }
      .count-warning {
        background: #d97706;
      }
      .count-info {
        background: #2563eb;
      }
      .attn-summary {
        margin: 0;
        font-size: 13px;
        line-height: 1.4;
        color: #475569;
        flex: 1;
      }
      .attn-cta {
        font-size: 13px;
        font-weight: 600;
        color: var(--gc-primary-dark);
        text-decoration: none;
        align-self: flex-start;
      }
      .failing-panel {
        margin-bottom: 22px;
        border-color: #fecaca;
        background: #fffafa;
      }
      .fail-row {
        background: #ffffff;
        border: 1px solid #fee2e2;
      }
      .fail-title {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
        font-size: 13px;
      }
      .fail-pill {
        background: #fee2e2;
        color: #991b1b;
        font-size: 11px;
        font-weight: 700;
        padding: 2px 8px;
        border-radius: 999px;
      }
      .fail-err {
        font-size: 12px;
        color: #991b1b;
        margin-top: 4px;
        word-break: break-word;
      }
      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(190px, 1fr));
        gap: 14px;
        margin-bottom: 22px;
      }
      .kpi-card {
        padding: 16px 18px;
        border-radius: 14px;
        border: 1px solid var(--gc-border);
      }
      .kpi-label {
        font-size: 13px;
        color: var(--gc-text-secondary);
      }
      .kpi-value {
        font-size: 28px;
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
      .kpi-sub {
        font-size: 12px;
        color: var(--gc-text-secondary);
      }
      .kpi-label-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        flex-wrap: wrap;
      }
      .kpi-changed-up {
        border-color: #86efac;
        background: #f0fdf4;
      }
      .kpi-changed-down {
        border-color: #fde68a;
        background: #fffbeb;
      }
      .delta-pill {
        font-size: 11px;
        font-weight: 700;
        padding: 2px 7px;
        border-radius: 999px;
        white-space: nowrap;
      }
      .delta-up {
        background: #dcfce7;
        color: #166534;
      }
      .delta-down {
        background: #fef3c7;
        color: #92400e;
      }
      .panel {
        padding: 20px;
        border-radius: 14px;
        border: 1px solid var(--gc-border);
      }
      .locality-panel {
        margin-bottom: 18px;
      }
      .loc-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .loc-row {
        display: flex;
        align-items: center;
        gap: 14px;
        padding: 10px 12px;
        background: var(--gc-bg);
        border-radius: 10px;
      }
      .loc-info {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .loc-name-row {
        display: flex;
        align-items: baseline;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 14px;
      }
      .loc-sub {
        font-size: 12px;
        color: var(--gc-text-secondary);
      }
      .loc-bar-track {
        width: 100%;
        height: 8px;
        background: #e2e8f0;
        border-radius: 999px;
        overflow: hidden;
      }
      .loc-bar-fill {
        height: 100%;
        background: var(--gc-primary, #16834a);
        border-radius: 999px;
        min-width: 6px;
      }
      .loc-metrics {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-shrink: 0;
        justify-content: flex-end;
      }
      .loc-analytics-btn {
        height: 32px;
        line-height: 32px;
        padding: 0 12px;
        font-size: 12px;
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
        width: min(720px, 100%);
        max-height: 85vh;
        display: flex;
        flex-direction: column;
        background: #fff;
        border-radius: 16px;
        box-shadow: 0 20px 50px rgba(15, 23, 42, 0.25);
        overflow: hidden;
      }
      .modal-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 12px;
        padding: 18px 22px;
        border-bottom: 1px solid #e2e8f0;
      }
      .modal-head h2 {
        margin: 0;
        font-size: 18px;
      }
      .modal-body {
        padding: 18px 22px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .modal-kpi-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(125px, 1fr));
        gap: 10px;
      }
      .modal-kpi {
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        padding: 10px 12px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .modal-kpi strong {
        font-size: 20px;
        color: #0f172a;
      }
      .modal-user-list h3 {
        margin: 0 0 8px;
        font-size: 14px;
      }
      .modal-user-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        padding: 10px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 10px;
        margin-bottom: 8px;
      }
      .status-inactive {
        background: #f1f5f9;
        color: #64748b;
      }
      .loc-count {
        font-size: 16px;
        font-weight: 700;
        color: var(--gc-text);
      }
      .loc-pct {
        font-size: 12px;
        color: var(--gc-text-secondary);
        min-width: 34px;
        text-align: right;
      }
      .panel-toggle-head {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        background: transparent;
        border: 0;
        padding: 0;
        cursor: pointer;
        text-align: left;
        color: inherit;
      }
      .toggle-title-group {
        display: flex;
        align-items: center;
        gap: 8px;
        min-width: 0;
      }
      .toggle-chevron {
        color: var(--gc-text-secondary);
      }
      .count-chip {
        background: var(--gc-bg);
        border: 1px solid var(--gc-border);
        color: var(--gc-text-secondary);
        font-size: 12px;
        font-weight: 600;
        padding: 2px 8px;
        border-radius: 999px;
      }
      .collapsible-body {
        margin-top: 14px;
      }
      .panel-head-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 14px;
      }
      .panel h2 {
        margin: 0;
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
        white-space: nowrap;
        flex-shrink: 0;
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
  private readonly newsService = inject(AdminNewsService);
  private readonly cdr = inject(ChangeDetectorRef);

  loading = false;
  errorMsg = '';
  lastUpdatedAt = 0;
  auditLogExpanded = false;
  stats: OverviewStats | null = null;
  sources: PublisherSource[] = [];
  private baselineSnapshot: Partial<Record<KpiMetricKey, number>> | null = null;
  private baselineLabel = 'yesterday';

  selectedAnalyticsLocality: LocalityUserCount | null = null;
  selectedAnalytics: {
    total: number;
    verified: number;
    registered: number;
    guests: number;
    active7d: number;
    totalPosts: number;
    suspended: number;
    users: UserPublic[];
  } = {
    total: 0,
    verified: 0,
    registered: 0,
    guests: 0,
    active7d: 0,
    totalPosts: 0,
    suspended: 0,
    users: [],
  };

  get activeSourcesCount(): number {
    return this.sources.filter((s) => s.isActive).length;
  }

  get activeAutoSources(): PublisherSource[] {
    return this.sources.filter((s) => s.isActive && s.autoSyncEnabled);
  }

  get failingSources(): PublisherSource[] {
    return this.sources
      .filter((s) => s.isActive && ((s.consecutiveFailures ?? 0) > 0 || Boolean(s.lastError)))
      .sort((a, b) => (b.consecutiveFailures ?? 0) - (a.consecutiveFailures ?? 0));
  }

  get healthySourcesCount(): number {
    return Math.max(0, this.activeSourcesCount - this.failingSources.length);
  }

  get queueTotal(): number {
    const s = this.stats;
    return s ? s.queuedNewsCount + s.draftNewsCount : 0;
  }

  get lastNewsSyncAt(): number | null {
    let latest = 0;
    for (const src of this.sources) {
      if (!src.isActive) continue;
      const ts = src.lastSuccessfulSyncAt ?? 0;
      if (ts > latest) latest = ts;
    }
    return latest > 0 ? latest : null;
  }

  get isNewsSyncStale(): boolean {
    if (this.activeAutoSources.length === 0) return false;
    const latest = this.lastNewsSyncAt;
    if (!latest) return true;
    return Date.now() - latest > STALE_NEWS_SYNC_MS;
  }

  get lastNewsSyncLabel(): string {
    return this.lastNewsSyncAt ? this.formatTime(this.lastNewsSyncAt) : 'Never';
  }

  get attentionItems(): AttentionItem[] {
    const s = this.stats;
    if (!s) return [];
    const items: AttentionItem[] = [];

    if (this.failingSources.length > 0) {
      const names = this.failingSources
        .slice(0, 3)
        .map((src) => src.publisherName || src.title)
        .join(', ');
      const extra = this.failingSources.length > 3 ? ` +${this.failingSources.length - 3} more` : '';
      items.push({
        id: 'failing_sources',
        severity: 'critical',
        icon: 'rss_feed',
        title: 'Failing News Feeds',
        count: this.failingSources.length,
        summary: `Sync errors on: ${names}${extra}.`,
        route: '../news/sources',
        actionLabel: 'Inspect feeds',
      });
    }

    if (s.pendingContentReportsCount > 0) {
      items.push({
        id: 'content_reports',
        severity: 'critical',
        icon: 'flag',
        title: 'Pending Content Reports',
        count: s.pendingContentReportsCount,
        summary: 'Flagged posts, businesses, or comments awaiting moderator review.',
        route: '../moderation',
        actionLabel: 'Review flags',
      });
    }

    if (s.expiredActiveAlertsCount > 0) {
      items.push({
        id: 'expired_alerts',
        severity: 'warning',
        icon: 'notifications_off',
        title: 'Expired Active Alerts',
        count: s.expiredActiveAlertsCount,
        summary: 'Past their expiry date but still marked active — clean them up or extend.',
        route: '../moderation',
        queryParams: { tab: 'alerts' },
        actionLabel: 'Clean up alerts',
      });
    }

    if (s.openCitizenReportsCount > 0) {
      items.push({
        id: 'citizen_reports',
        severity: 'warning',
        icon: 'report_problem',
        title: 'Open Citizen Reports',
        count: s.openCitizenReportsCount,
        summary: 'Civic issues submitted by neighbours awaiting triage or resolution.',
        route: '../moderation',
        queryParams: { tab: 'reports' },
        actionLabel: 'Triage reports',
      });
    }

    if (this.isNewsSyncStale) {
      const latestLabel = this.lastNewsSyncAt
        ? `Last successful sync: ${this.formatTime(this.lastNewsSyncAt)}`
        : 'No active feed has completed a successful sync yet';
      items.push({
        id: 'stale_news_sync',
        severity: 'warning',
        icon: 'sync_problem',
        title: 'News Sync Overdue',
        count: 1,
        summary: `${latestLabel} (expected within 24 hours).`,
        route: '../news/sources',
        actionLabel: 'Check & sync feeds',
      });
    }

    const queueTotal = this.queueTotal;
    if (queueTotal > 0) {
      items.push({
        id: 'news_queue',
        severity: 'warning',
        icon: 'fact_check',
        title: 'Editorial Queue Waiting',
        count: queueTotal,
        summary: `${s.queuedNewsCount} awaiting review · ${s.draftNewsCount} import draft${s.draftNewsCount === 1 ? '' : 's'}.`,
        route: '../news/queue',
        actionLabel: 'Review queue',
      });
    }

    const verifyTotal = s.pendingVerificationsCount + s.pendingBusinessClaimsCount;
    if (verifyTotal > 0) {
      items.push({
        id: 'verifications',
        severity: 'warning',
        icon: 'verified_user',
        title: 'Verifications & Claims',
        count: verifyTotal,
        summary: `${s.pendingVerificationsCount} neighbour verification${s.pendingVerificationsCount === 1 ? '' : 's'} · ${s.pendingBusinessClaimsCount} business claim${s.pendingBusinessClaimsCount === 1 ? '' : 's'}.`,
        route: '../users',
        actionLabel: 'Review requests',
      });
    }

    if (s.rejectedNewsCount > 0) {
      items.push({
        id: 'rejected_news',
        severity: 'info',
        icon: 'block',
        title: 'Rejected / Failed Articles',
        count: s.rejectedNewsCount,
        summary: 'Imported news items blocked by validation or manually rejected.',
        route: '../news/queue',
        actionLabel: 'Check reasons',
      });
    }

    return items;
  }

  get criticalCount(): number {
    return this.attentionItems.filter((i) => i.severity === 'critical').length;
  }

  get totalActionCount(): number {
    return this.attentionItems.reduce((sum, i) => sum + i.count, 0);
  }

  async ngOnInit(): Promise<void> {
    await this.load(false);
  }

  async load(forceRefresh = false): Promise<void> {
    this.loading = true;
    this.errorMsg = '';
    this.cdr.detectChanges();
    try {
      const [stats, sources] = await Promise.all([
        this.adminData.fetchOverviewStats(forceRefresh),
        this.newsService.fetchSources({ forceRefresh }).catch(() => [] as PublisherSource[]),
      ]);
      this.stats = stats;
      this.sources = sources;
      this.lastUpdatedAt = Date.now();
      this.recordAndResolveKpiBaseline(stats);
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

  private recordAndResolveKpiBaseline(stats: OverviewStats): void {
    if (typeof window === 'undefined' || !window.localStorage) return;
    const today = new Date().toISOString().slice(0, 10);
    const yesterdayDate = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);
    let history: KpiSnapshotMap = {};
    try {
      history = JSON.parse(
        window.localStorage.getItem(OVERVIEW_SNAPSHOT_STORAGE_KEY) || '{}'
      ) as KpiSnapshotMap;
    } catch {
      history = {};
    }

    const priorDates = Object.keys(history)
      .filter((d) => d < today)
      .sort()
      .reverse();
    const compareKey = history[yesterdayDate] ? yesterdayDate : priorDates[0];
    this.baselineSnapshot = compareKey ? history[compareKey] ?? null : null;
    this.baselineLabel = compareKey === yesterdayDate ? 'yesterday' : compareKey ?? 'yesterday';

    history[today] = {
      totalUsersLoaded: stats.totalUsersLoaded,
      activePostsCount: stats.activePostsCount,
      publishedNewsCount: stats.publishedNewsCount,
      activeAlertsCount: stats.activeAlertsCount,
      totalLikesCount: stats.totalLikesCount,
      totalCommentsCount: stats.totalCommentsCount,
      totalBookmarksCount: stats.totalBookmarksCount,
      activeUsers7dCount: stats.activeUsers7dCount,
    };
    // Keep last 14 days only
    const keepDates = Object.keys(history).sort().slice(-14);
    const trimmed: KpiSnapshotMap = {};
    for (const d of keepDates) {
      trimmed[d] = history[d];
    }
    try {
      window.localStorage.setItem(OVERVIEW_SNAPSHOT_STORAGE_KEY, JSON.stringify(trimmed));
    } catch {
      // Ignore storage quota errors
    }
  }

  getDelta(key: KpiMetricKey): number {
    if (!this.stats || !this.baselineSnapshot) return 0;
    const prev = this.baselineSnapshot[key];
    if (typeof prev !== 'number') return 0;
    return this.stats[key] - prev;
  }

  getDeltaLabel(key: KpiMetricKey): string | null {
    const delta = this.getDelta(key);
    if (delta === 0) return null;
    const sign = delta > 0 ? '+' : '';
    return `${sign}${delta} vs ${this.baselineLabel}`;
  }

  getLocalityBarPercent(count: number): number {
    const max = this.stats?.localityUserCounts[0]?.count ?? 0;
    if (max <= 0) return 0;
    return Math.round((count / max) * 100);
  }

  getLocalitySharePercent(count: number): number {
    const total = this.stats?.totalUsersLoaded ?? 0;
    if (total <= 0) return 0;
    return Math.round((count / total) * 100);
  }

  openLocalityAnalytics(loc: LocalityUserCount): void {
    const sevenDaysAgo = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const users = [...loc.users].sort(
      (a, b) => (b.postCount ?? 0) - (a.postCount ?? 0) || (b.createdAt ?? 0) - (a.createdAt ?? 0)
    );
    this.selectedAnalytics = {
      total: users.length,
      verified: users.filter((u) => Boolean(u.badges?.verifiedResident)).length,
      registered: users.filter((u) => !u.isGuest).length,
      guests: users.filter((u) => Boolean(u.isGuest)).length,
      active7d: users.filter((u) => (u.lastActiveAt ?? u.updatedAt ?? 0) >= sevenDaysAgo).length,
      totalPosts: users.reduce((sum, u) => sum + (u.postCount ?? 0), 0),
      suspended: users.filter((u) => u.accountStatus === 'suspended').length,
      users,
    };
    this.selectedAnalyticsLocality = loc;
    this.cdr.detectChanges();
  }

  closeLocalityAnalytics(): void {
    this.selectedAnalyticsLocality = null;
    this.cdr.detectChanges();
  }
}
