import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Store } from '@ngrx/store';
import type { MarketplaceCategory } from '../../shared';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import { WebAuthService } from '../services/web-auth.service';
import {
  MARKETPLACE_CATEGORIES,
  WebCommunityService,
  type WebMarketplaceListing,
} from '../services/web-community.service';
import { WebDataService } from '../services/web-data.service';
import { WebCacheActions, type SavedSearchEntry } from '../store/web-cache.actions';
import {
  selectSavedListingIds,
  selectSavedSearches,
} from '../store/web-cache.selectors';

type MarketplaceTab = 'all' | 'mine' | 'saved' | 'searches';

@Component({
  selector: 'app-web-marketplace',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule],
  template: `
    <div class="mk-wrap">
      <!-- Marketplace Top Tabs (matching Nextdoor screenshot) -->
      <div class="mk-header-row">
        <div class="mk-tabs" role="tablist">
          <button type="button" class="mk-tab" [class.active]="tab() === 'all'" (click)="tab.set('all')">
            All listings
          </button>
          <button type="button" class="mk-tab" [class.active]="tab() === 'mine'" (click)="tab.set('mine')">
            My listings
          </button>
          <button type="button" class="mk-tab" [class.active]="tab() === 'saved'" (click)="tab.set('saved')">
            Saved listings ({{ savedListingIds().length }})
          </button>
          <button type="button" class="mk-tab" [class.active]="tab() === 'searches'" (click)="tab.set('searches')">
            Saved searches ({{ savedSearches().length }})
          </button>
        </div>

        <div class="flex items-center gap-2 flex-wrap">
          <input
            class="mk-search-input"
            [ngModel]="searchText()"
            (ngModelChange)="searchText.set($event)"
            placeholder="Search all listings in {{ data.activeLocality().name }}"
            aria-label="Search marketplace listings"
          />
          <button type="button" class="gc-pill-primary" (click)="showCreate.set(!showCreate())">
            <mat-icon style="font-size: 17px; width: 17px; height: 17px;">add</mat-icon>
            <span>{{ showCreate() ? 'Close form' : 'Create listing' }}</span>
          </button>
        </div>
      </div>

      @if (!appSettings.featureFlags().marketplaceEnabled) {
        <div class="p-8 text-center rounded-2xl border border-[var(--gc-border)] bg-white">
          <h2 class="m-0 text-lg font-bold">For Sale &amp; Free Marketplace is currently disabled</h2>
          <p class="text-sm text-[var(--gc-text-secondary)] mt-1">
            Enable <code>marketplaceEnabled</code> in Admin Application Settings &amp; Feature Flags to unlock listings across Mobile and Web.
          </p>
        </div>
      } @else {

      <!-- Inline Create Listing Drawer -->
      @if (showCreate()) {
        <div class="p-4 mb-5 rounded-2xl border border-[var(--gc-border)] bg-[#fafbfa]">
          @if (!auth.isRegistered()) {
            <div class="flex items-center justify-between flex-wrap gap-3">
              <div>
                <strong>Sign in to sell or give away items in {{ data.activeLocality().name }}</strong>
                <p class="m-0 text-xs text-[var(--gc-text-secondary)]">Create an account to upload photos and manage your listings.</p>
              </div>
              <div class="flex gap-2">
                <a routerLink="/register" class="gc-pill-primary">Create account</a>
                <a routerLink="/login" class="gc-pill-outline">Log in</a>
              </div>
            </div>
          } @else {
            <h2 class="m-0 mb-3 text-base font-bold">New Listing (INR ₹ · {{ data.activeLocality().name }})</h2>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
              <input class="ctrl" [(ngModel)]="newTitle" placeholder="Listing title (e.g. Teak Wood Chair)" />
              <select class="ctrl" [(ngModel)]="newCategory">
                @for (cat of categories; track cat) {
                  <option [value]="cat">{{ formatLabel(cat) }}</option>
                }
              </select>
              <div class="flex items-center gap-2">
                <input
                  class="ctrl"
                  type="number"
                  min="0"
                  [disabled]="newFree"
                  [(ngModel)]="newPrice"
                  placeholder="Price in INR"
                />
                <label class="flex items-center gap-1 text-xs whitespace-nowrap cursor-pointer">
                  <input type="checkbox" [(ngModel)]="newFree" /> Free
                </label>
              </div>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
              <select class="ctrl" [(ngModel)]="newLocalityId">
                @for (loc of localityOptions; track loc.id) {
                  <option [value]="loc.id">{{ loc.name }}</option>
                }
              </select>
              <div class="md:col-span-2">
                <textarea class="ctrl" rows="2" [(ngModel)]="newDesc" placeholder="Condition, brand, dimensions, pickup notes..."></textarea>
              </div>
            </div>

            <div class="flex items-center justify-between flex-wrap gap-3">
              <div class="flex items-center gap-3 flex-wrap">
                <input type="file" accept="image/*" multiple (change)="onFilesPicked($event)" class="text-xs" />
                @for (preview of photoPreviews(); track preview; let i = $index) {
                  <div class="relative w-12 h-12 rounded-lg overflow-hidden border border-[var(--gc-border)]">
                    <img [src]="preview" alt="Preview" class="w-full h-full object-cover" />
                    <button type="button" class="remove-thumb" (click)="removePickedFile(i)">×</button>
                  </div>
                }
              </div>
              <button type="button" class="gc-pill-primary" [disabled]="creating()" (click)="submitListing()">
                {{ creating() ? 'Publishing...' : 'Publish listing' }}
              </button>
            </div>
            @if (createMsg()) {
              <p class="mt-2 mb-0 text-xs text-red-700">{{ createMsg() }}</p>
            }
          }
        </div>
      }

      <!-- Saved Searches Tab -->
      @if (tab() === 'searches') {
        <div class="flex flex-col gap-3">
          @for (s of savedSearches(); track s.id) {
            <div class="p-4 rounded-xl border border-[var(--gc-border)] flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div class="font-semibold text-sm">{{ s.label }}</div>
                <div class="text-xs text-[var(--gc-text-secondary)]">
                  Category: {{ s.category === 'all' ? 'All' : formatLabel(s.category) }} ·
                  Distance: {{ s.distanceKm === 'all' ? 'All Goa' : s.distanceKm + ' km' }} ·
                  Sort: {{ formatLabel(s.sortBy) }}
                </div>
              </div>
              <div class="flex gap-2">
                <button type="button" class="gc-pill-outline" (click)="applySavedSearch(s)">Open search</button>
                <button type="button" class="gc-pill-outline text-red-700" (click)="deleteSavedSearch(s.id)">Delete</button>
              </div>
            </div>
          } @empty {
            <div class="p-8 text-center rounded-2xl border border-[var(--gc-border)]">
              <h3 class="m-0 text-base font-bold">No saved searches yet</h3>
              <p class="text-sm text-[var(--gc-text-secondary)] mt-1">
                Apply filters on "All listings" and click <strong>Save search</strong> to reopen your favourite filter sets.
              </p>
            </div>
          }
        </div>
      } @else {
        <!-- Horizontal Filter Pill Bar (matching Nextdoor screenshot) -->
        <div class="filter-pills">
          <select
            class="pill-select"
            [ngModel]="categoryFilter()"
            (ngModelChange)="categoryFilter.set($event)"
            aria-label="Filter by category"
          >
            <option value="all">Categories: All categories</option>
            @for (cat of categories; track cat) {
              <option [value]="cat">{{ formatLabel(cat) }}</option>
            }
          </select>

          <button
            type="button"
            class="pill-toggle"
            [class.active]="freeOnly()"
            (click)="freeOnly.set(!freeOnly())"
          >
            Free
          </button>

          <select
            class="pill-select"
            [ngModel]="distanceKm()"
            (ngModelChange)="distanceKm.set($event === 'all' ? 'all' : +$event)"
            aria-label="Filter by distance"
          >
            <option value="1">Distance: 1 km</option>
            <option value="5">Distance: 5 km</option>
            <option value="10">Distance: 10 km</option>
            <option value="25">Distance: 25 km</option>
            <option value="50">Distance: 50 km</option>
            <option value="all">Distance: All Goa</option>
          </select>

          <select
            class="pill-select"
            [ngModel]="sortBy()"
            (ngModelChange)="sortBy.set($event)"
            aria-label="Sort listings"
          >
            <option value="relevant">Sort By: Most Relevant</option>
            <option value="newest">Sort By: Newest</option>
            <option value="price_asc">Price: Low to High</option>
            <option value="price_desc">Price: High to Low</option>
            <option value="nearest">Nearest</option>
          </select>

          <select
            class="pill-select"
            [ngModel]="priceRange()"
            (ngModelChange)="applyPricePreset($event)"
            aria-label="Price filter"
          >
            <option value="any">Price: Any price</option>
            <option value="under_500">Under ₹500</option>
            <option value="under_2000">Under ₹2,000</option>
            <option value="under_5000">Under ₹5,000</option>
            <option value="over_5000">₹5,000+</option>
          </select>

          <button type="button" class="pill-toggle" (click)="saveCurrentSearch()">
            <mat-icon style="font-size: 15px; width: 15px; height: 15px;">bookmark_add</mat-icon>
            Save search
          </button>
        </div>

        @if (statusFeedback()) {
          <div class="text-xs font-medium text-[var(--gc-primary-dark)] mb-3">{{ statusFeedback() }}</div>
        }

        <!-- Dense Product Card Grid (4-6 cols desktop matching screenshot) -->
        @if (loading()) {
          <div class="listing-grid">
            @for (i of [1, 2, 3, 4, 5, 6]; track i) {
              <div class="skeleton-card"></div>
            }
          </div>
        } @else {
          <div class="listing-grid">
            @for (item of filteredListings(); track item.id) {
              <article class="listing-card">
                <a [routerLink]="['/marketplace/listing', item.id]" class="img-box">
                  @if (item.media && item.media.length > 0 && item.media[0].url) {
                    <img [src]="item.media[0].url" [alt]="item.title" loading="lazy" class="prod-img" />
                  } @else {
                    <div class="prod-placeholder">
                      <mat-icon>shopping_bag</mat-icon>
                    </div>
                  }

                  @if (isNewListing(item.createdAt)) {
                    <span class="new-badge">🔥 New</span>
                  }
                  @if (item.isFree) {
                    <span class="free-badge">Free</span>
                  }
                  @if (item.status !== 'active') {
                    <span class="status-overlay">{{ item.status }}</span>
                  }
                </a>

                <div class="card-meta">
                  <div class="flex items-center justify-between gap-2">
                    <span class="price">{{ community.formatInr(item.priceInr, item.isFree) }}</span>
                    <button
                      type="button"
                      class="heart-btn"
                      (click)="toggleSave(item.id)"
                      [attr.aria-label]="savedSet().has(item.id) ? 'Unsave listing' : 'Save listing'"
                    >
                      <mat-icon>{{ savedSet().has(item.id) ? 'favorite' : 'favorite_border' }}</mat-icon>
                    </button>
                  </div>

                  <a [routerLink]="['/marketplace/listing', item.id]" class="prod-title">{{ item.title }}</a>

                  <div class="prod-sub">
                    {{ data.formatRelativeTime(item.createdAt) }}
                    @if (distanceLabel(item)) {
                      <span> · {{ distanceLabel(item) }}</span>
                    }
                    <span> · {{ item.localitySnapshot?.name || 'Goa' }}</span>
                  </div>

                  @if (tab() === 'mine' && item.sellerId === auth.user()?.uid) {
                    <div class="flex gap-1.5 mt-2 flex-wrap">
                      @if (item.status === 'active') {
                        <button type="button" class="mini-btn" (click)="setStatus(item.id, 'reserved')">Reserved</button>
                        <button type="button" class="mini-btn" (click)="setStatus(item.id, 'sold')">Mark Sold</button>
                      } @else {
                        <button type="button" class="mini-btn" (click)="setStatus(item.id, 'active')">Renew</button>
                      }
                      <button type="button" class="mini-btn text-red-700" (click)="setStatus(item.id, 'removed')">Delete</button>
                    </div>
                  }
                </div>
              </article>
            } @empty {
              <div class="col-span-full p-8 text-center rounded-2xl border border-[var(--gc-border)]">
                <h3 class="m-0 text-base font-bold">No listings found</h3>
                <p class="text-sm text-[var(--gc-text-secondary)] mt-1">
                  Try widening your distance filter to <strong>All Goa</strong> or clearing search filters.
                </p>
                <button type="button" class="gc-pill-outline mt-2" (click)="resetFilters()">Reset filters</button>
              </div>
            }
          </div>
        }
      }
      }
    </div>
  `,
  styles: [
    `
      .mk-wrap { display: flex; flex-direction: column; gap: 12px; }
      .mk-header-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; border-bottom: 1px solid var(--gc-border); padding-bottom: 8px; }
      .mk-tabs { display: flex; gap: 20px; flex-wrap: wrap; }
      .mk-tab { background: transparent; border: none; border-bottom: 2px solid transparent; padding: 8px 2px; font-size: 14px; font-weight: 600; color: #4b5563; cursor: pointer; }
      .mk-tab.active { color: #111827; border-bottom-color: #111827; }
      .mk-search-input { width: 250px; border: 1px solid var(--gc-border); border-radius: 999px; padding: 7px 14px; font-size: 13px; background: #f6f7f8; }
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 7px 15px; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; text-decoration: none; }
      .gc-pill-outline { background: #fff; color: #111827; border: 1px solid var(--gc-border); border-radius: 999px; padding: 7px 15px; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 5px; cursor: pointer; text-decoration: none; }
      .ctrl { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 8px 10px; font-size: 13px; font-family: inherit; background: #fff; }
      .remove-thumb { position: absolute; top: 1px; right: 1px; width: 16px; height: 16px; border-radius: 999px; background: rgba(0,0,0,0.7); color: #fff; border: none; font-size: 11px; line-height: 1; cursor: pointer; }

      .filter-pills { display: flex; flex-wrap: wrap; gap: 8px; padding: 4px 0; }
      .pill-select, .pill-toggle { height: 34px; border: 1px solid #d5dad6; background: #ffffff; color: #111827; border-radius: 999px; padding: 0 12px; font-size: 13px; font-weight: 500; cursor: pointer; display: inline-flex; align-items: center; gap: 5px; }
      .pill-toggle.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }

      .listing-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(195px, 1fr)); gap: 14px; }
      @media (min-width: 1280px) { .listing-grid { grid-template-columns: repeat(5, minmax(0, 1fr)); } }
      @media (max-width: 560px) { .listing-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 10px; } .mk-search-input { width: 100%; } }

      .listing-card { display: flex; flex-direction: column; gap: 6px; }
      .img-box { position: relative; aspect-ratio: 1 / 1; border-radius: 14px; overflow: hidden; background: #f3f5f4; display: block; border: 1px solid #eef0ee; }
      .prod-img { width: 100%; height: 100%; object-fit: cover; transition: transform 0.2s ease; }
      .img-box:hover .prod-img { transform: scale(1.03); }
      .prod-placeholder { width: 100%; height: 100%; display: flex; align-items: center; justify-content: center; color: #9ca3af; }
      .new-badge { position: absolute; left: 8px; bottom: 8px; background: #1f2937; color: #fff; border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 700; }
      .free-badge { position: absolute; left: 8px; top: 8px; background: #16834a; color: #fff; border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 700; }
      .status-overlay { position: absolute; right: 8px; top: 8px; background: rgba(17, 24, 39, 0.85); color: #fff; border-radius: 6px; padding: 2px 7px; font-size: 11px; text-transform: uppercase; font-weight: 700; }
      .card-meta { display: flex; flex-direction: column; gap: 2px; padding: 0 2px; }
      .price { font-size: 15px; font-weight: 700; color: #111827; }
      .heart-btn { background: transparent; border: none; padding: 2px; color: #4b5563; cursor: pointer; display: inline-flex; }
      .heart-btn mat-icon { font-size: 18px; width: 18px; height: 18px; }
      .prod-title { font-size: 14px; font-weight: 500; color: #111827; text-decoration: none; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .prod-sub { font-size: 12px; color: #5c6860; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
      .mini-btn { border: 1px solid var(--gc-border); background: #fff; border-radius: 999px; padding: 2px 8px; font-size: 11px; cursor: pointer; }
      .skeleton-card { aspect-ratio: 1 / 1.15; border-radius: 14px; background: #eef2ee; }
    `,
  ],
})
export class WebMarketplaceComponent implements OnInit {
  readonly auth = inject(WebAuthService);
  readonly appSettings = inject(WebAppSettingsService);
  readonly data = inject(WebDataService);
  readonly community = inject(WebCommunityService);
  private readonly store = inject(Store);

