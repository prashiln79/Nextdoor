import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';
import { Subscription, filter } from 'rxjs';
import { MatDialog, MatDialogModule } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { MatMenuModule } from '@angular/material/menu';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { Store } from '@ngrx/store';
import { GlobalComposerDialogComponent } from '../components/global-composer-dialog.component';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import { WebAuthService } from '../services/web-auth.service';
import { WebBadgesService } from '../services/web-badges.service';
import { WebCommunityService } from '../services/web-community.service';
import { WebDataService } from '../services/web-data.service';
import { formatRelativeTime, type MarketplaceInquiry } from '../../shared';
import { WebCacheActions } from '../store/web-cache.actions';
import { selectMessagesWidgetOpen } from '../store/web-cache.selectors';

@Component({
  selector: 'app-web-shell',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    RouterOutlet,
    RouterLink,
    RouterLinkActive,
    MatIconModule,
    MatMenuModule,
    MatDialogModule,
    MatSnackBarModule,
  ],
  template: `
    <div class="nd-shell">
      <!-- Sticky Top Header -->
      <header class="nd-header">
        <div class="header-left">
          <button
            type="button"
            class="tablet-menu-btn"
            (click)="drawerOpen.set(!drawerOpen())"
            aria-label="Toggle navigation"
          >
            <mat-icon>menu</mat-icon>
          </button>
          <a routerLink="/" class="nd-brand">
            <mat-icon class="house-icon">home</mat-icon>
            <span class="brand-wordmark">{{ appSettings.appDisplayName() }}</span>
          </a>
          <select
            class="loc-chip-select"
            [disabled]="!appSettings.checkPermission('select_locality').allowed"
            [ngModel]="data.activeLocalityId()"
            (ngModelChange)="data.setActiveLocality($event)"
            aria-label="Active Goa locality"
          >
            <option value="loc_in_ga">All Goa</option>
            @for (loc of localityChoices; track loc.id) {
              <option [value]="loc.id">{{ loc.name }}</option>
            }
          </select>
        </div>

        <form class="header-search" (ngSubmit)="submitGlobalSearch()">
          <mat-icon class="search-icon">search</mat-icon>
          <input
            class="search-field"
            type="search"
            [(ngModel)]="globalQuery"
            name="globalQuery"
            placeholder="Search Goa Connect — listings, news, agencies..."
            aria-label="Global search"
          />
        </form>

        <div class="header-right">
          <a routerLink="/notifications" class="hdr-icon-btn" aria-label="Notifications">
            <mat-icon>notifications_none</mat-icon>
            @if (unreadCount() > 0) {
              <span class="unread-dot">{{ unreadCount() }}</span>
            }
          </a>

          <a
            routerLink="/messages"
            class="hdr-icon-btn"
            aria-label="Messages Center"
            title="Messages Center"
          >
            <mat-icon>chat_bubble_outline</mat-icon>
            @if (unreadMessagesCount() > 0) {
              <span class="unread-dot">{{ unreadMessagesCount() > 9 ? '9+' : unreadMessagesCount() }}</span>
            }
          </a>

          <button
            type="button"
            class="avatar-menu-btn"
            [matMenuTriggerFor]="accountMenu"
            aria-label="Account menu"
          >
            <span class="hdr-avatar">{{ auth.displayName().slice(0, 1).toUpperCase() }}</span>
            <mat-icon class="chev-icon">expand_more</mat-icon>
          </button>

          <mat-menu #accountMenu="matMenu">
            @if (auth.isRegistered()) {
              <a mat-menu-item [routerLink]="['/profile', auth.user()?.uid]">
                <mat-icon>person</mat-icon>
                <span>View Profile</span>
              </a>
              <a mat-menu-item routerLink="/settings">
                <mat-icon>settings</mat-icon>
                <span>Settings &amp; Privacy</span>
              </a>
            } @else {
              <a mat-menu-item routerLink="/login">
                <mat-icon>login</mat-icon>
                <span>Log in</span>
              </a>
              <a mat-menu-item routerLink="/register">
                <mat-icon>person_add</mat-icon>
                <span>Sign up</span>
              </a>
            }
            <a mat-menu-item routerLink="/localities">
              <mat-icon>location_on</mat-icon>
              <span>Browse Localities</span>
            </a>
            <a mat-menu-item routerLink="/help">
              <mat-icon>help_outline</mat-icon>
              <span>Help Center</span>
            </a>
            @if (auth.isStaff()) {
              <a mat-menu-item routerLink="/dashboard">
                <mat-icon>admin_panel_settings</mat-icon>
                <span>Admin CMS</span>
              </a>
            }
            @if (auth.isRegistered()) {
              <button mat-menu-item type="button" (click)="logout()">
                <mat-icon>logout</mat-icon>
                <span>Sign out</span>
              </button>
            }
          </mat-menu>
        </div>
      </header>

      <!-- Body Layout: Persistent Left Sidebar + Fluid Main Area -->
      <div class="nd-body">
        @if (drawerOpen()) {
          <div class="drawer-backdrop" (click)="drawerOpen.set(false)"></div>
        }

        <aside class="nd-sidebar" [class.open]="drawerOpen()">
          <nav class="side-nav" aria-label="Main sections">
            <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" class="side-item" (click)="drawerOpen.set(false)">
              <mat-icon>home</mat-icon>
              <span>Home</span>
            </a>
            @if (appSettings.featureFlags().marketplaceEnabled) {
              <a routerLink="/marketplace" routerLinkActive="active" class="side-item" (click)="drawerOpen.set(false)">
                <mat-icon>shopping_bag</mat-icon>
                <span>For Sale &amp; Free</span>
              </a>
            }
            @if (appSettings.featureFlags().businessesEnabled) {
              <a routerLink="/local-faves" routerLinkActive="active" class="side-item" (click)="drawerOpen.set(false)">
                <mat-icon>favorite_border</mat-icon>
                <span>Local Faves</span>
              </a>
            }
            <a routerLink="/news" routerLinkActive="active" class="side-item" (click)="drawerOpen.set(false)">
              <mat-icon>newspaper</mat-icon>
              <span>Local News</span>
            </a>
            <a routerLink="/public-agencies" routerLinkActive="active" class="side-item" (click)="drawerOpen.set(false)">
              <mat-icon>account_balance</mat-icon>
              <span>Public Agencies</span>
            </a>
            <a routerLink="/ask" routerLinkActive="active" class="side-item" (click)="drawerOpen.set(false)">
              <mat-icon>auto_awesome</mat-icon>
              <span>Ask</span>
            </a>
            <a routerLink="/alerts" routerLinkActive="active" class="side-item" (click)="drawerOpen.set(false)">
              <mat-icon>warning_amber</mat-icon>
              <span>Alerts</span>
            </a>
            @if (appSettings.featureFlags().groupsEnabled) {
              <a routerLink="/groups" routerLinkActive="active" class="side-item" (click)="drawerOpen.set(false)">
                <mat-icon>groups</mat-icon>
                <span>Groups</span>
              </a>
            }
            @if (appSettings.featureFlags().eventsEnabled) {
              <a routerLink="/events" routerLinkActive="active" class="side-item" (click)="drawerOpen.set(false)">
                <mat-icon>event</mat-icon>
                <span>Events</span>
              </a>
            }
          </nav>

          <button type="button" class="post-fab-pill" (click)="openGlobalComposer()">
            Post
          </button>

          <div class="side-footer">
            <a routerLink="/settings" routerLinkActive="active" class="footer-link" (click)="drawerOpen.set(false)">Settings</a>
            <a routerLink="/help" routerLinkActive="active" class="footer-link" (click)="drawerOpen.set(false)">Help Center</a>
            <button type="button" class="footer-link" (click)="inviteNeighbors()">Invite neighbors</button>
            @if (auth.isStaff()) {
              <a routerLink="/dashboard" class="footer-link staff-link">Open Admin CMS ↗</a>
            }
          </div>
        </aside>

        <main class="nd-main">
          <router-outlet />
        </main>
      </div>

      <!-- Desktop Bottom-Right Floating Messages Bar -->
      @if (appSettings.featureFlags().marketplaceEnabled && !isOnMessagesPage()) {
        <div class="chat-dock" [class.chat-dock--open]="messagesOpen()">
          <div class="chat-bar" (click)="toggleMessagesWidget()" role="button" tabindex="0">
            <div class="chat-bar-left">
              <span class="chat-bar-icon">
                <mat-icon>chat_bubble</mat-icon>
              </span>
              <span class="chat-bar-title">Messages</span>
              @if (unreadMessagesCount() > 0) {
                <span class="chat-badge">{{ unreadMessagesCount() > 9 ? '9+' : unreadMessagesCount() }}</span>
              }
            </div>
            <div class="chat-bar-right">
              <a
                routerLink="/messages"
                (click)="$event.stopPropagation()"
                class="chat-icon-link"
                aria-label="Open full Messages Center"
                title="Open full Messages Center"
              >
                <mat-icon>open_in_new</mat-icon>
              </a>
              <mat-icon class="chat-chev">{{ messagesOpen() ? 'keyboard_arrow_down' : 'keyboard_arrow_up' }}</mat-icon>
            </div>
          </div>
          @if (messagesOpen()) {
            <div class="chat-drawer">
              <div class="chat-thread-list">
                @for (inq of chatInquiries().slice(0, 6); track inq.id) {
                  <a
                    routerLink="/messages"
                    [queryParams]="{ inquiryId: inq.id }"
                    (click)="toggleMessagesWidget()"
                    class="chat-thread-row"
                  >
                    <span class="chat-avatar">{{ chatPeerInitial(inq) }}</span>
                    <div class="chat-thread-body">
                      <div class="chat-thread-top">
                        <strong class="chat-thread-title">{{ inq.listingTitle }}</strong>
                        <span class="chat-thread-time">{{ formatChatTime(inq.lastMessageAt) }}</span>
                      </div>
                      <div class="chat-thread-sub">
                        <span class="chat-role-pill" [class.selling]="isChatSeller(inq)">
                          {{ isChatSeller(inq) ? 'Selling' : 'Buying' }}
                        </span>
                        <span class="chat-thread-msg">{{ inq.lastMessage || 'No messages yet' }}</span>
                      </div>
                    </div>
                  </a>
                } @empty {
                  <div class="chat-empty">
                    <mat-icon>forum</mat-icon>
                    <span>No conversations yet</span>
                    <span class="chat-empty-sub">Message a seller from any Marketplace listing.</span>
                  </div>
                }
              </div>
              <a routerLink="/messages" (click)="toggleMessagesWidget()" class="chat-footer-cta">
                <span>Open Messages Center</span>
                <mat-icon>arrow_forward</mat-icon>
              </a>
            </div>
          }
        </div>
      }

      <!-- Mobile Bottom Bar -->
      <nav class="nd-mobile-nav" aria-label="Mobile navigation">
        <a routerLink="/" routerLinkActive="active" [routerLinkActiveOptions]="{ exact: true }" class="mb-tab">
          <mat-icon>home</mat-icon>
          <span>Home</span>
        </a>
        @if (appSettings.featureFlags().marketplaceEnabled) {
          <a routerLink="/marketplace" routerLinkActive="active" class="mb-tab">
            <mat-icon>shopping_bag</mat-icon>
            <span>For Sale</span>
          </a>
        }
        <button type="button" class="mb-tab mb-post" (click)="openGlobalComposer()">
          <mat-icon>add_circle</mat-icon>
          <span>Post</span>
        </button>
        <a routerLink="/news" routerLinkActive="active" class="mb-tab">
          <mat-icon>newspaper</mat-icon>
          <span>News</span>
        </a>
        <a routerLink="/ask" routerLinkActive="active" class="mb-tab">
          <mat-icon>auto_awesome</mat-icon>
          <span>Ask</span>
        </a>
      </nav>
    </div>
  `,
  styles: [
    `
      .nd-shell { min-height: 100vh; background: #ffffff; color: var(--gc-text); display: flex; flex-direction: column; }
      .nd-header { position: sticky; top: 0; z-index: 40; height: 64px; background: #ffffff; border-bottom: 1px solid var(--gc-border); padding: 0 20px; display: flex; align-items: center; justify-content: space-between; gap: 16px; }
      .header-left { display: flex; align-items: center; gap: 12px; flex-shrink: 0; }
      .tablet-menu-btn { display: none; background: transparent; border: none; padding: 6px; cursor: pointer; border-radius: 8px; }
      .nd-brand { display: inline-flex; align-items: center; gap: 6px; text-decoration: none; color: #16834a; font-weight: 800; font-size: 20px; letter-spacing: -0.02em; }
      .house-icon { color: #16834a; font-size: 24px; width: 24px; height: 24px; }
      .loc-chip-select { border: 1px solid var(--gc-border); border-radius: 999px; padding: 5px 10px; font-size: 12px; background: #f6f8f6; color: var(--gc-text); max-width: 150px; }

      .header-search { flex: 1; max-width: 520px; position: relative; display: flex; align-items: center; }
      .search-icon { position: absolute; left: 14px; font-size: 19px; width: 19px; height: 19px; color: #4b5563; pointer-events: none; }
      .search-field { width: 100%; height: 40px; border-radius: 999px; border: 1px solid var(--gc-border); background: #f6f7f8; padding: 0 16px 0 40px; font-size: 14px; outline: none; }
      .search-field:focus { background: #ffffff; border-color: #16834a; }

      .header-right { display: flex; align-items: center; gap: 10px; flex-shrink: 0; }
      .hdr-icon-btn { position: relative; width: 38px; height: 38px; border-radius: 999px; background: #f6f7f8; border: none; display: inline-flex; align-items: center; justify-content: center; color: #1f2937; text-decoration: none; cursor: pointer; }
      .hdr-icon-btn:hover { background: #ebeeef; }
      .unread-dot { position: absolute; top: 2px; right: 2px; min-width: 16px; height: 16px; border-radius: 999px; background: #e11d48; color: #fff; font-size: 10px; font-weight: 700; display: inline-flex; align-items: center; justify-content: center; padding: 0 4px; }
      .avatar-menu-btn { display: inline-flex; align-items: center; gap: 2px; border: none; background: transparent; cursor: pointer; padding: 2px; }
      .hdr-avatar { width: 36px; height: 36px; border-radius: 999px; background: #334155; color: #fff; font-weight: 700; font-size: 14px; display: inline-flex; align-items: center; justify-content: center; }
      .chev-icon { font-size: 18px; width: 18px; height: 18px; color: #4b5563; }

      .nd-body { flex: 1; display: grid; grid-template-columns: 230px minmax(0, 1fr); max-width: 1440px; width: 100%; margin: 0 auto; }
      .nd-sidebar { position: sticky; top: 64px; height: calc(100vh - 64px); padding: 14px 16px; display: flex; flex-direction: column; overflow-y: auto; border-right: 1px solid #f1f3f1; background: #ffffff; box-sizing: border-box; }
      .side-nav { display: flex; flex-direction: column; gap: 2px; }
      .side-item { display: flex; align-items: center; gap: 14px; padding: 10px 12px; border-radius: 10px; text-decoration: none; color: #262f28; font-size: 15px; font-weight: 500; }
      .side-item mat-icon { font-size: 21px; width: 21px; height: 21px; color: #374151; }
      .side-item:hover { background: #f3f5f3; }
      .side-item.active { font-weight: 700; color: #111827; background: #f1f6f2; }
      .side-item.active mat-icon { color: #111827; }

      .post-fab-pill { margin: 16px 0 18px; width: 100%; height: 42px; border-radius: 999px; background: #16834a; color: #ffffff; border: none; font-size: 15px; font-weight: 700; cursor: pointer; }
      .post-fab-pill:hover { background: #0d6538; }

      .side-footer { display: flex; flex-direction: column; gap: 8px; padding: 6px 12px; margin-top: auto; }
      .footer-link { background: transparent; border: none; padding: 0; text-align: left; font-size: 14px; color: #374151; text-decoration: none; cursor: pointer; font-family: inherit; }
      .footer-link:hover { color: #111827; text-decoration: underline; }
      .staff-link { color: #16834a; font-weight: 600; margin-top: 6px; }

      .nd-main { min-width: 0; padding: 18px 24px 64px; background: #ffffff; }

      .chat-dock {
        position: fixed;
        right: 24px;
        bottom: 0;
        width: 340px;
        z-index: 35;
        background: #ffffff;
        border: 1px solid #d7e2da;
        border-bottom: none;
        border-radius: 14px 14px 0 0;
        box-shadow: 0 -4px 24px rgba(15, 23, 42, 0.12);
        overflow: hidden;
        transition: box-shadow 0.2s ease;
      }
      .chat-bar {
        padding: 10px 14px;
        display: flex;
        align-items: center;
        justify-content: space-between;
        cursor: pointer;
        background: #ffffff;
        user-select: none;
        transition: background 0.15s ease;
      }
      .chat-bar:hover {
        background: #f4f8f5;
      }
      .chat-bar-left, .chat-bar-right {
        display: flex;
        align-items: center;
        gap: 8px;
      }
      .chat-bar-icon {
        width: 28px;
        height: 28px;
        border-radius: 999px;
        background: #e6f4ec;
        color: #16834a;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .chat-bar-icon mat-icon {
        font-size: 15px;
        width: 15px;
        height: 15px;
      }
      .chat-bar-title {
        font-size: 14px;
        font-weight: 700;
        color: #0f172a;
      }
      .chat-icon-link {
        width: 28px;
        height: 28px;
        border-radius: 999px;
        color: #475569;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      .chat-icon-link:hover {
        background: #e2e8f0;
        color: #0f172a;
      }
      .chat-icon-link mat-icon,
      .chat-chev {
        font-size: 18px;
        width: 18px;
        height: 18px;
        color: #475569;
      }
      .chat-badge {
        background: #dc2626;
        color: #ffffff;
        font-size: 11px;
        font-weight: 700;
        border-radius: 999px;
        min-width: 18px;
        height: 18px;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 0 5px;
        line-height: 1;
      }
      .chat-drawer {
        border-top: 1px solid #e2ece6;
        background: #ffffff;
        display: flex;
        flex-direction: column;
      }
      .chat-thread-list {
        max-height: 310px;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
      }
      .chat-thread-row {
        display: flex;
        align-items: center;
        gap: 10px;
        padding: 10px 14px;
        text-decoration: none;
        border-bottom: 1px solid #eef2f0;
        transition: background 0.12s ease;
      }
      .chat-thread-row:hover {
        background: #f3f9f5;
      }
      .chat-avatar {
        width: 34px;
        height: 34px;
        border-radius: 999px;
        background: #dcfce7;
        color: #14532d;
        font-size: 13px;
        font-weight: 700;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .chat-thread-body {
        flex: 1;
        min-width: 0;
        display: flex;
        flex-direction: column;
        gap: 3px;
      }
      .chat-thread-top {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
      }
      .chat-thread-title {
        font-size: 13px;
        font-weight: 700;
        color: #0f172a;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .chat-thread-time {
        font-size: 10.5px;
        color: #64748b;
        white-space: nowrap;
        flex-shrink: 0;
      }
      .chat-thread-sub {
        display: flex;
        align-items: center;
        gap: 6px;
        min-width: 0;
      }
      .chat-role-pill {
        padding: 1px 6px;
        border-radius: 999px;
        font-size: 10px;
        font-weight: 700;
        background: #dbeafe;
        color: #1e40af;
        flex-shrink: 0;
      }
      .chat-role-pill.selling {
        background: #fef3c7;
        color: #92400e;
      }
      .chat-thread-msg {
        font-size: 12px;
        color: #64748b;
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
      }
      .chat-empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        padding: 26px 16px;
        color: #475569;
        font-size: 13px;
        font-weight: 600;
        text-align: center;
      }
      .chat-empty mat-icon {
        color: #94a3b8;
        font-size: 28px;
        width: 28px;
        height: 28px;
      }
      .chat-empty-sub {
        font-size: 11.5px;
        font-weight: 400;
        color: #64748b;
      }
      .chat-footer-cta {
        display: flex;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 10px 14px;
        background: #f8faf9;
        border-top: 1px solid #e2ece6;
        font-size: 12.5px;
        font-weight: 700;
        color: #16834a;
        text-decoration: none;
      }
      .chat-footer-cta:hover {
        background: #ecf7f0;
      }
      .chat-footer-cta mat-icon {
        font-size: 16px;
        width: 16px;
        height: 16px;
      }

      .nd-mobile-nav { display: none; position: fixed; left: 0; right: 0; bottom: 0; z-index: 40; background: #ffffff; border-top: 1px solid var(--gc-border); padding: 6px 4px calc(10px + env(safe-area-inset-bottom, 0px)); justify-content: space-around; }
      .mb-tab { flex: 1; display: flex; flex-direction: column; align-items: center; gap: 2px; font-size: 11px; color: #4b5563; text-decoration: none; background: transparent; border: none; padding: 3px 0; }
      .mb-tab.active { color: #16834a; font-weight: 600; }
      .mb-post { color: #16834a; font-weight: 600; }
      .drawer-backdrop { position: fixed; inset: 0; background: rgba(0,0,0,0.35); z-index: 45; }

      @media (max-width: 1024px) {
        .tablet-menu-btn { display: inline-flex; }
        .nd-body { grid-template-columns: minmax(0, 1fr); }
        .nd-sidebar { position: fixed; left: 0; top: 0; height: 100vh; width: 250px; z-index: 50; transform: translateX(-100%); transition: transform 0.2s ease; }
        .nd-sidebar.open { transform: translateX(0); }
        .chat-dock { display: none; }
      }
      @media (max-width: 720px) {
        .nd-header { padding: 0 12px; gap: 8px; }
        .brand-wordmark { display: none; }
        .nd-main { padding: 14px 12px 84px; }
        .nd-mobile-nav { display: flex; }
      }
    `,
  ],
})
export class WebShellComponent implements OnInit, OnDestroy {
  readonly auth = inject(WebAuthService);
  readonly appSettings = inject(WebAppSettingsService);
  readonly data = inject(WebDataService);
  private readonly badges = inject(WebBadgesService);
  private readonly community = inject(WebCommunityService);
  private readonly store = inject(Store);
  private readonly dialog = inject(MatDialog);
  private readonly snack = inject(MatSnackBar);
  private readonly router = inject(Router);

