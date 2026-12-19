import { CommonModule } from '@angular/common';
import { Component, OnInit, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { WebAuthService } from '../services/web-auth.service';
import { WebDataService, type WebEventItem } from '../services/web-data.service';

@Component({
  selector: 'app-web-shell',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatIconModule,
  ],
  template: `
    <div class="web-app">
      <!-- Compact mobile / tablet top header -->
      <header class="mobile-header">
        <a routerLink="/" class="brand">
          <span class="brand-mark">GC</span>
          <span class="brand-name">Goa Connect</span>
        </a>
        <div class="mobile-header-actions">
          <select
            class="loc-pill-select"
            [ngModel]="data.activeLocalityId()"
            (ngModelChange)="data.setActiveLocality($event)"
            aria-label="Select locality"
          >
            <option value="loc_in_ga">All Goa</option>
            @for (loc of localityChoices; track loc.id) {
              <option [value]="loc.id">{{ loc.name }}</option>
            }
          </select>
          <a routerLink="/search" class="icon-btn" aria-label="Search">
            <mat-icon>search</mat-icon>
          </a>
        </div>
      </header>

      <div class="web-grid">
        <!-- Left Sidebar (Desktop) -->
        <aside class="left-rail">
          <div class="left-sticky">
            <a routerLink="/" class="brand brand-lg">
              <span class="brand-mark">GC</span>
              <div>
                <div class="brand-name">Goa Connect</div>
                <div class="brand-sub">Hyperlocal Goa</div>
              </div>
            </a>

            <nav class="nav-list" aria-label="Main navigation">
              <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" class="nav-item">
                <mat-icon>home</mat-icon>
                <span>Home Feed</span>
              </a>
              <a routerLink="/explore" routerLinkActive="active" class="nav-item">
                <mat-icon>explore</mat-icon>
                <span>Explore</span>
              </a>
              <a routerLink="/news" routerLinkActive="active" class="nav-item">
                <mat-icon>newspaper</mat-icon>
                <span>Local News</span>
              </a>
              <a routerLink="/events" routerLinkActive="active" class="nav-item">
                <mat-icon>event</mat-icon>
                <span>Events</span>
              </a>
              <a routerLink="/community" routerLinkActive="active" class="nav-item">
                <mat-icon>forum</mat-icon>
                <span>Community</span>
              </a>
              <a routerLink="/localities" routerLinkActive="active" class="nav-item">
                <mat-icon>location_on</mat-icon>
                <span>Localities</span>
              </a>
              <a routerLink="/search" routerLinkActive="active" class="nav-item">
                <mat-icon>search</mat-icon>
                <span>Search</span>
              </a>
              <a routerLink="/notifications" routerLinkActive="active" class="nav-item">
                <mat-icon>notifications</mat-icon>
                <span>Notifications</span>
              </a>
              <a routerLink="/settings" routerLinkActive="active" class="nav-item">
                <mat-icon>settings</mat-icon>
                <span>Settings</span>
              </a>
              <a routerLink="/about" routerLinkActive="active" class="nav-item">
                <mat-icon>info</mat-icon>
                <span>About</span>
              </a>

              @if (auth.isStaff()) {
                <a routerLink="/dashboard" class="nav-item admin-link">
                  <mat-icon>admin_panel_settings</mat-icon>
                  <span>Admin CMS</span>
                </a>
              }
            </nav>

            <div class="auth-box">
              @if (auth.isRegistered()) {
                <div class="user-row">
                  <div class="avatar">{{ auth.displayName().slice(0, 1).toUpperCase() }}</div>
                  <div class="user-meta">
                    <div class="user-name">{{ auth.displayName() }}</div>
                    <div class="user-sub">Member</div>
                  </div>
                </div>
                <button type="button" class="btn-outline full" (click)="logout()">Sign out</button>
              } @else if (auth.isGuest()) {
                <div class="user-sub">Browsing as Guest</div>
                <a routerLink="/register" class="btn-primary full">Create account</a>
              } @else {
                <a routerLink="/register" class="btn-primary full">Join Goa Connect</a>
                <a routerLink="/login" class="btn-outline full">Sign in</a>
              }
            </div>
          </div>
        </aside>

        <!-- Main Content -->
        <main class="main-col">
          <router-outlet />
        </main>

        <!-- Right Sidebar (Desktop) -->
        <aside class="right-rail">
          <div class="right-sticky">
            <div class="side-card">
              <div class="side-title">Your Locality</div>
              <select
                class="field-select"
                [ngModel]="data.activeLocalityId()"
                (ngModelChange)="data.setActiveLocality($event)"
              >
                <option value="loc_in_ga">All Goa</option>
                @for (loc of localityChoices; track loc.id) {
                  <option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</option>
                }
              </select>
              <a [routerLink]="['/locality', data.localitySlug(data.activeLocality().name)]" class="side-link">
                Open {{ data.activeLocality().name }} feed →
              </a>
            </div>

            <div class="side-card">
              <div class="side-title">Upcoming Events</div>
              @for (ev of upcomingEvents(); track ev.id) {
                <a routerLink="/events" class="event-mini">
                  <div class="event-mini-title">{{ ev.title }}</div>
                  <div class="event-mini-sub">{{ ev.venue || 'Goa' }}</div>
                </a>
              } @empty {
                <p class="side-muted">No upcoming events published yet.</p>
              }
              <a routerLink="/events" class="side-link">View all events →</a>
            </div>

            <div class="side-card">
              <div class="side-title">Explore Localities</div>
              <div class="chip-wrap">
                @for (loc of recommendedLocalities; track loc.id) {
                  <button
                    type="button"
                    class="loc-chip"
                    [class.active]="data.activeLocalityId() === loc.id"
                    (click)="data.setActiveLocality(loc.id)"
                  >
                    {{ loc.name }}
                  </button>
                }
              </div>
              <a routerLink="/localities" class="side-link">Browse 3 districts →</a>
            </div>

            <div class="side-card">
              <div class="side-title">Public Information</div>
              <p class="side-muted">
                Verified notices from Goa departments, municipal councils, panchayats, and local publishers.
              </p>
              <div class="side-links-col">
                <a routerLink="/news" [queryParams]="{ category: 'government' }" class="side-link">Government notices</a>
                <a routerLink="/news" [queryParams]="{ category: 'infrastructure' }" class="side-link">Roads &amp; utilities</a>
                <a routerLink="/about" class="side-link">About Goa Connect</a>
                <a routerLink="/dashboard" class="side-link">Editorial &amp; Admin CMS</a>
              </div>
            </div>
          </div>
        </aside>
      </div>

      <!-- Bottom Navigation (Mobile) -->
      <nav class="mobile-bottom-nav" aria-label="Mobile navigation">
        <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" class="mb-item">
          <mat-icon>home</mat-icon>
          <span>Home</span>
        </a>
        <a routerLink="/news" routerLinkActive="active" class="mb-item">
          <mat-icon>newspaper</mat-icon>
          <span>News</span>
        </a>
        <a routerLink="/explore" routerLinkActive="active" class="mb-item">
          <mat-icon>explore</mat-icon>
          <span>Explore</span>
        </a>
        <a routerLink="/events" routerLinkActive="active" class="mb-item">
          <mat-icon>event</mat-icon>
          <span>Events</span>
        </a>
        <a routerLink="/settings" routerLinkActive="active" class="mb-item">
          <mat-icon>person</mat-icon>
          <span>Account</span>
        </a>
      </nav>
    </div>
  `,
  styles: [
    `
      .web-app { min-height: 100vh; background: var(--gc-bg); color: var(--gc-text); }
      .brand { display: flex; align-items: center; gap: 10px; text-decoration: none; color: inherit; }
      .brand-lg { padding: 8px 10px 16px; }
      .brand-mark { width: 34px; height: 34px; border-radius: 10px; background: var(--gc-primary); color: #fff; font-weight: 800; font-size: 13px; display: inline-flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .brand-name { font-weight: 700; font-size: 16px; line-height: 1.1; }
      .brand-sub { font-size: 11px; color: var(--gc-text-secondary); }

      .mobile-header { display: none; position: sticky; top: 0; z-index: 30; background: #fff; border-bottom: 1px solid var(--gc-border); padding: 10px 14px; align-items: center; justify-content: space-between; gap: 10px; }
      .mobile-header-actions { display: flex; align-items: center; gap: 8px; }
      .loc-pill-select { border: 1px solid var(--gc-border); border-radius: 999px; padding: 6px 10px; font-size: 12px; background: #f8faf8; color: var(--gc-text); max-width: 150px; }
      .icon-btn { display: inline-flex; align-items: center; justify-content: center; width: 34px; height: 34px; border-radius: 999px; color: var(--gc-text); text-decoration: none; }

      .web-grid { max-width: 1340px; margin: 0 auto; display: grid; grid-template-columns: 240px minmax(0, 1fr) 300px; gap: 22px; padding: 16px 20px; }
      .left-sticky, .right-sticky { position: sticky; top: 16px; display: flex; flex-direction: column; gap: 12px; }

      .nav-list { display: flex; flex-direction: column; gap: 2px; }
      .nav-item { display: flex; align-items: center; gap: 12px; padding: 10px 12px; border-radius: 10px; text-decoration: none; color: #334137; font-size: 14px; font-weight: 500; transition: background 0.15s ease; }
      .nav-item mat-icon { font-size: 20px; width: 20px; height: 20px; color: #64746a; }
      .nav-item:hover { background: #edf3ee; }
      .nav-item.active { background: var(--gc-primary-light); color: var(--gc-primary-dark); font-weight: 600; }
      .nav-item.active mat-icon { color: var(--gc-primary); }
      .nav-item.admin-link { margin-top: 8px; border: 1px dashed var(--gc-primary); color: var(--gc-primary-dark); }

      .auth-box { margin-top: 8px; background: #fff; border: 1px solid var(--gc-border); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 8px; }
      .user-row { display: flex; align-items: center; gap: 10px; }
      .avatar { width: 34px; height: 34px; border-radius: 999px; background: var(--gc-primary-light); color: var(--gc-primary-dark); font-weight: 700; display: inline-flex; align-items: center; justify-content: center; }
      .user-name { font-size: 13px; font-weight: 600; }
      .user-sub { font-size: 12px; color: var(--gc-text-secondary); }

      .btn-primary, .btn-outline { display: inline-flex; align-items: center; justify-content: center; border-radius: 999px; padding: 8px 14px; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; box-sizing: border-box; }
      .btn-primary { background: var(--gc-primary); color: #fff; border: none; }
      .btn-primary:hover { background: var(--gc-primary-dark); }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
      .full { width: 100%; }

      .main-col { min-width: 0; }

      .side-card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 14px; display: flex; flex-direction: column; gap: 8px; }
      .side-title { font-size: 14px; font-weight: 700; color: var(--gc-text); }
      .side-muted { margin: 0; font-size: 12px; color: var(--gc-text-secondary); line-height: 1.45; }
      .side-link { font-size: 12px; font-weight: 600; color: var(--gc-primary); text-decoration: none; }
      .side-link:hover { text-decoration: underline; }
      .side-links-col { display: flex; flex-direction: column; gap: 5px; }
      .field-select { width: 100%; border: 1px solid var(--gc-border); border-radius: 10px; padding: 8px 10px; font-size: 13px; background: #fff; }
      .event-mini { text-decoration: none; color: inherit; padding: 6px 0; border-bottom: 1px solid #f1f4f1; }
      .event-mini-title { font-size: 13px; font-weight: 600; }
      .event-mini-sub { font-size: 11px; color: var(--gc-text-secondary); }
      .chip-wrap { display: flex; flex-wrap: wrap; gap: 6px; }
      .loc-chip { border: 1px solid var(--gc-border); background: #f8faf8; color: var(--gc-text); border-radius: 999px; padding: 4px 10px; font-size: 12px; cursor: pointer; }
      .loc-chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }

      .mobile-bottom-nav { display: none; position: fixed; left: 0; right: 0; bottom: 0; z-index: 30; background: #fff; border-top: 1px solid var(--gc-border); padding: 6px 4px calc(10px + env(safe-area-inset-bottom, 0px)); justify-content: space-around; }
      .mb-item { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 11px; text-decoration: none; color: var(--gc-text-secondary); padding: 4px 0; }
      .mb-item mat-icon { font-size: 20px; width: 20px; height: 20px; }
      .mb-item.active { color: var(--gc-primary); font-weight: 600; }

      @media (max-width: 1100px) {
        .web-grid { grid-template-columns: 210px minmax(0, 1fr); }
        .right-rail { display: none; }
      }
      @media (max-width: 780px) {
        .mobile-header { display: flex; }
        .left-rail, .right-rail { display: none; }
        .web-grid { grid-template-columns: minmax(0, 1fr); padding: 12px 12px 84px; gap: 12px; }
        .mobile-bottom-nav { display: flex; }
      }
    `,
  ],
})
export class WebShellComponent implements OnInit {
  readonly auth = inject(WebAuthService);
  readonly data = inject(WebDataService);
  private readonly router = inject(Router);

  readonly localityChoices = this.data.allLocalities.filter(
    (l) => l.level === 'taluka' || l.level === 'city_village'
  );
  readonly recommendedLocalities = this.data.allLocalities
    .filter((l) => l.level === 'taluka')
    .slice(0, 8);
  readonly upcomingEvents = signal<WebEventItem[]>([]);

  async ngOnInit(): Promise<void> {
    const events = await this.data.fetchUpcomingEvents(4);
    this.upcomingEvents.set(events);
  }

  async logout(): Promise<void> {
    await this.auth.logout();
    void this.router.navigateByUrl('/');
  }
}
