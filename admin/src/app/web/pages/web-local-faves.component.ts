import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { Store } from '@ngrx/store';
import type { BusinessCategory } from '../../shared';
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
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule],
  template: `
    <div class="flex flex-col gap-4 max-w-6xl">
      @if (!appSettings.featureFlags().businessesEnabled) {
        <div class="p-8 text-center rounded-2xl border border-[var(--gc-border)] bg-white">
          <h1 class="m-0 text-lg font-bold">Local Faves Directory is currently disabled</h1>
          <p class="text-sm text-[var(--gc-text-secondary)] mt-1">
            Enable <code>businessesEnabled</code> in Admin Application Settings &amp; Feature Flags to unlock it across Mobile and Web.
          </p>
        </div>
      } @else {
      <div class="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 class="m-0 text-2xl font-bold">Local Faves &amp; Businesses</h1>
          <p class="m-0 mt-1 text-sm text-[var(--gc-text-secondary)]">
            Community-recommended shops, restaurants, clinics, electricians, plumbers, and services in {{ data.activeLocality().name }}.
          </p>
        </div>
        <button type="button" class="gc-pill-primary" (click)="showForm.set(!showForm())">
          {{ showForm() ? 'Close' : 'Recommend a Business' }}
        </button>
      </div>

      @if (showForm()) {
        <div class="p-4 rounded-2xl border border-[var(--gc-border)] bg-[#fafbfa] flex flex-col gap-3">
          @if (!auth.isRegistered()) {
            <p class="m-0 text-sm">
              <a routerLink="/register" class="font-semibold text-[var(--gc-primary)]">Create an account</a> or
              <a routerLink="/login" class="font-semibold text-[var(--gc-primary)]">log in</a> to submit a local business for verification.
            </p>
          } @else {
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input class="ctrl" [(ngModel)]="name" placeholder="Business name" />
              <select class="ctrl" [(ngModel)]="category">
                @for (cat of categories; track cat) {
                  <option [value]="cat">{{ formatLabel(cat) }}</option>
                }
              </select>
              <select class="ctrl" [(ngModel)]="localityId">
                @for (loc of localityOptions; track loc.id) {
                  <option [value]="loc.id">{{ loc.name }}</option>
                }
              </select>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input class="ctrl" [(ngModel)]="serviceAreaText" placeholder="Address / service area" />
              <input class="ctrl" [(ngModel)]="contactPhone" placeholder="Public phone (optional)" />
              <input class="ctrl" [(ngModel)]="openingHours" placeholder="Opening hours (optional)" />
            </div>
            <textarea class="ctrl" rows="2" [(ngModel)]="description" placeholder="Services offered..."></textarea>
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs text-[var(--gc-text-secondary)]">New submissions enter pending review before public verification.</span>
              <button type="button" class="gc-pill-primary" [disabled]="submitting()" (click)="submitBusiness()">
                {{ submitting() ? 'Submitting...' : 'Submit for review' }}
              </button>
            </div>
          }
          @if (feedback()) {
            <div class="text-xs font-medium text-[var(--gc-primary-dark)]">{{ feedback() }}</div>
          }
        </div>
      }

      <div class="flex items-center gap-2 flex-wrap">
        <input
          class="ctrl max-w-xs"
          [ngModel]="queryText()"
          (ngModelChange)="queryText.set($event)"
          placeholder="Search businesses or services..."
        />
        <button type="button" class="chip" [class.active]="selectedCategory() === 'all'" (click)="selectedCategory.set('all')">
          All
        </button>
        <button type="button" class="chip" [class.active]="savedOnly()" (click)="savedOnly.set(!savedOnly())">
          Saved ({{ savedIds().length }})
        </button>
        @for (cat of categories; track cat) {
          <button type="button" class="chip" [class.active]="selectedCategory() === cat" (click)="selectedCategory.set(cat)">
            {{ formatLabel(cat) }}
          </button>
        }
      </div>

      @if (loading()) {
        <div class="h-32 rounded-2xl bg-[#eef2ee]"></div>
      } @else {
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          @for (b of filteredBusinesses(); track b.id) {
            <article class="rounded-2xl border border-[var(--gc-border)] bg-white overflow-hidden flex flex-col">
              @if (b.coverUrl) {
                <img
                  [src]="b.coverUrl"
                  [alt]="b.name"
                  loading="lazy"
                  class="w-full h-40 object-cover border-b border-[#f1f3f1]"
                />
              }
              <div class="p-4 flex flex-col gap-2 flex-1">
                <div class="flex items-start justify-between gap-2">
                  <div class="flex items-start gap-2.5 min-w-0">
                    @if (b.logoUrl) {
                      <img
                        [src]="b.logoUrl"
                        [alt]="b.name"
                        loading="lazy"
                        class="w-10 h-10 rounded-full object-cover border border-[#edf2ed] shrink-0"
                      />
                    }
                    <div class="min-w-0">
                      <span class="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--gc-primary-light)] text-[var(--gc-primary-dark)]">
                        {{ formatLabel(b.category) }}
                      </span>
                      <h2 class="m-0 mt-1 text-base font-bold">{{ b.name }}</h2>
                    </div>
                  </div>
                  <button type="button" class="bg-transparent border-0 cursor-pointer p-1" (click)="toggleSave(b.id)" aria-label="Save favourite">
                    <mat-icon>{{ savedSet().has(b.id) ? 'favorite' : 'favorite_border' }}</mat-icon>
                  </button>
                </div>
                <p class="m-0 text-xs text-[var(--gc-text-secondary)]">
                  {{ b.localitySnapshot?.name || 'Goa' }} · {{ b.serviceAreaText }}
                  @if (b.isVerified) {
                    <span> · <strong>Verified</strong></span>
                  }
                </p>
                @if (b.description) {
                  <p class="m-0 text-sm text-[#374151]">{{ b.description }}</p>
                }
                <div class="text-xs text-[var(--gc-text-secondary)] flex flex-wrap gap-3 mt-auto pt-2 border-t border-[#f1f3f1]">
                  @if (b.openingHours) { <span>Hours: {{ b.openingHours }}</span> }
                  @if (b.contactPhone) { <span>Tel: {{ b.contactPhone }}</span> }
                  @if (b.websiteUrl) {
                    <a [href]="b.websiteUrl" target="_blank" rel="noopener noreferrer" class="text-[var(--gc-primary)] font-semibold no-underline">Website ↗</a>
                  }
                  <span>{{ b.recommendationCount }} recommendations</span>
                </div>
              </div>
            </article>
          } @empty {
            <div class="col-span-full p-8 text-center rounded-2xl border border-[var(--gc-border)]">
              <h3 class="m-0 text-base font-bold">No verified local businesses listed yet</h3>
              <p class="text-sm text-[var(--gc-text-secondary)] mt-1">
                Goa Connect never fabricates business listings or ratings. Recommend a genuine local business in {{ data.activeLocality().name }} above.
              </p>
            </div>
          }
        </div>
      }
      }
    </div>
  `,
  styles: [
    `
      .ctrl { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 8px 11px; font-size: 13px; background: #fff; font-family: inherit; }
      .chip { border: 1px solid var(--gc-border); background: #f8faf8; border-radius: 999px; padding: 5px 12px; font-size: 12px; cursor: pointer; }
      .chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
    `,
  ],
})
export class WebLocalFavesComponent implements OnInit {
  readonly auth = inject(WebAuthService);
  readonly appSettings = inject(WebAppSettingsService);
  readonly data = inject(WebDataService);
  private readonly community = inject(WebCommunityService);
  private readonly store = inject(Store);

