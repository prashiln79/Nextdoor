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
  BUSINESS_CATEGORIES,
  BusinessBrandLogoComponent,
  CMS_CONTENT_TYPES,
  GOA_LOCALITIES_SEED,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CONDITIONS,
  MARKETPLACE_CONTACT_PREFERENCES,
  NEWS_CATEGORIES,
  getBusinessBrandTheme,
  getBusinessCategoryLabel,
  resolveBusinessCoverImage,
  resolveBusinessLogoUrl,
  type BusinessCategory,
  type BusinessProfile,
  type CmsContentType,
  type MarketplaceCategory,
  type MarketplaceCondition,
  type MarketplaceContactPreference,
  type MarketplaceListing,
  type MediaAttachment,
  type NewsCategory,
  type SupportedLanguage,
} from '../../shared';
import {
  buildCmsContentDedupeKeys,
  buildLocalFavBusinessProfileLocal,
  buildLocalFavDedupeKeys,
  buildMarketplaceDedupeKeys,
  buildSeededMarketplaceListingLocal,
  findDuplicateMatch,
} from '../../core/services/admin-firestore-helpers';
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

interface JsonImportPreviewRow {
  index: number;
  explicitId?: string;
  valid: boolean;
  error?: string;
  duplicateOf?: string;
  duplicateSource?: 'existing' | 'batch';
  title: string;
  contentType: CmsContentType;
  mappedFeedCategory: NewsCategory;
  language: SupportedLanguage;
  summary: string;
  body: string;
  localityIds: string[];
  sourceAttribution: string;
  sourceUrl: string | null;
  department: string | null;
  referenceNumber: string | null;
  verificationChecklist: {
    sourceCrossChecked: boolean;
    localityConfirmed: boolean;
    safetyReviewed: boolean;
  };
}

interface LocalFavJsonPreviewRow {
  index: number;
  explicitId?: string;
  valid: boolean;
  error?: string;
  duplicateOf?: string;
  duplicateSource?: 'existing' | 'batch';
  profile: BusinessProfile | null;
}

