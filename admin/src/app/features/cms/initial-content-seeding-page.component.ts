import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import {
  CMS_CONTENT_TYPES,
  GOA_LOCALITIES_SEED,
  NEWS_CATEGORIES,
  type CmsContentType,
  type NewsCategory,
  type SupportedLanguage,
} from '../../shared';
import { CmsFoundationService } from '../../core/services/cms-foundation.service';
import { AdminNewsService } from '../news/admin-news.service';

interface SeedingTargetBucket {
  id: string;
  label: string;
  targetCount: number;
  contentType: CmsContentType;
  acceptedTypes: readonly CmsContentType[];
  defaultFeedCategory: NewsCategory;
  description: string;
  requiresVerification: boolean;
}

const LAUNCH_SEEDING_TARGETS: readonly SeedingTargetBucket[] = [
  {
    id: 'local_guides',
    label: 'Local Guides',
    targetCount: 15,
    contentType: 'local_guide',
    acceptedTypes: ['local_guide', 'guide'],
    defaultFeedCategory: 'local_news',
    description: 'Verified neighbourhood guides, markets, transport hubs, clinics & civic services.',
    requiresVerification: false,
  },
  {
    id: 'govt_public_info',
    label: 'Government / Public Info',
    targetCount: 10,
    contentType: 'official_notice',
    acceptedTypes: ['official_notice'],
    defaultFeedCategory: 'government',
    description: 'Official circulars, panchayat/municipal notices, and government department updates.',
    requiresVerification: true,
  },
  {
    id: 'sourced_local_news',
    label: 'Sourced Local News',
    targetCount: 15,
    contentType: 'news',
    acceptedTypes: ['news', 'publisher_news'],
    defaultFeedCategory: 'local_news',
    description: 'Source-attributed local news articles with original publisher URL and short excerpt.',
    requiresVerification: false,
  },
  {
    id: 'local_events',
    label: 'Local Events',
    targetCount: 15,
    contentType: 'event',
    acceptedTypes: ['event'],
    defaultFeedCategory: 'events',
    description: 'Confirmed village zatras, temple/church feasts, workshops, and community gatherings.',
    requiresVerification: false,
  },
  {
    id: 'community_questions',
    label: 'Community Questions',
    targetCount: 10,
    contentType: 'community_update',
    acceptedTypes: ['community_update'],
    defaultFeedCategory: 'local_news',
    description: 'Local discussion prompts and neighbour Q&A starters for launch communities.',
    requiresVerification: false,
  },
  {
    id: 'local_stories',
    label: 'Local Stories',
    targetCount: 10,
    contentType: 'editorial_original',
    acceptedTypes: ['editorial_original'],
    defaultFeedCategory: 'tourism',
    description: 'Original Goa Connect heritage, culture, and resident feature stories.',
    requiresVerification: false,
  },
  {
    id: 'verified_service_updates',
    label: 'Verified Service Updates',
    targetCount: 5,
    contentType: 'service_update',
    acceptedTypes: ['service_update', 'public_alert'],
    defaultFeedCategory: 'infrastructure',
    description: 'Electricity feeder, PWD road, and water supply updates verified from official sources.',
    requiresVerification: true,
  },
];

