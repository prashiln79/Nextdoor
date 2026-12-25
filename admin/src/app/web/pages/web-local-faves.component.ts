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
import {
  BUSINESS_CLAIM_RELATIONSHIPS,
  BusinessBrandLogoComponent,
  buildBusinessDiscoverySections,
  canUserManageBusiness,
  canUserRecommendBusiness,
  computeBusinessDiscoveryScore,
  formatIndianDateTime,
  getBusinessBrandTheme,
  isBusinessClaimed,
  isBusinessVerified,
  resolveBusinessCoverImage,
  resolveBusinessLogoUrl,
  type BusinessBrandTheme,
  type BusinessCategory,
  type BusinessClaimRelationship,
  type BusinessRecommendation,
  type BusinessUpdateItem,
  type MediaAttachment,
} from '../../shared';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import { WebAuthService } from '../services/web-auth.service';
import {
  BUSINESS_CATEGORIES,
  WebCommunityService,
  type WebBusinessProfile,
} from '../services/web-community.service';
import { WebDataService } from '../services/web-data.service';
import { WebCacheActions } from '../store/web-cache.actions';
import { selectSavedBusinessIds } from '../store/web-cache.selectors';

@Component({
  selector: 'app-web-local-faves',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule, BusinessBrandLogoComponent],
  template: `
    <div class="flex flex-col gap-5">
      <div class="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 class="m-0 text-2xl font-bold">Local Faves &amp; Businesses</h1>
          <p class="m-0 text-sm text-[var(--gc-text-secondary)]">
            Neighbourhood-recommended businesses around {{ data.activeLocality().name }}. Organic Faves only—never paid rankings.
          </p>
        </div>

        <button type="button" class="gc-pill-primary" (click)="showSubmit.set(!showSubmit())">
          <mat-icon style="font-size: 17px; width: 17px; height: 17px;">add_business</mat-icon>
          <span>{{ showSubmit() ? 'Close form' : 'Add a Business' }}</span>
        </button>
      </div>

      @if (!appSettings.featureFlags().businessesEnabled) {
        <div class="p-8 text-center rounded-2xl border border-[var(--gc-border)] bg-white">
          <h2 class="m-0 text-lg font-bold">Local Faves directory is currently disabled</h2>
          <p class="text-sm text-[var(--gc-text-secondary)] mt-1">
            Enable <code>businessesEnabled</code> in Admin Application Settings &amp; Feature Flags to unlock it across Mobile and Web.
          </p>
        </div>
      } @else {

      @if (showSubmit()) {
        <div class="p-4 rounded-2xl border border-[var(--gc-border)] bg-[#fafbfa]">
          @if (!auth.isRegistered()) {
            <div class="flex items-center justify-between flex-wrap gap-3">
              <span class="text-sm">Sign in to add a local business for Admin review.</span>
              <a routerLink="/login" class="gc-pill-primary">Sign in</a>
            </div>
          } @else {
            <h2 class="m-0 mb-1 text-base font-bold">Add a Goa Business</h2>
            <p class="m-0 mb-3 text-xs text-[var(--gc-text-secondary)]">
              New listings start pending and unverified until approved by moderation. Only verified businesses show a Verified badge.
            </p>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3 mb-3">
              <input class="ctrl" [(ngModel)]="bizName" placeholder="Business name" />
              <select class="ctrl" [(ngModel)]="bizCategory">
                @for (cat of categories; track cat) {
                  <option [value]="cat">{{ formatLabel(cat) }}</option>
                }
              </select>
              <select class="ctrl" [(ngModel)]="bizLocalityId">
                @for (loc of localityOptions; track loc.id) {
                  <option [value]="loc.id">{{ loc.name }}</option>
                }
              </select>
              <input class="ctrl" [(ngModel)]="bizAddress" placeholder="Public street / landmark address" />
              <input class="ctrl" [(ngModel)]="bizArea" placeholder="Service area (e.g. Panaji &amp; Taleigao)" />
              <input class="ctrl" [(ngModel)]="bizHours" placeholder="Opening hours (e.g. Mon-Sat 9am-8pm)" />
              <input class="ctrl" [(ngModel)]="bizPhone" placeholder="Public contact phone (optional)" />
              <input class="ctrl" [(ngModel)]="bizWebsite" placeholder="Website URL https://..." />
              <input class="ctrl" [(ngModel)]="bizServicesText" placeholder="Services (comma-separated, e.g. AC Repair, Wiring)" />
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 mb-3 p-3 rounded-xl bg-white border border-[var(--gc-border)]">
              <div>
                <label class="text-xs font-semibold block mb-1">Private Owner Email (not shown publicly)</label>
                <input class="ctrl" [(ngModel)]="bizPrivateEmail" placeholder="owner@example.com" />
              </div>
              <div>
                <label class="text-xs font-semibold block mb-1">Private Owner Phone (not shown publicly)</label>
                <input class="ctrl" [(ngModel)]="bizPrivatePhone" placeholder="+91 ..." />
              </div>
            </div>
            <textarea class="ctrl mb-3" rows="2" [(ngModel)]="bizDesc" placeholder="What does this business offer?"></textarea>
            <div class="flex items-center justify-between flex-wrap gap-3">
              <div class="flex items-center gap-3 flex-wrap text-xs">
                <label>Logo: <input type="file" accept="image/*" (change)="onLogoPicked($event)" /></label>
                <label>Cover: <input type="file" accept="image/*" (change)="onCoverPicked($event)" /></label>
                <label>Gallery: <input type="file" accept="image/*" multiple (change)="onGalleryPicked($event)" /></label>
              </div>
              <button type="button" class="gc-pill-primary" [disabled]="submitting()" (click)="submitBusiness()">
                {{ submitting() ? 'Submitting...' : 'Submit for review' }}
              </button>
            </div>
            @if (submitMsg()) {
              <p class="mt-2 mb-0 text-xs text-[var(--gc-primary-dark)]">{{ submitMsg() }}</p>
            }
          }
        </div>
      }

      <!-- Search + Category Chips -->
      <div class="flex flex-wrap gap-2 items-center">
        <input
          class="search-input"
          [ngModel]="searchText()"
          (ngModelChange)="searchText.set($event)"
          placeholder="Search businesses, services or localities..."
        />
        <button type="button" class="cat-chip" [class.active]="categoryFilter() === 'all'" (click)="categoryFilter.set('all')">
          Discovery sections
        </button>
        @for (cat of categories; track cat) {
          <button type="button" class="cat-chip" [class.active]="categoryFilter() === cat" (click)="categoryFilter.set(cat)">
            {{ formatLabel(cat) }}
          </button>
        }
      </div>

      @if (loading()) {
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          @for (i of [1, 2, 3]; track i) {
            <div class="h-44 rounded-2xl bg-[#eef2ee]"></div>
          }
        </div>
      } @else if (hasActiveFilter()) {
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          @for (biz of filteredBusinesses(); track biz.id) {
            <a [routerLink]="['/local-faves', biz.id]" class="biz-card">
              <div class="biz-cover" [style.background]="brandGradient(biz)">
                @if (coverImage(biz); as cover) {
                  <img [src]="cover" [alt]="biz.name" class="w-full h-full object-cover" loading="lazy" />
                } @else if (brandTheme(biz).brandId) {
                  <div class="biz-cover-brand" [style.color]="brandTheme(biz).heroTextHex">
                    <app-business-brand-logo [theme]="brandTheme(biz)" [size]="42" />
                    <span>{{ brandTheme(biz).brandName }}</span>
                  </div>
                } @else {
                  <div class="biz-cover-brand" [style.color]="brandTheme(biz).accentHex">
                    <mat-icon>{{ brandTheme(biz).materialIcon }}</mat-icon>
                    <span>{{ brandTheme(biz).categoryLabel }}</span>
                  </div>
                }
              </div>
              <div class="biz-card-body">
                <div class="flex items-start gap-3">
                  @if (logoImage(biz); as logo) {
                    <div
                      class="logo-box"
                      [style.background]="brandTheme(biz).tintHex"
                      [style.borderColor]="brandTheme(biz).borderHex"
                    >
                      <img [src]="logo" [alt]="biz.name" class="w-full h-full object-cover" />
                    </div>
                  } @else {
                    <app-business-brand-logo [theme]="brandTheme(biz)" [size]="46" />
                  }
                  <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-1.5 flex-wrap">
                      <h2 class="m-0 text-base font-bold truncate text-[#111827]">{{ biz.name }}</h2>
                      @if (isVerified(biz)) {
                        <span class="verified-pill">Verified</span>
                      }
                      @if (isClaimed(biz)) {
                        <span class="claimed-pill">Claimed</span>
                      }
                    </div>
                    <div class="text-xs text-[var(--gc-text-secondary)]">
                      {{ formatLabel(biz.category) }} · {{ biz.localitySnapshot?.name || biz.serviceAreaText }}
                    </div>
                  </div>
                </div>
                <p class="m-0 text-sm text-[#2b352e] line-clamp-2">{{ biz.description }}</p>
                <div class="mt-auto pt-2 border-t border-[var(--gc-border)] flex items-center justify-between text-xs font-semibold">
                  <span class="text-[var(--gc-primary-dark)]">♥ {{ biz.recommendationCount }} Neighbour Faves</span>
                  <span class="text-[var(--gc-primary)]">View Details →</span>
                </div>
              </div>
            </a>
          } @empty {
            <div class="col-span-full p-8 text-center rounded-2xl border border-[var(--gc-border)]">
              <h3 class="m-0 text-base font-bold">No businesses match your search</h3>
              <p class="text-sm text-[var(--gc-text-secondary)] mt-1">Try another category or add a local favourite above.</p>
            </div>
          }
        </div>
      } @else {
        <!-- Discovery Sections -->
        <div class="flex flex-col gap-6">
          @for (sec of discoverySections(); track sec.key) {
            <section class="flex flex-col gap-3">
              <div>
                <h2 class="m-0 text-lg font-bold">{{ sec.title }}</h2>
                <p class="m-0 text-xs text-[var(--gc-text-secondary)]">{{ sec.subtitle }}</p>
              </div>
              <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                @for (biz of sec.businesses; track biz.id) {
                  <a [routerLink]="['/local-faves', biz.id]" class="biz-card">
                    <div class="biz-cover" [style.background]="brandGradient(biz)">
                      @if (coverImage(biz); as cover) {
                        <img [src]="cover" [alt]="biz.name" class="w-full h-full object-cover" loading="lazy" />
                      } @else if (brandTheme(biz).brandId) {
                        <div class="biz-cover-brand" [style.color]="brandTheme(biz).heroTextHex">
                          <app-business-brand-logo [theme]="brandTheme(biz)" [size]="42" />
                          <span>{{ brandTheme(biz).brandName }}</span>
                        </div>
                      } @else {
                        <div class="biz-cover-brand" [style.color]="brandTheme(biz).accentHex">
                          <mat-icon>{{ brandTheme(biz).materialIcon }}</mat-icon>
                          <span>{{ brandTheme(biz).categoryLabel }}</span>
                        </div>
                      }
                    </div>
                    <div class="biz-card-body">
                      <div class="flex items-start gap-3">
                        @if (logoImage(biz); as logo) {
                          <div
                            class="logo-box"
                            [style.background]="brandTheme(biz).tintHex"
                            [style.borderColor]="brandTheme(biz).borderHex"
                          >
                            <img [src]="logo" [alt]="biz.name" class="w-full h-full object-cover" />
                          </div>
                        } @else {
                          <app-business-brand-logo [theme]="brandTheme(biz)" [size]="46" />
                        }
                        <div class="flex-1 min-w-0">
                          <div class="flex items-center gap-1.5 flex-wrap">
                            <h3 class="m-0 text-base font-bold truncate text-[#111827]">{{ biz.name }}</h3>
                            @if (isVerified(biz)) {
                              <span class="verified-pill">Verified</span>
                            }
                          </div>
                          <div class="text-xs text-[var(--gc-text-secondary)]">
                            {{ formatLabel(biz.category) }} · {{ biz.localitySnapshot?.name || biz.serviceAreaText }}
                          </div>
                        </div>
                      </div>
                      <p class="m-0 text-sm text-[#2b352e] line-clamp-2">{{ biz.description }}</p>
                      <div class="mt-auto pt-2 border-t border-[var(--gc-border)] flex items-center justify-between text-xs font-semibold">
                        <span class="text-[var(--gc-primary-dark)]">♥ {{ biz.recommendationCount }} Faves</span>
                        <span class="text-[var(--gc-primary)]">Open Business Page →</span>
                      </div>
                    </div>
                  </a>
                }
              </div>
            </section>
          } @empty {
            <div class="p-8 text-center rounded-2xl border border-[var(--gc-border)]">
              <h3 class="m-0 text-base font-bold">No active businesses yet</h3>
              <p class="text-sm text-[var(--gc-text-secondary)] mt-1">Be the first to submit a Goa business above.</p>
            </div>
          }
        </div>
      }
      }
    </div>
  `,
  styles: [
    `
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; display: inline-flex; align-items: center; gap: 6px; cursor: pointer; text-decoration: none; }
      .search-input { min-width: 240px; flex: 1; max-width: 360px; border: 1px solid var(--gc-border); border-radius: 999px; padding: 8px 14px; font-size: 13px; background: #fff; }
      .cat-chip { border: 1px solid var(--gc-border); background: #fff; color: #374151; border-radius: 999px; padding: 6px 12px; font-size: 12px; font-weight: 600; cursor: pointer; }
      .cat-chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }
      .ctrl { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 8px 10px; font-size: 13px; font-family: inherit; background: #fff; }
      .biz-card { background: #fff; border: 1px solid var(--gc-border); border-radius: 16px; overflow: hidden; display: flex; flex-direction: column; text-decoration: none; color: inherit; transition: border-color 0.15s ease; }
      .biz-card:hover { border-color: var(--gc-primary); }
      .biz-cover { width: 100%; height: 112px; display: flex; align-items: center; justify-content: center; overflow: hidden; border-bottom: 1px solid var(--gc-border); }
      .biz-cover-brand { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; font-size: 11px; font-weight: 700; letter-spacing: 0.02em; }
      .biz-cover-brand mat-icon { font-size: 28px; width: 28px; height: 28px; }
      .biz-card-body { padding: 14px 16px 16px; display: flex; flex-direction: column; gap: 10px; flex: 1; }
      .logo-box { width: 46px; height: 46px; border-radius: 12px; overflow: hidden; border: 1px solid transparent; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
      .monogram { font-size: 15px; font-weight: 800; letter-spacing: 0.03em; }
      .verified-pill { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: #dcfce7; color: #166534; }
      .claimed-pill { font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 999px; background: #eff6ff; color: #1e40af; }
    `,
  ],
})
export class WebLocalFavesComponent implements OnInit {
  readonly auth = inject(WebAuthService);
  readonly appSettings = inject(WebAppSettingsService);
  readonly data = inject(WebDataService);
  readonly community = inject(WebCommunityService);
  private readonly store = inject(Store);