  readonly localityChoices = this.data.allLocalities
    .filter((l) => l.level === 'taluka' || l.level === 'city_village')
    .sort((a, b) => a.name.localeCompare(b.name));
  readonly drawerOpen = signal(false);
  readonly unreadCount = this.badges.unreadNotifications;
  readonly unreadMessagesCount = this.badges.unreadMessages;
  readonly chatInquiries = signal<MarketplaceInquiry[]>([]);
  readonly messagesOpen = this.store.selectSignal(selectMessagesWidgetOpen);
  private loadedShellUid: string | null = null;
  private lastCountsRefreshAt = 0;
  private navSub: Subscription | null = null;
  globalQuery = '';

  constructor() {
    effect(() => {
      const uid = this.auth.user()?.uid;
      const guest = this.auth.isGuest();
      if (uid && !guest && this.loadedShellUid !== uid) {
        this.loadedShellUid = uid;
        void this.loadHeaderCounts(uid, true);
      }
    });
  }

  async ngOnInit(): Promise<void> {
    this.appSettings.startSync();
    this.navSub = this.router.events
      .pipe(filter((e): e is NavigationEnd => e instanceof NavigationEnd))
      .subscribe((e) => {
        const uid = this.auth.user()?.uid;
        if (!uid || this.auth.isGuest()) return;
        const force =
          e.urlAfterRedirects.startsWith('/notifications') ||
          e.urlAfterRedirects.startsWith('/messages');
        void this.loadHeaderCounts(uid, force);
      });
  }

