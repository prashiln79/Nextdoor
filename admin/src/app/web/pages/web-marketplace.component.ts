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
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Store } from '@ngrx/store';
import {
  filterAndSortMarketplaceListings,
  formatIndianDateTime,
  getMarketplaceDiscountPercent,
  isMarketplaceListingExpired,
  type MarketplaceCategory,
  type MarketplaceCondition,
  type MarketplaceContactPreference,
  type MarketplaceInquiry,
  type MarketplaceInquiryMessage,
  type MediaAttachment,
} from '../../shared';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import { WebAuthService } from '../services/web-auth.service';
import {
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CONDITIONS,
  MARKETPLACE_CONTACT_PREFERENCES,
  WebCommunityService,
  type WebMarketplaceListing,
} from '../services/web-community.service';
import { WebDataService } from '../services/web-data.service';
import { WebCacheActions, type SavedSearchEntry } from '../store/web-cache.actions';
import {
  selectSavedListingIds,
  selectSavedSearches,
} from '../store/web-cache.selectors';

type MarketplaceTab = 'all' | 'mine' | 'saved' | 'searches' | 'inquiries';

const MARKETPLACE_PLACEHOLDER_MAP: Record<
  string,
  { bg: string; fg: string; label: string; icon: string }
> = {
  furniture: { bg: '#FEF3C7', fg: '#B45309', label: 'Furniture', icon: 'chair' },
  electronics: { bg: '#DBEAFE', fg: '#1D4ED8', label: 'Electronics', icon: 'laptop' },
  vehicles: { bg: '#E0E7FF', fg: '#4338CA', label: 'Vehicles', icon: 'directions_car' },
  home_appliances: { bg: '#E0F2FE', fg: '#0369A1', label: 'Appliances', icon: 'local_laundry_service' },
  household: { bg: '#FFE4E6', fg: '#BE123C', label: 'Household', icon: 'home' },
  gardening: { bg: '#DCFCE7', fg: '#15803D', label: 'Gardening', icon: 'yard' },
  sports_equipment: { bg: '#FFEDD5', fg: '#C2410C', label: 'Sports', icon: 'fitness_center' },
  free_items: { bg: '#D1FAE5', fg: '#047857', label: 'Free Item', icon: 'card_giftcard' },
};

function getMarketplacePlaceholderMeta(
  category: string,
  isFree?: boolean
): { bg: string; fg: string; label: string; icon: string } {
  if (isFree) return MARKETPLACE_PLACEHOLDER_MAP['free_items']!;
  return (
    MARKETPLACE_PLACEHOLDER_MAP[category] ?? {
      bg: '#F1F5F9',
      fg: '#475569',
      label: String(category || 'Listing').replace(/_/g, ' '),
      icon: 'shopping_bag',
    }
  );
}