  readonly categories = BUSINESS_CATEGORIES;
  readonly localityOptions = this.data.allLocalities.filter(
    (l) => l.level === 'taluka' || l.level === 'city_village'
  );

  readonly loading = signal(true);
  readonly showSubmit = signal(false);
  readonly submitting = signal(false);
  readonly submitMsg = signal('');
  readonly searchText = signal('');
  readonly categoryFilter = signal<string>('all');
  readonly businesses = signal<WebBusinessProfile[]>([]);

  readonly savedBusinessIds = this.store.selectSignal(selectSavedBusinessIds);
  readonly savedSet = computed(() => new Set(this.savedBusinessIds()));

  bizName = '';
  bizCategory: BusinessCategory = 'restaurants';
  bizLocalityId = this.data.activeLocalityId();
  bizAddress = '';
  bizArea = '';
  bizHours = '';
  bizPhone = '';
  bizWebsite = '';
  bizServicesText = '';
  bizPrivateEmail = '';
  bizPrivatePhone = '';
  bizDesc = '';
  logoFile: File | null = null;
  coverFile: File | null = null;
  galleryFiles: File[] = [];

  readonly hasActiveFilter = computed(
    () => this.searchText().trim().length > 0 || this.categoryFilter() !== 'all'
  );

  readonly discoverySections = computed(() =>
    buildBusinessDiscoverySections(
      this.businesses(),
      this.data.activeLocalityId()
    )
  );