@Component({
  selector: 'app-initial-content-seeding-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatCheckboxModule,
    MatIconModule,
    MatProgressBarModule,
    MatSnackBarModule,
  ],
  template: `
    <div class="header-row">
      <div>
        <h1>Initial Content Seeding</h1>
        <p class="muted">
          Create, verify, and track launch-ready hyperlocal content for selected Goa localities.
          Targets track real, attributed editorial items — never auto-generated or fabricated posts.
        </p>
      </div>
      <div class="btn-row">
        <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading">
          <mat-icon>refresh</mat-icon>
          Refresh
        </button>
        <a mat-flat-button color="primary" routerLink="/dashboard/cms/studio" [queryParams]="{ localityId: selectedLocalityId }">
          <mat-icon>edit_square</mat-icon>
          Open Content Studio
        </a>
      </div>
    </div>

    <!-- Locality Scope & Overall Progress -->
    <mat-card class="panel">
      <div class="scope-row">
        <mat-form-field appearance="outline" style="min-width: 320px;">
          <mat-label>Target Locality (Launch Scope)</mat-label>
          <mat-select [(ngModel)]="selectedLocalityId" (selectionChange)="recomputeBuckets()">
            @for (loc of localityOptions; track loc.id) {
              <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
            }
          </mat-select>
        </mat-form-field>

        <div class="overall-box">
          <div class="overall-head">
            <strong>{{ selectedLocalityName }} Launch Readiness</strong>
            <span>{{ totalCurrent }} / {{ totalTarget }} items ({{ overallPct }}%) · {{ totalPublished }} published</span>
          </div>
          <mat-progress-bar mode="determinate" [value]="overallPct"></mat-progress-bar>
        </div>
      </div>
    </mat-card>

    <!-- 7 Launch Target Buckets (80 Total Target Items) -->
    <div class="targets-grid">
      @for (b of bucketStats; track b.bucket.id) {
        <mat-card class="panel target-card">
          <div class="target-top">
            <div>
              <div class="target-title">{{ b.bucket.label }}</div>
              <div class="muted small">{{ b.bucket.contentType }} · {{ b.published }} published / {{ b.total }} total</div>
            </div>
            <span class="count-pill" [class.done]="b.total >= b.bucket.targetCount">
              {{ b.total }} / {{ b.bucket.targetCount }}
            </span>
          </div>
          <mat-progress-bar
            mode="determinate"
            [value]="pct(b.total, b.bucket.targetCount)"
          ></mat-progress-bar>
          <p class="muted small">{{ b.bucket.description }}</p>
          <div class="btn-row">
            <button
              mat-stroked-button
              type="button"
              (click)="startQuickCreate(b.bucket)"
            >
              Quick Draft
            </button>
            <a
              mat-flat-button
              color="primary"
              routerLink="/dashboard/cms/studio"
              [queryParams]="{
                contentType: b.bucket.contentType,
                localityId: selectedLocalityId,
                category: b.bucket.defaultFeedCategory,
                seedingBucket: b.bucket.id
              }"
            >
              Create in Studio
            </a>
          </div>
        </mat-card>
      }
    </div>

    <!-- Quick Create Launch Content Panel (Uses Existing CMS Templates & Categories) -->
    @if (showQuickForm) {
      <mat-card class="panel stack">
        <div class="header-row" style="margin-bottom: 0;">
          <h2>New Launch Content Item ({{ selectedLocalityName }})</h2>
          <button mat-button type="button" (click)="showQuickForm = false">Close</button>
        </div>
        <div class="form-grid">
          <mat-form-field appearance="outline">
            <mat-label>Content Type</mat-label>
            <mat-select [(ngModel)]="quickForm.contentType">
              @for (ct of allContentTypes; track ct) {
                <mat-option [value]="ct">{{ ct }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Category</mat-label>
            <mat-select [(ngModel)]="quickForm.mappedFeedCategory">
              @for (c of feedCategories; track c) {
                <mat-option [value]="c">{{ c }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Language</mat-label>
            <mat-select [(ngModel)]="quickForm.language">
              <mat-option value="en">English</mat-option>
              <mat-option value="kok">Konkani</mat-option>
              <mat-option value="mr">Marathi</mat-option>
              <mat-option value="hi">Hindi</mat-option>
            </mat-select>
          </mat-form-field>
        </div>

        <mat-form-field appearance="outline">
          <mat-label>Headline / Title</mat-label>
          <input matInput [(ngModel)]="quickForm.title" placeholder="Factual title for the selected locality" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Short Summary / Excerpt</mat-label>
          <textarea matInput rows="2" [(ngModel)]="quickForm.summary"></textarea>
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Details / Body</mat-label>
          <textarea matInput rows="4" [(ngModel)]="quickForm.body"></textarea>
        </mat-form-field>

        <div class="form-grid">
          <mat-form-field appearance="outline">
            <mat-label>Target Localities</mat-label>
            <mat-select multiple [(ngModel)]="quickForm.localityIds">
              @for (loc of localityOptions; track loc.id) {
                <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Source Attribution</mat-label>
            <input matInput [(ngModel)]="quickForm.sourceAttribution" placeholder="e.g. DIP Goa / PWD / Goa Connect" />
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Source URL (required for sourced news/official links)</mat-label>
            <input matInput [(ngModel)]="quickForm.sourceUrl" placeholder="https://..." />
          </mat-form-field>
        </div>

        <div class="checks">
          <mat-checkbox [(ngModel)]="quickForm.sourceCrossChecked">Source / facts verified</mat-checkbox>
          <mat-checkbox [(ngModel)]="quickForm.localityConfirmed">Locality coverage confirmed</mat-checkbox>
          <mat-checkbox [(ngModel)]="quickForm.safetyReviewed">Copyright &amp; safety reviewed</mat-checkbox>
        </div>

        <div class="btn-row">
          <button mat-stroked-button type="button" [disabled]="saving" (click)="saveQuickItem(false)">
            Save as Draft
          </button>
          <button mat-flat-button color="primary" type="button" [disabled]="saving" (click)="saveQuickItem(true)">
            Save, Verify &amp; Publish
          </button>
        </div>
      </mat-card>
    }

    <!-- Launch Content Inventory for Selected Locality -->
    <mat-card class="panel stack">
      <div class="header-row" style="margin-bottom: 0;">
        <h2>Launch Items in {{ selectedLocalityName }} ({{ filteredItems.length }})</h2>
        <div class="filter-controls">
          <mat-form-field appearance="outline" style="width: 200px;">
            <mat-label>Filter Type</mat-label>
            <mat-select [(ngModel)]="filterType" (selectionChange)="applyListFilter()">
              <mat-option value="">All Content Types</mat-option>
              @for (ct of allContentTypes; track ct) {
                <mat-option [value]="ct">{{ ct }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline" style="width: 180px;">
            <mat-label>Workflow State</mat-label>
            <mat-select [(ngModel)]="filterState" (selectionChange)="applyListFilter()">
              <mat-option value="">All States</mat-option>
              <mat-option value="draft">draft</mat-option>
              <mat-option value="pending_approval">pending_approval</mat-option>
              <mat-option value="published">published</mat-option>
              <mat-option value="archived">archived</mat-option>
            </mat-select>
          </mat-form-field>
        </div>
      </div>

      @for (item of filteredItems; track item['id']) {
        <div class="row-item">
          <div>
            <strong>{{ item['title'] }}</strong>
            <div class="muted small">
              {{ item['contentType'] }} · {{ item['workflowState'] }} · {{ item['mappedFeedCategory'] || 'local_news' }} · {{ item['sourceAttribution'] || 'Goa Connect' }}
            </div>
          </div>
          <div class="btn-row">
            @if (item['workflowState'] === 'draft') {
              <button mat-stroked-button type="button" (click)="transitionItem($any(item['id']), 'pending_approval', false)">
                Submit
              </button>
            }
            @if (item['workflowState'] !== 'published') {
              <button mat-flat-button color="primary" type="button" (click)="transitionItem($any(item['id']), 'published', true)">
                Verify &amp; Publish
              </button>
            }
            <a mat-stroked-button [routerLink]="['/dashboard/cms/studio', item['id']]">
              Edit in Studio
            </a>
          </div>
        </div>
      } @empty {
        <p class="muted">
          No CMS seeding items found for {{ selectedLocalityName }} yet. Use "Quick Draft" or "Create in Studio" above to add launch content.
        </p>
      }
    </mat-card>
  `,
  styles: [
    `
      .header-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
      h1 { margin: 0; font-size: 22px; }
      h2 { margin: 0 0 8px; font-size: 17px; }
      .muted { color: #64748b; margin: 4px 0; }
      .small { font-size: 12px; }
      .panel { margin-bottom: 16px; }
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .btn-row { display: flex; gap: 8px; flex-wrap: wrap; align-items: center; }
      .scope-row { display: flex; gap: 20px; align-items: center; flex-wrap: wrap; }
      .overall-box { flex: 1; min-width: 260px; display: flex; flex-direction: column; gap: 8px; }
      .overall-head { display: flex; justify-content: space-between; gap: 12px; flex-wrap: wrap; font-size: 14px; }
      .targets-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(290px, 1fr)); gap: 14px; margin-bottom: 16px; }
      .target-card { display: flex; flex-direction: column; gap: 10px; margin-bottom: 0; }
      .target-top { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
      .target-title { font-weight: 700; font-size: 15px; }
      .count-pill { padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 700; background: #e2e8f0; color: #0f172a; white-space: nowrap; }
      .count-pill.done { background: #dcfce7; color: #166534; }
      .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
      .checks { display: flex; gap: 16px; flex-wrap: wrap; }
      .filter-controls { display: flex; gap: 10px; flex-wrap: wrap; }
      .row-item { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 0; border-bottom: 1px solid #e2e8f0; }
    `,
  ],
})
export class InitialContentSeedingPageComponent implements OnInit {
  private readonly cms = inject(CmsFoundationService);
  private readonly newsService = inject(AdminNewsService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly allContentTypes = CMS_CONTENT_TYPES;
  readonly feedCategories = NEWS_CATEGORIES;
  readonly localityOptions = GOA_LOCALITIES_SEED.filter(
    (l) =>
      l.level === 'state' ||
      l.level === 'district' ||
      l.level === 'taluka' ||
      l.level === 'city_village'
  );

  selectedLocalityId = 'loc_in_ga_sg_ponda';
  loading = false;
  saving = false;
  showQuickForm = false;

  filterType = '';
  filterState = '';

  cmsItems: Record<string, unknown>[] = [];
  sourcedNewsCount = 0;
  cmsEventsCount = 0;
  scopedItems: Record<string, unknown>[] = [];
  filteredItems: Record<string, unknown>[] = [];

  bucketStats: Array<{
    bucket: SeedingTargetBucket;
    total: number;
    published: number;
  }> = [];

  totalTarget = LAUNCH_SEEDING_TARGETS.reduce((sum, b) => sum + b.targetCount, 0);
  totalCurrent = 0;
  totalPublished = 0;
  overallPct = 0;

  quickForm: {
    contentType: CmsContentType;
    mappedFeedCategory: NewsCategory;
    language: SupportedLanguage;
    title: string;
    summary: string;
    body: string;
    localityIds: string[];
    sourceAttribution: string;
    sourceUrl: string;
    sourceCrossChecked: boolean;
    localityConfirmed: boolean;
    safetyReviewed: boolean;
  } = {
    contentType: 'local_guide',
    mappedFeedCategory: 'local_news',
    language: 'en',
    title: '',
    summary: '',
    body: '',
    localityIds: ['loc_in_ga_sg_ponda'],
    sourceAttribution: 'Goa Connect Editorial',
    sourceUrl: '',
    sourceCrossChecked: false,
    localityConfirmed: false,
    safetyReviewed: false,
  };

  get selectedLocalityName(): string {
    return (
      GOA_LOCALITIES_SEED.find((l) => l.id === this.selectedLocalityId)?.name ??
      this.selectedLocalityId
    );
  }

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const [cmsList, articles, eventsRes] = await Promise.all([
        this.cms.fetchContentList(),
        this.newsService.fetchArticles().catch(() => []),
        this.cms.fetchEvents().catch(() => ({ series: [], occurrences: [] })),
      ]);
      this.cmsItems = cmsList;
      this.sourcedNewsCount = articles.filter((a) =>
        this.matchesSelectedLocality(a.localityIds ?? [])
      ).length;
      this.cmsEventsCount = eventsRes.series.filter((e) =>
        this.matchesSelectedLocality(
          Array.isArray(e['localityIds']) ? (e['localityIds'] as string[]) : []
        )
      ).length;
      this.recomputeBuckets();
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Failed to load seeding data',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  private matchesSelectedLocality(itemLocalities: readonly string[]): boolean {
    if (this.selectedLocalityId === 'loc_in_ga') return true;
    if (itemLocalities.includes(this.selectedLocalityId)) return true;
    // If a taluka or district is selected (e.g. loc_in_ga_sg_ponda), include its villages/wards too
    return itemLocalities.some((id) => id.startsWith(`${this.selectedLocalityId}_`));
  }