  ngOnDestroy(): void {
    this.navSub?.unsubscribe();
  }

  private async loadHeaderCounts(uid: string, force = false): Promise<void> {
    const now = Date.now();
    if (!force && now - this.lastCountsRefreshAt < 25_000) return;
    this.lastCountsRefreshAt = now;
    const [notifs, inquiries] = await Promise.all([
      this.data.fetchNotifications(uid).catch(() => []),
      this.community.fetchMarketplaceInquiriesForUser().catch(() => []),
    ]);
    const notifSeenAt = this.badges.getNotifSeenAt(uid);
    const unreadNotifs = notifs.filter((n) => {
      if (n['readAt'] || n['read'] === true || n['isRead'] === true) return false;
      const raw = n['createdAt'];
      const ts =
        typeof raw === 'number'
          ? raw
          : raw && typeof raw === 'object' && 'toMillis' in raw && typeof (raw as { toMillis: () => number }).toMillis === 'function'
            ? (raw as { toMillis: () => number }).toMillis()
            : 0;
      return ts > notifSeenAt;
    }).length;
    this.badges.unreadNotifications.set(unreadNotifs);
    this.chatInquiries.set(inquiries);
    this.badges.unreadMessages.set(this.badges.countUnreadInquiries(uid, inquiries));
  }

