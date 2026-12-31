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
    <div class="profile-page">
      <div class="top-nav-row">
        <a routerLink="/" class="back-link">← Back to Feed</a>
        @if (profile()?.['isPublisherProfile']) {
          <a routerLink="/news" class="back-link">All Local News →</a>
        }
      </div>

      @if (loading()) {
        <div class="hero-card skeleton-card">
          <div class="skel-banner"></div>
          <div class="skel-body">
            <div class="skel-line w-40"></div>
            <div class="skel-line w-70"></div>
          </div>
        </div>
      } @else if (!profile()) {
        <div class="hero-card empty-card">
          <h2 class="empty-title">Profile not found</h2>
          <p class="empty-desc">This profile may have been moved or is no longer available.</p>
          <a routerLink="/news" class="btn-primary">Browse Local News</a>
        </div>
      } @else {
        <!-- Hero Profile / Publisher Header Card -->
        <section class="hero-card">
          <div class="hero-banner" [class.hero-banner--pub]="profile()!['isPublisherProfile']">
            @if (profile()!['isPublisherProfile']) {
              <span class="banner-tag">
                {{ profile()!['isVerified'] ? 'Verified Publisher on Goa Connect' : 'Goa Connect News Source' }}
              </span>
            }
          </div>

          <div class="hero-body">
            <div class="hero-identity-row">
              @if (profile()!['logoUrl']) {
                <img
                  [src]="$any(profile()!['logoUrl'])"
                  [alt]="profile()!['displayName']"
                  class="hero-logo"
                  referrerpolicy="no-referrer"
                />
              } @else {
                <div class="hero-logo-fallback">
                  {{ (profile()!['displayName'] + '').slice(0, 2).toUpperCase() || 'GC' }}
                </div>
              }

              <div class="hero-actions">
                @if (profile()!['websiteUrl']) {
                  <a
                    [href]="$any(profile()!['websiteUrl'])"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="btn-primary"
                  >
                    Visit Website ↗
                  </a>
                }
                @if (profile()!['isPublisherProfile']) {
                  <a routerLink="/news" class="btn-outline">Local News</a>
                }
              </div>
            </div>

            <div class="hero-text">
              <div class="name-row">
                <h1 class="hero-name">{{ profile()!['displayName'] || 'Neighbour' }}</h1>
                @if (profile()!['isPublisherProfile']) {
                  <span
                    class="trust-pill"
                    [class.trust-pill--verified]="profile()!['isVerified']"
                  >
                    {{ profile()!['isVerified'] ? '✓ Verified Publisher' : 'News & Feeds' }}
                  </span>
                }
              </div>

              <p class="hero-bio">
                {{
                  profile()!['bio'] ||
                    (profile()!['isPublisherProfile']
                      ? 'Verified news and local updates published on Goa Connect.'
                      : 'Goa Connect community member.')
                }}
              </p>

              @if (profile()!['websiteUrl']) {
                <a
                  [href]="$any(profile()!['websiteUrl'])"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="website-link"
                >
                  {{ profile()!['websiteUrl'] }}
                </a>
              }
            </div>

            <div class="hero-stats">
              <div class="stat-box">
                <span class="stat-val">{{ recentNews().length }}</span>
                <span class="stat-lbl">Recent Updates</span>
              </div>
              <div class="stat-box">
                <span class="stat-val">{{ profile()!['isVerified'] ? 'Verified' : 'Active' }}</span>
                <span class="stat-lbl">Source Status</span>
              </div>
              <div class="stat-box">
                <span class="stat-val">Goa</span>
                <span class="stat-lbl">Coverage</span>
              </div>
            </div>
          </div>
        </section>

        <!-- Recent Stories Editorial Grid -->
        @if (recentNews().length > 0) {
          <section class="updates-section">
            <div class="section-head">
              <div>
                <h2 class="section-title">All Stories</h2>
                <p class="section-sub">
                  All published stories from {{ profile()!['displayName'] || 'this publisher' }}
                </p>
              </div>
              <span class="count-pill">{{ recentNews().length }} stories</span>
            </div>

            <div class="news-grid">
              @for (item of recentNews(); track item.id) {
                <a [routerLink]="['/news', item.id]" class="story-card">
                  <div class="story-media">
                    @if (item.thumbnailUrl) {
                      <img
                        [src]="item.thumbnailUrl"
                        [alt]="item.headline"
                        class="story-img"
                        loading="lazy"
                        referrerpolicy="no-referrer"
                      />
                    } @else {
                      <div class="story-img-fallback">
                        <span class="fallback-brand">Goa Connect</span>
                        <span class="fallback-cat">{{ item.categoryLabel || item.category || 'Local News' }}</span>
                      </div>
                    }
                  </div>

                  <div class="story-body">
                    <div class="story-meta">
                      <span class="story-cat">{{ item.categoryLabel || item.category || 'News' }}</span>
                      <span class="story-dot">·</span>
                      <span>{{ item.localitySnapshot?.name || 'Goa' }}</span>
                      <span class="story-dot">·</span>
                      <span>{{ data.formatRelativeTime(item.sourcePublishedAt) }}</span>
                    </div>

                    <h3 class="story-headline">{{ item.headline }}</h3>

                    @if (item.excerpt) {
                      <p class="story-excerpt">{{ item.excerpt }}</p>
                    }

                    <div class="story-footer">
                      <span class="read-more">Read story →</span>
                    </div>
                  </div>
                </a>
              }
            </div>
          </section>
        } @else if (profile()!['isPublisherProfile']) {
          <div class="hero-card empty-card">
            <h3 class="empty-title">No recent stories yet</h3>
            <p class="empty-desc">
              New stories published by {{ profile()!['displayName'] }} will appear here automatically.
            </p>
          </div>
        }
      }
    </div>
  `,
  styles: [
    `
      .profile-page {
        display: flex;
        flex-direction: column;
        gap: 20px;
      }
      .top-nav-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .back-link {
        color: var(--gc-primary);
        font-weight: 600;
        font-size: 14px;
        text-decoration: none;
      }
      .back-link:hover {
        text-decoration: underline;
      }

      /* Hero Card */
      .hero-card {
        background: #ffffff;
        border: 1px solid var(--gc-border);
        border-radius: 16px;
        overflow: hidden;
        box-shadow: 0 2px 10px rgba(15, 23, 42, 0.04);
      }
      .hero-banner {
        height: 88px;
        background: linear-gradient(135deg, #f3f4f6 0%, #f9fafb 100%);
        border-bottom: 1px solid var(--gc-border);
        display: flex;
        align-items: flex-start;
        justify-content: flex-end;
        padding: 14px 20px;
      }
      .hero-banner--pub {
        background: linear-gradient(135deg, #e6f4eb 0%, #eef9f2 55%, #f8fcf9 100%);
      }
      .banner-tag {
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.03em;
        color: var(--gc-primary-dark);
        background: rgba(255, 255, 255, 0.85);
        border: 1px solid rgba(22, 131, 74, 0.18);
        padding: 4px 10px;
        border-radius: 999px;
      }
      .hero-body {
        padding: 0 24px 22px;
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .hero-identity-row {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 16px;
        margin-top: -36px;
        flex-wrap: wrap;
      }
      .hero-logo,
      .hero-logo-fallback {
        width: 76px;
        height: 76px;
        border-radius: 18px;
        border: 3px solid #ffffff;
        box-shadow: 0 4px 14px rgba(15, 23, 42, 0.1);
        flex-shrink: 0;
      }
      .hero-logo {
        object-fit: cover;
        background: #ffffff;
      }
      .hero-logo-fallback {
        background: var(--gc-primary-light);
        color: var(--gc-primary-dark);
        font-size: 26px;
        font-weight: 700;
        display: grid;
        place-items: center;
      }
      .hero-actions {
        display: flex;
        gap: 8px;
        align-items: center;
        padding-bottom: 4px;
      }
      .btn-primary {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 8px 16px;
        border-radius: 999px;
        background: var(--gc-primary);
        color: #ffffff;
        font-size: 13px;
        font-weight: 600;
        text-decoration: none;
      }
      .btn-primary:hover {
        background: var(--gc-primary-dark);
      }
      .btn-outline {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        padding: 8px 14px;
        border-radius: 999px;
        border: 1px solid var(--gc-border);
        background: #ffffff;
        color: #1f2937;
        font-size: 13px;
        font-weight: 600;
        text-decoration: none;
      }
      .btn-outline:hover {
        background: #f9fafb;
      }
      .hero-text {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .name-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }
      .hero-name {
        margin: 0;
        font-size: 24px;
        line-height: 1.25;
        font-weight: 700;
        color: #111827;
      }
      .trust-pill {
        font-size: 12px;
        font-weight: 600;
        border-radius: 999px;
        padding: 3px 10px;
        background: #f3f4f6;
        color: #374151;
      }
      .trust-pill--verified {
        background: var(--gc-primary-light);
        color: var(--gc-primary-dark);
      }
      .hero-bio {
        margin: 0;
        font-size: 15px;
        line-height: 1.6;
        color: #4b5563;
        max-width: 68ch;
      }
      .website-link {
        font-size: 13px;
        color: var(--gc-primary);
        text-decoration: none;
        word-break: break-all;
      }
      .website-link:hover {
        text-decoration: underline;
      }
      .hero-stats {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        padding-top: 12px;
        border-top: 1px solid #f1f5f9;
      }
      .stat-box {
        min-width: 110px;
        padding: 8px 14px;
        border-radius: 12px;
        background: #f8faf9;
        border: 1px solid #e8ece8;
        display: flex;
        flex-direction: column;
        gap: 1px;
      }
      .stat-val {
        font-size: 16px;
        font-weight: 700;
        color: #111827;
      }
      .stat-lbl {
        font-size: 12px;
        color: var(--gc-text-secondary);
      }

      /* Recent Stories Section */
      .updates-section {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .section-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .section-title {
        margin: 0;
        font-size: 19px;
        font-weight: 700;
        color: #111827;
      }
      .section-sub {
        margin: 2px 0 0;
        font-size: 13px;
        color: var(--gc-text-secondary);
      }
      .count-pill {
        font-size: 12px;
        font-weight: 600;
        color: #4b5563;
        background: #ffffff;
        border: 1px solid var(--gc-border);
        border-radius: 999px;
        padding: 4px 10px;
      }
      .news-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 16px;
      }
      @media (max-width: 720px) {
        .news-grid {
          grid-template-columns: 1fr;
        }
        .hero-body {
          padding: 0 16px 18px;
        }
      }
      .story-card {
        display: flex;
        flex-direction: column;
        background: #ffffff;
        border: 1px solid var(--gc-border);
        border-radius: 16px;
        overflow: hidden;
        color: inherit;
        text-decoration: none;
        transition: border-color 0.15s ease, box-shadow 0.15s ease;
      }
      .story-card:hover {
        border-color: rgba(22, 131, 74, 0.35);
        box-shadow: 0 6px 20px rgba(15, 23, 42, 0.06);
      }
      .story-media {
        aspect-ratio: 16 / 9;
        width: 100%;
        background: #f3f6f4;
        overflow: hidden;
        border-bottom: 1px solid #eef2ef;
      }
      .story-img {
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .story-img-fallback {
        width: 100%;
        height: 100%;
        background: linear-gradient(135deg, #edf7f0 0%, #f6faf7 100%);
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
      }
      .fallback-brand {
        font-size: 18px;
        font-weight: 700;
        color: var(--gc-primary-dark);
      }
      .fallback-cat {
        font-size: 11px;
        font-weight: 600;
        color: var(--gc-text-secondary);
        text-transform: uppercase;
        letter-spacing: 0.05em;
      }
      .story-body {
        padding: 14px 16px 16px;
        display: flex;
        flex-direction: column;
        gap: 8px;
        flex: 1;
      }
      .story-meta {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 5px;
        font-size: 12px;
        color: var(--gc-text-secondary);
      }
      .story-cat {
        font-weight: 600;
        color: var(--gc-primary-dark);
      }
      .story-dot {
        opacity: 0.6;
      }
      .story-headline {
        margin: 0;
        font-size: 16px;
        line-height: 1.4;
        font-weight: 600;
        color: #111827;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .story-excerpt {
        margin: 0;
        font-size: 14px;
        line-height: 1.5;
        color: #4b5563;
        display: -webkit-box;
        -webkit-line-clamp: 2;
        -webkit-box-orient: vertical;
        overflow: hidden;
      }
      .story-footer {
        margin-top: auto;
        padding-top: 6px;
      }
      .read-more {
        font-size: 13px;
        font-weight: 600;
        color: var(--gc-primary);
      }

      /* Empty / Loading */
      .empty-card {
        padding: 32px 24px;
        text-align: center;
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 8px;
      }
      .empty-title {
        margin: 0;
        font-size: 18px;
        color: #111827;
      }
      .empty-desc {
        margin: 0 0 6px;
        font-size: 14px;
        color: var(--gc-text-secondary);
      }
      .skel-banner {
        height: 88px;
        background: #eef2ef;
      }
      .skel-body {
        padding: 20px 24px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .skel-line {
        height: 14px;
        border-radius: 6px;
        background: #eef2ef;
      }
      .w-40 { width: 40%; }
      .w-70 { width: 70%; }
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