  recomputeBuckets(): void {
    this.scopedItems = this.cmsItems.filter((item) => {
      const locs = Array.isArray(item['localityIds'])
        ? (item['localityIds'] as string[])
        : [String(item['primaryLocalityId'] ?? '')];
      return this.matchesSelectedLocality(locs);
    });

    this.bucketStats = LAUNCH_SEEDING_TARGETS.map((bucket) => {
      const matching = this.scopedItems.filter((item) =>
        bucket.acceptedTypes.includes(item['contentType'] as CmsContentType)
      );
      let total = matching.length;
      const published = matching.filter((item) => item['workflowState'] === 'published').length;
      if (bucket.id === 'sourced_local_news') {
        total = Math.max(total, this.sourcedNewsCount);
      } else if (bucket.id === 'local_events') {
        total = Math.max(total, this.cmsEventsCount);
      }
      return { bucket, total, published };
    });

    this.totalCurrent = this.bucketStats.reduce(
      (sum, b) => sum + Math.min(b.total, b.bucket.targetCount),
      0
    );
    this.totalPublished = this.bucketStats.reduce((sum, b) => sum + b.published, 0);
    this.overallPct = this.pct(this.totalCurrent, this.totalTarget);
    this.applyListFilter();
  }

  applyListFilter(): void {
    this.filteredItems = this.scopedItems.filter((item) => {
      if (this.filterType && item['contentType'] !== this.filterType) return false;
      if (this.filterState && item['workflowState'] !== this.filterState) return false;
      return true;
    });
  }