  readonly filteredBusinesses = computed(() => {
    const q = this.searchText().trim().toLowerCase();
    const cat = this.categoryFilter();
    const activeLoc = this.data.activeLocalityId();
    return this.businesses()
      .filter((b) => {
        if (cat !== 'all' && b.category !== cat) return false;
        if (!q) return true;
        const servicesHay = (b.services ?? []).join(' ');
        const hay = `${b.name} ${b.description} ${b.serviceAreaText} ${b.address ?? ''} ${servicesHay} ${b.category} ${b.localitySnapshot?.name ?? ''}`.toLowerCase();
        return hay.includes(q);
      })
      .sort(
        (a, b) =>
          computeBusinessDiscoveryScore(b, activeLoc) -
          computeBusinessDiscoveryScore(a, activeLoc)
      );
  });

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta(
      'Local Faves & Businesses',
      `Neighbourhood-recommended services and shops near ${this.data.activeLocality().name}, Goa.`
    );
    await this.appSettings.refresh();
    if (!this.appSettings.featureFlags().businessesEnabled) {
      this.loading.set(false);
      return;
    }
    this.businesses.set(await this.community.fetchBusinesses(120).catch(() => []));
    this.loading.set(false);
  }

  onLogoPicked(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.logoFile = input?.files?.[0] ?? null;
  }

  onCoverPicked(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.coverFile = input?.files?.[0] ?? null;
  }

  onGalleryPicked(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.galleryFiles = input?.files ? Array.from(input.files).slice(0, 6) : [];
  }

  async submitBusiness(): Promise<void> {
    if (this.bizName.trim().length < 2) {
      this.submitMsg.set('Enter a valid business name.');
      return;
    }
    this.submitting.set(true);
    this.submitMsg.set('');
    try {
      await this.community.createBusinessSubmission({
        name: this.bizName,
        category: this.bizCategory,
        description: this.bizDesc,
        serviceAreaText: this.bizArea,
        address: this.bizAddress,
        localityId: this.bizLocalityId,
        contactPhone: this.bizPhone,
        websiteUrl: this.bizWebsite,
        openingHours: this.bizHours,
        services: this.bizServicesText
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        ownerEmail: this.bizPrivateEmail,
        ownerPhone: this.bizPrivatePhone,
        logoFile: this.logoFile,
        coverFile: this.coverFile,
        galleryFiles: this.galleryFiles,
      });
      this.bizName = '';
      this.bizDesc = '';
      this.bizArea = '';
      this.bizAddress = '';
      this.bizServicesText = '';
      this.bizPrivateEmail = '';
      this.bizPrivatePhone = '';
      this.logoFile = null;
      this.coverFile = null;
      this.galleryFiles = [];
      this.submitMsg.set(
        'Submitted! Pending Admin approval—only verified businesses receive a Verified badge.'
      );
    } catch (err) {
      this.submitMsg.set(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      this.submitting.set(false);
    }
  }

  isVerified(biz: WebBusinessProfile): boolean {
    return isBusinessVerified(biz);
  }

  isClaimed(biz: WebBusinessProfile): boolean {
    return isBusinessClaimed(biz);
  }

  brandTheme(biz: WebBusinessProfile): BusinessBrandTheme {
    return getBusinessBrandTheme(biz.category, biz.name);
  }

  brandGradient(biz: WebBusinessProfile): string {
    const t = this.brandTheme(biz);
    return `linear-gradient(135deg, ${t.heroStartHex} 0%, ${t.heroEndHex} 100%)`;
  }

  coverImage(biz: WebBusinessProfile): string | null {
    return resolveBusinessCoverImage(biz);
  }

  logoImage(biz: WebBusinessProfile): string | null {
    return resolveBusinessLogoUrl(biz);
  }

  toggleBookmark(id: string): void {
    this.store.dispatch(WebCacheActions.toggleSavedBusiness({ businessId: id }));
  }

  formatLabel(val: string): string {
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}

@Component({
  selector: 'app-web-business-detail',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule, BusinessBrandLogoComponent],
  template: `
    <div class="max-w-4xl flex flex-col gap-5">
      <a routerLink="/local-faves" class="text-sm font-semibold text-[var(--gc-primary)] no-underline">
        ← Back to Local Faves &amp; Businesses
      </a>

      @if (loading()) {
        <div class="h-64 rounded-2xl bg-[#eef2ee]"></div>
      } @else if (!business()) {
        <div class="p-6 rounded-2xl border border-[var(--gc-border)] bg-white">
          <h1 class="m-0 text-xl font-bold">Business not found</h1>
          <p class="text-sm text-[var(--gc-text-secondary)]">This business may be pending review or unavailable.</p>
        </div>
      } @else {
        <!-- Hero Cover + Business Header -->
        <div class="rounded-2xl border border-[var(--gc-border)] bg-white overflow-hidden">
          <div class="h-48 w-full flex items-center justify-center overflow-hidden" [style.background]="detailBrandGradient()">
            @if (detailCoverUrl(); as cover) {
              <img [src]="cover" [alt]="business()!.name" class="w-full h-full object-cover" />
            } @else if (detailTheme().brandId) {
              <div class="flex flex-col items-center gap-2" [style.color]="detailTheme().heroTextHex">
                <app-business-brand-logo [theme]="detailTheme()" [size]="56" />
                <span class="text-xs font-bold uppercase tracking-wide">{{ detailTheme().brandName }} · Goa Connect Local Fave</span>
              </div>
            } @else {
              <div class="flex flex-col items-center gap-1" [style.color]="detailTheme().accentHex">
                <mat-icon style="font-size: 44px; width: 44px; height: 44px;">{{ detailTheme().materialIcon }}</mat-icon>
                <span class="text-xs font-bold uppercase tracking-wide">{{ detailTheme().categoryLabel }} · Goa Connect Local Fave</span>
              </div>
            }
          </div>
          <div class="p-5 flex flex-col gap-4">
            <div class="flex items-start justify-between gap-3 flex-wrap">
              <div class="flex items-center gap-3">
                @if (detailLogoUrl(); as logo) {
                  <div
                    class="w-16 h-16 rounded-2xl overflow-hidden flex items-center justify-center border"
                    [style.background]="detailTheme().tintHex"
                    [style.borderColor]="detailTheme().borderHex"
                  >
                    <img [src]="logo" [alt]="business()!.name" class="w-full h-full object-cover" />
                  </div>
                } @else {
                  <app-business-brand-logo [theme]="detailTheme()" [size]="64" />
                }
                <div>
                  <div class="flex items-center gap-2 flex-wrap">
                    <h1 class="m-0 text-2xl font-bold">{{ business()!.name }}</h1>
                    @if (isVerified()) {
                      <span class="px-2.5 py-0.5 rounded-full text-xs font-bold bg-green-100 text-green-800">Verified</span>
                    } @else {
                      <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-700">Unverified</span>
                    }
                    <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-50 text-blue-800">
                      {{ isClaimed() ? 'Claimed Business' : (business()!.claimedStatus === 'claim_pending' ? 'Claim Pending' : 'Unclaimed') }}
                    </span>
                  </div>
                  <div class="text-sm text-[var(--gc-text-secondary)] mt-0.5">
                    {{ formatLabel(business()!.category) }} · {{ business()!.localitySnapshot?.name || business()!.serviceAreaText }} ·
                    <strong class="text-[var(--gc-primary-dark)]">♥ {{ business()!.recommendationCount }} Neighbour Faves</strong>
                  </div>
                </div>
              </div>

              <div class="flex flex-wrap gap-2">
                @if (canRecommend()) {
                  <button type="button" class="gc-pill-primary" (click)="showRecommendBox.set(!showRecommendBox())">
                    {{ myRecommendation() ? 'Update my Fave' : 'Recommend / Fave' }}
                  </button>
                } @else if (isManager()) {
                  <button type="button" class="gc-pill-outline" (click)="openEditMode()">Manage Profile</button>
                }
                @if (!isClaimed() && auth.isRegistered()) {
                  <button type="button" class="gc-pill-outline" (click)="showClaimBox.set(!showClaimBox())">
                    Claim Business
                  </button>
                }
                <button type="button" class="gc-pill-outline" (click)="reportBusiness()">Report Business</button>
              </div>
            </div>

            @if (feedback()) {
              <p class="m-0 text-xs font-semibold text-[var(--gc-primary-dark)]">{{ feedback() }}</p>
            }

            <!-- Public Details Grid -->
            <p class="m-0 text-sm leading-relaxed text-[#2b352e]">{{ business()!.description }}</p>

            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm bg-[#f8faf8] p-4 rounded-xl border border-[var(--gc-border)]">
              <div><strong>Location &amp; Address:</strong> {{ business()!.address || business()!.serviceAreaText }}</div>
              <div><strong>Hours:</strong> {{ business()!.openingHours || 'Not listed' }}</div>
              <div>
                <strong>Public Phone:</strong>
                @if (business()!.contactPhone) {
                  <a [href]="'tel:' + business()!.contactPhone" class="text-[var(--gc-primary)] no-underline ml-1">
                    {{ business()!.contactPhone }}
                  </a>
                } @else {
                  <span class="ml-1 text-[var(--gc-text-secondary)]">Not provided</span>
                }
              </div>
              <div>
                <strong>Website:</strong>
                @if (business()!.websiteUrl) {
                  <a [href]="business()!.websiteUrl!" target="_blank" rel="noopener noreferrer" class="text-[var(--gc-primary)] ml-1">
                    Visit website
                  </a>
                } @else {
                  <span class="ml-1 text-[var(--gc-text-secondary)]">Not provided</span>
                }
              </div>
            </div>

            @if ((business()!.services?.length ?? 0) > 0) {
              <div class="flex flex-wrap gap-2">
                @for (srv of business()!.services!; track srv) {
                  <span class="px-3 py-1 rounded-full text-xs bg-[#eef2ee] font-medium">{{ srv }}</span>
                }
              </div>
            }

            @if ((business()!.gallery?.length ?? 0) > 0) {
              <div class="grid grid-cols-2 md:grid-cols-4 gap-2">
                @for (photo of business()!.gallery!; track photo.mediaId) {
                  <img [src]="photo.url" [alt]="business()!.name" class="w-full h-28 object-cover rounded-xl border border-[var(--gc-border)]" />
                }
              </div>
            }
          </div>
        </div>

        <!-- Recommend / Fave Drawer -->
        @if (showRecommendBox() && canRecommend()) {
          <div class="p-4 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-3">
            <h2 class="m-0 text-base font-bold">
              {{ myRecommendation() ? 'Update your recommendation' : 'Recommend ' + business()!.name + ' to neighbours' }}
            </h2>
            <textarea
              class="ctrl"
              rows="2"
              [(ngModel)]="recNote"
              placeholder="Optional: tell neighbours why you recommend this business..."
            ></textarea>
            <div class="flex gap-2">
              <button type="button" class="gc-pill-primary" [disabled]="savingRec()" (click)="submitRecommendation()">
                {{ savingRec() ? 'Saving...' : 'Save Fave' }}
              </button>
              @if (myRecommendation()) {
                <button type="button" class="gc-pill-outline text-red-700" (click)="removeMyRecommendation()">
                  Remove Fave
                </button>
              }
            </div>
          </div>
        }

        <!-- Claim Business Ownership Drawer -->
        @if (showClaimBox()) {
          <div class="p-4 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-3">
            <h2 class="m-0 text-base font-bold">Claim Ownership of {{ business()!.name }}</h2>
            <p class="m-0 text-xs text-[var(--gc-text-secondary)]">
              Claims require Admin review and proof uploaded to private R2 storage. Submitting a claim does not grant immediate verification.
            </p>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              <select class="ctrl" [(ngModel)]="claimRelationship">
                @for (rel of claimRelationships; track rel) {
                  <option [value]="rel">{{ formatLabel(rel) }}</option>
                }
              </select>
              <input class="ctrl" [(ngModel)]="claimPhone" placeholder="Business phone for verification" />
              <input class="ctrl" [(ngModel)]="claimEmail" placeholder="Business email for verification" />
            </div>
            <textarea class="ctrl" rows="2" [(ngModel)]="claimNotes" placeholder="Role / GST or trade license reference..."></textarea>
            <div class="flex items-center justify-between flex-wrap gap-3">
              <label class="text-xs">Verification Proof (JPG/PNG/PDF): <input type="file" accept="image/*,.pdf" (change)="onProofPicked($event)" /></label>
              <button type="button" class="gc-pill-primary" [disabled]="submittingClaim()" (click)="submitClaim()">
                {{ submittingClaim() ? 'Uploading & Submitting...' : 'Submit Claim' }}
              </button>
            </div>
          </div>
        }

        <!-- Manage Profile Drawer (for Owner / Claimed Rep) -->
        @if (showEditBox() && isManager()) {
          <div class="p-4 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-3">
            <h2 class="m-0 text-base font-bold">Manage Public Business Profile</h2>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input class="ctrl" [(ngModel)]="editName" placeholder="Business name" />
              <input class="ctrl" [(ngModel)]="editAddress" placeholder="Address" />
              <input class="ctrl" [(ngModel)]="editPhone" placeholder="Public phone" />
              <input class="ctrl" [(ngModel)]="editHours" placeholder="Opening hours" />
              <input class="ctrl" [(ngModel)]="editWebsite" placeholder="Website URL" />
              <input class="ctrl" [(ngModel)]="editServices" placeholder="Services (comma-separated)" />
            </div>
            <div class="flex items-center gap-4 flex-wrap text-xs">
              <label>Update Logo: <input type="file" accept="image/*" (change)="onEditLogoPicked($event)" /></label>
              <label>Update Cover: <input type="file" accept="image/*" (change)="onEditCoverPicked($event)" /></label>
              <label>Add Gallery Photos: <input type="file" accept="image/*" multiple (change)="onEditGalleryPicked($event)" /></label>
            </div>
            <textarea class="ctrl" rows="2" [(ngModel)]="editDesc"></textarea>
            <div class="flex justify-end gap-2">
              <button type="button" class="gc-pill-outline" (click)="showEditBox.set(false)">Cancel</button>
              <button type="button" class="gc-pill-primary" (click)="saveProfileEdits()">Save Public Profile</button>
            </div>
          </div>
        }

        <!-- Business Updates -->
        <div class="p-5 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="m-0 text-base font-bold">Business Updates ({{ updates().length }})</h2>
          </div>
          @if (isManager()) {
            <div class="flex flex-col gap-2 p-3 rounded-xl bg-[#f8faf8] border border-[var(--gc-border)]">
              <input class="ctrl" [(ngModel)]="updateTitle" placeholder="Announcement title (e.g. Weekend timings / New clinic hours)" />
              <textarea class="ctrl" rows="2" [(ngModel)]="updateBody" placeholder="Share an update with Goa neighbours..."></textarea>
              <div class="flex justify-end">
                <button type="button" class="gc-pill-primary" (click)="publishBusinessUpdate()">Post Update</button>
              </div>
            </div>
          }
          @for (upd of updates(); track upd.id) {
            <div class="p-3 rounded-xl border border-[var(--gc-border)]">
              <div class="flex items-center justify-between text-xs text-[var(--gc-text-secondary)]">
                <strong class="text-sm text-[#111827]">{{ upd.title }}</strong>
                <span>{{ formatTime(upd.createdAt) }}</span>
              </div>
              <p class="m-0 mt-1 text-sm text-[#2b352e]">{{ upd.body }}</p>
            </div>
          } @empty {
            <p class="m-0 text-sm text-[var(--gc-text-secondary)]">No updates posted by this business yet.</p>
          }
        </div>

        <!-- Neighbour Recommendations List -->
        <div class="p-5 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-3">
          <h2 class="m-0 text-base font-bold">Neighbour Recommendations ({{ recommendations().length }})</h2>
          @for (rec of recommendations(); track rec.id) {
            <div class="p-3 rounded-xl border border-[var(--gc-border)] flex flex-col gap-1.5">
              <div class="flex items-center justify-between gap-2">
                <div class="text-sm font-semibold">
                  {{ rec.userSnapshot.displayName }}
                  <span class="text-xs font-normal text-[var(--gc-text-secondary)]">
                    · {{ rec.localitySnapshot.name }} · {{ data.formatRelativeTime(rec.updatedAt) }}
                  </span>
                </div>
                <button type="button" class="text-xs text-[var(--gc-text-secondary)] bg-transparent border-none cursor-pointer" (click)="reportRecommendation(rec)">
                  Report
                </button>
              </div>
              @if (rec.note) {
                <p class="m-0 text-sm text-[#2b352e]">{{ rec.note }}</p>
              } @else {
                <p class="m-0 text-xs italic text-[var(--gc-text-secondary)]">Recommended as a Local Fave</p>
              }
            </div>
          } @empty {
            <p class="m-0 text-sm text-[var(--gc-text-secondary)]">No written recommendations yet—be the first neighbour to Fave this business.</p>
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; }
      .gc-pill-outline { background: #fff; color: #111827; border: 1px solid var(--gc-border); border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
      .ctrl { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 8px 10px; font-size: 13px; font-family: inherit; background: #fff; }
    `,
  ],
})
export class WebBusinessDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  readonly data = inject(WebDataService);
  readonly community = inject(WebCommunityService);
  readonly auth = inject(WebAuthService);

  readonly loading = signal(true);
  readonly business = signal<WebBusinessProfile | null>(null);
  readonly recommendations = signal<BusinessRecommendation[]>([]);
  readonly updates = signal<BusinessUpdateItem[]>([]);
  readonly feedback = signal('');

  readonly showRecommendBox = signal(false);
  readonly savingRec = signal(false);
  readonly showClaimBox = signal(false);
  readonly submittingClaim = signal(false);
  readonly showEditBox = signal(false);

  recNote = '';
  readonly claimRelationships = BUSINESS_CLAIM_RELATIONSHIPS;
  claimRelationship: BusinessClaimRelationship = 'owner';
  claimPhone = '';
  claimEmail = '';
  claimNotes = '';
  claimProofFile: File | null = null;

  editName = '';
  editAddress = '';
  editPhone = '';
  editHours = '';
  editWebsite = '';
  editServices = '';
  editDesc = '';
  editLogoFile: File | null = null;
  editCoverFile: File | null = null;
  editGalleryFiles: File[] = [];

  updateTitle = '';
  updateBody = '';

  readonly myRecommendation = computed(() => {
    const uid = this.auth.user()?.uid;
    if (!uid) return null;
    return this.recommendations().find((r) => r.userId === uid) ?? null;
  });

  readonly isVerified = computed(() => {
    const b = this.business();
    return b ? isBusinessVerified(b) : false;
  });

  readonly isClaimed = computed(() => {
    const b = this.business();
    return b ? isBusinessClaimed(b) : false;
  });

  readonly canRecommend = computed(() => {
    const b = this.business();
    const uid = this.auth.user()?.uid;
    return b ? canUserRecommendBusiness(b, uid) : false;
  });

  readonly isManager = computed(() => {
    const b = this.business();
    const uid = this.auth.user()?.uid;
    return b ? canUserManageBusiness(b, uid) : false;
  });

  detailTheme(): BusinessBrandTheme {
    const b = this.business();
    return getBusinessBrandTheme(b?.category ?? 'shops', b?.name ?? 'Goa Connect');
  }

  detailBrandGradient(): string {
    const t = this.detailTheme();
    return `linear-gradient(135deg, ${t.heroStartHex} 0%, ${t.heroEndHex} 100%)`;
  }

  detailCoverUrl(): string | null {
    const b = this.business();
    return b ? resolveBusinessCoverImage(b) : null;
  }

  detailLogoUrl(): string | null {
    const b = this.business();
    return b ? resolveBusinessLogoUrl(b) : null;
  }

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('businessId') ?? '';
    try {
      const biz = id ? await this.community.fetchBusinessById(id) : null;
      this.business.set(biz);
      if (biz) {
        this.data.updatePageMeta(biz.name, biz.description.slice(0, 150));
        const [recs, upds] = await Promise.all([
          this.community.fetchBusinessRecommendations(biz.id),
          this.community.fetchBusinessUpdates(biz.id),
        ]);
        this.recommendations.set(recs);
        this.updates.set(upds);
        const mine = recs.find((r) => r.userId === this.auth.user()?.uid);
        if (mine) this.recNote = mine.note;
      }
    } finally {
      this.loading.set(false);
    }
  }

  async submitRecommendation(): Promise<void> {
    const b = this.business();
    if (!b) return;
    this.savingRec.set(true);
    try {
      const res = await this.community.submitBusinessRecommendation(b, this.recNote);
      this.business.set({ ...b, recommendationCount: res.recommendationCount });
      this.recommendations.set(await this.community.fetchBusinessRecommendations(b.id));
      this.showRecommendBox.set(false);
      this.feedback.set('Your Local Fave recommendation has been saved!');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Unable to save recommendation.');
    } finally {
      this.savingRec.set(false);
    }
  }

  async removeMyRecommendation(): Promise<void> {
    const b = this.business();
    if (!b) return;
    const nextCount = await this.community.removeBusinessRecommendation(b);
    this.business.set({ ...b, recommendationCount: nextCount });
    this.recommendations.set(await this.community.fetchBusinessRecommendations(b.id));
    this.recNote = '';
    this.showRecommendBox.set(false);
    this.feedback.set('Recommendation removed.');
  }

  onProofPicked(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.claimProofFile = input?.files?.[0] ?? null;
  }

  async submitClaim(): Promise<void> {
    const b = this.business();
    if (!b) return;
    if (!this.claimProofFile) {
      this.feedback.set('Attach an ownership verification document first.');
      return;
    }
    this.submittingClaim.set(true);
    try {
      await this.community.submitBusinessClaim({
        business: b,
        relationship: this.claimRelationship,
        businessPhone: this.claimPhone,
        businessEmail: this.claimEmail,
        notes: this.claimNotes,
        proofFile: this.claimProofFile,
      });
      this.business.set({ ...b, claimedStatus: 'claim_pending' });
      this.showClaimBox.set(false);
      this.feedback.set('Ownership claim submitted for Admin verification.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Claim submission failed.');
    } finally {
      this.submittingClaim.set(false);
    }
  }

  openEditMode(): void {
    const b = this.business();
    if (!b) return;
    this.editName = b.name;
    this.editAddress = b.address ?? '';
    this.editPhone = b.contactPhone ?? '';
    this.editHours = b.openingHours ?? '';
    this.editWebsite = b.websiteUrl ?? '';
    this.editServices = (b.services ?? []).join(', ');
    this.editDesc = b.description;
    this.editLogoFile = null;
    this.editCoverFile = null;
    this.editGalleryFiles = [];
    this.showEditBox.set(true);
  }

  onEditLogoPicked(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.editLogoFile = input?.files?.[0] ?? null;
  }

  onEditCoverPicked(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.editCoverFile = input?.files?.[0] ?? null;
  }

  onEditGalleryPicked(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.editGalleryFiles = input?.files ? Array.from(input.files).slice(0, 6) : [];
  }

  async saveProfileEdits(): Promise<void> {
    const b = this.business();
    if (!b) return;
    const services = this.editServices
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const updatedMedia = await this.community.updateBusinessProfile(b.id, {
      name: this.editName,
      description: this.editDesc,
      serviceAreaText: b.serviceAreaText,
      address: this.editAddress || null,
      contactPhone: this.editPhone || null,
      websiteUrl: this.editWebsite || null,
      openingHours: this.editHours || null,
      services,
      logoFile: this.editLogoFile,
      coverFile: this.editCoverFile,
      galleryFiles: this.editGalleryFiles,
      existingLogoUrl: b.logoUrl,
      existingCoverUrl: b.coverUrl,
      existingGallery: b.gallery ?? [],
    });
    this.business.set({
      ...b,
      name: this.editName.trim(),
      description: this.editDesc.trim(),
      address: this.editAddress.trim() || null,
      contactPhone: this.editPhone.trim() || null,
      websiteUrl: this.editWebsite.trim() || null,
      openingHours: this.editHours.trim() || null,
      services,
      logoUrl: updatedMedia.logoUrl,
      coverUrl: updatedMedia.coverUrl,
      gallery: updatedMedia.gallery,
    });
    this.showEditBox.set(false);
    this.feedback.set('Business profile updated.');
  }

  async publishBusinessUpdate(): Promise<void> {
    const b = this.business();
    if (!b || this.updateTitle.trim().length < 3 || this.updateBody.trim().length < 5) {
      this.feedback.set('Provide an update title (3+ chars) and details (5+ chars).');
      return;
    }
    const created = await this.community.postBusinessUpdate(b.id, this.updateTitle, this.updateBody);
    this.updates.update((list) => [created, ...list]);
    this.updateTitle = '';
    this.updateBody = '';
    this.feedback.set('Business update posted.');
  }

  async reportBusiness(): Promise<void> {
    const b = this.business();
    if (!b) return;
    await this.community.submitContentReport({
      targetType: 'business',
      targetId: b.id,
      reason: 'misinformation',
      details: `Reported business profile: ${b.name}`,
    });
    this.feedback.set('Business reported for moderation review.');
  }

  async reportRecommendation(rec: BusinessRecommendation): Promise<void> {
    const b = this.business();
    if (!b) return;
    await this.community.submitContentReport({
      targetType: 'businessRecommendation',
      targetId: rec.id,
      targetPathOverride: `nextdoor/data/businesses/${b.id}/recommendations/${rec.userId}`,
      reason: 'spam',
      details: `Reported recommendation by ${rec.userSnapshot.displayName}: ${rec.note}`,
    });
    this.feedback.set('Recommendation reported for moderation.');
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }

  formatLabel(val: string): string {
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}
