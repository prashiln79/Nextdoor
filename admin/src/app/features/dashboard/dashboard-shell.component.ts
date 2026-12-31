import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatChipsModule } from '@angular/material/chips';
import { MatIconModule } from '@angular/material/icon';
import { MatListModule } from '@angular/material/list';
import { MatSidenavModule } from '@angular/material/sidenav';
import { MatToolbarModule } from '@angular/material/toolbar';
import { signOut } from 'firebase/auth';
import { Subscription, filter } from 'rxjs';
import { CMS_ROLE_LABELS } from '../../shared';
import { AdminDataService } from '../../core/firebase/admin-data.service';
import { FirebaseService } from '../../core/firebase/firebase.service';

@Component({
  selector: 'app-dashboard-shell',
  standalone: true,
  imports: [
    CommonModule,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatSidenavModule,
    MatToolbarModule,
    MatListModule,
    MatIconModule,
    MatButtonModule,
    MatChipsModule,
  ],
  template: `
    <mat-sidenav-container class="shell-container">
      <mat-sidenav #drawer mode="side" opened class="shell-sidenav">
        <div class="nav-brand">
          <div class="nav-logo">GC</div>
          <div>
            <div class="nav-title">Goa Connect</div>
            <div class="nav-sub">Admin Console</div>
          </div>
        </div>

        <mat-nav-list class="nav-list">
          <div class="nav-section-title nav-section-title--first">Dashboard</div>
          <a mat-list-item routerLink="overview" routerLinkActive="active-link">
            <mat-icon matListItemIcon>dashboard</mat-icon>
            <span matListItemTitle>Overview & KPIs</span>
          </a>

          <div class="nav-section-title">Content &amp; CMS</div>
          <a mat-list-item routerLink="cms/discovery" routerLinkActive="active-link">
            <mat-icon matListItemIcon>hub</mat-icon>
            <span matListItemTitle>Data Discovery &amp; Import</span>
          </a>
          <a mat-list-item routerLink="cms/content" routerLinkActive="active-link">
            <mat-icon matListItemIcon>inventory_2</mat-icon>
            <span matListItemTitle>Content Management</span>
          </a>

          <div class="nav-section-title">News</div>
          <a mat-list-item routerLink="news/published" routerLinkActive="active-link">
            <mat-icon matListItemIcon>newspaper</mat-icon>
            <span matListItemTitle>Published News</span>
          </a>
          <a mat-list-item routerLink="news/queue" routerLinkActive="active-link">
            <mat-icon matListItemIcon>fact_check</mat-icon>
            <span matListItemTitle>Editorial Queue</span>
            @if (urgentCounts.newsQueuePending > 0) {
              <span matListItemMeta>
                <span
                  class="nav-badge nav-badge--warn"
                  [title]="urgentCounts.newsQueuePending + ' article(s) awaiting review or draft'"
                >
                  {{ formatBadge(urgentCounts.newsQueuePending) }}
                </span>
              </span>
            }
          </a>
          <a mat-list-item routerLink="news/publishers" routerLinkActive="active-link">
            <mat-icon matListItemIcon>verified</mat-icon>
            <span matListItemTitle>Publishers & Sources</span>
          </a>
          <a mat-list-item routerLink="news/sources" routerLinkActive="active-link">
            <mat-icon matListItemIcon>rss_feed</mat-icon>
            <span matListItemTitle>Sources & Feeds</span>
          </a>
          <a mat-list-item routerLink="news/logs" routerLinkActive="active-link">
            <mat-icon matListItemIcon>history</mat-icon>
            <span matListItemTitle>Fetch Logs</span>
          </a>
          <a mat-list-item routerLink="news/settings" routerLinkActive="active-link">
            <mat-icon matListItemIcon>tune</mat-icon>
            <span matListItemTitle>Publishing Settings</span>
          </a>

          <div class="nav-section-title">Community &amp; Civic</div>
          <a mat-list-item routerLink="moderation" routerLinkActive="active-link">
            <mat-icon matListItemIcon>gavel</mat-icon>
            <span matListItemTitle>Moderation, Reports &amp; Alerts</span>
            @if (urgentCounts.moderationTotal > 0) {
              <span matListItemMeta>
                <span
                  class="nav-badge nav-badge--urgent"
                  [title]="urgentCounts.contentReportsPending + ' content report(s), ' + urgentCounts.citizenReportsOpen + ' open citizen report(s)'"
                >
                  {{ formatBadge(urgentCounts.moderationTotal) }}
                </span>
              </span>
            }
          </a>
          <a mat-list-item routerLink="app-issues" routerLinkActive="active-link">
            <mat-icon matListItemIcon>bug_report</mat-icon>
            <span matListItemTitle>App Issues</span>
          </a>
          <a mat-list-item routerLink="users" routerLinkActive="active-link">
            <mat-icon matListItemIcon>verified_user</mat-icon>
            <span matListItemTitle>Users & Verifications</span>
            @if (urgentCounts.verificationsTotal > 0) {
              <span matListItemMeta>
                <span
                  class="nav-badge nav-badge--warn"
                  [title]="urgentCounts.verificationsTotal + ' pending verification(s) / claim(s)'"
                >
                  {{ formatBadge(urgentCounts.verificationsTotal) }}
                </span>
              </span>
            }
          </a>

          <div class="nav-section-title">Locality &amp; System</div>
          <a mat-list-item routerLink="localities" routerLinkActive="active-link">
            <mat-icon matListItemIcon>map</mat-icon>
            <span matListItemTitle>Localities & Flags</span>
          </a>
          <a mat-list-item routerLink="cms/settings" routerLinkActive="active-link">
            <mat-icon matListItemIcon>admin_panel_settings</mat-icon>
            <span matListItemTitle>CMS Roles & Audit</span>
          </a>
        </mat-nav-list>
      </mat-sidenav>

      <mat-sidenav-content class="shell-content">
        <mat-toolbar class="topbar">
          <button
            mat-icon-button
            type="button"
            class="menu-btn"
            (click)="drawer.toggle()"
            aria-label="Toggle navigation"
          >
            <mat-icon>menu</mat-icon>
          </button>
          <span class="toolbar-title">Goa Neighbourhood Operations</span>
          <span class="spacer"></span>
          <span class="role-badge">{{ staffRoleLabel }}</span>
          <span class="staff-email">{{ staffEmail }}</span>
          <button mat-stroked-button type="button" (click)="logout()">
            <mat-icon>logout</mat-icon>
            Sign out
          </button>
        </mat-toolbar>

        <main class="main-body">
          <router-outlet></router-outlet>
        </main>
      </mat-sidenav-content>
    </mat-sidenav-container>
  `,
  styles: [
    `
      .shell-container {
        height: 100vh;
        background: var(--gc-bg);
      }
      .shell-sidenav {
        width: 280px;
        background: var(--gc-surface);
        border-right: 1px solid var(--gc-border);
      }
      .nav-brand {
        display: flex;
        align-items: center;
        gap: 12px;
        padding: 18px 16px;
        border-bottom: 1px solid var(--gc-border);
      }
      .nav-logo {
        width: 36px;
        height: 36px;
        border-radius: 10px;
        background: var(--gc-primary);
        color: #ffffff;
        display: grid;
        place-items: center;
        font-weight: 700;
      }
      .nav-title {
        font-size: 15px;
        font-weight: 600;
      }
      .nav-sub {
        font-size: 12px;
        color: var(--gc-text-secondary);
      }
      .nav-list {
        padding: 8px;
      }
      .nav-section-title {
        padding: 12px 16px 4px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        color: #64748b;
      }
      .nav-section-title--first {
        padding-top: 8px;
      }
      .active-link {
        background: var(--gc-primary-light) !important;
        color: var(--gc-primary-dark) !important;
        border-radius: 10px;
        font-weight: 600;
      }
      .nav-badge,
      :host ::ng-deep .nav-list .nav-badge {
        display: inline-flex !important;
        align-items: center;
        justify-content: center;
        min-width: 22px;
        height: 20px;
        padding: 0 6px;
        border-radius: 999px;
        font-size: 11px !important;
        font-weight: 700 !important;
        line-height: 1 !important;
        color: #ffffff !important;
        -webkit-text-fill-color: #ffffff;
        box-sizing: border-box;
        flex-shrink: 0;
        align-self: center;
      }
      .nav-badge--urgent,
      :host ::ng-deep .nav-list .nav-badge--urgent {
        background: #dc2626 !important;
      }
      .nav-badge--warn,
      :host ::ng-deep .nav-list .nav-badge--warn {
        background: #d97706 !important;
      }
      .topbar {
        background: var(--gc-surface);
        border-bottom: 1px solid var(--gc-border);
        gap: 12px;
        position: sticky;
        top: 0;
        z-index: 10;
      }
      .toolbar-title {
        font-size: 16px;
        font-weight: 600;
      }
      .spacer {
        flex: 1;
      }
      .role-badge {
        background: var(--gc-primary-light);
        color: var(--gc-primary-dark);
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 12px;
        font-weight: 600;
        text-transform: uppercase;
      }
      .staff-email {
        font-size: 13px;
        color: var(--gc-text-secondary);
      }
      .main-body {
        padding: 20px 24px;
        width: 100%;
        max-width: none;
        margin: 0;
        box-sizing: border-box;
      }
      @media (max-width: 768px) {
        .staff-email {
          display: none;
        }
        .main-body {
          padding: 16px;
        }
      }
    `,
  ],
})
export class DashboardShellComponent implements OnInit, OnDestroy {
  private readonly fb = inject(FirebaseService);
  private readonly adminData = inject(AdminDataService);
  private readonly router = inject(Router);
  private readonly cdr = inject(ChangeDetectorRef);
  private navSub: Subscription | null = null;
  private lastBadgeRefreshAt = 0;