interface MarketplaceJsonPreviewRow {
  index: number;
  explicitId?: string;
  valid: boolean;
  error?: string;
  duplicateOf?: string;
  duplicateSource?: 'existing' | 'batch';
  listing: MarketplaceListing | null;
}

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
    BusinessBrandLogoComponent,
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
        <button mat-stroked-button type="button" (click)="startLocalFavForm()">
          <mat-icon>storefront</mat-icon>
          Add Local Fave
        </button>
        <button mat-stroked-button type="button" (click)="toggleJsonImport()">
          <mat-icon>upload_file</mat-icon>
          Upload JSON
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

    <!-- Bulk JSON Upload & Import Panel -->
    @if (showJsonImport) {
      <mat-card class="panel stack">
        <div class="header-row" style="margin-bottom: 0;">
          <div>
            <h2>Upload Launch Content / Local Faves JSON ({{ selectedLocalityName }})</h2>
            <p class="muted small">
              Upload a <code>.json</code> file (array of items or <code>&#123; "items": [...] &#125;</code>) to bulk-seed CMS launch items or Local Faves businesses.
            </p>
          </div>
          <div class="btn-row">
            <button mat-stroked-button type="button" (click)="downloadSampleJson()">
              <mat-icon>download</mat-icon>
              Sample Content JSON
            </button>
            <button mat-stroked-button type="button" (click)="downloadSampleLocalFavJson()">
              <mat-icon>download</mat-icon>
              Sample Local Faves JSON
            </button>
            <button mat-stroked-button type="button" (click)="downloadSampleMarketplaceJson()">
              <mat-icon>download</mat-icon>
              Sample Marketplace JSON
            </button>
            <button mat-button type="button" (click)="showJsonImport = false">Close</button>
          </div>
        </div>

        <div class="form-grid" style="max-width: 380px;">
          <mat-form-field appearance="outline">
            <mat-label>Import Target</mat-label>
            <mat-select [(ngModel)]="jsonImportMode" (selectionChange)="parseJsonInput()">
              <mat-option value="cms_content">CMS Launch Content (cmsContent)</mat-option>
              <mat-option value="local_faves">Local Faves Directory (businesses)</mat-option>
              <mat-option value="marketplace">Marketplace Listings (marketplaceListings)</mat-option>
            </mat-select>
          </mat-form-field>
        </div>

        <div class="json-upload-row">
          <input
            type="file"
            accept=".json,application/json"
            (change)="onJsonFileSelected($event)"
          />
          @if (jsonFileName) {
            <span class="muted small">Loaded: <strong>{{ jsonFileName }}</strong></span>
          }
        </div>

        <mat-form-field appearance="outline">
          <mat-label>Or Paste JSON Payload</mat-label>
          <textarea
            matInput
            rows="6"
            [(ngModel)]="jsonRawInput"
            [placeholder]="jsonImportMode === 'local_faves'
              ? '[&#123;&quot;name&quot;: &quot;Ponda Spice Garden&quot;, &quot;category&quot;: &quot;restaurants&quot;, &quot;serviceAreaText&quot;: &quot;Tisk Ponda&quot;, &quot;contactPhone&quot;: &quot;0832-2310000&quot;&#125;]'
              : '[&#123;&quot;title&quot;: &quot;Ponda Municipal Market Guide&quot;, &quot;contentType&quot;: &quot;local_guide&quot;, &quot;mappedFeedCategory&quot;: &quot;local_news&quot;, &quot;summary&quot;: &quot;...&quot;&#125;]'"
          ></textarea>
        </mat-form-field>

        <div class="btn-row">
          <button mat-stroked-button type="button" (click)="parseJsonInput()" [disabled]="importing">
            <mat-icon>preview</mat-icon>
            Parse &amp; Preview
          </button>
          @if (activePreviewCount > 0) {
            <span class="muted small">
              New (Ready): <strong>{{ activeValidJsonCount }}</strong> ·
              Duplicates (Skipped): <strong>{{ activeDuplicateJsonCount }}</strong> ·
              Invalid: <strong>{{ activeInvalidJsonCount }}</strong>
            </span>
          }
        </div>

        @if (jsonParseError) {
          <p class="error-text">{{ jsonParseError }}</p>
        }

        @if (jsonImportMode === 'cms_content' && jsonPreviewRows.length > 0) {
          <div class="preview-list">
            @for (row of jsonPreviewRows; track row.index) {
              <div class="row-item">
                <div>
                  <strong>#{{ row.index + 1 }} · {{ row.title || '(missing title)' }}</strong>
                  <div class="muted small">
                    {{ row.contentType }} · {{ row.mappedFeedCategory }} · {{ row.localityIds.join(', ') }} · {{ row.sourceAttribution }}
                  </div>
                  @if (!row.valid && row.error) {
                    <div class="error-text small">{{ row.error }}</div>
                  } @else if (row.duplicateOf) {
                    <div class="warn-text small">
                      {{ row.duplicateSource === 'batch' ? 'Duplicate in JSON' : 'Already exists' }}: {{ row.duplicateOf }}
                    </div>
                  }
                </div>
                <span
                  class="count-pill"
                  [class.done]="row.valid && !row.duplicateOf"
                  [class.duplicate]="row.valid && !!row.duplicateOf"
                  [class.invalid]="!row.valid"
                >
                  {{ !row.valid ? 'Invalid' : row.duplicateOf ? 'Duplicate' : 'Ready' }}
                </span>
              </div>
            }
          </div>

          <div class="checks">
            <mat-checkbox [(ngModel)]="jsonConfirmVerified">
              Confirm all imported items are real, attributed, and verified for direct publishing
            </mat-checkbox>
          </div>

          @if (importing) {
            <mat-progress-bar mode="determinate" [value]="pct(jsonImportedCount, activeValidJsonCount)"></mat-progress-bar>
            <div class="muted small">Importing {{ jsonImportedCount }} / {{ activeValidJsonCount }} items...</div>
          }

          <div class="btn-row">
            <button
              mat-stroked-button
              type="button"
              [disabled]="importing || activeValidJsonCount === 0"
              (click)="importJsonItems(false)"
            >
              Import {{ activeValidJsonCount }} as Drafts
            </button>
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="importing || activeValidJsonCount === 0 || !jsonConfirmVerified"
              (click)="importJsonItems(true)"
            >
              Import, Verify &amp; Publish ({{ activeValidJsonCount }})
            </button>
          </div>
        }

        @if (jsonImportMode === 'local_faves' && localFavJsonPreviewRows.length > 0) {
          <div class="preview-list">
            @for (row of localFavJsonPreviewRows; track row.index) {
              <div class="row-item">
                <div>
                  <strong>#{{ row.index + 1 }} · {{ row.profile?.name || '(invalid entry)' }}</strong>
                  <div class="muted small">
                    @if (row.profile) {
                      {{ formatCategoryLabel(row.profile.category) }} · {{ row.profile.localitySnapshot.name }} · {{ row.profile.serviceAreaText }}
                      @if (row.profile.contactPhone) { · {{ row.profile.contactPhone }} }
                    }
                  </div>
                  @if (!row.valid && row.error) {
                    <div class="error-text small">{{ row.error }}</div>
                  } @else if (row.duplicateOf) {
                    <div class="warn-text small">
                      {{ row.duplicateSource === 'batch' ? 'Duplicate in JSON' : 'Already exists' }}: {{ row.duplicateOf }}
                    </div>
                  }
                </div>
                <span
                  class="count-pill"
                  [class.done]="row.valid && !row.duplicateOf"
                  [class.duplicate]="row.valid && !!row.duplicateOf"
                  [class.invalid]="!row.valid"
                >
                  {{ !row.valid ? 'Invalid' : row.duplicateOf ? 'Duplicate' : 'Ready' }}
                </span>
              </div>
            }
          </div>

          <div class="checks">
            <mat-checkbox [(ngModel)]="jsonConfirmVerified">
              Confirm all businesses are genuine local establishments verified for Goa Connect Local Faves
            </mat-checkbox>
          </div>

          @if (importing) {
            <mat-progress-bar mode="determinate" [value]="pct(jsonImportedCount, activeValidJsonCount)"></mat-progress-bar>
            <div class="muted small">Importing {{ jsonImportedCount }} / {{ activeValidJsonCount }} Local Faves...</div>
          }

          <div class="btn-row">
            <button
              mat-stroked-button
              type="button"
              [disabled]="importing || activeValidJsonCount === 0"
              (click)="importLocalFavJsonItems(false, false)"
            >
              Import {{ activeValidJsonCount }} as Pending (Unverified)
            </button>
            <button
              mat-stroked-button
              type="button"
              [disabled]="importing || activeValidJsonCount === 0"
              (click)="importLocalFavJsonItems(true, false)"
            >
              Import &amp; Activate Only ({{ activeValidJsonCount }})
            </button>
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="importing || activeValidJsonCount === 0 || !jsonConfirmVerified"
              (click)="importLocalFavJsonItems(true, true)"
            >
              Import, Verify &amp; Activate ({{ activeValidJsonCount }})
            </button>
          </div>
        }

        @if (jsonImportMode === 'marketplace' && marketplaceJsonPreviewRows.length > 0) {
          <div class="preview-list">
            @for (row of marketplaceJsonPreviewRows; track row.index) {
              <div class="row-item">
                <div>
                  <strong>#{{ row.index + 1 }} · {{ row.listing?.title || '(invalid entry)' }}</strong>
                  <div class="muted small">
                    @if (row.listing) {
                      {{ formatCategoryLabel(row.listing.category) }} ·
                      {{ row.listing.isFree ? 'Free' : '₹' + row.listing.priceInr }} ·
                      {{ row.listing.localitySnapshot.name }}
                    }
                  </div>
                  @if (!row.valid && row.error) {
                    <div class="error-text small">{{ row.error }}</div>
                  } @else if (row.duplicateOf) {
                    <div class="warn-text small">
                      {{ row.duplicateSource === 'batch' ? 'Duplicate in JSON' : 'Already exists' }}: {{ row.duplicateOf }}
                    </div>
                  }
                </div>
                <span
                  class="count-pill"
                  [class.done]="row.valid && !row.duplicateOf"
                  [class.duplicate]="row.valid && !!row.duplicateOf"
                  [class.invalid]="!row.valid"
                >
                  {{ !row.valid ? 'Invalid' : row.duplicateOf ? 'Duplicate' : 'Ready' }}
                </span>
              </div>
            }
          </div>

          @if (importing) {
            <mat-progress-bar mode="determinate" [value]="pct(jsonImportedCount, activeValidJsonCount)"></mat-progress-bar>
            <div class="muted small">Importing {{ jsonImportedCount }} / {{ activeValidJsonCount }} Marketplace listings...</div>
          }

          <div class="btn-row">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="importing || activeValidJsonCount === 0"
              (click)="importMarketplaceJsonItems()"
            >
              Publish {{ activeValidJsonCount }} Marketplace Listings
            </button>
          </div>
        }
      </mat-card>
    }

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

    <!-- Local Faves / Businesses Seeding Section -->
    <mat-card class="panel stack">
      <div class="header-row" style="margin-bottom: 0;">
        <div>
          <h2>Local Faves Directory Seeding ({{ selectedLocalityName }})</h2>
          <p class="muted small">
            Seed verified local shops, restaurants, clinics, electricians, plumbers, and services directly into <code>businesses</code> for Web <code>/local-faves</code> &amp; Mobile Local Faves.
          </p>
        </div>
        <div class="btn-row">
          <span class="count-pill" [class.done]="activeBusinessesCount > 0">
            {{ activeBusinessesCount }} active · {{ pendingBusinessesCount }} pending
          </span>
          <button mat-stroked-button type="button" (click)="openLocalFavJsonImport()">
            <mat-icon>upload_file</mat-icon>
            Upload Local Faves JSON
          </button>
          <button mat-flat-button color="primary" type="button" (click)="startLocalFavForm()">
            <mat-icon>add_business</mat-icon>
            {{ showLocalFavForm ? 'Close Form' : 'Add Local Fave' }}
          </button>
        </div>
      </div>

      @if (!businessesEnabled) {
        <div class="flag-warning">
          <span>
            <strong>Note:</strong> <code>featureFlags.businessesEnabled</code> is currently OFF in Application Settings.
            Enable it to show seeded Local Faves on Web &amp; Mobile (and allow creation under standard rules).
          </span>
          <a mat-stroked-button routerLink="/dashboard/localities/settings">Open Feature Flags</a>
        </div>
      }

      @if (showLocalFavForm) {
        <div class="local-fav-form stack">
          <div class="form-grid">
            <mat-form-field appearance="outline">
              <mat-label>Business Name</mat-label>
              <input matInput [(ngModel)]="localFavForm.name" placeholder="e.g. Ponda Spice Garden Cafe" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Category</mat-label>
              <mat-select [(ngModel)]="localFavForm.category">
                @for (cat of businessCategories; track cat) {
                  <mat-option [value]="cat">{{ formatCategoryLabel(cat) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Locality</mat-label>
              <mat-select [(ngModel)]="localFavForm.localityId">
                @for (loc of localityOptions; track loc.id) {
                  <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>

          <div class="form-grid">
            <mat-form-field appearance="outline">
              <mat-label>Service Area (e.g. Panaji &amp; Taleigao)</mat-label>
              <input matInput [(ngModel)]="localFavForm.serviceAreaText" placeholder="e.g. Tisk Ponda" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Public Address (Optional)</mat-label>
              <input matInput [(ngModel)]="localFavForm.address" placeholder="e.g. Shop 4, Near Municipal Market" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Services (Comma-separated)</mat-label>
              <input matInput [(ngModel)]="localFavForm.servicesText" placeholder="e.g. Goan Thali, Catering, Takeaway" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Contact Phone (Optional)</mat-label>
              <input matInput [(ngModel)]="localFavForm.contactPhone" placeholder="e.g. 0832-2310000" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Opening Hours (Optional)</mat-label>
              <input matInput [(ngModel)]="localFavForm.openingHours" placeholder="e.g. 9:00 AM - 9:00 PM" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Website URL (Optional)</mat-label>
              <input matInput [(ngModel)]="localFavForm.websiteUrl" placeholder="https://..." />
            </mat-form-field>
          </div>

          <div class="form-grid">
            <div class="stack">
              <mat-form-field appearance="outline">
                <mat-label>Cover Image URL (Optional)</mat-label>
                <input matInput [(ngModel)]="localFavForm.coverUrl" placeholder="https://..." />
              </mat-form-field>
              <input type="file" accept="image/jpeg,image/png,image/webp" [disabled]="uploadingLocalFavImage" (change)="onLocalFavImageSelected($event, 'coverUrl')" />
            </div>
            <div class="stack">
              <mat-form-field appearance="outline">
                <mat-label>Logo Image URL (Optional)</mat-label>
                <input matInput [(ngModel)]="localFavForm.logoUrl" placeholder="https://..." />
              </mat-form-field>
              <input type="file" accept="image/jpeg,image/png,image/webp" [disabled]="uploadingLocalFavImage" (change)="onLocalFavImageSelected($event, 'logoUrl')" />
            </div>
          </div>

          <mat-form-field appearance="outline">
            <mat-label>Services Offered / Description</mat-label>
            <textarea matInput rows="2" [(ngModel)]="localFavForm.description" placeholder="Short factual summary of services or offerings..."></textarea>
          </mat-form-field>

          <div class="checks">
            <mat-checkbox [(ngModel)]="localFavForm.isVerified">Mark as Verified Goa Business badge</mat-checkbox>
          </div>

          <div class="btn-row">
            <button mat-stroked-button type="button" [disabled]="saving || uploadingLocalFavImage" (click)="saveLocalFav(false)">
              Save as Pending Review
            </button>
            <button mat-flat-button color="primary" type="button" [disabled]="saving || uploadingLocalFavImage" (click)="saveLocalFav(true)">
              Save &amp; Activate (Live in Local Faves)
            </button>
          </div>
        </div>
      }

      <div class="header-row" style="margin-bottom: 0;">
        <span class="muted small">Showing {{ filteredBusinesses.length }} Local Faves in {{ selectedLocalityName }}</span>
        <mat-form-field appearance="outline" style="width: 180px;">
          <mat-label>Filter Status</mat-label>
          <mat-select [(ngModel)]="businessFilterStatus" (selectionChange)="applyBusinessFilter()">
            <mat-option value="">All Statuses</mat-option>
            <mat-option value="active">active</mat-option>
            <mat-option value="pending">pending</mat-option>
            <mat-option value="suspended">suspended</mat-option>
          </mat-select>
        </mat-form-field>
      </div>

      @for (biz of filteredBusinesses; track biz.id) {
        <div class="row-item">
          <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
            @if (businessThumbUrl(biz); as thumb) {
              <img [src]="thumb" [alt]="biz.name" class="biz-thumb" />
            } @else {
              <app-business-brand-logo [theme]="businessTheme(biz)" [size]="44" />
            }
            <div>
              <strong>{{ biz.name }}</strong>
              @if (biz.isVerified) {
                <span class="count-pill done" style="margin-left: 6px;">Verified</span>
              }
              <span class="count-pill" style="margin-left: 6px;">{{ biz.status }}</span>
              <div class="muted small">
                {{ formatCategoryLabel(biz.category) }} · {{ biz.localitySnapshot.name }} · {{ biz.serviceAreaText }}
                @if (biz.contactPhone) { · {{ biz.contactPhone }} }
              </div>
            </div>
          </div>
          <div class="btn-row">
            @if (biz.status !== 'active') {
              <button mat-flat-button color="primary" type="button" (click)="setBusinessStatus(biz, 'active', true)">
                Approve &amp; Verify
              </button>
              <button mat-stroked-button type="button" (click)="setBusinessStatus(biz, 'active', false)">
                Activate
              </button>
            } @else {
              <button mat-stroked-button type="button" (click)="setBusinessStatus(biz, 'active', !biz.isVerified)">
                {{ biz.isVerified ? 'Unverify' : 'Verify' }}
              </button>
              <button mat-stroked-button type="button" (click)="setBusinessStatus(biz, 'suspended', biz.isVerified)">
                Suspend
              </button>
            }
            <button mat-button color="warn" type="button" (click)="removeBusiness(biz)">Delete</button>
          </div>
        </div>
      } @empty {
        <p class="muted">
          No Local Faves seeded or submitted for {{ selectedLocalityName }} yet. Use "Add Local Fave" or "Upload Local Faves JSON" above.
        </p>
      }
    </mat-card>

    <!-- Marketplace Seeding (For Sale & Free) -->
    <mat-card class="panel stack">
      <div class="header-row" style="margin-bottom: 0;">
        <div>
          <h2>Marketplace Seeding · For Sale &amp; Free ({{ selectedLocalityName }})</h2>
          <p class="muted small">
            Seed INR &amp; Free community items directly into <code>marketplaceListings</code> for Web <code>/marketplace</code> &amp; Mobile Marketplace.
          </p>
        </div>
        <div class="btn-row">
          <span class="count-pill" [class.done]="activeMarketplaceCount > 0">
            {{ activeMarketplaceCount }} active · {{ closedMarketplaceCount }} reserved/sold
          </span>
          <button mat-stroked-button type="button" (click)="openMarketplaceJsonImport()">
            <mat-icon>upload_file</mat-icon>
            Upload Marketplace JSON
          </button>
          <button mat-flat-button color="primary" type="button" (click)="startMarketplaceForm()">
            <mat-icon>storefront</mat-icon>
            {{ showMarketplaceForm ? 'Close Form' : 'Add Marketplace Item' }}
          </button>
        </div>
      </div>

      @if (!marketplaceEnabled) {
        <div class="flag-warning">
          <span>
            <strong>Note:</strong> <code>featureFlags.marketplaceEnabled</code> is currently OFF in Application Settings.
            Enable it to show seeded Marketplace items on Web &amp; Mobile.
          </span>
          <a mat-stroked-button routerLink="/dashboard/localities/settings">Open Feature Flags</a>
        </div>
      }

      @if (showMarketplaceForm) {
        <div class="local-fav-form stack">
          <div class="form-grid">
            <mat-form-field appearance="outline">
              <mat-label>Listing Title</mat-label>
              <input matInput [(ngModel)]="marketplaceForm.title" placeholder="e.g. Teak Wood Dining Chair Set" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Category</mat-label>
              <mat-select [(ngModel)]="marketplaceForm.category" [disabled]="marketplaceForm.isFree">
                @for (cat of marketplaceCategories; track cat) {
                  <mat-option [value]="cat">{{ formatCategoryLabel(cat) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Locality</mat-label>
              <mat-select [(ngModel)]="marketplaceForm.localityId">
                @for (loc of localityOptions; track loc.id) {
                  <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>

          <div class="form-grid">
            <mat-form-field appearance="outline">
              <mat-label>Price (INR ₹)</mat-label>
              <input matInput type="number" min="0" [disabled]="marketplaceForm.isFree" [(ngModel)]="marketplaceForm.priceInr" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Original MRP ₹ (Optional for % discount)</mat-label>
              <input matInput type="number" min="0" [disabled]="marketplaceForm.isFree" [(ngModel)]="marketplaceForm.originalPriceInr" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Condition</mat-label>
              <mat-select [(ngModel)]="marketplaceForm.condition">
                @for (cond of marketplaceConditions; track cond) {
                  <mat-option [value]="cond">{{ formatCategoryLabel(cond) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Contact Preference</mat-label>
              <mat-select [(ngModel)]="marketplaceForm.contactPreference">
                @for (cp of marketplaceContactPreferences; track cp) {
                  <mat-option [value]="cp">{{ formatCategoryLabel(cp) }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
          </div>

          <div class="form-grid">
            <div class="stack">
              <mat-form-field appearance="outline">
                <mat-label>Product Photo URL (Optional)</mat-label>
                <input matInput [(ngModel)]="marketplaceForm.imageUrl" placeholder="https://..." />
              </mat-form-field>
              <input type="file" accept="image/jpeg,image/png,image/webp" [disabled]="uploadingMarketplaceImage" (change)="onMarketplaceImageSelected($event)" />
            </div>
            <mat-form-field appearance="outline">
              <mat-label>Seller Display Label</mat-label>
              <input matInput [(ngModel)]="marketplaceForm.sellerName" placeholder="Goa Connect Local Seller" />
            </mat-form-field>
          </div>

          <mat-form-field appearance="outline">
            <mat-label>Item Description</mat-label>
            <textarea matInput rows="2" [(ngModel)]="marketplaceForm.description" placeholder="Dimensions, condition, pickup neighbourhood notes..."></textarea>
          </mat-form-field>

          <div class="checks">
            <mat-checkbox [(ngModel)]="marketplaceForm.isFree">Give away for Free (₹0)</mat-checkbox>
          </div>

          <div class="btn-row">
            <button mat-flat-button color="primary" type="button" [disabled]="saving || uploadingMarketplaceImage" (click)="saveMarketplaceListing()">
              Publish Seeded Listing (30d Expiry)
            </button>
          </div>
        </div>
      }

      <div class="header-row" style="margin-bottom: 0;">
        <span class="muted small">Showing {{ filteredMarketplaceListings.length }} Marketplace items in {{ selectedLocalityName }}</span>
        <mat-form-field appearance="outline" style="width: 180px;">
          <mat-label>Filter Status</mat-label>
          <mat-select [(ngModel)]="marketplaceFilterStatus" (selectionChange)="applyMarketplaceFilter()">
            <mat-option value="">All Statuses</mat-option>
            <mat-option value="active">active</mat-option>
            <mat-option value="reserved">reserved</mat-option>
            <mat-option value="sold">sold</mat-option>
          </mat-select>
        </mat-form-field>
      </div>

      @for (item of filteredMarketplaceListings; track item.id) {
        <div class="row-item">
          <div style="display: flex; align-items: center; gap: 12px; min-width: 0;">
            @if (item.media.length > 0 && item.media[0].url) {
              <img [src]="item.media[0].url" [alt]="item.title" class="biz-thumb" />
            }
            <div>
              <strong>{{ item.title }}</strong>
              <span class="count-pill done" style="margin-left: 6px;">
                {{ item.isFree ? 'Free' : '₹' + item.priceInr }}
              </span>
              <span class="count-pill" style="margin-left: 6px;">{{ item.status }}</span>
              <div class="muted small">
                {{ formatCategoryLabel(item.category) }} · {{ item.localitySnapshot.name }} · {{ item.sellerSnapshot.displayName }}
              </div>
            </div>
          </div>
          <div class="btn-row">
            @if (item.status === 'active') {
              <button mat-stroked-button type="button" (click)="setMarketplaceStatus(item, 'reserved')">Reserved</button>
              <button mat-stroked-button type="button" (click)="setMarketplaceStatus(item, 'sold')">Mark Sold</button>
            } @else {
              <button mat-stroked-button type="button" (click)="setMarketplaceStatus(item, 'active', true)">Renew 30d</button>
            }
            <button mat-button color="warn" type="button" (click)="removeMarketplaceItem(item)">Delete</button>
          </div>
        </div>
      } @empty {
        <p class="muted">
          No Marketplace items seeded for {{ selectedLocalityName }} yet. Use "Add Marketplace Item" or "Upload Marketplace JSON" above.
        </p>
      }
    </mat-card>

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
      .count-pill.duplicate { background: #fef3c7; color: #92400e; }
      .count-pill.invalid { background: #fee2e2; color: #991b1b; }
      .json-upload-row { display: flex; align-items: center; gap: 12px; flex-wrap: wrap; }
      .preview-list { max-height: 280px; overflow-y: auto; border: 1px solid #e2e8f0; border-radius: 8px; padding: 0 12px; }
      .error-text { color: #b91c1c; margin: 0; }
      .warn-text { color: #b45309; margin: 0; }
      .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; }
      .checks { display: flex; gap: 16px; flex-wrap: wrap; }
      .filter-controls { display: flex; gap: 10px; flex-wrap: wrap; }
      .row-item { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 0; border-bottom: 1px solid #e2e8f0; }
      .flag-warning { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; padding: 10px 12px; border-radius: 8px; background: #fef3c7; border: 1px solid #fcd34d; font-size: 13px; color: #78350f; }
      .local-fav-form { padding: 12px; border-radius: 10px; border: 1px solid #e2e8f0; background: #f8fafc; }
      .biz-thumb { width: 52px; height: 40px; object-fit: cover; border-radius: 6px; border: 1px solid #e2e8f0; flex-shrink: 0; }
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
  readonly businessCategories = BUSINESS_CATEGORIES;
  readonly marketplaceCategories = MARKETPLACE_CATEGORIES;
  readonly marketplaceConditions = MARKETPLACE_CONDITIONS;
  readonly marketplaceContactPreferences = MARKETPLACE_CONTACT_PREFERENCES;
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
  uploadingLocalFavImage = false;
  uploadingMarketplaceImage = false;
  showQuickForm = false;
  showLocalFavForm = false;
  showMarketplaceForm = false;
  showJsonImport = false;
  importing = false;
  jsonImportMode: 'cms_content' | 'local_faves' | 'marketplace' = 'cms_content';
  jsonFileName = '';
  jsonRawInput = '';
  jsonParseError = '';
  jsonPreviewRows: JsonImportPreviewRow[] = [];
  localFavJsonPreviewRows: LocalFavJsonPreviewRow[] = [];
  marketplaceJsonPreviewRows: MarketplaceJsonPreviewRow[] = [];
  jsonConfirmVerified = false;
  jsonImportedCount = 0;

  filterType = '';
  filterState = '';
  businessFilterStatus = '';
  marketplaceFilterStatus = '';
  businessesEnabled = false;
  marketplaceEnabled = false;

  cmsItems: Record<string, unknown>[] = [];
  businesses: BusinessProfile[] = [];
  scopedBusinesses: BusinessProfile[] = [];
  filteredBusinesses: BusinessProfile[] = [];
  marketplaceListings: MarketplaceListing[] = [];
  scopedMarketplaceListings: MarketplaceListing[] = [];
  filteredMarketplaceListings: MarketplaceListing[] = [];
  sourcedNewsCount = 0;
  cmsEventsCount = 0;
  scopedItems: Record<string, unknown>[] = [];
  filteredItems: Record<string, unknown>[] = [];

  localFavForm: {
    name: string;
    category: BusinessCategory;
    localityId: string;
    serviceAreaText: string;
    address: string;
    servicesText: string;
    contactPhone: string;
    openingHours: string;
    websiteUrl: string;
    coverUrl: string;
    logoUrl: string;
    description: string;
    isVerified: boolean;
  } = {
    name: '',
    category: 'restaurants',
    localityId: 'loc_in_ga_sg_ponda',
    serviceAreaText: '',
    address: '',
    servicesText: '',
    contactPhone: '',
    openingHours: '',
    websiteUrl: '',
    coverUrl: '',
    logoUrl: '',
    description: '',
    isVerified: true,
  };

  marketplaceForm: {
    title: string;
    category: MarketplaceCategory;
    localityId: string;
    priceInr: number;
    originalPriceInr: number | null;
    isFree: boolean;
    condition: MarketplaceCondition;
    contactPreference: MarketplaceContactPreference;
    sellerName: string;
    imageUrl: string;
    media: MediaAttachment[];
    description: string;
  } = {
    title: '',
    category: 'furniture',
    localityId: 'loc_in_ga_sg_ponda',
    priceInr: 500,
    originalPriceInr: null,
    isFree: false,
    condition: 'good',
    contactPreference: 'in_app_inquiry',
    sellerName: 'Goa Connect Local Seller',
    imageUrl: '',
    media: [],
    description: '',
  };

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
      const [cmsList, articles, eventsRes, businessesList, bizEnabled, mktList, mktEnabled] =
        await Promise.all([
          this.cms.fetchContentList(),
          this.newsService.fetchArticles().catch(() => []),
          this.cms.fetchEvents().catch(() => ({ series: [], occurrences: [] })),
          this.cms.fetchBusinessesForCms(250).catch(() => []),
          this.cms.fetchBusinessesEnabledFlag().catch(() => false),
          this.cms.fetchMarketplaceListingsForCms(250).catch(() => []),
          this.cms.fetchMarketplaceEnabledFlag().catch(() => false),
        ]);
      this.cmsItems = cmsList;
      this.businesses = businessesList;
      this.businessesEnabled = bizEnabled;
      this.marketplaceListings = mktList;
      this.marketplaceEnabled = mktEnabled;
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
    this.scopedBusinesses = this.businesses.filter((b) =>
      this.matchesSelectedLocality(
        Array.isArray(b.localityAncestors) && b.localityAncestors.length > 0
          ? b.localityAncestors
          : [b.localityId]
      )
    );
    this.scopedMarketplaceListings = this.marketplaceListings.filter((item) =>
      this.matchesSelectedLocality(
        Array.isArray(item.localityAncestors) && item.localityAncestors.length > 0
          ? item.localityAncestors
          : [item.localityId]
      )
    );
    this.applyListFilter();
    this.applyBusinessFilter();
    this.applyMarketplaceFilter();
  }

  get activeBusinessesCount(): number {
    return this.scopedBusinesses.filter((b) => b.status === 'active').length;
  }

  get pendingBusinessesCount(): number {
    return this.scopedBusinesses.filter((b) => b.status === 'pending').length;
  }

  get activeMarketplaceCount(): number {
    return this.scopedMarketplaceListings.filter((i) => i.status === 'active').length;
  }

  get closedMarketplaceCount(): number {
    return this.scopedMarketplaceListings.filter(
      (i) => i.status === 'reserved' || i.status === 'sold'
    ).length;
  }

  applyBusinessFilter(): void {
    this.filteredBusinesses = this.scopedBusinesses.filter((b) =>
      this.businessFilterStatus ? b.status === this.businessFilterStatus : true
    );
  }

  applyMarketplaceFilter(): void {
    this.filteredMarketplaceListings = this.scopedMarketplaceListings.filter((item) =>
      this.marketplaceFilterStatus ? item.status === this.marketplaceFilterStatus : true
    );
  }

  formatCategoryLabel(val: string): string {
    if ((BUSINESS_CATEGORIES as readonly string[]).includes(val)) {
      return getBusinessCategoryLabel(val);
    }
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  businessThumbUrl(biz: BusinessProfile): string | null {
    return resolveBusinessLogoUrl(biz) ?? resolveBusinessCoverImage(biz);
  }

  businessTheme(biz: BusinessProfile) {
    return getBusinessBrandTheme(biz.category, biz.name);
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

  get activePreviewCount(): number {
    if (this.jsonImportMode === 'local_faves') return this.localFavJsonPreviewRows.length;
    if (this.jsonImportMode === 'marketplace') return this.marketplaceJsonPreviewRows.length;
    return this.jsonPreviewRows.length;
  }

  get activeValidJsonCount(): number {
    if (this.jsonImportMode === 'local_faves') {
      return this.localFavJsonPreviewRows.filter((r) => r.valid && !r.duplicateOf).length;
    }
    if (this.jsonImportMode === 'marketplace') {
      return this.marketplaceJsonPreviewRows.filter((r) => r.valid && !r.duplicateOf).length;
    }
    return this.jsonPreviewRows.filter((r) => r.valid && !r.duplicateOf).length;
  }

  get activeDuplicateJsonCount(): number {
    if (this.jsonImportMode === 'local_faves') {
      return this.localFavJsonPreviewRows.filter((r) => r.valid && Boolean(r.duplicateOf)).length;
    }
    if (this.jsonImportMode === 'marketplace') {
      return this.marketplaceJsonPreviewRows.filter((r) => r.valid && Boolean(r.duplicateOf)).length;
    }
    return this.jsonPreviewRows.filter((r) => r.valid && Boolean(r.duplicateOf)).length;
  }

  get activeInvalidJsonCount(): number {
    if (this.jsonImportMode === 'local_faves') {
      return this.localFavJsonPreviewRows.filter((r) => !r.valid).length;
    }
    if (this.jsonImportMode === 'marketplace') {
      return this.marketplaceJsonPreviewRows.filter((r) => !r.valid).length;
    }
    return this.jsonPreviewRows.filter((r) => !r.valid).length;
  }

  toggleJsonImport(): void {
    this.showJsonImport = !this.showJsonImport;
    if (this.showJsonImport) {
      this.jsonParseError = '';
    }
  }

  openLocalFavJsonImport(): void {
    this.jsonImportMode = 'local_faves';
    this.showJsonImport = true;
    this.jsonParseError = '';
    this.jsonPreviewRows = [];
    this.localFavJsonPreviewRows = [];
    this.marketplaceJsonPreviewRows = [];
  }

  openMarketplaceJsonImport(): void {
    this.jsonImportMode = 'marketplace';
    this.showJsonImport = true;
    this.jsonParseError = '';
    this.jsonPreviewRows = [];
    this.localFavJsonPreviewRows = [];
    this.marketplaceJsonPreviewRows = [];
  }

  startLocalFavForm(): void {
    this.showLocalFavForm = !this.showLocalFavForm;
    if (this.showLocalFavForm) {
      this.localFavForm = {
        name: '',
        category: 'restaurants',
        localityId: this.selectedLocalityId,
        serviceAreaText: '',
        address: '',
        servicesText: '',
        contactPhone: '',
        openingHours: '',
        websiteUrl: '',
        coverUrl: '',
        logoUrl: '',
        description: '',
        isVerified: true,
      };
    }
  }

  startMarketplaceForm(): void {
    this.showMarketplaceForm = !this.showMarketplaceForm;
    if (this.showMarketplaceForm) {
      this.marketplaceForm = {
        title: '',
        category: 'furniture',
        localityId: this.selectedLocalityId,
        priceInr: 500,
        originalPriceInr: null,
        isFree: false,
        condition: 'good',
        contactPreference: 'in_app_inquiry',
        sellerName: 'Goa Connect Local Seller',
        imageUrl: '',
        media: [],
        description: '',
      };
    }
  }

  async onMarketplaceImageSelected(evt: Event): Promise<void> {
    const input = evt.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    this.uploadingMarketplaceImage = true;
    try {
      const entityId = `mkt_${Date.now().toString(36)}`;
      const media = await this.cms.uploadCmsMediaAttachmentToR2(file, 'marketplace_image', entityId);
      this.marketplaceForm.imageUrl = media.url;
      this.marketplaceForm.media = [media];
      this.snack.open('Marketplace photo uploaded to Cloudflare R2.', 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Upload failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.uploadingMarketplaceImage = false;
      this.cdr.detectChanges();
    }
  }

  async saveMarketplaceListing(): Promise<void> {
    this.saving = true;
    try {
      await this.cms.saveSeededMarketplaceListing({
        ...this.marketplaceForm,
        status: 'active',
      });
      this.snack.open('Seeded Marketplace listing published!', 'OK', { duration: 3500 });
      this.showMarketplaceForm = false;
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to save Marketplace item', 'Close', {
        duration: 5000,
      });
    } finally {
      this.saving = false;
      this.cdr.detectChanges();
    }
  }

  async setMarketplaceStatus(
    item: MarketplaceListing,
    status: 'active' | 'reserved' | 'sold',
    renewExpiry = false
  ): Promise<void> {
    try {
      await this.cms.updateSeededMarketplaceStatus(item.id, status, renewExpiry);
      this.snack.open(`Updated ${item.title} (${status}).`, 'OK', { duration: 3000 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', {
        duration: 4500,
      });
    }
  }

  async removeMarketplaceItem(item: MarketplaceListing): Promise<void> {
    try {
      await this.cms.deleteSeededMarketplaceListing(item.id);
      this.snack.open(`Deleted ${item.title}.`, 'OK', { duration: 3000 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Delete failed', 'Close', {
        duration: 4500,
      });
    }
  }

  downloadSampleMarketplaceJson(): void {
    const sample = [
      {
        title: `Teak Wood Study Table (${this.selectedLocalityName})`,
        category: 'furniture',
        description: 'Well-maintained solid teak table available for local pickup.',
        priceInr: 3500,
        originalPriceInr: 5000,
        isFree: false,
        condition: 'good',
        contactPreference: 'in_app_inquiry',
        localityId: this.selectedLocalityId,
      },
      {
        title: `Terracotta Garden Pots Set of 4`,
        category: 'free_items',
        description: 'Clean clay pots for balcony gardening, pickup near market.',
        priceInr: 0,
        isFree: true,
        condition: 'good',
        localityId: this.selectedLocalityId,
      },
    ];
    const blob = new Blob([JSON.stringify(sample, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `goa-connect-marketplace-${this.selectedLocalityId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  async onLocalFavImageSelected(evt: Event, field: 'coverUrl' | 'logoUrl'): Promise<void> {
    const input = evt.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    this.uploadingLocalFavImage = true;
    try {
      const entityId = `biz_${Date.now().toString(36)}`;
      this.localFavForm[field] = await this.cms.uploadCmsImageToR2(file, 'business_image', entityId);
      this.snack.open('Image uploaded to Cloudflare R2.', 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Upload failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.uploadingLocalFavImage = false;
      this.cdr.detectChanges();
    }
  }

  async saveLocalFav(activateNow: boolean): Promise<void> {
    this.saving = true;
    try {
      await this.cms.saveLocalFavBusiness({
        ...this.localFavForm,
        services: this.localFavForm.servicesText,
        activateNow,
        verifyNow: this.localFavForm.isVerified,
      });
      this.snack.open(
        activateNow
          ? 'Local Fave saved and activated in directory!'
          : 'Local Fave saved as pending review.',
        'OK',
        { duration: 3500 }
      );
      this.showLocalFavForm = false;
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to save Local Fave', 'Close', {
        duration: 5000,
      });
    } finally {
      this.saving = false;
      this.cdr.detectChanges();
    }
  }

  async setBusinessStatus(
    biz: BusinessProfile,
    status: 'pending' | 'active' | 'suspended',
    isVerified: boolean
  ): Promise<void> {
    try {
      await this.cms.updateBusinessStatus(biz.id, { status, isVerified });
      this.snack.open(`Updated ${biz.name} (${status}, verified=${isVerified}).`, 'OK', {
        duration: 3000,
      });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', {
        duration: 4500,
      });
    }
  }

  async removeBusiness(biz: BusinessProfile): Promise<void> {
    try {
      await this.cms.deleteBusiness(biz.id);
      this.snack.open(`Deleted ${biz.name}.`, 'OK', { duration: 3000 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Delete failed', 'Close', {
        duration: 4500,
      });
    }
  }

  downloadSampleLocalFavJson(): void {
    const sample = [
      {
        name: `${this.selectedLocalityName} Spice Garden Cafe`,
        category: 'restaurants',
        serviceAreaText: `Main Market Road, ${this.selectedLocalityName}`,
        description: 'Family dining, Goan thalis, and local coastal snacks.',
        localityId: this.selectedLocalityId,
        contactPhone: '0832-2310000',
        websiteUrl: 'https://www.goa.gov.in/',
        openingHours: '8:30 AM - 10:30 PM',
      },
      {
        name: `${this.selectedLocalityName} Reliable Electricals`,
        category: 'electricians',
        serviceAreaText: `${this.selectedLocalityName} & surrounding wards`,
        description: 'Residential wiring, inverter setup, and emergency repairs.',
        localityId: this.selectedLocalityId,
        contactPhone: '9822000000',
        openingHours: '9:00 AM - 7:30 PM',
      },
    ];
    const blob = new Blob([JSON.stringify(sample, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `goa-connect-local-faves-${this.selectedLocalityId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  downloadSampleJson(): void {
    const sample = [
      {
        title: 'Ponda Municipal Market & Bus Stand Guide',
        contentType: 'local_guide',
        mappedFeedCategory: 'local_news',
        language: 'en',
        summary: 'Timings, parking zones, and essential civic facilities around Ponda market.',
        body: 'Located at the heart of Ponda, the municipal market operates daily from 6:00 AM to 8:30 PM.',
        localityIds: [this.selectedLocalityId],
        sourceAttribution: 'Goa Connect Editorial',
        sourceUrl: '',
      },
      {
        title: 'PWD Water Supply Maintenance Schedule',
        contentType: 'service_update',
        mappedFeedCategory: 'infrastructure',
        language: 'en',
        summary: 'Scheduled pipeline maintenance notice from PWD Water Supply Division.',
        body: 'Residents in affected wards are advised to store water in advance.',
        localityIds: [this.selectedLocalityId],
        sourceAttribution: 'PWD Goa',
        sourceUrl: 'https://www.goa.gov.in/',
        department: 'Public Works Department (Water)',
        referenceNumber: 'PWD/WD-XIX/2026/01',
      },
    ];
    const blob = new Blob([JSON.stringify(sample, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `goa-connect-seeding-${this.selectedLocalityId}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  onJsonFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    this.jsonFileName = file.name;
    const reader = new FileReader();
    reader.onload = () => {
      this.jsonRawInput = typeof reader.result === 'string' ? reader.result : '';
      this.parseJsonInput();
      if (input) input.value = '';
      this.cdr.detectChanges();
    };
    reader.onerror = () => {
      this.jsonParseError = 'Failed to read the selected JSON file.';
      if (input) input.value = '';
      this.cdr.detectChanges();
    };
    reader.readAsText(file);
  }

  parseJsonInput(): void {
    this.jsonParseError = '';
    this.jsonPreviewRows = [];
    this.localFavJsonPreviewRows = [];
    this.marketplaceJsonPreviewRows = [];
    const raw = this.jsonRawInput.trim();
    if (!raw) {
      this.jsonParseError = 'Paste JSON or select a .json file first.';
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      this.jsonParseError = err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON';
      return;
    }
    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
      ? (parsed as { items: unknown[] }).items
      : null;

    if (!list) {
      this.jsonParseError = 'JSON must be an array of items or an object with an "items" array.';
      return;
    }
    if (list.length === 0) {
      this.jsonParseError = 'The JSON array is empty.';
      return;
    }
    if (list.length > 200) {
      this.jsonParseError = 'Please upload at most 200 items per batch.';
      return;
    }

    const firstObj =
      list[0] && typeof list[0] === 'object' ? (list[0] as Record<string, unknown>) : null;
    const looksLikeLocalFav =
      firstObj &&
      ((typeof firstObj['name'] === 'string' && !firstObj['title']) ||
        firstObj['contentType'] === 'local_fav' ||
        firstObj['contentType'] === 'business' ||
        firstObj['type'] === 'local_fav');
    const looksLikeMarketplace =
      firstObj &&
      typeof firstObj['title'] === 'string' &&
      (firstObj['priceInr'] !== undefined || firstObj['isFree'] !== undefined);
    if (looksLikeLocalFav) {
      this.jsonImportMode = 'local_faves';
    } else if (looksLikeMarketplace) {
      this.jsonImportMode = 'marketplace';
    }

    if (this.jsonImportMode === 'local_faves') {
      const existingMap = this.buildLocalFavExistingKeyMap(this.businesses);
      const batchMap = new Map<string, string>();
      this.localFavJsonPreviewRows = list.map((entry, index) => {
        const row = this.normalizeLocalFavJsonRow(entry, index);
        if (row.valid && row.profile) {
          const keys = buildLocalFavDedupeKeys({
            id: row.explicitId,
            name: row.profile.name,
            localityId: row.profile.localityId,
            contactPhone: row.profile.contactPhone,
          });
          const dup = findDuplicateMatch(keys, existingMap, batchMap);
          if (dup) {
            row.duplicateOf = dup.matchedLabel;
            row.duplicateSource = dup.source;
          } else {
            const label = `row #${index + 1} (${row.profile.name})`;
            for (const key of keys) batchMap.set(key, label);
          }
        }
        return row;
      });
    } else if (this.jsonImportMode === 'marketplace') {
      const existingMap = this.buildMarketplaceExistingKeyMap(this.marketplaceListings);
      const batchMap = new Map<string, string>();
      this.marketplaceJsonPreviewRows = list.map((entry, index) => {
        const row = this.normalizeMarketplaceJsonRow(entry, index);
        if (row.valid && row.listing) {
          const keys = buildMarketplaceDedupeKeys({
            id: row.explicitId,
            title: row.listing.title,
            localityId: row.listing.localityId,
            priceInr: row.listing.priceInr,
            isFree: row.listing.isFree,
            description: row.listing.description,
          });
          const dup = findDuplicateMatch(keys, existingMap, batchMap);
          if (dup) {
            row.duplicateOf = dup.matchedLabel;
            row.duplicateSource = dup.source;
          } else {
            const label = `row #${index + 1} (${row.listing.title})`;
            for (const key of keys) batchMap.set(key, label);
          }
        }
        return row;
      });
    } else {
      const existingMap = this.buildCmsExistingKeyMap(this.cmsItems);
      const batchMap = new Map<string, string>();
      this.jsonPreviewRows = list.map((entry, index) => {
        const row = this.normalizeJsonRow(entry, index);
        if (row.valid) {
          const keys = buildCmsContentDedupeKeys({
            id: row.explicitId,
            title: row.title,
            contentType: row.contentType,
            primaryLocalityId: row.localityIds[0] ?? this.selectedLocalityId,
            localityIds: row.localityIds,
            sourceUrl: row.sourceUrl,
          });
          const dup = findDuplicateMatch(keys, existingMap, batchMap);
          if (dup) {
            row.duplicateOf = dup.matchedLabel;
            row.duplicateSource = dup.source;
          } else {
            const label = `row #${index + 1} (${row.title})`;
            for (const key of keys) batchMap.set(key, label);
          }
        }
        return row;
      });
    }
  }

  private buildCmsExistingKeyMap(items: readonly Record<string, unknown>[]): Map<string, string> {
    const map = new Map<string, string>();
    for (const item of items) {
      const label = `${String(item['title'] ?? item['id'] ?? 'existing item')} [${String(item['contentType'] ?? '')}]`;
      const keys = buildCmsContentDedupeKeys({
        id: item['id'],
        title: item['title'],
        contentType: item['contentType'],
        primaryLocalityId: item['primaryLocalityId'],
        localityIds: item['localityIds'],
        sourceUrl: item['sourceUrl'],
      });
      for (const key of keys) {
        if (!map.has(key)) map.set(key, label);
      }
    }
    return map;
  }

  private buildLocalFavExistingKeyMap(items: readonly BusinessProfile[]): Map<string, string> {
    const map = new Map<string, string>();
    for (const biz of items) {
      const label = `${biz.name} (${biz.localitySnapshot?.name || biz.localityId})`;
      const keys = buildLocalFavDedupeKeys({
        id: biz.id,
        name: biz.name,
        localityId: biz.localityId,
        contactPhone: biz.contactPhone,
      });
      for (const key of keys) {
        if (!map.has(key)) map.set(key, label);
      }
    }
    return map;
  }

  private buildMarketplaceExistingKeyMap(items: readonly MarketplaceListing[]): Map<string, string> {
    const map = new Map<string, string>();
    for (const l of items) {
      const label = `${l.title} (${l.localitySnapshot?.name || l.localityId})`;
      const keys = buildMarketplaceDedupeKeys({
        id: l.id,
        title: l.title,
        localityId: l.localityId,
        priceInr: l.priceInr,
        isFree: l.isFree,
        description: l.description,
      });
      for (const key of keys) {
        if (!map.has(key)) map.set(key, label);
      }
    }
    return map;
  }

  private normalizeLocalFavJsonRow(entry: unknown, index: number): LocalFavJsonPreviewRow {
    const obj = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
    const explicitId =
      typeof obj['id'] === 'string' && obj['id'].trim().length >= 3 ? obj['id'].trim() : undefined;
    const rawLocs = Array.isArray(obj['localityIds'])
      ? obj['localityIds'].filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
    const localityId =
      typeof obj['localityId'] === 'string' && obj['localityId'].trim()
        ? obj['localityId'].trim()
        : rawLocs[0] ?? this.selectedLocalityId;

    try {
      const profile = buildLocalFavBusinessProfileLocal({
        id: explicitId,
        ownerId: 'staff_preview',
        name: obj['name'] ?? obj['title'],
        category: obj['category'] ?? 'local_professionals',
        description: obj['description'] ?? obj['summary'],
        serviceAreaText: obj['serviceAreaText'] ?? obj['address'],
        address: obj['address'],
        services: obj['services'],
        localityId,
        contactPhone: obj['contactPhone'] ?? obj['phone'],
        websiteUrl: obj['websiteUrl'],
        openingHours: obj['openingHours'] ?? obj['hours'],
        logoUrl: obj['logoUrl'],
        coverUrl: obj['coverUrl'],
        isVerified: obj['isVerified'],
        status: obj['status'],
      });
      return { index, explicitId, valid: true, profile };
    } catch (err) {
      return {
        index,
        explicitId,
        valid: false,
        error: err instanceof Error ? err.message : 'Invalid business entry',
        profile: null,
      };
    }
  }

  private normalizeMarketplaceJsonRow(entry: unknown, index: number): MarketplaceJsonPreviewRow {
    const obj = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
    const explicitId =
      typeof obj['id'] === 'string' && obj['id'].trim().length >= 3 ? obj['id'].trim() : undefined;
    const localityId =
      typeof obj['localityId'] === 'string' && obj['localityId'].trim()
        ? obj['localityId'].trim()
        : this.selectedLocalityId;
    try {
      const listing = buildSeededMarketplaceListingLocal({
        id: explicitId,
        sellerId: 'staff_preview',
        sellerName: typeof obj['sellerName'] === 'string' ? obj['sellerName'] : 'Goa Connect Local Seller',
        title: obj['title'],
        description: obj['description'],
        category: obj['category'] ?? 'household',
        priceInr: obj['priceInr'],
        originalPriceInr: obj['originalPriceInr'],
        isFree: obj['isFree'],
        condition: obj['condition'],
        contactPreference: obj['contactPreference'],
        localityId,
        imageUrl: obj['imageUrl'],
        status: obj['status'],
      });
      return { index, explicitId, valid: true, listing };
    } catch (err) {
      return {
        index,
        explicitId,
        valid: false,
        error: err instanceof Error ? err.message : 'Invalid marketplace entry',
        listing: null,
      };
    }
  }

  async importLocalFavJsonItems(activateNow: boolean, verifyNow = false): Promise<void> {
    const candidateRows = this.localFavJsonPreviewRows.filter((r) => r.valid && r.profile);
    if (candidateRows.length === 0) return;

    this.importing = true;
    this.jsonImportedCount = 0;
    let succeeded = 0;
    let skippedDupes = 0;
    let failed = 0;
    this.cdr.detectChanges();

    try {
      const latestBusinesses = await this.cms.fetchBusinessesForCms(500).catch(() => this.businesses);
      const existingMap = this.buildLocalFavExistingKeyMap(latestBusinesses);
      const batchMap = new Map<string, string>();

      for (const row of candidateRows) {
        const p = row.profile!;
        const keys = buildLocalFavDedupeKeys({
          id: row.explicitId,
          name: p.name,
          localityId: p.localityId,
          contactPhone: p.contactPhone,
        });
        if (row.duplicateOf || findDuplicateMatch(keys, existingMap, batchMap)) {
          skippedDupes += 1;
          continue;
        }
        try {
          await this.cms.saveLocalFavBusiness({
            id: row.explicitId,
            name: p.name,
            category: p.category,
            description: p.description,
            serviceAreaText: p.serviceAreaText,
            address: p.address,
            services: p.services,
            localityId: p.localityId,
            contactPhone: p.contactPhone,
            websiteUrl: p.websiteUrl,
            openingHours: p.openingHours,
            logoUrl: p.logoUrl,
            coverUrl: p.coverUrl,
            activateNow,
            verifyNow: verifyNow && (p.isVerified || this.jsonConfirmVerified),
          });
          for (const key of keys) batchMap.set(key, p.name);
          succeeded += 1;
        } catch {
          failed += 1;
        }
        this.jsonImportedCount += 1;
        this.cdr.detectChanges();
      }

      const dupeNote = skippedDupes > 0 ? `, ${skippedDupes} duplicate(s) skipped` : '';
      const failNote = failed > 0 ? `, ${failed} failed` : '';
      this.snack.open(
        `Local Faves JSON import complete: ${succeeded} added${dupeNote}${failNote}.`,
        'OK',
        { duration: 4500 }
      );
      if (failed === 0) {
        this.showJsonImport = false;
        this.jsonRawInput = '';
        this.jsonFileName = '';
        this.localFavJsonPreviewRows = [];
        this.jsonConfirmVerified = false;
      }
      await this.loadAll();
    } finally {
      this.importing = false;
      this.cdr.detectChanges();
    }
  }

  async importMarketplaceJsonItems(): Promise<void> {
    const candidateRows = this.marketplaceJsonPreviewRows.filter((r) => r.valid && r.listing);
    if (candidateRows.length === 0) return;

    this.importing = true;
    this.jsonImportedCount = 0;
    let succeeded = 0;
    let skippedDupes = 0;
    let failed = 0;
    this.cdr.detectChanges();

    try {
      const latestListings = await this.cms
        .fetchMarketplaceListingsForCms(500)
        .catch(() => this.marketplaceListings);
      const existingMap = this.buildMarketplaceExistingKeyMap(latestListings);
      const batchMap = new Map<string, string>();

      for (const row of candidateRows) {
        const l = row.listing!;
        const keys = buildMarketplaceDedupeKeys({
          id: row.explicitId,
          title: l.title,
          localityId: l.localityId,
          priceInr: l.priceInr,
          isFree: l.isFree,
          description: l.description,
        });
        if (row.duplicateOf || findDuplicateMatch(keys, existingMap, batchMap)) {
          skippedDupes += 1;
          continue;
        }
        try {
          await this.cms.saveSeededMarketplaceListing({
            id: row.explicitId,
            title: l.title,
            description: l.description,
            category: l.category,
            priceInr: l.priceInr,
            originalPriceInr: l.originalPriceInr,
            isFree: l.isFree,
            condition: l.condition,
            contactPreference: l.contactPreference,
            localityId: l.localityId,
            media: l.media,
            status: l.status,
          });
          for (const key of keys) batchMap.set(key, l.title);
          succeeded += 1;
        } catch {
          failed += 1;
        }
        this.jsonImportedCount += 1;
        this.cdr.detectChanges();
      }

      const dupeNote = skippedDupes > 0 ? `, ${skippedDupes} duplicate(s) skipped` : '';
      const failNote = failed > 0 ? `, ${failed} failed` : '';
      this.snack.open(
        `Marketplace JSON import complete: ${succeeded} added${dupeNote}${failNote}.`,
        'OK',
        { duration: 4500 }
      );
      if (failed === 0) {
        this.showJsonImport = false;
        this.jsonRawInput = '';
        this.jsonFileName = '';
        this.marketplaceJsonPreviewRows = [];
      }
      await this.loadAll();
    } finally {
      this.importing = false;
      this.cdr.detectChanges();
    }
  }

  private normalizeJsonRow(entry: unknown, index: number): JsonImportPreviewRow {
    const obj = entry && typeof entry === 'object' ? (entry as Record<string, unknown>) : {};
    const explicitId =
      typeof obj['id'] === 'string' && obj['id'].trim().length >= 3 ? obj['id'].trim() : undefined;
    const errors: string[] = [];

    const title = typeof obj['title'] === 'string' ? obj['title'].trim() : '';
    if (!title) errors.push('Missing title');

    const rawType = typeof obj['contentType'] === 'string' ? obj['contentType'].trim() : 'local_guide';
    const contentType = this.allContentTypes.includes(rawType as CmsContentType)
      ? (rawType as CmsContentType)
      : 'local_guide';
    if (
      typeof obj['contentType'] === 'string' &&
      !this.allContentTypes.includes(rawType as CmsContentType)
    ) {
      errors.push(`Unsupported contentType "${rawType}"`);
    }

    const rawCat =
      typeof obj['mappedFeedCategory'] === 'string'
        ? obj['mappedFeedCategory'].trim()
        : typeof obj['category'] === 'string'
        ? obj['category'].trim()
        : 'local_news';
    const mappedFeedCategory = this.feedCategories.includes(rawCat as NewsCategory)
      ? (rawCat as NewsCategory)
      : 'local_news';

    const rawLang = typeof obj['language'] === 'string' ? obj['language'].trim() : 'en';
    const language: SupportedLanguage =
      rawLang === 'kok' || rawLang === 'mr' || rawLang === 'hi' ? rawLang : 'en';

    const rawLocs = Array.isArray(obj['localityIds'])
      ? obj['localityIds'].filter((x): x is string => typeof x === 'string' && x.trim().length > 0)
      : [];
    const localityIds = rawLocs.length > 0 ? rawLocs : [this.selectedLocalityId];

    const checklistObj =
      obj['verificationChecklist'] && typeof obj['verificationChecklist'] === 'object'
        ? (obj['verificationChecklist'] as Record<string, unknown>)
        : {};

    return {
      index,
      explicitId,
      valid: errors.length === 0,
      error: errors.length > 0 ? errors.join('; ') : undefined,
      title,
      contentType,
      mappedFeedCategory,
      language,
      summary: typeof obj['summary'] === 'string' ? obj['summary'].trim() : '',
      body: typeof obj['body'] === 'string' ? obj['body'].trim() : '',
      localityIds,
      sourceAttribution:
        typeof obj['sourceAttribution'] === 'string' && obj['sourceAttribution'].trim()
          ? obj['sourceAttribution'].trim()
          : 'Goa Connect Editorial',
      sourceUrl:
        typeof obj['sourceUrl'] === 'string' && obj['sourceUrl'].trim()
          ? obj['sourceUrl'].trim()
          : null,
      department:
        typeof obj['department'] === 'string' && obj['department'].trim()
          ? obj['department'].trim()
          : null,
      referenceNumber:
        typeof obj['referenceNumber'] === 'string' && obj['referenceNumber'].trim()
          ? obj['referenceNumber'].trim()
          : null,
      verificationChecklist: {
        sourceCrossChecked: Boolean(checklistObj['sourceCrossChecked']),
        localityConfirmed:
          checklistObj['localityConfirmed'] === undefined ? true : Boolean(checklistObj['localityConfirmed']),
        safetyReviewed: Boolean(checklistObj['safetyReviewed']),
      },
    };
  }

  async importJsonItems(publishNow: boolean): Promise<void> {
    const candidateRows = this.jsonPreviewRows.filter((r) => r.valid);
    if (candidateRows.length === 0) return;

    this.importing = true;
    this.jsonImportedCount = 0;
    let succeeded = 0;
    let skippedDupes = 0;
    let failed = 0;
    this.cdr.detectChanges();

    try {
      const latestCms = await this.cms.fetchContentList().catch(() => this.cmsItems);
      const existingMap = this.buildCmsExistingKeyMap(latestCms);
      const batchMap = new Map<string, string>();

      for (const row of candidateRows) {
        const keys = buildCmsContentDedupeKeys({
          id: row.explicitId,
          title: row.title,
          contentType: row.contentType,
          primaryLocalityId: row.localityIds[0] ?? this.selectedLocalityId,
          localityIds: row.localityIds,
          sourceUrl: row.sourceUrl,
        });
        if (row.duplicateOf || findDuplicateMatch(keys, existingMap, batchMap)) {
          skippedDupes += 1;
          continue;
        }
        try {
          const saved = await this.cms.saveContentDraft({
            ...(row.explicitId ? { id: row.explicitId } : {}),
            contentType: row.contentType,
            mappedFeedCategory: row.mappedFeedCategory,
            language: row.language,
            title: row.title,
            summary: row.summary,
            body: row.body,
            localityIds: row.localityIds,
            primaryLocalityId: row.localityIds[0] ?? this.selectedLocalityId,
            sourceAttribution: row.sourceAttribution,
            sourceUrl: row.sourceUrl,
            department: row.department,
            referenceNumber: row.referenceNumber,
            verificationChecklist: {
              sourceCrossChecked: publishNow ? true : row.verificationChecklist.sourceCrossChecked,
              localityConfirmed: row.verificationChecklist.localityConfirmed,
              safetyReviewed: publishNow ? true : row.verificationChecklist.safetyReviewed,
            },
            changeNote: `JSON bulk seeding (${this.selectedLocalityName})`,
          });

          if (publishNow && saved['id']) {
            await this.cms.transitionContent(String(saved['id']), {
              targetState: 'published',
              verifyNow: true,
              note: 'Verified and published from JSON Initial Content Seeding',
            });
          }
          for (const key of keys) batchMap.set(key, row.title);
          succeeded += 1;
        } catch {
          failed += 1;
        }
        this.jsonImportedCount += 1;
        this.cdr.detectChanges();
      }

      const dupeNote = skippedDupes > 0 ? `, ${skippedDupes} duplicate(s) skipped` : '';
      const failNote = failed > 0 ? `, ${failed} failed` : '';
      this.snack.open(
        `JSON import complete: ${succeeded} added${dupeNote}${failNote}.`,
        'OK',
        { duration: 4500 }
      );
      if (failed === 0) {
        this.showJsonImport = false;
        this.jsonRawInput = '';
        this.jsonFileName = '';
        this.jsonPreviewRows = [];
        this.jsonConfirmVerified = false;
      }
      await this.loadAll();
    } finally {
      this.importing = false;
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