  pct(current: number, target: number): number {
    if (target <= 0) return 0;
    return Math.min(100, Math.round((current / target) * 100));
  }

  startQuickCreate(bucket: SeedingTargetBucket): void {
    this.showQuickForm = true;
    this.quickForm = {
      contentType: bucket.contentType,
      mappedFeedCategory: bucket.defaultFeedCategory,
      language: 'en',
      title: '',
      summary: '',
      body: '',
      localityIds: [this.selectedLocalityId],
      sourceAttribution: 'Goa Connect Editorial',
      sourceUrl: '',
      sourceCrossChecked: false,
      localityConfirmed: true,
      safetyReviewed: false,
    };
  }

  async saveQuickItem(publishNow: boolean): Promise<void> {
    this.saving = true;
    try {
      const saved = await this.cms.saveContentDraft({
        contentType: this.quickForm.contentType,
        mappedFeedCategory: this.quickForm.mappedFeedCategory,
        language: this.quickForm.language,
        title: this.quickForm.title,
        summary: this.quickForm.summary,
        body: this.quickForm.body,
        localityIds: this.quickForm.localityIds,
        primaryLocalityId: this.quickForm.localityIds[0] ?? this.selectedLocalityId,
        sourceAttribution: this.quickForm.sourceAttribution,
        sourceUrl: this.quickForm.sourceUrl || null,
        verificationChecklist: {
          sourceCrossChecked: this.quickForm.sourceCrossChecked,
          localityConfirmed: this.quickForm.localityConfirmed,
          safetyReviewed: this.quickForm.safetyReviewed,
        },
        changeNote: `Initial Content Seeding (${this.selectedLocalityName})`,
      });
      if (publishNow && saved['id']) {
        await this.cms.transitionContent(String(saved['id']), {
          targetState: 'published',
          verifyNow: true,
          note: 'Verified and published from Initial Content Seeding',
        });
      }
      this.snack.open(
        publishNow ? 'Launch item verified and published!' : 'Launch item saved as draft.',
        'OK',
        { duration: 3000 }
      );
      this.showQuickForm = false;
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Save failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.saving = false;
      this.cdr.detectChanges();
    }
  }

  async transitionItem(id: string, targetState: string, verifyNow: boolean): Promise<void> {
    try {
      await this.cms.transitionContent(id, { targetState, verifyNow });
      this.snack.open(`Updated status to ${targetState}`, 'OK', { duration: 2500 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Transition failed', 'Close', {
        duration: 4000,
      });
    }
  }
}
