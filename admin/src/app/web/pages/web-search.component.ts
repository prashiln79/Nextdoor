import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import {
  AgencyPlaceholderBadgeComponent,
  BusinessBrandLogoComponent,
  EventCoverPlaceholderComponent,
  getBusinessBrandTheme,
  resolveBusinessLogoUrl,
} from '../../shared';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import {
  WebCommunityService,
  type WebAgencyDirectoryItem,
  type WebBusinessProfile,
  type WebGroup,
  type WebMarketplaceListing,
} from '../services/web-community.service';
import {
  WebDataService,
  type WebEventItem,
  type WebNewsItem,
  type WebPost,
} from '../services/web-data.service';

@Component({
  selector: 'app-web-search',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    AgencyPlaceholderBadgeComponent,
    BusinessBrandLogoComponent,
    EventCoverPlaceholderComponent,
  ],
  template: `
    <div class="stack max-w-4xl">
      <div class="card stack">
        <h1 class="title">Search Goa Connect</h1>
        <input
          class="search-input"
          [ngModel]="query()"
          (ngModelChange)="onQueryChange($event)"
          placeholder="Search listings, news, posts, events, groups, agencies, or villages..."
        />
        <div class="chips">
          @for (tab of visibleScopes(); track tab.id) {
            <button type="button" class="chip" [class.active]="scopeFilter() === tab.id" (click)="scopeFilter.set(tab.id)">
              {{ tab.label }}
            </button>
          }
        </div>
        @if (recent().length > 0 && !query().trim()) {
          <div class="chips">
            <span class="muted small self-center">Recent:</span>
            @for (term of recent(); track term) {
              <button type="button" class="chip" (click)="query.set(term)">{{ term }}</button>
            }
          </div>
        }
      </div>

      @if (showSection('localities') && matchedLocalities().length > 0) {
        <div class="card stack">
          <h2 class="sub">Localities ({{ matchedLocalities().length }})</h2>
          <div class="chips">
            @for (loc of matchedLocalities(); track loc.id) {
              <a [routerLink]="['/locality', data.localitySlug(loc.name)]" class="chip link-chip">
                {{ loc.name }} ({{ loc.level }})
              </a>
            }
          </div>
        </div>
      }

      @if (showSection('marketplace') && matchedListings().length > 0) {
        <div class="card stack">
          <h2 class="sub">Marketplace Listings ({{ matchedListings().length }})</h2>
          @for (item of matchedListings(); track item.id) {
            <a [routerLink]="['/marketplace/listing', item.id]" class="result-row">
              <strong>{{ item.title }} — {{ community.formatInr(item.priceInr, item.isFree) }}</strong>
              <span class="muted small">{{ item.localitySnapshot?.name || 'Goa' }} · {{ item.category }}</span>
            </a>
          }
        </div>
      }

      @if (showSection('news') && matchedNews().length > 0) {
        <div class="card stack">
          <h2 class="sub">News &amp; Notices ({{ matchedNews().length }})</h2>
          @for (item of matchedNews(); track item.id) {
            <a
              [routerLink]="['/news', item.id]"
              [state]="{ backTo: '/search', backLabel: '← Back to Search' }"
              class="result-row"
            >
              <strong>{{ item.headline }}</strong>
              <span class="muted small">{{ item.publisherSnapshot?.name || item.sourceName || 'Goa Connect' }} · {{ item.category }}</span>
            </a>
          }
        </div>
      }

      @if (showSection('agencies') && matchedAgencies().length > 0) {
        <div class="card stack">
          <h2 class="sub">Public Agencies ({{ matchedAgencies().length }})</h2>
          @for (ag of matchedAgencies(); track ag.id) {
            <a routerLink="/public-agencies" class="result-row result-row-media">
              <app-agency-placeholder-badge
                [sourceType]="ag.sourceType"
                [name]="ag.name"
                [agencyId]="ag.id"
                mode="thumb"
                [size]="42"
              />
              <div class="event-meta">
                <strong>{{ ag.name }}</strong>
                <span class="muted small">{{ ag.description }}</span>
              </div>
            </a>
          }
        </div>
      }

      @if (showSection('businesses') && matchedBusinesses().length > 0) {
        <div class="card stack">
          <h2 class="sub">Local Faves &amp; Businesses ({{ matchedBusinesses().length }})</h2>
          @for (b of matchedBusinesses(); track b.id) {
            <a [routerLink]="['/local-faves', b.id]" class="result-row result-row-media">
              @if (businessLogoUrl(b); as logo) {
                <img [src]="logo" [alt]="b.name" loading="lazy" class="event-thumb" />
              } @else {
                <app-business-brand-logo [theme]="businessTheme(b)" [size]="42" />
              }
              <div class="event-meta">
                <strong>{{ b.name }}</strong>
                <span class="muted small">{{ b.category }} · {{ b.localitySnapshot?.name || 'Goa' }}</span>
              </div>
            </a>
          }
        </div>
      }

      @if (showSection('groups') && matchedGroups().length > 0) {
        <div class="card stack">
          <h2 class="sub">Groups ({{ matchedGroups().length }})</h2>
          @for (g of matchedGroups(); track g.id) {
            <a routerLink="/groups" class="result-row">
              <strong>{{ g.name }}</strong>
              <span class="muted small">{{ g.memberCount }} members · {{ g.localitySnapshot?.name || 'Goa' }}</span>
            </a>
          }
        </div>
      }

      @if (showSection('events') && matchedEvents().length > 0) {
        <div class="card stack">
          <h2 class="sub">Events ({{ matchedEvents().length }})</h2>
          @for (ev of matchedEvents(); track ev.id) {
            <a routerLink="/events" class="result-row result-row-media">
              @if (ev.coverUrl) {
                <img
                  [src]="ev.coverUrl"
                  [alt]="ev.title"
                  loading="lazy"
                  class="event-thumb"
                />
              } @else {
                <app-event-cover-placeholder
                  [category]="ev.category"
                  [title]="ev.title"
                  [startAt]="ev.startAt"
                  mode="thumb"
                  [size]="48"
                />
              }
              <div class="event-meta">
                <strong>{{ ev.title }}</strong>
                <span class="muted small">{{ ev.venue || 'Goa' }}</span>
              </div>
            </a>
          }
        </div>
      }

      @if (showSection('posts') && matchedPosts().length > 0) {
        <div class="card stack">
          <h2 class="sub">Community Posts ({{ matchedPosts().length }})</h2>
          @for (p of matchedPosts(); track p.id) {
            <a
              [routerLink]="['/post', p.id]"
              [state]="{ backTo: '/search', backLabel: '← Back to Search' }"
              class="result-row"
            >
              <strong>{{ p.body.slice(0, 120) }}</strong>
              <span class="muted small">{{ p.authorSnapshot?.displayName || 'Neighbour' }} · {{ p.localitySnapshot?.name || 'Goa' }}</span>
            </a>
          }
        </div>
      }

      @if (!loading() && query().trim() && totalMatches() === 0) {
        <div class="card empty">
          <h3>No matching results</h3>
          <p class="muted">No content matched "{{ query() }}".</p>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .card { background: #fff; border: 1px solid var(--gc-border); border-radius: 14px; padding: 16px; }
      .title { margin: 0; font-size: 22px; }
      .sub { margin: 0; font-size: 16px; }
      .muted { margin: 0; font-size: 13px; color: var(--gc-text-secondary); }
      .small { font-size: 12px; }
      .search-input { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 10px 12px; font-size: 14px; }
      .chips { display: flex; flex-wrap: wrap; gap: 8px; }
      .chip { border: 1px solid var(--gc-border); background: #f8faf8; border-radius: 999px; padding: 5px 12px; font-size: 12px; cursor: pointer; text-decoration: none; color: inherit; }
      .chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }
      .result-row { display: flex; flex-direction: column; gap: 3px; padding: 8px 0; border-bottom: 1px solid #f1f4f1; text-decoration: none; color: inherit; }
      .result-row-media { flex-direction: row; align-items: center; gap: 12px; }
      .event-thumb { width: 48px; height: 48px; border-radius: 8px; object-fit: cover; flex-shrink: 0; border: 1px solid #edf2ed; }
      .event-meta { min-width: 0; display: flex; flex-direction: column; gap: 3px; }
      .empty { text-align: center; padding: 28px; }
    `,
  ],
})
export class WebSearchComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  readonly appSettings = inject(WebAppSettingsService);
  readonly data = inject(WebDataService);
  readonly community = inject(WebCommunityService);

  readonly scopes = [
    { id: 'all', label: 'All' },
    { id: 'marketplace', label: 'For Sale & Free' },
    { id: 'posts', label: 'Posts' },
    { id: 'news', label: 'News' },
    { id: 'businesses', label: 'Local Faves' },
    { id: 'agencies', label: 'Public Agencies' },
    { id: 'groups', label: 'Groups' },
    { id: 'events', label: 'Events' },
    { id: 'localities', label: 'Localities' },
  ];
  readonly visibleScopes = computed(() => {
    const f = this.appSettings.featureFlags();
    return this.scopes.filter((s) => {
      if (s.id === 'marketplace' && !f.marketplaceEnabled) return false;
      if (s.id === 'businesses' && !f.businessesEnabled) return false;
      if (s.id === 'groups' && !f.groupsEnabled) return false;
      if (s.id === 'events' && !f.eventsEnabled) return false;
      return true;
    });
  });

  readonly query = signal('');
  readonly scopeFilter = signal('all');
  readonly loading = signal(true);
  readonly recent = signal<string[]>([]);

  private readonly posts = signal<WebPost[]>([]);
  private readonly news = signal<WebNewsItem[]>([]);
  private readonly events = signal<WebEventItem[]>([]);
  private readonly listings = signal<WebMarketplaceListing[]>([]);
  private readonly businesses = signal<WebBusinessProfile[]>([]);
  private readonly groups = signal<WebGroup[]>([]);
  private readonly agencies: WebAgencyDirectoryItem[] = this.community.getVerifiedPublicAgencies();

  readonly matchedLocalities = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return [];
    return this.data.allLocalities
      .filter((l) => l.level !== 'country' && l.name.toLowerCase().includes(q))
      .slice(0, 10);
  });

  readonly matchedListings = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.listings().slice(0, 4);
    return this.listings()
      .filter((l) => `${l.title} ${l.description} ${l.category} ${l.localitySnapshot?.name ?? ''}`.toLowerCase().includes(q))
      .slice(0, 10);
  });

  readonly matchedNews = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.news().slice(0, 5);
    return this.news()
      .filter((n) => `${n.headline} ${n.excerpt} ${n.category}`.toLowerCase().includes(q))
      .slice(0, 10);
  });

  readonly matchedAgencies = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return [];
    return this.agencies
      .filter((a) => `${a.name} ${a.description}`.toLowerCase().includes(q))
      .slice(0, 6);
  });

  readonly matchedBusinesses = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return [];
    return this.businesses()
      .filter((b) => `${b.name} ${b.description} ${b.category}`.toLowerCase().includes(q))
      .slice(0, 8);
  });

  readonly matchedGroups = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return [];
    return this.groups()
      .filter((g) => `${g.name} ${g.description} ${g.category}`.toLowerCase().includes(q))
      .slice(0, 8);
  });

  readonly matchedEvents = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.events().slice(0, 4);
    return this.events()
      .filter((e) => `${e.title} ${e.venue ?? ''}`.toLowerCase().includes(q))
      .slice(0, 8);
  });

  readonly matchedPosts = computed(() => {
    const q = this.query().trim().toLowerCase();
    if (!q) return this.posts().slice(0, 5);
    return this.posts()
      .filter((p) => `${p.body} ${p.categoryTag ?? ''} ${p.localitySnapshot?.name ?? ''}`.toLowerCase().includes(q))
      .slice(0, 12);
  });

  readonly totalMatches = computed(
    () =>
      this.matchedLocalities().length +
      this.matchedListings().length +
      this.matchedNews().length +
      this.matchedAgencies().length +
      this.matchedBusinesses().length +
      this.matchedGroups().length +
      this.matchedEvents().length +
      this.matchedPosts().length
  );

  showSection(name: string): boolean {
    const f = this.appSettings.featureFlags();
    if (name === 'marketplace' && !f.marketplaceEnabled) return false;
    if (name === 'businesses' && !f.businessesEnabled) return false;
    if (name === 'groups' && !f.groupsEnabled) return false;
    if (name === 'events' && !f.eventsEnabled) return false;
    return this.scopeFilter() === 'all' || this.scopeFilter() === name;
  }

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta('Search', 'Search Goa Connect listings, news, posts, events, groups, agencies, and localities.');
    this.recent.set(this.data.getRecentSearches());
    this.route.queryParamMap.subscribe((pm) => {
      const q = pm.get('q') ?? '';
      if (q) this.query.set(q);
    });
    try {
      const [postPage, newsPage, events, listings, businesses, groups] = await Promise.all([
        this.data.fetchPostsPage({ localityId: 'loc_in_ga', pageSize: 40, forceRefresh: true }),
        this.data.fetchNewsPage({ localityId: 'loc_in_ga', pageSize: 40, forceRefresh: true }),
        this.community.fetchAllEvents(20).catch(() => []),
        this.community.fetchMarketplaceListings(30).catch(() => []),
        this.community.fetchBusinesses(30).catch(() => []),
        this.community.fetchGroups(30).catch(() => []),
      ]);
      this.posts.set(postPage.items);
      this.news.set(newsPage.items);
      this.events.set(events);
      this.listings.set(listings);
      this.businesses.set(businesses);
      this.groups.set(groups);
    } finally {
      this.loading.set(false);
    }
  }

  onQueryChange(val: string): void {
    this.query.set(val);
    if (val.trim().length >= 3) {
      this.data.saveRecentSearch(val);
    }
  }

  businessLogoUrl(b: WebBusinessProfile): string | null {
    return resolveBusinessLogoUrl(b);
  }

  businessTheme(b: WebBusinessProfile) {
    return getBusinessBrandTheme(b.category, b.name);
  }
}
