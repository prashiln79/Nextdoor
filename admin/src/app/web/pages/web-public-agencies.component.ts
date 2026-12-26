import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { AgencyPlaceholderBadgeComponent } from '../../shared';
import { WebCommunityService } from '../services/web-community.service';
import { WebDataService, type WebNewsItem } from '../services/web-data.service';

@Component({
  selector: 'app-web-public-agencies',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule, AgencyPlaceholderBadgeComponent],
  template: `
    <div class="flex flex-col gap-4 max-w-6xl">
      <div>
        <h1 class="m-0 text-2xl font-bold">Public Agencies &amp; Official Sources</h1>
        <p class="m-0 mt-1 text-sm text-[var(--gc-text-secondary)]">
          Verified Goa government departments, municipal/panchayat directories, utilities, and civic notices.
        </p>
        <div class="mt-2 p-3 rounded-xl bg-[#f6f8f6] border border-[var(--gc-border)] text-xs text-[var(--gc-text-secondary)]">
          Note: Goa Connect links strictly to official public portals and verified notices. Listed departments do not directly manage tickets or reply on Goa Connect unless explicitly verified.
        </div>
      </div>

      <div class="flex items-center gap-2 flex-wrap">
        <input
          class="ctrl max-w-xs"
          [ngModel]="queryText()"
          (ngModelChange)="queryText.set($event)"
          placeholder="Search department or agency..."
        />
        <select class="ctrl max-w-[230px]" [ngModel]="typeFilter()" (ngModelChange)="typeFilter.set($event)">
          <option value="all">All agency types</option>
          <option value="government_department">Government Departments</option>
          <option value="district_administration">District Administration</option>
          <option value="police">Police &amp; Safety</option>
          <option value="electricity_department">Electricity &amp; Utilities</option>
          <option value="tourism_department">Tourism</option>
          <option value="news_publisher">Verified Information Sources</option>
        </select>
      </div>

      <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        @for (agency of filteredAgencies(); track agency.id) {
          <article class="rounded-2xl border border-[var(--gc-border)] bg-white overflow-hidden flex flex-col">
            <app-agency-placeholder-badge
              [sourceType]="agency.sourceType"
              [name]="agency.name"
              [agencyId]="agency.id"
              mode="banner"
              [bannerHeight]="64"
            />
            <div class="px-4 pt-2.5 pb-4 flex flex-col gap-2 flex-1">
              <div class="flex items-center gap-1.5">
                <h2 class="m-0 text-base font-bold text-[#1b241d]">{{ agency.name }}</h2>
                @if (agency.verified) {
                  <mat-icon
                    title="Verified official public agency"
                    style="font-size: 17px; width: 17px; height: 17px; color: #16834a; flex-shrink: 0;"
                  >verified</mat-icon>
                }
              </div>
              <div class="text-[11px] font-semibold text-[var(--gc-primary-dark)]">
                {{ formatLabel(agency.sourceType) }}
                @if (agency.verified) { · Official Public Agency }
              </div>
              <p class="m-0 text-xs text-[var(--gc-text-secondary)] leading-relaxed">{{ agency.description }}</p>
              <div class="flex items-start gap-1 text-[11px] text-[#374151]">
                <mat-icon style="font-size: 14px; width: 14px; height: 14px; color: #0D6538; flex-shrink: 0; margin-top: 1px;">location_on</mat-icon>
                <span>{{ agency.officeAddress }}</span>
              </div>
              <div class="mt-auto pt-3 border-t border-[#f1f3f1] flex items-center justify-between gap-2 flex-wrap">
                <div class="flex items-center gap-2 flex-wrap">
                  <a
                    [href]="agency.websiteUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="px-3 py-1 rounded-full text-xs font-semibold bg-[var(--gc-primary-light)] text-[var(--gc-primary-dark)] no-underline"
                  >
                    Official portal ↗
                  </a>
                  <a
                    [href]="agency.directionsUrl"
                    target="_blank"
                    rel="noopener noreferrer"
                    class="inline-flex items-center gap-1 px-3 py-1 rounded-full text-xs font-semibold border border-[var(--gc-border)] bg-white text-[#1b241d] no-underline hover:bg-[#f6f8f6]"
                  >
                    <mat-icon style="font-size: 14px; width: 14px; height: 14px; color: #0D6538;">directions</mat-icon>
                    <span>Directions ↗</span>
                  </a>
                </div>
                <span class="text-[11px] text-[var(--gc-text-secondary)]">Verified</span>
              </div>
            </div>
          </article>
        }
      </div>

      @if (officialNotices().length > 0) {
        <section class="mt-2 p-4 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-3">
          <div class="flex items-center justify-between">
            <h2 class="m-0 text-lg font-bold">Recent Official Notices &amp; Utility Updates</h2>
            <a routerLink="/news" [queryParams]="{ category: 'government' }" class="text-xs font-semibold text-[var(--gc-primary)] no-underline">
              See all →
            </a>
          </div>
          @for (n of officialNotices(); track n.id) {
            <a
              [routerLink]="['/news', n.id]"
              [state]="{ backTo: '/public-agencies', backLabel: '← Back to Public Agencies' }"
              class="py-2 border-t border-[#f1f3f1] no-underline text-inherit flex flex-col gap-0.5"
            >
              <strong class="text-sm">{{ n.headline }}</strong>
              <span class="text-xs text-[var(--gc-text-secondary)]">
                {{ n.publisherSnapshot?.name || n.sourceName || 'Official Notice' }} ·
                {{ data.formatRelativeTime(n.sourcePublishedAt) }}
              </span>
            </a>
          }
        </section>
      }
    </div>
  `,
  styles: [
    `
      .ctrl { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 8px 11px; font-size: 13px; background: #fff; font-family: inherit; }
    `,
  ],
})
export class WebPublicAgenciesComponent implements OnInit {
  readonly data = inject(WebDataService);
  private readonly community = inject(WebCommunityService);

  readonly queryText = signal('');
  readonly typeFilter = signal('all');
  readonly agencies = this.community.getVerifiedPublicAgencies();
  readonly officialNotices = signal<WebNewsItem[]>([]);

  readonly filteredAgencies = computed(() => {
    const q = this.queryText().trim().toLowerCase();
    const t = this.typeFilter();
    return this.agencies.filter((a) => {
      if (t !== 'all' && a.sourceType !== t) return false;
      if (q) {
        const hay = `${a.name} ${a.description} ${a.officeAddress} ${a.categories.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  });

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta(
      'Public Agencies',
      'Verified Goa government departments, official public agencies, and utility announcements.'
    );
    const page = await this.data
      .fetchNewsPage({ category: 'government', localityId: this.data.activeLocalityId(), pageSize: 12 })
      .catch(() => ({ items: [] as WebNewsItem[] }));
    this.officialNotices.set(page.items);
  }

  formatLabel(val: string): string {
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }
}