  readonly categories = MARKETPLACE_CATEGORIES;
  readonly localityOptions = this.data.allLocalities.filter(
    (l) => l.level === 'taluka' || l.level === 'city_village'
  );

  readonly tab = signal<MarketplaceTab>('all');
  readonly showCreate = signal(false);
  readonly loading = signal(true);
  readonly creating = signal(false);
  readonly listings = signal<WebMarketplaceListing[]>([]);
  readonly statusFeedback = signal('');
  readonly createMsg = signal('');

  readonly searchText = signal('');
  readonly categoryFilter = signal<string>('all');
  readonly freeOnly = signal(false);
  readonly distanceKm = signal<number | 'all'>('all');
  readonly sortBy = signal<'relevant' | 'newest' | 'price_asc' | 'price_desc' | 'nearest'>('relevant');
  readonly priceRange = signal<'any' | 'under_500' | 'under_2000' | 'under_5000' | 'over_5000'>('any');

  readonly savedListingIds = this.store.selectSignal(selectSavedListingIds);
  readonly savedSearches = this.store.selectSignal(selectSavedSearches);
  readonly savedSet = computed(() => new Set(this.savedListingIds()));

  readonly photoPreviews = signal<string[]>([]);
  selectedFiles: File[] = [];
  newTitle = '';
  newCategory: MarketplaceCategory = 'furniture';
  newPrice = 500;
  newFree = false;
  newLocalityId = this.data.activeLocalityId();
  newDesc = '';