  readonly categories = BUSINESS_CATEGORIES;
  readonly localityOptions = this.data.allLocalities.filter(
    (l) => l.level === 'taluka' || l.level === 'city_village'
  );
  readonly savedIds = this.store.selectSignal(selectSavedBusinessIds);
  readonly savedSet = computed(() => new Set(this.savedIds()));

  readonly loading = signal(true);
  readonly showForm = signal(false);
  readonly submitting = signal(false);
  readonly feedback = signal('');
  readonly businesses = signal<WebBusinessProfile[]>([]);

  readonly queryText = signal('');
  readonly selectedCategory = signal('all');
  readonly savedOnly = signal(false);

  name = '';
  category: BusinessCategory = 'restaurants';
  localityId = this.data.activeLocalityId();
  serviceAreaText = '';
  contactPhone = '';
  openingHours = '';
  description = '';

  readonly filteredBusinesses = computed(() => {
    const q = this.queryText().trim().toLowerCase();
    const cat = this.selectedCategory();
    const onlySaved = this.savedOnly();
    const saved = this.savedSet();
    return this.businesses().filter((b) => {
      if (onlySaved && !saved.has(b.id)) return false;
      if (cat !== 'all' && b.category !== cat) return false;
      if (q) {
        const hay = `${b.name} ${b.description} ${b.category} ${b.serviceAreaText} ${b.localitySnapshot?.name ?? ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  });

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta(
      'Local Faves & Businesses',
      'Discover trusted Goa local businesses, services, restaurants, and professionals.'
    );
    await this.appSettings.refresh();
    if (!this.appSettings.featureFlags().businessesEnabled) {
      this.loading.set(false);
      return;
    }
    try {
      this.businesses.set(await this.community.fetchBusinesses(60));
    } finally {
      this.loading.set(false);
    }
  }

  toggleSave(businessId: string): void {
    this.store.dispatch(WebCacheActions.toggleSavedBusiness({ businessId }));
  }

  async submitBusiness(): Promise<void> {
    if (!this.name.trim()) {
      this.feedback.set('Business name is required.');
      return;
    }
    this.submitting.set(true);
    this.feedback.set('');
    try {
      await this.community.createBusinessSubmission({
        name: this.name,
        category: this.category,
        description: this.description,
        serviceAreaText: this.serviceAreaText,
        localityId: this.localityId,
        contactPhone: this.contactPhone,
        openingHours: this.openingHours,
      });
      this.name = '';
      this.description = '';
      this.serviceAreaText = '';
      this.feedback.set('Business submitted for moderation & verification review.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      this.submitting.set(false);
    }
  }

  formatLabel(val: string): string {
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}