  staffEmail = '';
  staffRoleLabel = 'STAFF';
  urgentCounts = {
    moderationTotal: 0,
    contentReportsPending: 0,
    citizenReportsOpen: 0,
    verificationsTotal: 0,
    newsQueuePending: 0,
  };

  async ngOnInit(): Promise<void> {
    const user = this.fb.auth.currentUser;
    this.staffEmail = user?.email ?? user?.uid ?? '';
    const cmsRole = await this.fb.getCurrentCmsRole(false);
    this.staffRoleLabel = cmsRole ? CMS_ROLE_LABELS[cmsRole].toUpperCase() : 'STAFF';
    this.cdr.detectChanges();

    void this.refreshUrgentCounts(true);
    this.navSub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe(() => {
        void this.refreshUrgentCounts(false);
      });
  }

  ngOnDestroy(): void {
    this.navSub?.unsubscribe();
  }

  formatBadge(count: number): string {
    return count > 99 ? '99+' : String(count);
  }

  private async refreshUrgentCounts(force: boolean): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastBadgeRefreshAt < 30_000) return;
    this.lastBadgeRefreshAt = now;
    try {
      this.urgentCounts = await this.adminData.fetchUrgentAttentionCounts();
      this.cdr.detectChanges();
    } catch {
      // Non-fatal: keep previous badge counts.
    }
  }

  async logout(): Promise<void> {
    await signOut(this.fb.auth);
    await this.router.navigate(['/login']);
  }
}