  readonly filteredListings = computed(() => {
    const activeTab = this.tab();
    const uid = this.auth.user()?.uid;
    const saved = this.savedSet();
    const needle = this.searchText().trim().toLowerCase();
    const cat = this.categoryFilter();
    const free = this.freeOnly();
    const distCap = this.distanceKm();
    const activeLoc = this.data.activeLocalityId();
    const pr = this.priceRange();

    let rows = this.listings().filter((item) => {
      if (activeTab === 'mine') {
        if (!uid || item.sellerId !== uid) return false;
      } else if (activeTab === 'saved') {
        if (!saved.has(item.id)) return false;
      } else {
        if (item.status === 'removed') return false;
      }

      if (needle) {
        const hay = `${item.title} ${item.description} ${item.category} ${item.localitySnapshot?.name ?? ''} ${item.sellerSnapshot?.displayName ?? ''}`.toLowerCase();
        if (!hay.includes(needle)) return false;
      }
      if (cat !== 'all' && item.category !== cat) return false;
      if (free && !item.isFree && item.priceInr > 0) return false;

      if (pr === 'under_500' && item.priceInr > 500) return false;
      if (pr === 'under_2000' && item.priceInr > 2000) return false;
      if (pr === 'under_5000' && item.priceInr > 5000) return false;
      if (pr === 'over_5000' && item.priceInr < 5000) return false;

      if (distCap !== 'all' && activeLoc !== 'loc_in_ga') {
        const km = this.community.estimateDistanceKm(activeLoc, item.localityId);
        if (km !== null && km > distCap) return false;
      }
      return true;
    });

    const sort = this.sortBy();
    rows = [...rows].sort((a, b) => {
      if (sort === 'newest') return b.createdAt - a.createdAt;
      if (sort === 'price_asc') return a.priceInr - b.priceInr;
      if (sort === 'price_desc') return b.priceInr - a.priceInr;
      if (sort === 'nearest') {
        const da = this.community.estimateDistanceKm(activeLoc, a.localityId) ?? 999;
        const db = this.community.estimateDistanceKm(activeLoc, b.localityId) ?? 999;
        return da - db;
      }
      return b.createdAt - a.createdAt;
    });
    return rows;
  });

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta(
      'For Sale & Free Marketplace',
      `Buy, sell, and find free items near ${this.data.activeLocality().name}, Goa.`
    );
    await this.appSettings.refresh();
    if (!this.appSettings.featureFlags().marketplaceEnabled) {
      this.loading.set(false);
      return;
    }
    this.listings.set(await this.community.fetchMarketplaceListings(80).catch(() => []));
    this.loading.set(false);
  }

  onFilesPicked(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.selectedFiles = input?.files ? Array.from(input.files).slice(0, 6) : [];
    this.photoPreviews.set(this.selectedFiles.map((f) => URL.createObjectURL(f)));
  }

  removePickedFile(index: number): void {
    this.selectedFiles = this.selectedFiles.filter((_, i) => i !== index);
    this.photoPreviews.set(this.selectedFiles.map((f) => URL.createObjectURL(f)));
  }

  async submitListing(): Promise<void> {
    this.creating.set(true);
    this.createMsg.set('');
    try {
      await this.community.createMarketplaceListing({
        title: this.newTitle,
        description: this.newDesc,
        category: this.newCategory,
        priceInr: Number(this.newPrice) || 0,
        isFree: this.newFree,
        localityId: this.newLocalityId,
        files: this.selectedFiles,
      });
      this.newTitle = '';
      this.newDesc = '';
      this.selectedFiles = [];
      this.photoPreviews.set([]);
      this.showCreate.set(false);
      this.statusFeedback.set('Listing published!');
      this.listings.set(await this.community.fetchMarketplaceListings(80));
    } catch (err) {
      this.createMsg.set(err instanceof Error ? err.message : 'Failed to publish listing.');
    } finally {
      this.creating.set(false);
    }
  }

  async setStatus(
    listingId: string,
    status: 'active' | 'reserved' | 'sold' | 'removed'
  ): Promise<void> {
    await this.community.updateListingStatus(listingId, status);
    this.listings.update((rows) =>
      rows.map((r) => (r.id === listingId ? { ...r, status } : r))
    );
    this.statusFeedback.set(`Listing marked ${status}.`);
  }

  toggleSave(listingId: string): void {
    this.store.dispatch(WebCacheActions.toggleSavedListing({ listingId }));
  }

  applyPricePreset(val: string): void {
    this.priceRange.set(
      val as 'any' | 'under_500' | 'under_2000' | 'under_5000' | 'over_5000'
    );
  }

  saveCurrentSearch(): void {
    const label = `${this.searchText().trim() || 'All items'} · ${this.formatLabel(this.categoryFilter())} in ${this.data.activeLocality().name}`;
    const entry: SavedSearchEntry = {
      id: `ss_${Date.now()}`,
      label,
      query: this.searchText(),
      category: this.categoryFilter(),
      freeOnly: this.freeOnly(),
      discountedOnly: false,
      distanceKm: this.distanceKm(),
      sortBy: this.sortBy(),
      minPriceInr: null,
      maxPriceInr: null,
      localityId: this.data.activeLocalityId(),
      createdAt: Date.now(),
    };
    this.store.dispatch(WebCacheActions.saveMarketplaceSearch({ entry }));
    this.statusFeedback.set('Search filters saved under "Saved searches".');
  }

  applySavedSearch(entry: SavedSearchEntry): void {
    this.data.setActiveLocality(entry.localityId);
    this.searchText.set(entry.query);
    this.categoryFilter.set(entry.category);
    this.freeOnly.set(entry.freeOnly);
    this.distanceKm.set(entry.distanceKm);
    this.tab.set('all');
  }

  deleteSavedSearch(id: string): void {
    this.store.dispatch(WebCacheActions.deleteMarketplaceSearch({ id }));
  }

  resetFilters(): void {
    this.searchText.set('');
    this.categoryFilter.set('all');
    this.freeOnly.set(false);
    this.distanceKm.set('all');
    this.priceRange.set('any');
    this.sortBy.set('relevant');
  }

  isNewListing(createdAt: number): boolean {
    return Date.now() - createdAt < 48 * 60 * 60 * 1000;
  }

  distanceLabel(item: WebMarketplaceListing): string {
    const km = this.community.estimateDistanceKm(this.data.activeLocalityId(), item.localityId);
    if (km === null) return '';
    return km === 0 ? 'Nearby' : `${km} km`;
  }

  formatLabel(val: string): string {
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

@Component({
  selector: 'app-web-listing-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule],
  template: `
    <div class="max-w-4xl flex flex-col gap-4">
      <a routerLink="/marketplace" class="text-sm font-semibold text-[var(--gc-primary)] no-underline">
        ← Back to For Sale &amp; Free
      </a>

      @if (loading()) {
        <div class="h-64 rounded-2xl bg-[#eef2ee]"></div>
      } @else if (!listing()) {
        <div class="p-6 rounded-2xl border border-[var(--gc-border)]">
          <h1 class="m-0 text-xl font-bold">Listing not found</h1>
          <p class="text-sm text-[var(--gc-text-secondary)]">It may have been sold or removed.</p>
        </div>
      } @else {
        <div class="grid grid-cols-1 md:grid-cols-2 gap-6 p-5 rounded-2xl border border-[var(--gc-border)] bg-white">
          <div class="flex flex-col gap-2">
            <div class="aspect-square rounded-xl overflow-hidden bg-[#f3f5f4]">
              @if (activePhoto()) {
                <img [src]="activePhoto()" [alt]="listing()!.title" class="w-full h-full object-cover" />
              } @else {
                <div class="w-full h-full flex items-center justify-center text-gray-400">
                  <mat-icon style="font-size: 48px; width: 48px; height: 48px;">shopping_bag</mat-icon>
                </div>
              }
            </div>
            @if (listing()!.media.length > 1) {
              <div class="flex gap-2 overflow-x-auto">
                @for (m of listing()!.media; track m.mediaId; let i = $index) {
                  <button
                    type="button"
                    class="w-14 h-14 rounded-lg overflow-hidden border-2 cursor-pointer p-0 bg-transparent"
                    [class.border-[var(--gc-primary)]]="selectedPhotoIndex() === i"
                    (click)="selectedPhotoIndex.set(i)"
                  >
                    <img [src]="m.url" alt="Thumbnail" class="w-full h-full object-cover" />
                  </button>
                }
              </div>
            }
          </div>

          <div class="flex flex-col gap-3">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--gc-primary-light)] text-[var(--gc-primary-dark)]">
                {{ formatLabel(listing()!.category) }}
              </span>
              <span class="text-xs uppercase font-bold text-[var(--gc-text-secondary)]">
                {{ listing()!.status }}
              </span>
            </div>

            <div class="text-2xl font-extrabold text-[#111827]">
              {{ community.formatInr(listing()!.priceInr, listing()!.isFree) }}
            </div>
            <h1 class="m-0 text-xl font-bold">{{ listing()!.title }}</h1>
            <div class="text-xs text-[var(--gc-text-secondary)]">
              Posted {{ data.formatRelativeTime(listing()!.createdAt) }} in
              <strong>{{ listing()!.localitySnapshot?.name || 'Goa' }}</strong>
            </div>

            <p class="m-0 text-sm leading-relaxed text-[#2b352e] whitespace-pre-wrap">{{ listing()!.description }}</p>

            <div class="p-3 rounded-xl bg-[#f6f8f6] border border-[var(--gc-border)] text-sm">
              Seller:
              <a [routerLink]="['/profile', listing()!.sellerId]" class="font-semibold text-[var(--gc-primary)] no-underline">
                {{ listing()!.sellerSnapshot?.displayName || 'Neighbour' }}
              </a>
            </div>

            <div class="flex flex-wrap gap-2 mt-1">
              <button type="button" class="gc-pill-primary" (click)="contactSeller()">
                Contact Seller
              </button>
              <button type="button" class="gc-pill-outline" (click)="toggleSave()">
                {{ savedSet().has(listing()!.id) ? 'Saved ✓' : 'Save' }}
              </button>
              <button type="button" class="gc-pill-outline" (click)="share()">Share</button>
              <button type="button" class="gc-pill-outline" (click)="reportListing()">Report</button>
            </div>

            @if (feedback()) {
              <p class="m-0 text-xs text-[var(--gc-primary-dark)]">{{ feedback() }}</p>
            }
          </div>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 9px 18px; font-size: 13px; font-weight: 600; cursor: pointer; }
      .gc-pill-outline { background: #fff; color: #111827; border: 1px solid var(--gc-border); border-radius: 999px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
    `,
  ],
})
export class WebListingDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  readonly data = inject(WebDataService);
  readonly community = inject(WebCommunityService);
  readonly auth = inject(WebAuthService);
  private readonly store = inject(Store);

  readonly loading = signal(true);
  readonly listing = signal<WebMarketplaceListing | null>(null);
  readonly selectedPhotoIndex = signal(0);
  readonly feedback = signal('');

  private readonly savedListingIds = this.store.selectSignal(selectSavedListingIds);
  readonly savedSet = computed(() => new Set(this.savedListingIds()));
  readonly activePhoto = computed(() => {
    const l = this.listing();
    if (!l || !l.media.length) return null;
    return l.media[this.selectedPhotoIndex()]?.url ?? l.media[0]?.url ?? null;
  });

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('listingId') ?? '';
    try {
      const item = id ? await this.community.fetchListingById(id) : null;
      this.listing.set(item);
      if (item) {
        this.data.updatePageMeta(item.title, item.description.slice(0, 150));
      }
    } finally {
      this.loading.set(false);
    }
  }

  toggleSave(): void {
    const l = this.listing();
    if (!l) return;
    this.store.dispatch(WebCacheActions.toggleSavedListing({ listingId: l.id }));
  }

  contactSeller(): void {
    if (!this.auth.isRegistered()) {
      this.feedback.set('Sign in or create an account to contact sellers.');
      return;
    }
    this.store.dispatch(WebCacheActions.setMessagesWidgetOpen({ open: true }));
    this.feedback.set(
      'Seller messaging opens once direct 1:1 conversations collection is enabled in Firestore security rules. You can view the seller profile safely without exposing private contact details.'
    );
  }

  share(): void {
    const l = this.listing();
    if (!l) return;
    if (navigator.share) {
      void navigator.share({ title: l.title, text: l.description, url: window.location.href });
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(window.location.href);
      this.feedback.set('Listing link copied to clipboard.');
    }
  }

  async reportListing(): Promise<void> {
    const l = this.listing();
    if (!l) return;
    try {
      await this.community.submitContentReport({
        targetType: 'post',
        targetId: l.id,
        reason: 'inappropriate',
        details: `Marketplace listing report: ${l.title}`,
      });
      this.feedback.set('Listing reported for moderation review.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Report submitted.');
    }
  }

  formatLabel(val: string): string {
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}
