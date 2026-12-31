import { CommonModule } from '@angular/common';
import { Component, OnInit, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { formatIndianDateTime } from '../../shared';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import { WebAuthService } from '../services/web-auth.service';
import { WebBadgesService } from '../services/web-badges.service';
import { WebDataService, type WebNewsItem } from '../services/web-data.service';

@Component({
  selector: 'app-web-notifications',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="stack">
      <div class="card"><h1 class="title">Notifications</h1></div>
      @if (!auth.isRegistered()) {
        <div class="card">
          <p class="muted">Sign in to view comments, replies, likes, and locality alerts.</p>
          <a routerLink="/login" class="btn-primary">Sign in</a>
        </div>
      } @else {
        @for (n of items(); track n['id']) {
          <div class="card">
            <div class="notif-head">
              <strong>{{ n['title'] || 'Notification' }}</strong>
              @if (formatNotifTime(n['createdAt']); as dt) {
                <span class="notif-time">{{ dt }}</span>
              }
            </div>
            <p class="muted">{{ n['body'] || '' }}</p>
          </div>
        } @empty {
          <div class="card"><p class="muted">No notifications yet.</p></div>
        }
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .title { margin: 0; font-size: 22px; }
      .notif-head { display: flex; align-items: baseline; justify-content: space-between; gap: 12px; flex-wrap: wrap; }
      .notif-time { font-size: 12px; color: var(--gc-text-secondary); white-space: nowrap; }
      .muted { margin: 4px 0 8px; font-size: 13px; color: var(--gc-text-secondary); }
      .btn-primary { display: inline-flex; background: var(--gc-primary); color: #fff; border-radius: 999px; padding: 8px 16px; text-decoration: none; font-size: 13px; font-weight: 600; }
    `,
  ],
})
export class WebNotificationsComponent implements OnInit {
  readonly auth = inject(WebAuthService);
  private readonly data = inject(WebDataService);
  private readonly badges = inject(WebBadgesService);
  readonly items = signal<Record<string, unknown>[]>([]);
  private loadedUid: string | null = null;

  constructor() {
    effect(() => {
      const uid = this.auth.user()?.uid;
      if (uid && !this.auth.isGuest() && this.loadedUid !== uid) {
        this.loadedUid = uid;
        void this.load(uid);
      }
    });
  }

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta('Notifications', 'Your Goa Connect activity and locality alerts.');
    const uid = this.auth.user()?.uid;
    if (uid && !this.auth.isGuest() && this.loadedUid !== uid) {
      this.loadedUid = uid;
      await this.load(uid);
    }
  }

  private async load(uid: string): Promise<void> {
    const list = await this.data.fetchNotifications(uid);
    this.items.set(list);
    this.badges.markNotificationsSeen(uid, Date.now());
  }

  formatNotifTime(value: unknown): string {
    if (typeof value === 'number' && value > 0) {
      return formatIndianDateTime(value);
    }
    if (
      value &&
      typeof value === 'object' &&
      'toMillis' in value &&
      typeof (value as { toMillis: () => number }).toMillis === 'function'
    ) {
      return formatIndianDateTime((value as { toMillis: () => number }).toMillis());
    }
    return '';
  }
}

@Component({
  selector: 'app-web-profile',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="stack">
      <a routerLink="/" class="link">← Back to Feed</a>
      <div class="card">
        @if (loading()) {
          <p class="muted">Loading profile...</p>
        } @else if (!profile()) {
          <h2>Profile not found</h2>
          <p class="muted">This profile may no longer be available.</p>
        } @else {
          <div class="pub-head">
            @if (profile()!['logoUrl']) {
              <img [src]="$any(profile()!['logoUrl'])" [alt]="profile()!['displayName']" class="logo-img" />
            } @else {
              <div class="logo-fallback">{{ (profile()!['displayName'] + '').slice(0, 2).toUpperCase() || 'GC' }}</div>
            }
            <div>
              <div class="name-row">
                <h1 class="title">{{ profile()!['displayName'] || 'Neighbour' }}</h1>
                @if (profile()!['isPublisherProfile']) {
                  <span class="badge">{{ profile()!['isVerified'] ? 'Verified Publisher' : 'News & Feeds' }}</span>
                }
              </div>
              <p class="muted">{{ profile()!['bio'] || 'Goa Connect community member.' }}</p>
              @if (profile()!['websiteUrl']) {
                <p class="muted" style="margin-top: 6px;">
                  <a [href]="$any(profile()!['websiteUrl'])" target="_blank" rel="noopener noreferrer" class="link">
                    {{ profile()!['websiteUrl'] }} ↗
                  </a>
                </p>
              }
            </div>
          </div>
        }
      </div>

      @if (recentNews().length > 0) {
        <div class="card stack">
          <div class="row-between">
            <h2 class="sub">Recent Updates ({{ recentNews().length }})</h2>
            <a routerLink="/news" class="link">Browse all Local News →</a>
          </div>
          @for (item of recentNews(); track item.id) {
            <a [routerLink]="['/news', item.id]" class="news-item-link">
              <strong>{{ item.headline }}</strong>
              <span class="muted">
                {{ item.localitySnapshot?.name || 'Goa' }} · {{ data.formatRelativeTime(item.sourcePublishedAt) }}
              </span>
            </a>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 18px; }
      .pub-head { display: flex; gap: 14px; align-items: flex-start; }
      .logo-img { width: 52px; height: 52px; border-radius: 12px; object-fit: cover; border: 1px solid var(--gc-border); flex-shrink: 0; }
      .logo-fallback { width: 52px; height: 52px; border-radius: 12px; background: var(--gc-primary-light); color: var(--gc-primary-dark); font-weight: 700; display: grid; place-items: center; flex-shrink: 0; }
      .name-row { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; }
      .title { margin: 0; font-size: 22px; }
      .sub { margin: 0; font-size: 16px; }
      .badge { background: var(--gc-primary-light); color: var(--gc-primary-dark); border-radius: 999px; padding: 2px 10px; font-size: 11px; font-weight: 600; }
      .muted { margin: 6px 0 0; font-size: 13px; color: var(--gc-text-secondary); }
      .row-between { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
      .link { color: var(--gc-primary); font-weight: 600; font-size: 13px; text-decoration: none; }
      .news-item-link { display: flex; flex-direction: column; gap: 2px; padding: 10px 0; border-top: 1px solid #f1f4f1; color: inherit; text-decoration: none; font-size: 14px; }
      .news-item-link:hover strong { color: var(--gc-primary-dark); }
    `,
  ],
})
export class WebProfileComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  readonly data = inject(WebDataService);
  readonly profile = signal<Record<string, unknown> | null>(null);
  readonly recentNews = signal<WebNewsItem[]>([]);
  readonly loading = signal(true);

  async ngOnInit(): Promise<void> {
    const uid = this.route.snapshot.paramMap.get('userId') ?? '';
    const publisherName = this.route.snapshot.queryParamMap.get('publisher');
    try {
      if (uid) {
        const res = await this.data.fetchPublicProfile(uid, { publisherName });
        this.profile.set(res);
        const newsList = res?.['recentNews'];
        this.recentNews.set(Array.isArray(newsList) ? (newsList as WebNewsItem[]) : []);
      }
    } finally {
      this.loading.set(false);
    }
  }
}

@Component({
  selector: 'app-web-settings',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="stack">
      <div class="card stack">
        <h1 class="title">Account Settings</h1>
        <p class="muted">
          Home / Active Locality: <strong>{{ data.activeLocality().name }}</strong>
        </p>
        <p class="muted">
          Account Status:
          <strong>
            {{ auth.isRegistered() ? 'Registered' : auth.isGuest() ? 'Guest (Anonymous)' : 'Signed Out' }}
          </strong>
          ({{ appSettings.accountState() }})
        </p>

        @if (auth.isGuest()) {
          <div class="upgrade-box">
            <strong>Upgrade your Guest Account</strong>
            <p class="muted">Link an email or Google account to keep your same UID and saved preferences.</p>
            <a routerLink="/register" class="btn-primary">Link Email or Google</a>
          </div>
        } @else if (!auth.isAuthenticated()) {
          <div class="btn-row">
            <a routerLink="/register" class="btn-primary">Create account</a>
            <a routerLink="/login" class="btn-outline">Sign in</a>
          </div>
        } @else {
          <div class="btn-row">
            @if (auth.isStaff()) {
              <a routerLink="/dashboard" class="btn-primary">Open Admin CMS</a>
            }
            <button type="button" class="btn-outline" (click)="logout()">Sign out</button>
          </div>
        }
      </div>

      <div class="card">
        <h2 class="sub">Followed Localities ({{ data.followedLocalityIds().length }})</h2>
        <p class="muted">
          Manage which Goa talukas and villages appear in your web feed.
          @if (auth.isGuest()) {
            Guests can follow up to {{ appSettings.guestAccess().maxGuestFollowedLocalities }} localities.
          }
        </p>
        <a routerLink="/localities" class="link">Browse localities →</a>
      </div>
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .title { margin: 0; font-size: 22px; }
      .sub { margin: 0 0 6px; font-size: 16px; }
      .muted { margin: 4px 0; font-size: 13px; color: var(--gc-text-secondary); }
      .upgrade-box { background: var(--gc-primary-light); border-radius: 12px; padding: 12px; display: flex; flex-direction: column; gap: 6px; align-items: flex-start; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn-primary, .btn-outline { border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; text-decoration: none; cursor: pointer; }
      .btn-primary { background: var(--gc-primary); color: #fff; border: none; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
      .link { color: var(--gc-primary); font-weight: 600; font-size: 13px; text-decoration: none; }
    `,
  ],
})
export class WebSettingsComponent implements OnInit {
  readonly auth = inject(WebAuthService);
  readonly data = inject(WebDataService);
  readonly appSettings = inject(WebAppSettingsService);
  private readonly router = inject(Router);

  ngOnInit(): void {
    this.data.updatePageMeta('Settings', `Manage your ${this.appSettings.appDisplayName()} web account and locality preferences.`);
  }

  async logout(): Promise<void> {
    await this.auth.logout();
    void this.router.navigateByUrl('/');
  }
}

@Component({
  selector: 'app-web-about',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="card stack">
      <h1 class="title">About Goa Connect</h1>
      <p class="body">
        Goa Connect is a hyperlocal news and community platform built for Goa residents and visitors.
        Stay informed with verified local news, government notices, electricity and water updates,
        festivals, and neighbourhood discussions across North Goa, South Goa, and Kushavati.
      </p>
      <p class="muted">
        Third-party publisher news links directly to the original source and displays only attribution-safe summaries.
      </p>
      <div class="btn-row">
        <a routerLink="/" class="btn-primary">Explore Home Feed</a>
        <a routerLink="/dashboard" class="btn-outline">Admin CMS Login</a>
      </div>
    </div>
  `,
  styles: [
    `
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 20px; display: flex; flex-direction: column; gap: 12px; }
      .title { margin: 0; font-size: 24px; }
      .body { margin: 0; font-size: 15px; line-height: 1.6; }
      .muted { margin: 0; font-size: 13px; color: var(--gc-text-secondary); }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn-primary, .btn-outline { border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; text-decoration: none; }
      .btn-primary { background: var(--gc-primary); color: #fff; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
    `,
  ],
})
export class WebAboutComponent implements OnInit {
  private readonly data = inject(WebDataService);
  ngOnInit(): void {
    this.data.updatePageMeta('About', 'Learn about Goa Connect, Goa’s hyperlocal news and community platform.');
  }
}

@Component({
  selector: 'app-web-register',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="auth-page">
      <div class="card stack">
        <h1 class="title">Join {{ appSettings.appDisplayName() }}</h1>
        <p class="muted">Create your free account to post, comment, like, and follow your Goa locality.</p>

        <input class="input" [(ngModel)]="displayName" placeholder="Full name" />
        <input class="input" [(ngModel)]="email" type="email" placeholder="Email address" />
        <input class="input" [(ngModel)]="password" type="password" placeholder="Password (min 6 characters)" />

        @if (error()) {
          <p class="error">{{ error() }}</p>
        }

        <button type="button" class="btn-primary full" [disabled]="busy()" (click)="register()">
          {{ busy() ? 'Creating account...' : 'Create account' }}
        </button>
        <button type="button" class="btn-outline full" [disabled]="busy()" (click)="google()">
          Continue with Google
        </button>
        @if (appSettings.guestAccess().guestAccessEnabled) {
          <button type="button" class="btn-outline full" [disabled]="busy()" (click)="guest()">
            Continue as Guest
          </button>
        }

        <p class="muted center">
          Already have an account? <a routerLink="/login" class="link">Sign in</a> ·
          <a routerLink="/" class="link">Back to Feed</a>
        </p>
      </div>
    </div>
  `,
  styles: [
    `
      .auth-page { min-height: 100vh; display: flex; align-items: center; justify-content: center; padding: 16px; background: var(--gc-bg); }
      .card { width: 100%; max-width: 420px; background: #fff; border: 1px solid var(--gc-border); border-radius: 16px; padding: 24px; display: flex; flex-direction: column; gap: 12px; }
      .title { margin: 0; font-size: 24px; }
      .muted { margin: 0; font-size: 13px; color: var(--gc-text-secondary); }
      .center { text-align: center; }
      .input { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 10px 12px; font-size: 14px; }
      .btn-primary, .btn-outline { border-radius: 999px; padding: 10px 16px; font-size: 14px; font-weight: 600; cursor: pointer; }
      .btn-primary { background: var(--gc-primary); color: #fff; border: none; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
      .full { width: 100%; }
      .error { margin: 0; font-size: 12px; color: #b91c1c; }
      .link { color: var(--gc-primary); font-weight: 600; text-decoration: none; }
    `,
  ],
})
export class WebRegisterComponent implements OnInit {
  private readonly auth = inject(WebAuthService);
  private readonly data = inject(WebDataService);
  private readonly router = inject(Router);
  readonly appSettings = inject(WebAppSettingsService);

  displayName = '';
  email = '';
  password = '';
  readonly busy = signal(false);
  readonly error = signal('');

  ngOnInit(): void {
    void this.appSettings.syncIfAuthenticated();
    this.data.updatePageMeta(
      'Create Account',
      `Join ${this.appSettings.appDisplayName()} to connect with your locality in Goa.`
    );
  }

  async register(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.registerWithEmail(this.email, this.password, this.displayName);
      void this.router.navigateByUrl('/');
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Registration failed.');
    } finally {
      this.busy.set(false);
    }
  }

  async google(): Promise<void> {
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.signInWithGoogle();
      void this.router.navigateByUrl('/');
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Google sign-in failed.');
    } finally {
      this.busy.set(false);
    }
  }

  async guest(): Promise<void> {
    if (!this.appSettings.guestAccess().guestAccessEnabled) {
      this.error.set('Guest access is currently disabled by the administrator.');
      return;
    }
    this.busy.set(true);
    this.error.set('');
    try {
      await this.auth.continueAsGuest();
      void this.router.navigateByUrl('/');
    } catch (err) {
      this.error.set(err instanceof Error ? err.message : 'Guest sign-in failed.');
    } finally {
      this.busy.set(false);
    }
  }
}

@Component({
  selector: 'app-web-messages',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="stack max-w-3xl">
      <div class="card stack">
        <h1 class="title">Messages</h1>
        <p class="muted">
          1:1 neighbour and Marketplace chat threads require dedicated backend collections
          (<code>nextdoor/data/conversations</code> and <code>nextdoor/data/messages</code>) and participant-scoped Firestore rules, which are currently unprovisioned.
        </p>
        <p class="muted">
          Until private messaging rules are enabled, you can track post &amp; listing activity via Notifications and connect on public threads.
        </p>
        <div class="btn-row">
          <a routerLink="/marketplace" class="btn-primary">Browse Marketplace</a>
          <a routerLink="/notifications" class="btn-outline">View Notifications</a>
        </div>
      </div>
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 18px; }
      .title { margin: 0; font-size: 22px; }
      .muted { margin: 0; font-size: 13px; color: var(--gc-text-secondary); line-height: 1.5; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; }
      .btn-primary, .btn-outline { border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; text-decoration: none; }
      .btn-primary { background: var(--gc-primary); color: #fff; }
      .btn-outline { background: #fff; color: var(--gc-text); border: 1px solid var(--gc-border); }
    `,
  ],
})
export class WebMessagesComponent implements OnInit {
  private readonly data = inject(WebDataService);
  ngOnInit(): void {
    this.data.updatePageMeta('Messages', 'Goa Connect messages and marketplace chats.');
  }
}

@Component({
  selector: 'app-web-help',
  standalone: true,
  imports: [CommonModule, RouterLink],
  template: `
    <div class="stack max-w-3xl">
      <div class="card stack">
        <h1 class="title">Goa Connect Help Center</h1>
        <p class="muted">Guides for neighbours, sellers, and local contributors across Goa.</p>
      </div>
      <div class="card stack">
        <h2 class="sub">1. Getting Started &amp; Locality Selection</h2>
        <p class="muted">Select your taluka, town, or village from the header switcher or <a routerLink="/localities" class="link">Browse Localities</a>. Following a locality customizes your feed without claiming verified residency.</p>
      </div>
      <div class="card stack">
        <h2 class="sub">2. Creating Posts &amp; Marketplace Listings</h2>
        <p class="muted">Click the green <strong>Post</strong> button in the sidebar to publish a community post, Lost &amp; Found alert, local question, event, or INR (₹) marketplace listing.</p>
      </div>
      <div class="card stack">
        <h2 class="sub">3. Reporting Content &amp; Safety</h2>
        <p class="muted">Use the <strong>Report</strong> button on any post, news summary, or listing to flag misinformation, spam, or unsafe products for moderation review.</p>
      </div>
      <div class="card stack">
        <h2 class="sub">4. Account &amp; Guest Upgrades</h2>
        <p class="muted">Guests can browse all public content and upgrade in place under <a routerLink="/settings" class="link">Settings</a> using email or Google while keeping the same Firebase UID.</p>
      </div>
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 10px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .title { margin: 0; font-size: 22px; }
      .sub { margin: 0; font-size: 16px; }
      .muted { margin: 0; font-size: 13px; color: var(--gc-text-secondary); line-height: 1.55; }
      .link { color: var(--gc-primary); font-weight: 600; text-decoration: none; }
    `,
  ],
})
export class WebHelpComponent implements OnInit {
  private readonly data = inject(WebDataService);
  ngOnInit(): void {
    this.data.updatePageMeta('Help Center', 'Get help using Goa Connect feeds, marketplace, and privacy tools.');
  }
}