  submitGlobalSearch(): void {
    const q = this.globalQuery.trim();
    void this.router.navigate(['/search'], { queryParams: q ? { q } : undefined });
  }

  openGlobalComposer(): void {
    this.drawerOpen.set(false);
    this.dialog.open(GlobalComposerDialogComponent, {
      width: '94vw',
      maxWidth: '580px',
    });
  }

  toggleMessagesWidget(): void {
    const nextOpen = !this.messagesOpen();
    this.store.dispatch(WebCacheActions.setMessagesWidgetOpen({ open: nextOpen }));
    if (nextOpen) {
      const uid = this.auth.user()?.uid;
      if (uid && !this.auth.isGuest()) {
        void this.loadHeaderCounts(uid, true);
      }
    }
  }

  isOnMessagesPage(): boolean {
    return this.router.url.startsWith('/messages');
  }

  isChatSeller(inq: MarketplaceInquiry): boolean {
    return inq.sellerId === this.auth.user()?.uid;
  }

  chatPeerInitial(inq: MarketplaceInquiry): string {
    const name = this.isChatSeller(inq)
      ? inq.buyerSnapshot.displayName
      : inq.sellerSnapshot.displayName;
    return (name || inq.listingTitle || 'N').trim().slice(0, 1).toUpperCase();
  }

  formatChatTime(ts: number): string {
    return ts ? formatRelativeTime(ts) : '';
  }

  inviteNeighbors(): void {
    const url = `${window.location.origin}${window.location.pathname}`;
    if (navigator.share) {
      void navigator.share({
        title: 'Join me on Goa Connect',
        text: `Discover local news, recommendations, and updates for ${this.data.activeLocality().name} on Goa Connect.`,
        url,
      });
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(url);
      this.snack.open('Invite link copied to clipboard!', 'OK', { duration: 3000 });
    }
  }

  async logout(): Promise<void> {
    await this.auth.logout();
    void this.router.navigateByUrl('/');
  }
}