@Component({
  selector: 'app-web-marketplace',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule],
  template: `
    <div class="mk-wrap">
      <!-- Marketplace Top Tabs -->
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
          <a routerLink="/messages" class="mk-tab" style="text-decoration: none;">
            Messages ({{ inquiries().length }})
          </a>
        </div>

        <div class="flex items-center gap-2 flex-wrap">
          <input
            class="mk-search-input"
            [ngModel]="searchText()"
            (ngModelChange)="searchText.set($event)"
            placeholder="Search all listings in {{ data.activeLocality().name }}"
            aria-label="Search marketplace listings"
          />
          <button type="button" class="gc-pill-primary" (click)="toggleCreateForm()">
            <mat-icon style="font-size: 17px; width: 17px; height: 17px;">add</mat-icon>
            <span>{{ showCreate() ? 'Close form' : (editingListingId() ? 'Editing listing' : 'Create listing') }}</span>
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

      <!-- Create / Edit Listing Drawer -->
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
            <div class="flex items-center justify-between mb-3">
              <h2 class="m-0 text-base font-bold">
                {{ editingListingId() ? 'Edit Listing' : 'New Listing' }} (INR ₹ · {{ data.activeLocality().name }})
              </h2>
              @if (editingListingId()) {
                <button type="button" class="mini-btn" (click)="cancelEdit()">Cancel edit</button>
              }
            </div>
            <div class="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
              <input class="ctrl" [(ngModel)]="newTitle" placeholder="Listing title (e.g. Teak Wood Chair)" />
              <select class="ctrl" [(ngModel)]="newCategory" [disabled]="newFree">
                @for (cat of categories; track cat) {
                  <option [value]="cat">{{ formatLabel(cat) }}</option>
                }
              </select>
              <select class="ctrl" [(ngModel)]="newCondition">
                <option value="">Condition (optional)</option>
                @for (c of conditions; track c) {
                  <option [value]="c">{{ formatLabel(c) }}</option>
                }
              </select>
              <select class="ctrl" [(ngModel)]="newContactPreference">
                @for (cp of contactPreferences; track cp) {
                  <option [value]="cp">Contact: {{ formatLabel(cp) }}</option>
                }
              </select>
            </div>

            <div class="grid grid-cols-1 md:grid-cols-4 gap-3 mb-3">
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
              <input
                class="ctrl"
                type="number"
                min="0"
                [disabled]="newFree"
                [(ngModel)]="newOriginalPrice"
                placeholder="Original MRP ₹ (optional for discount)"
              />
              <select class="ctrl" [(ngModel)]="newLocalityId">
                @for (loc of localityOptions; track loc.id) {
                  <option [value]="loc.id">{{ loc.name }}</option>
                }
              </select>
              <div class="text-xs text-[var(--gc-text-secondary)] flex items-center">
                Expires automatically 30 days after publish (renewable anytime).
              </div>
            </div>

            <textarea class="ctrl mb-3" rows="2" [(ngModel)]="newDesc" placeholder="Condition, brand, dimensions, pickup notes..."></textarea>

            <div class="flex items-center justify-between flex-wrap gap-3">
              <div class="flex items-center gap-3 flex-wrap">
                <input type="file" accept="image/*" multiple (change)="onFilesPicked($event)" class="text-xs" />
                @for (m of editingExistingMedia(); track m.mediaId; let i = $index) {
                  <div class="relative w-12 h-12 rounded-lg overflow-hidden border border-[var(--gc-border)]">
                    <img [src]="m.url" alt="Existing photo" class="w-full h-full object-cover" />
                    <button type="button" class="remove-thumb" (click)="removeExistingMedia(i)">×</button>
                  </div>
                }
                @for (preview of photoPreviews(); track preview; let i = $index) {
                  <div class="relative w-12 h-12 rounded-lg overflow-hidden border border-[var(--gc-border)]">
                    <img [src]="preview" alt="Preview" class="w-full h-full object-cover" />
                    <button type="button" class="remove-thumb" (click)="removePickedFile(i)">×</button>
                  </div>
                }
              </div>
              <button type="button" class="gc-pill-primary" [disabled]="creating()" (click)="submitListing()">
                {{ creating() ? 'Saving...' : (editingListingId() ? 'Save changes' : 'Publish listing') }}
              </button>
            </div>
            @if (createMsg()) {
              <p class="mt-2 mb-0 text-xs text-red-700">{{ createMsg() }}</p>
            }
          }
        </div>
      }

      @if (tab() === 'inquiries') {
        <div class="flex flex-col gap-3">
          @for (inq of inquiries(); track inq.id) {
            <div class="p-4 rounded-xl border border-[var(--gc-border)] bg-white flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2 flex-wrap">
                <div>
                  <a [routerLink]="['/marketplace/listing', inq.listingId]" class="font-bold text-sm text-[var(--gc-primary)] no-underline">
                    {{ inq.listingTitle }}
                  </a>
                  <span class="text-xs text-[var(--gc-text-secondary)] ml-2">
                    {{ community.formatInr(inq.listingPriceInr, inq.listingIsFree) }} ·
                    Between {{ inq.buyerSnapshot.displayName }} &amp; {{ inq.sellerSnapshot.displayName }}
                  </span>
                </div>
                <span class="text-xs text-[var(--gc-text-secondary)]">{{ data.formatRelativeTime(inq.lastMessageAt) }}</span>
              </div>
              <p class="m-0 text-sm text-[#1f2937]">Latest: {{ inq.lastMessage }}</p>
              <div class="flex gap-2">
                <a
                  routerLink="/messages"
                  [queryParams]="{ inquiryId: inq.id }"
                  class="gc-pill-outline"
                >
                  Open &amp; Reply
                </a>
              </div>
            </div>
          } @empty {
            <div class="p-8 text-center rounded-2xl border border-[var(--gc-border)]">
              <h3 class="m-0 text-base font-bold">No buyer/seller conversations yet</h3>
              <p class="text-sm text-[var(--gc-text-secondary)] mt-1">
                Open any listing and click <strong>Contact Seller</strong> to start a conversation.
              </p>
            </div>
          }
        </div>
      } @else if (tab() === 'searches') {
        <div class="flex flex-col gap-3">
          @for (s of savedSearches(); track s.id) {
            <div class="p-4 rounded-xl border border-[var(--gc-border)] flex items-center justify-between gap-3 flex-wrap">
              <div>
                <div class="font-semibold text-sm">{{ s.label }}</div>
                <div class="text-xs text-[var(--gc-text-secondary)]">
                  Category: {{ s.category === 'all' ? 'All' : formatLabel(s.category) }} ·
                  Distance: {{ s.distanceKm === 'all' ? 'All Goa' : s.distanceKm + ' km' }} ·
                  Sort: {{ formatLabel(s.sortBy) }}
                  @if (s.discountedOnly) { · Discounted only }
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
        <!-- Horizontal Filter Pill Bar -->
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

          <button
            type="button"
            class="pill-toggle"
            [class.active]="discountedOnly()"
            (click)="discountedOnly.set(!discountedOnly())"
          >
            Discounted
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

        <!-- Product Card Grid -->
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
                    @let ph = getPlaceholderMeta(item.category, item.isFree);
                    <div class="prod-placeholder" [style.background]="ph.bg" [style.color]="ph.fg">
                      <span class="ph-bubble">
                        <mat-icon>{{ ph.icon }}</mat-icon>
                      </span>
                      <span class="ph-label">{{ ph.label }}</span>
                    </div>
                  }

                  @if (discountPct(item) > 0) {
                    <span class="discount-badge">{{ discountPct(item) }}% OFF</span>
                  } @else if (isNewListing(item.createdAt)) {
                    <span class="new-badge">New</span>
                  }
                  @if (item.isFree) {
                    <span class="free-badge">Free</span>
                  }
                  @if (isExpired(item)) {
                    <span class="status-overlay">Expired</span>
                  } @else if (item.status !== 'active') {
                    <span class="status-overlay">{{ item.status }}</span>
                  }
                </a>

                <div class="card-meta">
                  <div class="flex items-center justify-between gap-2">
                    <div class="flex items-baseline gap-1.5">
                      <span class="price">{{ community.formatInr(item.priceInr, item.isFree) }}</span>
                      @if (discountPct(item) > 0 && item.originalPriceInr) {
                        <span class="orig-price">{{ community.formatInr(item.originalPriceInr) }}</span>
                      }
                    </div>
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
                    <span> · {{ item.localitySnapshot.name || 'Goa' }}</span>
                  </div>

                  @if (tab() === 'mine' && item.sellerId === auth.user()?.uid) {
                    <div class="flex gap-1.5 mt-2 flex-wrap">
                      <button type="button" class="mini-btn" (click)="startEdit(item)">Edit</button>
                      @if (isExpired(item) || item.status !== 'active') {
                        <button type="button" class="mini-btn" (click)="renewListing(item.id)">Renew</button>
                      } @else {
                        <button type="button" class="mini-btn" (click)="setStatus(item.id, 'reserved')">Reserved</button>
                        <button type="button" class="mini-btn" (click)="setStatus(item.id, 'sold')">Mark Sold</button>
                      }
                      <button type="button" class="mini-btn text-red-700" (click)="deleteOwnListing(item.id)">Delete</button>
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
      .prod-placeholder {
        width: 100%;
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
      }
      .ph-bubble-hero {
        width: 84px;
        height: 84px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.72);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ph-label-hero {
        font-size: 15px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      .mk-wrap { display: flex; flex-direction: column; gap: 12px; }
      .mk-header-row { display: flex; align-items: center; justify-content: space-between; gap: 12px; flex-wrap: wrap; border-bottom: 1px solid var(--gc-border); padding-bottom: 8px; }
      .mk-tabs { display: flex; gap: 18px; flex-wrap: wrap; }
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

      .listing-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(210px, 1fr)); gap: 16px; }
      @media (min-width: 1280px) { .listing-grid { grid-template-columns: repeat(4, minmax(0, 1fr)); } }
      @media (max-width: 560px) { .listing-grid { grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; } .mk-search-input { width: 100%; } }

      .listing-card { display: flex; flex-direction: column; gap: 8px; }
      .img-box { position: relative; aspect-ratio: 1 / 1; border-radius: var(--gc-image-radius, 12px); overflow: hidden; background: #f3f5f4; display: block; border: 1px solid #eef0ee; }
      .prod-img { width: 100%; height: 100%; object-fit: cover; transition: transform 0.2s ease; }
      .img-box:hover .prod-img { transform: scale(1.03); }
      .prod-placeholder {
        width: 100%;
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
      }
      .ph-bubble {
        width: 52px;
        height: 52px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.72);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ph-label {
        font-size: 12px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      .new-badge { position: absolute; left: 8px; bottom: 8px; background: #1f2937; color: #fff; border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 700; }
      .discount-badge { position: absolute; left: 8px; bottom: 8px; background: #b45309; color: #fff; border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 700; }
      .free-badge { position: absolute; left: 8px; top: 8px; background: #16834a; color: #fff; border-radius: 999px; padding: 2px 9px; font-size: 11px; font-weight: 700; }
      .status-overlay { position: absolute; right: 8px; top: 8px; background: rgba(17, 24, 39, 0.85); color: #fff; border-radius: 6px; padding: 2px 7px; font-size: 11px; text-transform: uppercase; font-weight: 700; }
      .card-meta { display: flex; flex-direction: column; gap: 4px; padding: 0 2px; }
      .price { font-size: 20px; line-height: 26px; font-weight: 700; color: var(--gc-text); }
      .orig-price { font-size: 13px; color: #6b7280; text-decoration: line-through; }
      .heart-btn { background: transparent; border: none; padding: 4px; color: #4b5563; cursor: pointer; display: inline-flex; }
      .heart-btn mat-icon { font-size: 20px; width: 20px; height: 20px; }
      .prod-title { font-size: 17px; line-height: 23px; font-weight: 600; color: var(--gc-text); text-decoration: none; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
      .prod-sub { font-size: 14px; line-height: 20px; color: var(--gc-text-secondary); white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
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
  readonly conditions = MARKETPLACE_CONDITIONS;
  readonly contactPreferences = MARKETPLACE_CONTACT_PREFERENCES;
  readonly localityOptions = this.data.allLocalities.filter(
    (l) => l.level === 'taluka' || l.level === 'city_village'
  );

  readonly tab = signal<MarketplaceTab>('all');
  readonly showCreate = signal(false);
  readonly editingListingId = signal<string | null>(null);
  readonly editingExistingMedia = signal<MediaAttachment[]>([]);
  readonly loading = signal(true);
  readonly creating = signal(false);
  readonly listings = signal<WebMarketplaceListing[]>([]);
  readonly inquiries = signal<MarketplaceInquiry[]>([]);
  readonly statusFeedback = signal('');
  readonly createMsg = signal('');

  readonly searchText = signal('');
  readonly categoryFilter = signal<string>('all');
  readonly freeOnly = signal(false);
  readonly discountedOnly = signal(false);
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
  newCondition: MarketplaceCondition | '' = '';
  newContactPreference: MarketplaceContactPreference = 'in_app_inquiry';
  newPrice = 500;
  newOriginalPrice: number | null = null;
  newFree = false;
  newLocalityId = this.data.activeLocalityId();
  newDesc = '';

  readonly filteredListings = computed(() => {
    const activeTab = this.tab();
    if (activeTab === 'searches' || activeTab === 'inquiries') return [];
    const pr = this.priceRange();
    const minPriceInr = pr === 'over_5000' ? 5000 : null;
    const maxPriceInr =
      pr === 'under_500'
        ? 500
        : pr === 'under_2000'
          ? 2000
          : pr === 'under_5000'
            ? 5000
            : null;
    return filterAndSortMarketplaceListings(this.listings(), {
      tab: activeTab,
      currentUserId: this.auth.user()?.uid,
      savedIds: this.savedSet(),
      searchText: this.searchText(),
      category: this.categoryFilter(),
      freeOnly: this.freeOnly(),
      discountedOnly: this.discountedOnly(),
      distanceKm: this.distanceKm(),
      minPriceInr,
      maxPriceInr,
      sortBy: this.sortBy(),
      activeLocalityId: this.data.activeLocalityId(),
    });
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
    const [items, cloudSaved, myInquiries] = await Promise.all([
      this.community.fetchMarketplaceListings(120).catch(() => []),
      this.community.fetchSavedListingIdsCloud().catch(() => []),
      this.community.fetchMarketplaceInquiriesForUser().catch(() => []),
    ]);
    this.listings.set(items);
    this.inquiries.set(myInquiries);
    const localSaved = this.savedSet();
    for (const id of cloudSaved) {
      if (!localSaved.has(id)) {
        this.store.dispatch(WebCacheActions.toggleSavedListing({ listingId: id }));
      }
    }
    this.loading.set(false);
  }

  toggleCreateForm(): void {
    if (this.showCreate() && this.editingListingId()) {
      this.cancelEdit();
      return;
    }
    this.showCreate.set(!this.showCreate());
  }

  startEdit(item: WebMarketplaceListing): void {
    this.editingListingId.set(item.id);
    this.editingExistingMedia.set([...(item.media ?? [])]);
    this.newTitle = item.title;
    this.newDesc = item.description;
    this.newCategory = item.category;
    this.newCondition = item.condition ?? '';
    this.newContactPreference = item.contactPreference ?? 'in_app_inquiry';
    this.newPrice = item.priceInr;
    this.newOriginalPrice = item.originalPriceInr ?? null;
    this.newFree = item.isFree;
    this.newLocalityId = item.localityId;
    this.selectedFiles = [];
    this.photoPreviews.set([]);
    this.createMsg.set('');
    this.showCreate.set(true);
  }

  cancelEdit(): void {
    this.editingListingId.set(null);
    this.editingExistingMedia.set([]);
    this.newTitle = '';
    this.newDesc = '';
    this.newOriginalPrice = null;
    this.newFree = false;
    this.selectedFiles = [];
    this.photoPreviews.set([]);
    this.showCreate.set(false);
  }

  removeExistingMedia(index: number): void {
    this.editingExistingMedia.update((arr) => arr.filter((_, i) => i !== index));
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
      const editId = this.editingListingId();
      if (editId) {
        await this.community.updateMarketplaceListing(editId, {
          title: this.newTitle,
          description: this.newDesc,
          category: this.newCategory,
          priceInr: Number(this.newPrice) || 0,
          originalPriceInr: this.newOriginalPrice ? Number(this.newOriginalPrice) : null,
          isFree: this.newFree,
          condition: this.newCondition || null,
          contactPreference: this.newContactPreference,
          localityId: this.newLocalityId,
          existingMedia: this.editingExistingMedia(),
          newFiles: this.selectedFiles,
        });
        this.statusFeedback.set('Listing updated!');
      } else {
        await this.community.createMarketplaceListing({
          title: this.newTitle,
          description: this.newDesc,
          category: this.newCategory,
          priceInr: Number(this.newPrice) || 0,
          originalPriceInr: this.newOriginalPrice ? Number(this.newOriginalPrice) : null,
          isFree: this.newFree,
          condition: this.newCondition || null,
          contactPreference: this.newContactPreference,
          localityId: this.newLocalityId,
          files: this.selectedFiles,
        });
        this.statusFeedback.set('Listing published!');
      }
      this.cancelEdit();
      this.listings.set(await this.community.fetchMarketplaceListings(120));
    } catch (err) {
      this.createMsg.set(err instanceof Error ? err.message : 'Failed to save listing.');
    } finally {
      this.creating.set(false);
    }
  }

  async renewListing(listingId: string): Promise<void> {
    const nextExpiry = await this.community.renewMarketplaceListing(listingId);
    this.listings.update((rows) =>
      rows.map((r) => (r.id === listingId ? { ...r, status: 'active', expiresAt: nextExpiry } : r))
    );
    this.statusFeedback.set('Listing renewed for 30 more days.');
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

  async deleteOwnListing(listingId: string): Promise<void> {
    await this.community.deleteMarketplaceListing(listingId);
    this.listings.update((rows) => rows.filter((r) => r.id !== listingId));
    this.statusFeedback.set('Listing deleted permanently.');
  }

  async openInquiriesTab(): Promise<void> {
    this.tab.set('inquiries');
    this.inquiries.set(await this.community.fetchMarketplaceInquiriesForUser().catch(() => []));
  }

  private readonly savingListingIds = new Set<string>();

  async toggleSave(listingId: string): Promise<void> {
    if (this.savingListingIds.has(listingId)) return;
    this.savingListingIds.add(listingId);
    const willSave = !this.savedSet().has(listingId);
    this.store.dispatch(WebCacheActions.toggleSavedListing({ listingId }));
    try {
      await this.community.syncSavedListingCloud(listingId, willSave);
    } catch (err) {
      // Roll back optimistic toggle so UI reflects actual persisted state
      this.store.dispatch(WebCacheActions.toggleSavedListing({ listingId }));
      console.warn('[marketplace] Failed to sync saved listing:', listingId, err);
    } finally {
      this.savingListingIds.delete(listingId);
    }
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
      discountedOnly: this.discountedOnly(),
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
    this.discountedOnly.set(entry.discountedOnly);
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
    this.discountedOnly.set(false);
    this.distanceKm.set('all');
    this.priceRange.set('any');
    this.sortBy.set('relevant');
  }

  discountPct(item: WebMarketplaceListing): number {
    return getMarketplaceDiscountPercent(item);
  }

  isExpired(item: WebMarketplaceListing): boolean {
    return isMarketplaceListingExpired(item);
  }

  isNewListing(createdAt: number): boolean {
    return Date.now() - createdAt < 48 * 60 * 60 * 1000;
  }

  distanceLabel(item: WebMarketplaceListing): string {
    const km = this.community.estimateDistanceKm(this.data.activeLocalityId(), item.localityId);
    if (km === null) return '';
    return km === 0 ? 'Nearby' : `${km} km`;
  }

  getPlaceholderMeta(category: string, isFree?: boolean) {
    return getMarketplacePlaceholderMeta(category, isFree);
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
                @let ph = getPlaceholderMeta(listing()!.category, listing()!.isFree);
                <div class="prod-placeholder prod-placeholder-hero" [style.background]="ph.bg" [style.color]="ph.fg">
                  <span class="ph-bubble ph-bubble-hero">
                    <mat-icon style="font-size: 46px; width: 46px; height: 46px;">{{ ph.icon }}</mat-icon>
                  </span>
                  <span class="ph-label ph-label-hero">{{ ph.label }}</span>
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
            <div class="flex items-center justify-between gap-2 flex-wrap">
              <div class="flex items-center gap-2">
                <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-[var(--gc-primary-light)] text-[var(--gc-primary-dark)]">
                  {{ formatLabel(listing()!.category) }}
                </span>
                @if (listing()!.condition) {
                  <span class="px-2.5 py-0.5 rounded-full text-xs bg-[#f3f5f4] text-[#374151]">
                    {{ formatLabel(listing()!.condition!) }}
                  </span>
                }
              </div>
              <span class="text-xs uppercase font-bold text-[var(--gc-text-secondary)]">
                {{ isExpired() ? 'EXPIRED' : listing()!.status }}
              </span>
            </div>

            <div class="flex items-baseline gap-2.5 flex-wrap">
              <div class="text-2xl font-extrabold text-[#111827]">
                {{ community.formatInr(listing()!.priceInr, listing()!.isFree) }}
              </div>
              @if (discountPct() > 0 && listing()!.originalPriceInr) {
                <span class="text-sm line-through text-gray-500">
                  {{ community.formatInr(listing()!.originalPriceInr!) }}
                </span>
                <span class="px-2 py-0.5 rounded-full text-xs font-bold bg-amber-100 text-amber-800">
                  Save {{ discountPct() }}%
                </span>
              }
            </div>
            <h1 class="m-0 text-xl font-bold">{{ listing()!.title }}</h1>
            <div class="text-xs text-[var(--gc-text-secondary)]">
              Posted {{ data.formatRelativeTime(listing()!.createdAt) }} in
              <strong>{{ listing()!.localitySnapshot.name || 'Goa' }}</strong>
              @if (listing()!.expiresAt) {
                <span> · Expires {{ formatDate(listing()!.expiresAt!) }}</span>
              }
            </div>

            <p class="m-0 text-sm leading-relaxed text-[#2b352e] whitespace-pre-wrap">{{ listing()!.description }}</p>

            <div class="p-3 rounded-xl bg-[#f6f8f6] border border-[var(--gc-border)] text-sm">
              Seller:
              <a [routerLink]="['/profile', listing()!.sellerId]" class="font-semibold text-[var(--gc-primary)] no-underline">
                {{ listing()!.sellerSnapshot.displayName || 'Neighbour' }}
              </a>
            </div>

            <div class="flex flex-wrap gap-2 mt-1">
              @if (auth.user()?.uid !== listing()!.sellerId) {
                <button type="button" class="gc-pill-primary" (click)="openContactSeller()">
                  Contact Seller
                </button>
              } @else {
                @if (listing()!.status === 'active') {
                  <button type="button" class="gc-pill-outline" (click)="setStatus('reserved')">Mark Reserved</button>
                  <button type="button" class="gc-pill-outline" (click)="setStatus('sold')">Mark Sold</button>
                } @else {
                  <button type="button" class="gc-pill-outline" (click)="renew()">Renew 30d</button>
                }
              }
              <button type="button" class="gc-pill-outline" (click)="toggleSave()">
                {{ savedSet().has(listing()!.id) ? 'Saved ✓' : 'Save' }}
              </button>
              <button type="button" class="gc-pill-outline" (click)="share()">Share</button>
              <button type="button" class="gc-pill-outline" (click)="reportListing()">Report</button>
            </div>

            @if (inquiryOpen() && auth.user()?.uid !== listing()!.sellerId) {
              <div class="p-3 rounded-xl border border-[var(--gc-border)] bg-[#fafbfa] flex flex-col gap-2">
                <strong class="text-xs">Message {{ listing()!.sellerSnapshot.displayName || 'Seller' }}</strong>
                @if (messages().length > 0) {
                  <div class="flex flex-col gap-1.5 max-h-48 overflow-y-auto">
                    @for (m of messages(); track m.id) {
                      <div class="text-xs p-2 rounded-lg bg-white border border-[var(--gc-border)] flex justify-between gap-2">
                        <span><strong>{{ m.senderName }}:</strong> {{ m.body }}</span>
                        <span class="text-[11px] text-[var(--gc-text-secondary)] shrink-0">{{ data.formatRelativeTime(m.createdAt) }}</span>
                      </div>
                    }
                  </div>
                }
                <div class="flex gap-2">
                  <input
                    class="flex-1 border border-[var(--gc-border)] rounded-lg px-3 py-1.5 text-sm"
                    [(ngModel)]="inquiryMessage"
                    (keyup.enter)="sendInquiry()"
                    placeholder="Hi, is this still available?"
                  />
                  <button type="button" class="gc-pill-primary" [disabled]="sending() || !inquiryMessage.trim()" (click)="sendInquiry()">
                    {{ sending() ? 'Sending...' : 'Send' }}
                  </button>
                </div>
              </div>
            }

            @if (auth.user()?.uid === listing()!.sellerId) {
              <div class="p-3 rounded-xl border border-[var(--gc-border)] bg-[#fafbfa] flex flex-col gap-2">
                <div class="flex items-center justify-between gap-2">
                  <strong class="text-xs">Buyer Messages ({{ sellerInquiries().length }})</strong>
                  <a routerLink="/messages" class="text-xs font-semibold text-[var(--gc-primary)] no-underline">
                    Open Messages Center →
                  </a>
                </div>
                @if (sellerInquiries().length === 0) {
                  <p class="m-0 text-xs text-[var(--gc-text-secondary)]">No buyers have messaged about this listing yet.</p>
                } @else {
                  <div class="flex flex-wrap gap-1.5">
                    @for (inq of sellerInquiries(); track inq.id) {
                      <button
                        type="button"
                        class="px-2.5 py-1 rounded-full text-xs border cursor-pointer"
                        [class.bg-[var(--gc-primary)]]="activeSellerInquiry()?.id === inq.id"
                        [class.text-white]="activeSellerInquiry()?.id === inq.id"
                        [class.bg-white]="activeSellerInquiry()?.id !== inq.id"
                        (click)="selectSellerInquiry(inq)"
                      >
                        {{ inq.buyerSnapshot.displayName }}
                      </button>
                    }
                  </div>
                  @if (activeSellerInquiry(); as thread) {
                    <div class="flex flex-col gap-1.5 max-h-56 overflow-y-auto">
                      @for (m of messages(); track m.id) {
                        <div class="text-xs p-2 rounded-lg bg-white border border-[var(--gc-border)] flex justify-between gap-2">
                          <span><strong>{{ m.senderName }}:</strong> {{ m.body }}</span>
                          <span class="text-[11px] text-[var(--gc-text-secondary)] shrink-0">{{ data.formatRelativeTime(m.createdAt) }}</span>
                        </div>
                      }
                    </div>
                    <div class="flex gap-2">
                      <input
                        class="flex-1 border border-[var(--gc-border)] rounded-lg px-3 py-1.5 text-sm"
                        [(ngModel)]="sellerReplyMessage"
                        (keyup.enter)="sendSellerReply()"
                        placeholder="Reply to {{ thread.buyerSnapshot.displayName }}..."
                      />
                      <button type="button" class="gc-pill-primary" [disabled]="sending() || !sellerReplyMessage.trim()" (click)="sendSellerReply()">
                        {{ sending() ? 'Sending...' : 'Reply' }}
                      </button>
                    </div>
                  }
                }
              </div>
            }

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
      .prod-placeholder {
        width: 100%;
        height: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 10px;
      }
      .ph-bubble-hero {
        width: 84px;
        height: 84px;
        border-radius: 999px;
        background: rgba(255, 255, 255, 0.72);
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ph-label-hero {
        font-size: 15px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 9px 18px; font-size: 13px; font-weight: 600; cursor: pointer; }
      .gc-pill-outline { background: #fff; color: #111827; border: 1px solid var(--gc-border); border-radius: 999px; padding: 9px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
    `,
  ],
})
export class WebListingDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  readonly data = inject(WebDataService);
  readonly community = inject(WebCommunityService);
  readonly auth = inject(WebAuthService);
  private readonly store = inject(Store);

  readonly loading = signal(true);
  readonly listing = signal<WebMarketplaceListing | null>(null);
  readonly selectedPhotoIndex = signal(0);
  readonly feedback = signal('');
  readonly inquiryOpen = signal(false);
  readonly sending = signal(false);
  readonly messages = signal<MarketplaceInquiryMessage[]>([]);
  readonly sellerInquiries = signal<MarketplaceInquiry[]>([]);
  readonly activeSellerInquiry = signal<MarketplaceInquiry | null>(null);
  inquiryMessage = 'Hi! Is this item still available?';
  sellerReplyMessage = '';

  private readonly savedListingIds = this.store.selectSignal(selectSavedListingIds);
  readonly savedSet = computed(() => new Set(this.savedListingIds()));
  readonly activePhoto = computed(() => {
    const l = this.listing();
    if (!l || !l.media.length) return null;
    return l.media[this.selectedPhotoIndex()]?.url ?? l.media[0]?.url ?? null;
  });
  readonly discountPct = computed(() => {
    const l = this.listing();
    return l ? getMarketplaceDiscountPercent(l) : 0;
  });
  readonly isExpired = computed(() => {
    const l = this.listing();
    return l ? isMarketplaceListingExpired(l) : false;
  });

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('listingId') ?? '';
    const requestedInquiryId = this.route.snapshot.queryParamMap.get('inquiry');
    try {
      const item = id ? await this.community.fetchListingById(id) : null;
      this.listing.set(item);
      if (item) {
        this.data.updatePageMeta(item.title, item.description.slice(0, 150));
        const uid = this.auth.user()?.uid;
        if (uid && uid === item.sellerId) {
          const threads = await this.community.fetchMarketplaceInquiriesForListing(item.id);
          this.sellerInquiries.set(threads);
          const initialThread =
            (requestedInquiryId
              ? threads.find((t) => t.id === requestedInquiryId)
              : null) ??
            threads[0] ??
            null;
          if (initialThread) {
            await this.selectSellerInquiry(initialThread);
          }
        } else if (requestedInquiryId && uid) {
          await this.openContactSeller();
        }
      }
    } finally {
      this.loading.set(false);
    }
  }

  async selectSellerInquiry(inq: MarketplaceInquiry): Promise<void> {
    this.activeSellerInquiry.set(inq);
    this.messages.set(await this.community.fetchMarketplaceInquiryMessages(inq.id));
  }

  async sendSellerReply(): Promise<void> {
    const thread = this.activeSellerInquiry();
    if (!thread) return;
    this.sending.set(true);
    this.feedback.set('');
    try {
      await this.community.replyToMarketplaceInquiry(thread.id, this.sellerReplyMessage);
      this.messages.set(await this.community.fetchMarketplaceInquiryMessages(thread.id));
      this.sellerReplyMessage = '';
      this.feedback.set('Reply sent.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Unable to send reply.');
    } finally {
      this.sending.set(false);
    }
  }

  private savingToggle = false;

  async toggleSave(): Promise<void> {
    const l = this.listing();
    if (!l || this.savingToggle) return;
    this.savingToggle = true;
    const willSave = !this.savedSet().has(l.id);
    this.store.dispatch(WebCacheActions.toggleSavedListing({ listingId: l.id }));
    try {
      await this.community.syncSavedListingCloud(l.id, willSave);
    } catch (err) {
      this.store.dispatch(WebCacheActions.toggleSavedListing({ listingId: l.id }));
      this.feedback.set(
        err instanceof Error ? `Could not update saved state: ${err.message}` : 'Could not update saved state.'
      );
    } finally {
      this.savingToggle = false;
    }
  }

  openContactSeller(): void {
    if (!this.auth.isRegistered()) {
      this.feedback.set('Sign in or create an account to message sellers.');
      return;
    }
    const l = this.listing();
    const uid = this.auth.user()?.uid;
    if (l && uid) {
      const inquiryId = `inq_${l.id}_${uid}`.slice(0, 128);
      void this.router.navigate(['/messages'], {
        queryParams: { listingId: l.id, inquiryId },
      });
    }
  }

  async sendInquiry(): Promise<void> {
    const l = this.listing();
    if (!l) return;
    this.sending.set(true);
    try {
      const inq = await this.community.sendMarketplaceInquiry(l, this.inquiryMessage);
      this.inquiryMessage = '';
      void this.router.navigate(['/messages'], { queryParams: { inquiryId: inq.id } });
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Unable to send inquiry.');
    } finally {
      this.sending.set(false);
    }
  }

  async setStatus(status: 'reserved' | 'sold'): Promise<void> {
    const l = this.listing();
    if (!l) return;
    await this.community.updateListingStatus(l.id, status);
    this.listing.set({ ...l, status });
    this.feedback.set(`Listing marked ${status}.`);
  }

  async renew(): Promise<void> {
    const l = this.listing();
    if (!l) return;
    const expiresAt = await this.community.renewMarketplaceListing(l.id);
    this.listing.set({ ...l, status: 'active', expiresAt });
    this.feedback.set('Listing renewed for 30 days.');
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
        targetType: 'marketplaceListing',
        targetId: l.id,
        reason: 'inappropriate_media',
        details: `Marketplace listing report: ${l.title}`,
      });
      this.feedback.set('Listing reported for moderation review.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Report failed.');
    }
  }

  formatDate(ts: number): string {
    return formatIndianDateTime(ts);
  }

  getPlaceholderMeta(category: string, isFree?: boolean) {
    return getMarketplacePlaceholderMeta(category, isFree);
  }

  formatLabel(val: string): string {
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}
