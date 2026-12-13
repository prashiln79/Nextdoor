import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatPaginatorModule, type PageEvent } from '@angular/material/paginator';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatStepperModule } from '@angular/material/stepper';
import {
  GOA_LOCALITIES_SEED,
  PUBLISHER_TRUST_LEVELS,
  PUBLISHER_TYPES,
  PUBLISHING_MODES,
  type LocalityLevel,
  type Publisher,
  type PublisherSource,
  type PublisherSourceType,
  type PublisherTrustLevel,
  type PublisherType,
  type PublisherVerificationStatus,
  type PublishingMode,
} from '../../shared';
import {
  AdminNewsService,
  type DiscoveredSourceDto,
  type SourceTestResponse,
} from './admin-news.service';
import {
  GOA_ASSIGNABLE_LOCALITIES,
  NEWS_ONBOARDING_CATEGORIES,
  SUGGESTED_GOA_PUBLISHERS,
  type SuggestedGoaPublisherPreset,
  formatLocalityLabel,
  formatTimestampSafe,
} from './news-ui-helpers';

@Component({
  selector: 'app-news-publishers-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatCheckboxModule,
    MatStepperModule,
    MatPaginatorModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatIconModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>News Publishers & Onboarding</h1>
        <p class="muted">
          Connect Goa & regional news agencies with explicit verification, independent trust
          governance, and podcast-vs-news feed isolation.
        </p>
      </div>
      <div class="btn-row">
        <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading">
          <mat-icon>refresh</mat-icon>
          Refresh
        </button>
        <button
          mat-stroked-button
          type="button"
          (click)="directoryOpen = !directoryOpen"
        >
          <mat-icon>travel_explore</mat-icon>
          {{ directoryOpen ? 'Hide Goa Directory' : 'Search Goa Publishers' }}
        </button>
        <button
          mat-flat-button
          color="primary"
          type="button"
          (click)="wizardOpen = !wizardOpen; selectedPublisher = null"
        >
          <mat-icon>{{ wizardOpen ? 'close' : 'add' }}</mat-icon>
          {{ wizardOpen ? 'Close Add Publisher Wizard' : 'Add Publisher' }}
        </button>
      </div>
    </div>

    <!-- Searchable Goa News Publishers Directory (always onboarded as unverified + REVIEW_REQUIRED) -->
    @if (directoryOpen) {
      <mat-card class="panel wizard-card">
        <div class="row-between">
          <div>
            <h2>Goa News Publishers Directory (Search & Onboard)</h2>
            <p class="muted" style="margin: 2px 0 8px;">
              Discovered public Goa news RSS &amp; News Sitemap feeds. Every added publisher starts as
              <strong>unverified</strong> and <strong>REVIEW_REQUIRED</strong> until an Admin
              explicitly reviews and verifies it.
            </p>
          </div>
          <div class="btn-row">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="addingDirectory || selectedDirectoryKeys().length === 0"
              (click)="addSelectedDirectoryPublishers()"
            >
              {{
                addingDirectory
                  ? 'Testing & Adding...'
                  : 'Add & Test Selected (' + selectedDirectoryKeys().length + ')'
              }}
            </button>
          </div>
        </div>

        <mat-form-field appearance="outline" style="width: 100%; margin-top: 6px;">
          <mat-label>Search Goa publishers, website, or feed URL</mat-label>
          <input matInput [(ngModel)]="directoryQuery" placeholder="Herald, Digital Goa, Prudent, Gomantak..." />
        </mat-form-field>

        <div class="dir-grid">
          @for (item of filteredDirectory(); track item.key) {
            <div class="dir-card">
              <div class="row-between" style="align-items: flex-start;">
                <mat-checkbox
                  [disabled]="isDirectoryPresetAdded(item) || addingDirectory"
                  [checked]="directorySelected[item.key] === true"
                  (change)="directorySelected[item.key] = $event.checked"
                >
                  <strong>{{ item.name }}</strong>
                </mat-checkbox>
                <div>
                  <span class="pill">{{ item.sourceType }}</span>
                  @if (isDirectoryPresetAdded(item)) {
                    <span class="pill ok">Already Added</span>
                  }
                </div>
              </div>
              <div class="muted">{{ item.description }}</div>
              <div class="muted" style="margin-top: 4px; word-break: break-all;">
                Feed: <code>{{ item.feedUrl }}</code>
              </div>
              <div class="btn-row" style="margin-top: 8px;">
                <button mat-stroked-button type="button" (click)="prefillWizardFromDirectory(item)">
                  Load in Wizard
                </button>
              </div>
            </div>
          }
        </div>
      </mat-card>
    }

    @if (globalPaused) {
      <mat-card class="warn-banner">
        <strong>PAUSE_ALL_AUTO_PUBLISHING is active:</strong> Newly imported articles are routed to
        the Import Queue regardless of individual publisher AUTO_PUBLISH settings.
      </mat-card>
    }

    <!-- 5-Step Add Publisher Workflow -->
    @if (wizardOpen) {
      <mat-card class="panel wizard-card">
        <h2>Add News Publisher (5-Step Onboarding)</h2>
        <mat-stepper linear #stepper>
          <!-- Step 1: Publisher Information -->
          <mat-step label="Publisher Info" [completed]="step1Complete()">
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Publisher Name *</mat-label>
                <input matInput [(ngModel)]="wizName" placeholder="e.g. Regional Daily Goa" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Website URL *</mat-label>
                <input matInput [(ngModel)]="wizWebsite" placeholder="https://example.com" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Logo URL (optional)</mat-label>
                <input matInput [(ngModel)]="wizLogoUrl" placeholder="https://example.com/logo.png" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Publisher Type</mat-label>
                <mat-select [(ngModel)]="wizType">
                  @for (t of publisherTypes; track t) {
                    <mat-option [value]="t">{{ t }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Country</mat-label>
                <input matInput [(ngModel)]="wizCountry" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>State</mat-label>
                <mat-select [(ngModel)]="wizStateId">
                  @for (st of states; track st.id) {
                    <mat-option [value]="st.id">{{ st.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Districts</mat-label>
                <mat-select [(ngModel)]="wizDistrictIds" multiple>
                  @for (d of districts; track d.id) {
                    <mat-option [value]="d.id">{{ d.name }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Contact Email</mat-label>
                <input matInput [(ngModel)]="wizEmail" placeholder="editorial@publisher.example" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Contact Phone</mat-label>
                <input matInput [(ngModel)]="wizPhone" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Initial Verification Status</mat-label>
                <mat-select [(ngModel)]="wizVerificationStatus">
                  <mat-option value="unverified">unverified (default)</mat-option>
                  <mat-option value="pending">pending admin verification</mat-option>
                  <mat-option value="verified">verified (explicit admin approval)</mat-option>
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Publisher Description</mat-label>
                <textarea matInput rows="2" [(ngModel)]="wizDescription"></textarea>
              </mat-form-field>
            </div>
            <div class="step-actions">
              <button mat-flat-button color="primary" matStepperNext type="button" [disabled]="!step1Complete()">
                Next: Discover Sources
              </button>
            </div>
          </mat-step>

          <!-- Step 2: Discover Sources -->
          <mat-step label="Discover Sources">
            <p class="muted">
              Auto-discover RSS, Atom, and XML Sitemaps from <code>{{ wizWebsite }}</code>, or
              add a manual RSS/API/article URL below. Podcast RSS audio feeds are classified
              separately and never mixed with written news feeds.
            </p>
            <div class="btn-row">
              <button
                mat-flat-button
                color="primary"
                type="button"
                (click)="runDiscoverSources()"
                [disabled]="discovering || !wizWebsite.trim()"
              >
                {{ discovering ? 'Discovering feeds...' : 'Discover Feeds & Sitemaps' }}
              </button>
            </div>

            @if (discoveredSources.length > 0) {
              <div class="stack" style="margin-top: 12px;">
                @for (src of discoveredSources; track src.feedUrl) {
                  <mat-card
                    class="sub-card"
                    [class.selected-card]="selectedCandidateUrl === src.feedUrl"
                  >
                    <div class="row-between">
                      <div>
                        <span class="pill">{{ src.sourceType }}</span>
                        <span
                          class="pill"
                          [class.warn]="src.contentClassification === 'podcast_audio'"
                          [class.ok]="src.contentClassification === 'news_article'"
                        >
                          {{ src.contentClassification }}
                        </span>
                        <span class="pill">{{ src.discoveryStatus }}</span>
                        <strong>{{ src.title }}</strong>
                        <div class="muted">
                          URL: <code>{{ src.feedUrl }}</code> · Samples: {{ src.sampleCount }} ·
                          Tested: {{ formatTime(src.lastTestedAt) }}
                        </div>
                        @if (src.description) {
                          <div class="muted">{{ src.description }}</div>
                        }
                        @for (w of src.warnings; track w) {
                          <div class="warn-text">{{ w }}</div>
                        }
                      </div>
                      <button
                        mat-stroked-button
                        color="primary"
                        type="button"
                        (click)="selectSourceToTest(src.feedUrl, src.sourceType)"
                      >
                        Select & Test
                      </button>
                    </div>
                  </mat-card>
                }
              </div>
            }

            <div class="form-grid" style="margin-top: 14px;">
              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Manual Feed / API / Article URL</mat-label>
                <input matInput [(ngModel)]="manualFeedUrl" placeholder="https://example.com/rss.xml" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Source Adapter Type</mat-label>
                <mat-select [(ngModel)]="manualFeedType">
                  <mat-option value="rss">RSS 2.0 Feed</mat-option>
                  <mat-option value="atom">Atom 1.0 Feed</mat-option>
                  <mat-option value="sitemap">XML Sitemap / News Sitemap</mat-option>
                  <mat-option value="api">JSON API Adapter</mat-option>
                  <mat-option value="manual_url">Single Article URL</mat-option>
                </mat-select>
              </mat-form-field>
            </div>

            <div class="step-actions">
              <button mat-button matStepperPrevious type="button">Back</button>
              <button
                mat-flat-button
                color="primary"
                matStepperNext
                type="button"
                (click)="runTestSelectedSource()"
                [disabled]="!manualFeedUrl.trim() && !selectedCandidateUrl"
              >
                Next: Test Connection
              </button>
            </div>
          </mat-step>

          <!-- Step 3: Test Connection -->
          <mat-step label="Test Connection">
            <div class="row-between">
              <p class="muted">
                Testing feed structure and verifying sample article extraction before confirming source activation.
              </p>
              <button
                mat-stroked-button
                color="primary"
                type="button"
                (click)="runTestSelectedSource()"
                [disabled]="testingSource"
              >
                {{ testingSource ? 'Testing...' : 'Re-Test Source' }}
              </button>
            </div>

            @if (testingSource) {
              <div class="center-pad"><mat-spinner diameter="28"></mat-spinner></div>
            } @else if (testResult) {
              <div class="stack" style="margin-top: 10px;">
                <div class="row-between">
                  <div>
                    <span class="pill">{{ testResult.sourceType }}</span>
                    <span
                      class="pill"
                      [class.warn]="testResult.contentClassification === 'podcast_audio'"
                      [class.ok]="testResult.validStructure && testResult.contentClassification === 'news_article'"
                    >
                      {{ testResult.contentClassification }}
                    </span>
                    <strong>{{ testResult.feedTitle || testResult.feedUrl }}</strong>
                  </div>
                  <mat-checkbox [(ngModel)]="wizSourceConfirmed">
                    Confirm & connect this source
                  </mat-checkbox>
                </div>

                @if (testResult.errors.length > 0) {
                  <div class="error-box">
                    @for (e of testResult.errors; track e) {
                      <div>{{ e }}</div>
                    }
                  </div>
                }
                @for (w of testResult.warnings; track w) {
                  <div class="warn-banner">{{ w }}</div>
                }

                @for (sample of testResult.samples.slice(0, 5); track sample.originalUrl) {
                  <mat-card class="sub-card">
                    <div class="sample-row">
                      @if (sample.thumbnailUrl) {
                        <img [src]="sample.thumbnailUrl" alt="thumbnail" class="sample-thumb" />
                      }
                      <div class="flex-1">
                        <strong>{{ sample.title || '(Missing title)' }}</strong>
                        <p class="muted">{{ sample.description || '(No excerpt)' }}</p>
                        <div class="muted">
                          Source: {{ sample.articleSource }} ·
                          @if (sample.author) { Author: {{ sample.author }} · }
                          @if (sample.categoryRaw) { Category: {{ sample.categoryRaw }} · }
                          Published: {{ formatTime(sample.publishedAt) }} ·
                          <a [href]="sample.originalUrl" target="_blank" rel="noopener">Original URL</a>
                        </div>
                        @for (pw of sample.parseWarnings; track pw) {
                          <div class="warn-text">{{ pw }}</div>
                        }
                      </div>
                    </div>
                  </mat-card>
                }
              </div>
            }

            <div class="step-actions">
              <button mat-button matStepperPrevious type="button">Back</button>
              <button mat-flat-button color="primary" matStepperNext type="button">
                Next: Publishing Config
              </button>
            </div>
          </mat-step>

          <!-- Step 4: Publishing Configuration -->
          <mat-step label="Publishing Config">
            <p class="muted">
              New publishers default to <strong>REVIEW_REQUIRED</strong>. Trust level and publishing
              mode remain independent — automatic publishing requires explicit admin authorization
              and a verified publisher status.
            </p>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Publishing Mode</mat-label>
                <mat-select [(ngModel)]="wizPublishingMode">
                  @for (m of publishingModes; track m) {
                    <mat-option [value]="m">{{ m }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Trust Level</mat-label>
                <mat-select [(ngModel)]="wizTrustLevel">
                  @for (tl of trustLevels; track tl) {
                    <mat-option [value]="tl">{{ tl }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Max Articles Per Sync</mat-label>
                <input matInput type="number" min="1" max="100" [(ngModel)]="wizMaxPerSync" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Sync Frequency (minutes)</mat-label>
                <input matInput type="number" min="5" max="1440" [(ngModel)]="wizSyncMinutes" />
              </mat-form-field>
            </div>

            <mat-checkbox
              [(ngModel)]="wizAutoPublishAuthorized"
              [disabled]="wizPublishingMode !== 'AUTO_PUBLISH' || wizVerificationStatus !== 'verified'"
            >
              Explicitly authorize AUTO_PUBLISH for verified written news articles (requires Verified publisher & TRUSTED/VERIFIED level)
            </mat-checkbox>

            <div class="step-actions">
              <button mat-button matStepperPrevious type="button">Back</button>
              <button mat-flat-button color="primary" matStepperNext type="button">
                Next: Categories & Localities
              </button>
            </div>
          </mat-step>

          <!-- Step 5: Categories & Goa Localities -->
          <mat-step label="Categories & Localities">
            <p class="muted">
              Select permitted editorial categories and Goa hierarchy coverage. Imported articles are
              only assigned to narrow towns/wards when strong unambiguous evidence exists.
            </p>

            <h3>Allowed News Categories</h3>
            <div class="chip-grid">
              @for (cat of categoryOptions; track cat.value) {
                <mat-checkbox
                  [checked]="wizCategories.includes(cat.value)"
                  (change)="toggleWizCategory(cat.value, $event.checked)"
                >
                  {{ cat.label }}
                </mat-checkbox>
              }
            </div>

            <h3>Allowed Goa Localities (India &gt; State &gt; District &gt; Taluka &gt; Village &gt; Ward)</h3>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Filter Level</mat-label>
                <mat-select [(ngModel)]="geoLevelFilter">
                  <mat-option value="all">All Hierarchy Levels</mat-option>
                  <mat-option value="state">State (Goa)</mat-option>
                  <mat-option value="district">Districts</mat-option>
                  <mat-option value="taluka">Talukas</mat-option>
                  <mat-option value="city_village">Villages / Towns</mat-option>
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Permitted Localities</mat-label>
                <mat-select [(ngModel)]="wizLocalities" multiple>
                  @for (loc of filteredGeoLocalities; track loc.id) {
                    <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </div>

            <div class="step-actions">
              <button mat-button matStepperPrevious type="button">Back</button>
              <button
                mat-flat-button
                color="primary"
                type="button"
                (click)="finishOnboarding()"
                [disabled]="savingWizard"
              >
                {{ savingWizard ? 'Saving Publisher...' : 'Save Publisher & Finish' }}
              </button>
            </div>
          </mat-step>
        </mat-stepper>
      </mat-card>
    }

    <!-- Filter & Search Bar -->
    <mat-card class="panel" style="margin-bottom: 16px;">
      <div class="filter-row">
        <mat-form-field appearance="outline" class="search-field">
          <mat-label>Search publisher name or website</mat-label>
          <input matInput [(ngModel)]="searchQuery" (ngModelChange)="applyFilters()" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Verification</mat-label>
          <mat-select [(ngModel)]="filterVerification" (ngModelChange)="applyFilters()">
            <mat-option value="all">All</mat-option>
            <mat-option value="verified">verified</mat-option>
            <mat-option value="pending">pending</mat-option>
            <mat-option value="unverified">unverified</mat-option>
            <mat-option value="rejected">rejected</mat-option>
          </mat-select>
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Publishing Mode</mat-label>
          <mat-select [(ngModel)]="filterMode" (ngModelChange)="applyFilters()">
            <mat-option value="all">All</mat-option>
            @for (m of publishingModes; track m) {
              <mat-option [value]="m">{{ m }}</mat-option>
            }
          </mat-select>
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Trust Level</mat-label>
          <mat-select [(ngModel)]="filterTrust" (ngModelChange)="applyFilters()">
            <mat-option value="all">All</mat-option>
            @for (tl of trustLevels; track tl) {
              <mat-option [value]="tl">{{ tl }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
      </div>
    </mat-card>

    @if (loading) {
      <div class="center-pad"><mat-spinner diameter="32"></mat-spinner></div>
    } @else {
      <mat-card class="panel table-card">
        <div class="table-scroll">
          <table class="pub-table">
            <thead>
              <tr>
                <th>Publisher</th>
                <th>Verification</th>
                <th>Trust</th>
                <th>Publishing Mode</th>
                <th>Sources</th>
                <th>Last Sync</th>
                <th>Imported / Published</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              @for (pub of pagedPublishers; track pub.id) {
                <tr>
                  <td>
                    <div class="pub-cell">
                      @if (pub.logoUrl) {
                        <img [src]="pub.logoUrl" alt="logo" class="pub-logo" />
                      } @else {
                        <div class="pub-avatar">{{ pub.name.slice(0, 2).toUpperCase() }}</div>
                      }
                      <div>
                        <strong>{{ pub.name }}</strong>
                        <div class="muted">
                          <a [href]="pub.websiteUrl" target="_blank" rel="noopener">{{ pub.websiteUrl }}</a>
                        </div>
                      </div>
                    </div>
                  </td>
                  <td>
                    <span class="pill" [class.ok]="(pub.verificationStatus ?? (pub.isVerified ? 'verified' : 'unverified')) === 'verified'">
                      {{ pub.verificationStatus ?? (pub.isVerified ? 'verified' : 'unverified') }}
                    </span>
                  </td>
                  <td>
                    <span class="pill" [class.warn]="pub.trustLevel === 'SUSPENDED'">
                      {{ pub.trustLevel ?? 'UNVERIFIED' }} ({{ pub.trustScore ?? 0 }})
                    </span>
                  </td>
                  <td>
                    <span class="pill" [class.ok]="pub.publishingMode === 'AUTO_PUBLISH' && pub.autoPublishEnabled">
                      {{ pub.publishingMode ?? 'REVIEW_REQUIRED' }}
                    </span>
                    @if (pub.autoPublishEnabled) {
                      <div class="ok-text">Auto-publish ON</div>
                    }
                  </td>
                  <td>{{ sourceCountFor(pub.id, pub.connectedSourcesCount) }}</td>
                  <td class="muted">{{ formatTime(pub.lastSuccessfulSyncAt) }}</td>
                  <td>{{ pub.importedArticleCount ?? 0 }} / {{ pub.publishedArticleCount ?? 0 }}</td>
                  <td>
                    <span class="pill" [class.ok]="pub.isActive !== false && pub.status === 'active'" [class.warn]="pub.status === 'suspended'">
                      {{ pub.isActive === false ? 'disconnected' : pub.status }}
                    </span>
                  </td>
                  <td>
                    <div class="btn-row">
                      <button mat-stroked-button type="button" (click)="openInspector(pub)">
                        Details / Trust
                      </button>
                      <button
                        mat-stroked-button
                        color="primary"
                        type="button"
                        (click)="quickVerify(pub)"
                      >
                        Verify
                      </button>
                      <button
                        mat-stroked-button
                        type="button"
                        (click)="toggleActiveState(pub)"
                      >
                        {{ pub.isActive === false || pub.status === 'suspended' ? 'Activate' : 'Deactivate' }}
                      </button>
                      <button
                        mat-stroked-button
                        color="warn"
                        type="button"
                        (click)="disconnect(pub)"
                      >
                        Disconnect
                      </button>
                      <button
                        mat-stroked-button
                        color="warn"
                        type="button"
                        (click)="deletePublisher(pub)"
                        [disabled]="deletingPublisherId === pub.id"
                      >
                        {{ deletingPublisherId === pub.id ? 'Deleting...' : 'Delete' }}
                      </button>
                    </div>
                  </td>
                </tr>
              } @empty {
                <tr>
                  <td colspan="9" class="muted" style="text-align:center; padding: 24px;">
                    No publishers match the current filters.
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>

        <mat-paginator
          [length]="filteredPublishers.length"
          [pageSize]="pageSize"
          [pageIndex]="pageIndex"
          [pageSizeOptions]="[5, 10, 25]"
          (page)="onPageChange($event)"
        ></mat-paginator>
      </mat-card>
    }

    <!-- Selected Publisher Governance, Trust & Edit Panel -->
    @if (selectedPublisher; as sp) {
      <mat-card class="panel" style="margin-top: 16px;">
        <div class="row-between">
          <h2>Publisher Governance & Trust: {{ sp.name }}</h2>
          <button mat-button type="button" (click)="selectedPublisher = null">Close</button>
        </div>

        <div class="form-grid">
          <mat-form-field appearance="outline">
            <mat-label>Edit Name</mat-label>
            <input matInput [(ngModel)]="editName" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Edit Website URL</mat-label>
            <input matInput [(ngModel)]="editWebsite" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Logo URL</mat-label>
            <input matInput [(ngModel)]="editLogoUrl" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Verification Status</mat-label>
            <mat-select [(ngModel)]="editVerificationStatus">
              <mat-option value="unverified">unverified</mat-option>
              <mat-option value="pending">pending</mat-option>
              <mat-option value="verified">verified</mat-option>
              <mat-option value="rejected">rejected</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Trust Level (Independent of Mode)</mat-label>
            <mat-select [(ngModel)]="editTrustLevel">
              @for (tl of trustLevels; track tl) {
                <mat-option [value]="tl">{{ tl }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Publishing Mode</mat-label>
            <mat-select [(ngModel)]="editPublishingMode">
              @for (m of publishingModes; track m) {
                <mat-option [value]="m">{{ m }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Max Articles Per Sync</mat-label>
            <input matInput type="number" min="1" max="100" [(ngModel)]="editMaxPerSync" />
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Governance Note</mat-label>
            <input matInput [(ngModel)]="editNote" />
          </mat-form-field>
        </div>

        <div style="margin: 10px 0;">
          <mat-checkbox
            [(ngModel)]="editAutoPublishEnabled"
            [disabled]="editPublishingMode !== 'AUTO_PUBLISH'"
          >
            Explicitly authorize AUTO_PUBLISH (Server requires Verified + VERIFIED/TRUSTED level)
          </mat-checkbox>
        </div>

        @if (sp.qualityMetrics; as qm) {
          <div class="metrics-grid">
            <div class="metric-box"><strong>Feed Availability</strong><div>{{ qm.feedAvailabilityPct }}%</div></div>
            <div class="metric-box"><strong>Invalid Articles</strong><div>{{ qm.invalidArticlePct }}%</div></div>
            <div class="metric-box"><strong>Duplicate Rate</strong><div>{{ qm.duplicateArticlePct }}%</div></div>
            <div class="metric-box"><strong>Broken URLs</strong><div>{{ qm.brokenUrlPct }}%</div></div>
            <div class="metric-box"><strong>Malformed Articles</strong><div>{{ qm.malformedArticlePct }}%</div></div>
            <div class="metric-box"><strong>Withdrawals / Incidents</strong><div>{{ qm.correctionWithdrawalCount }} / {{ qm.moderationIncidentsCount }}</div></div>
            <div class="metric-box"><strong>Approved By</strong><div>{{ sp.approvedBy || 'Not approved' }}</div></div>
            <div class="metric-box"><strong>Allowed Localities</strong><div>{{ formatAllowedLocs(sp.allowedLocalities) }}</div></div>
          </div>
        }

        <div class="step-actions">
          <button mat-stroked-button type="button" (click)="savePublisherVerification(sp)">
            Save Verification & Trust
          </button>
          <button mat-flat-button color="primary" type="button" (click)="savePublisherMetadataAndConfig(sp)">
            Save Metadata & Publishing Config
          </button>
        </div>
      </mat-card>
    }
  `,
  styles: [
    `
      .page-head { display: flex; justify-content: space-between; align-items: flex-start; gap: 16px; flex-wrap: wrap; margin-bottom: 16px; }
      h1 { margin: 0; font-size: 22px; }
      h2 { margin: 0 0 12px; font-size: 18px; }
      h3 { margin: 14px 0 8px; font-size: 14px; }
      .panel { padding: 18px; border-radius: 12px; border: 1px solid var(--gc-border); }
      .wizard-card { margin-bottom: 18px; }
      .sub-card { padding: 12px; border-radius: 10px; border: 1px solid var(--gc-border); }
      .selected-card { border-color: var(--gc-primary); background: var(--gc-primary-light); }
      .warn-banner { padding: 12px 16px; border-radius: 10px; background: #fff3e0; color: #7a4100; border: 1px solid #f0b35e; margin-bottom: 14px; }
      .error-box { padding: 10px; border-radius: 8px; background: #fdecec; color: #b71c1c; font-size: 13px; }
      .warn-text { color: #b25e00; font-size: 12px; margin-top: 4px; font-weight: 500; }
      .ok-text { color: var(--gc-primary-dark); font-size: 11px; font-weight: 600; margin-top: 4px; }
      .form-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px; margin-top: 10px; }
      .span-2 { grid-column: span 2; }
      .chip-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(190px, 1fr)); gap: 6px; }
      .filter-row { display: flex; gap: 10px; flex-wrap: wrap; align-items: center; }
      .search-field { flex: 1; min-width: 220px; }
      .stack { display: flex; flex-direction: column; gap: 10px; }
      .row-between { display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap; }
      .btn-row { display: flex; gap: 6px; flex-wrap: wrap; }
      .step-actions { display: flex; gap: 10px; margin-top: 16px; }
      .table-card { padding: 0; overflow: hidden; }
      .table-scroll { overflow-x: auto; }
      .pub-table { width: 100%; border-collapse: collapse; font-size: 13px; }
      .pub-table th, .pub-table td { padding: 12px 14px; border-bottom: 1px solid var(--gc-border); text-align: left; vertical-align: middle; }
      .pub-table th { font-weight: 600; background: #f8faf8; white-space: nowrap; }
      .pub-cell { display: flex; align-items: center; gap: 10px; }
      .pub-logo { width: 34px; height: 34px; border-radius: 8px; object-fit: cover; }
      .pub-avatar { width: 34px; height: 34px; border-radius: 8px; background: var(--gc-primary-light); color: var(--gc-primary-dark); display: grid; place-items: center; font-weight: 700; font-size: 12px; }
      .pill { display: inline-block; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #eef2ee; margin-right: 4px; }
      .pill.ok { background: var(--gc-primary-light); color: var(--gc-primary-dark); }
      .pill.warn { background: #fff3e0; color: #a15500; }
      .muted { font-size: 12px; color: var(--gc-text-secondary); }
      .sample-row { display: flex; gap: 12px; align-items: flex-start; }
      .sample-thumb { width: 96px; height: 64px; object-fit: cover; border-radius: 8px; }
      .flex-1 { flex: 1; }
      .metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-top: 12px; }
      .metric-box { padding: 10px; border-radius: 8px; background: var(--gc-bg); border: 1px solid var(--gc-border); font-size: 12px; }
      .dir-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 10px; }
      .dir-card { padding: 12px; border-radius: 10px; border: 1px solid var(--gc-border); background: var(--gc-bg); }
      .center-pad { padding: 32px; display: flex; justify-content: center; }
    `,
  ],
})
export class NewsPublishersPageComponent implements OnInit {
  private readonly newsService = inject(AdminNewsService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly publisherTypes = PUBLISHER_TYPES;
  readonly trustLevels = PUBLISHER_TRUST_LEVELS;
  readonly publishingModes = PUBLISHING_MODES;
  readonly categoryOptions = NEWS_ONBOARDING_CATEGORIES;
  readonly states = GOA_LOCALITIES_SEED.filter((l) => l.level === 'state');
  readonly districts = GOA_LOCALITIES_SEED.filter((l) => l.level === 'district');

  loading = false;
  globalPaused = false;
  deletingPublisherId: string | null = null;
  publishers: Publisher[] = [];
  sources: PublisherSource[] = [];
  filteredPublishers: Publisher[] = [];
  pagedPublishers: Publisher[] = [];

  searchQuery = '';
  filterVerification = 'all';
  filterMode = 'all';
  filterTrust = 'all';
  pageIndex = 0;
  pageSize = 10;

  // Goa Directory state
  readonly goaDirectory = SUGGESTED_GOA_PUBLISHERS;
  directoryOpen = false;
  directoryQuery = '';
  directorySelected: Record<string, boolean> = {};
  addingDirectory = false;

  // Wizard state
  wizardOpen = false;
  savingWizard = false;
  discovering = false;
  testingSource = false;

  wizName = '';
  wizWebsite = '';
  wizLogoUrl = '';
  wizType: PublisherType = 'news_agency';
  wizCountry = 'India';
  wizStateId = 'loc_in_ga';
  wizDistrictIds: string[] = [];
  wizEmail = '';
  wizPhone = '';
  wizVerificationStatus: PublisherVerificationStatus = 'unverified';
  wizDescription = '';

  discoveredSources: DiscoveredSourceDto[] = [];
  selectedCandidateUrl = '';
  manualFeedUrl = '';
  manualFeedType: PublisherSourceType = 'rss';
  testResult: SourceTestResponse | null = null;
  wizSourceConfirmed = false;

  wizPublishingMode: PublishingMode = 'REVIEW_REQUIRED';
  wizTrustLevel: PublisherTrustLevel = 'UNVERIFIED';
  wizAutoPublishAuthorized = false;
  wizMaxPerSync = 20;
  wizSyncMinutes = 30;
  wizCategories: string[] = ['goa_news', 'local_news'];
  wizLocalities: string[] = ['loc_in_ga'];
  geoLevelFilter: LocalityLevel | 'all' = 'all';

  // Selected Inspector / Editor
  selectedPublisher: Publisher | null = null;
  editName = '';
  editWebsite = '';
  editLogoUrl = '';
  editVerificationStatus: PublisherVerificationStatus = 'unverified';
  editTrustLevel: PublisherTrustLevel = 'UNVERIFIED';
  editPublishingMode: PublishingMode = 'REVIEW_REQUIRED';
  editAutoPublishEnabled = false;
  editMaxPerSync = 20;
  editNote = '';

  get filteredGeoLocalities() {
    if (this.geoLevelFilter === 'all') return GOA_ASSIGNABLE_LOCALITIES;
    return GOA_ASSIGNABLE_LOCALITIES.filter((l) => l.level === this.geoLevelFilter);
  }

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const [pubs, srcs, settings] = await Promise.all([
        this.newsService.fetchPublishers(),
        this.newsService.fetchSources(),
        this.newsService.fetchPublishingSettings(),
      ]);
      this.publishers = pubs;
      this.sources = srcs;
      this.globalPaused = settings.pauseAllAutoPublishing;
      this.applyFilters();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed loading publishers', 'Close', {
        duration: 4000,
      });
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  applyFilters(): void {
    const q = this.searchQuery.trim().toLowerCase();
    this.filteredPublishers = this.publishers.filter((p) => {
      if (q && !p.name.toLowerCase().includes(q) && !p.websiteUrl.toLowerCase().includes(q)) {
        return false;
      }
      const ver = p.verificationStatus ?? (p.isVerified ? 'verified' : 'unverified');
      if (this.filterVerification !== 'all' && ver !== this.filterVerification) return false;
      if (this.filterMode !== 'all' && (p.publishingMode ?? 'REVIEW_REQUIRED') !== this.filterMode) {
        return false;
      }
      if (this.filterTrust !== 'all' && (p.trustLevel ?? 'UNVERIFIED') !== this.filterTrust) {
        return false;
      }
      return true;
    });
    this.pageIndex = 0;
    this.slicePage();
  }

  onPageChange(evt: PageEvent): void {
    this.pageIndex = evt.pageIndex;
    this.pageSize = evt.pageSize;
    this.slicePage();
  }

  private slicePage(): void {
    const start = this.pageIndex * this.pageSize;
    this.pagedPublishers = this.filteredPublishers.slice(start, start + this.pageSize);
  }

  sourceCountFor(pubId: string, fallback?: number): number {
    const counted = this.sources.filter((s) => s.publisherId === pubId).length;
    return counted || fallback || 0;
  }

  step1Complete(): boolean {
    return this.wizName.trim().length >= 2 && /^https?:\/\//i.test(this.wizWebsite.trim());
  }

  async runDiscoverSources(): Promise<void> {
    this.discovering = true;
    this.discoveredSources = [];
    this.cdr.detectChanges();
    try {
      const res = await this.newsService.discoverSources(this.wizWebsite.trim());
      this.discoveredSources = res.sources;
      const firstNews = res.sources.find((s) => s.contentClassification === 'news_article');
      if (firstNews) {
        this.selectSourceToTest(firstNews.feedUrl, firstNews.sourceType);
      }
      this.snack.open(`Detected ${res.sources.length} candidate feed/sitemap source(s).`, 'OK', {
        duration: 3000,
      });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Discovery failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.discovering = false;
      this.cdr.detectChanges();
    }
  }

  selectSourceToTest(feedUrl: string, type: PublisherSourceType): void {
    this.selectedCandidateUrl = feedUrl;
    this.manualFeedUrl = feedUrl;
    this.manualFeedType = type;
  }

  async runTestSelectedSource(): Promise<void> {
    const targetUrl = (this.manualFeedUrl || this.selectedCandidateUrl).trim();
    if (!targetUrl) return;
    this.testingSource = true;
    this.testResult = null;
    this.cdr.detectChanges();
    try {
      this.testResult = await this.newsService.testSourceConnection({
        feedUrl: targetUrl,
        sourceType: this.manualFeedType,
      });
      this.wizSourceConfirmed =
        this.testResult.validStructure &&
        this.testResult.contentClassification !== 'podcast_audio';
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Source connection test failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.testingSource = false;
      this.cdr.detectChanges();
    }
  }

  toggleWizCategory(cat: string, checked: boolean): void {
    this.wizCategories = checked
      ? Array.from(new Set([...this.wizCategories, cat]))
      : this.wizCategories.filter((c) => c !== cat);
  }

  async finishOnboarding(): Promise<void> {
    this.savingWizard = true;
    this.cdr.detectChanges();
    try {
      const created = await this.newsService.createPublisher({
        name: this.wizName.trim(),
        websiteUrl: this.wizWebsite.trim(),
        logoUrl: this.wizLogoUrl.trim() || null,
        description: this.wizDescription.trim(),
        country: this.wizCountry.trim() || 'India',
        stateId: this.wizStateId || 'loc_in_ga',
        districtIds: this.wizDistrictIds,
        contactEmail: this.wizEmail.trim() || null,
        contactPhone: this.wizPhone.trim() || null,
        type: this.wizType,
        allowedCategories: this.wizCategories.length > 0 ? this.wizCategories : ['goa_news'],
        allowedLocalities: this.wizLocalities.length > 0 ? this.wizLocalities : ['loc_in_ga'],
      });

      if (this.wizVerificationStatus !== 'unverified' || this.wizTrustLevel !== 'UNVERIFIED') {
        await this.newsService.verifyPublisher(created.id, {
          verificationStatus: this.wizVerificationStatus,
          trustLevel: this.wizTrustLevel,
          reason: 'Configured during publisher onboarding workflow',
        });
      }

      await this.newsService.updatePublishingConfig(created.id, {
        publishingMode: this.wizPublishingMode,
        autoPublishEnabled:
          this.wizPublishingMode === 'AUTO_PUBLISH' && this.wizAutoPublishAuthorized,
        maxArticlesPerSync: this.wizMaxPerSync,
        allowedCategories: this.wizCategories.length > 0 ? this.wizCategories : ['goa_news'],
        allowedLocalities: this.wizLocalities.length > 0 ? this.wizLocalities : ['loc_in_ga'],
        note: 'Initial onboarding configuration',
      });

      const sourceUrlToSave = (this.manualFeedUrl || this.selectedCandidateUrl).trim();
      if (sourceUrlToSave && this.wizSourceConfirmed) {
        await this.newsService.registerSource({
          publisherId: created.id,
          sourceUrl: this.wizWebsite.trim(),
          feedUrl: sourceUrlToSave,
          sourceType: this.testResult?.sourceType ?? this.manualFeedType,
          contentClassification: this.testResult?.contentClassification ?? 'news_article',
          title: this.testResult?.feedTitle || `${created.name} Feed`,
          description: this.testResult?.feedDescription || '',
          syncFrequencyMinutes: this.wizSyncMinutes,
          autoSyncEnabled: true,
          isActive: this.testResult?.contentClassification !== 'podcast_audio',
          discoveryStatus: 'confirmed',
        });
      }

      this.wizardOpen = false;
      this.resetWizard();
      this.snack.open(`Publisher "${created.name}" onboarded!`, 'OK', { duration: 3000 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed creating publisher', 'Close', {
        duration: 4500,
      });
    } finally {
      this.savingWizard = false;
      this.cdr.detectChanges();
    }
  }

  private resetWizard(): void {
    this.wizName = '';
    this.wizWebsite = '';
    this.wizLogoUrl = '';
    this.wizDescription = '';
    this.discoveredSources = [];
    this.selectedCandidateUrl = '';
    this.manualFeedUrl = '';
    this.testResult = null;
    this.wizSourceConfirmed = false;
    this.wizPublishingMode = 'REVIEW_REQUIRED';
    this.wizTrustLevel = 'UNVERIFIED';
    this.wizAutoPublishAuthorized = false;
  }

  openInspector(pub: Publisher): void {
    this.selectedPublisher = pub;
    this.editName = pub.name;
    this.editWebsite = pub.websiteUrl;
    this.editLogoUrl = pub.logoUrl ?? '';
    this.editVerificationStatus =
      pub.verificationStatus ?? (pub.isVerified ? 'verified' : 'unverified');
    this.editTrustLevel = pub.trustLevel ?? 'UNVERIFIED';
    this.editPublishingMode = pub.publishingMode ?? 'REVIEW_REQUIRED';
    this.editAutoPublishEnabled = Boolean(pub.autoPublishEnabled);
    this.editMaxPerSync = pub.maxArticlesPerSync ?? 20;
    this.editNote = '';
  }

  async quickVerify(pub: Publisher): Promise<void> {
    try {
      await this.newsService.verifyPublisher(pub.id, {
        verificationStatus: 'verified',
        trustLevel: pub.trustLevel === 'TRUSTED' ? 'TRUSTED' : 'VERIFIED',
        reason: 'Verified via publishers table action',
      });
      this.snack.open(`Verified ${pub.name}`, 'OK', { duration: 2500 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Verification failed', 'Close', {
        duration: 4000,
      });
    }
  }

  async toggleActiveState(pub: Publisher): Promise<void> {
    const nextActive = pub.isActive === false || pub.status === 'suspended';
    try {
      await this.newsService.updatePublisher(pub.id, { isActive: nextActive });
      this.snack.open(nextActive ? `Activated ${pub.name}` : `Deactivated ${pub.name}`, 'OK', {
        duration: 2500,
      });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Status update failed', 'Close', {
        duration: 4000,
      });
    }
  }

  async disconnect(pub: Publisher): Promise<void> {
    try {
      await this.newsService.disconnectPublisher(pub.id);
      this.snack.open(`Disconnected ${pub.name} (historical articles preserved).`, 'OK', {
        duration: 3000,
      });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Disconnect failed', 'Close', {
        duration: 4000,
      });
    }
  }

  async deletePublisher(pub: Publisher): Promise<void> {
    const confirmed = window.confirm(
      `Permanently delete ${pub.name}? Its publisher record and feed sources will be removed. Imported articles and audit history will be preserved.`
    );
    if (!confirmed) return;

    this.deletingPublisherId = pub.id;
    this.cdr.detectChanges();
    try {
      await this.newsService.deletePublisher(pub.id);
      this.publishers = this.publishers.filter((item) => item.id !== pub.id);
      this.sources = this.sources.filter((source) => source.publisherId !== pub.id);
      if (this.selectedPublisher?.id === pub.id) this.selectedPublisher = null;
      this.applyFilters();
      this.snack.open(`Deleted ${pub.name}. Imported articles were preserved.`, 'OK', {
        duration: 3500,
      });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Publisher deletion failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.deletingPublisherId = null;
      this.cdr.detectChanges();
    }
  }

  async savePublisherVerification(pub: Publisher): Promise<void> {
    try {
      await this.newsService.verifyPublisher(pub.id, {
        verificationStatus: this.editVerificationStatus,
        trustLevel: this.editTrustLevel,
        reason: this.editNote || 'Updated verification/trust governance',
      });
      this.snack.open('Verification & trust updated', 'OK', { duration: 2500 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Trust update failed', 'Close', {
        duration: 4000,
      });
    }
  }

  async savePublisherMetadataAndConfig(pub: Publisher): Promise<void> {
    try {
      await this.newsService.updatePublisher(pub.id, {
        name: this.editName,
        websiteUrl: this.editWebsite,
        logoUrl: this.editLogoUrl.trim() || null,
      });
      await this.newsService.updatePublishingConfig(pub.id, {
        publishingMode: this.editPublishingMode,
        autoPublishEnabled:
          this.editPublishingMode === 'AUTO_PUBLISH' && this.editAutoPublishEnabled,
        maxArticlesPerSync: this.editMaxPerSync,
        allowedCategories: pub.allowedCategories ?? ['goa_news'],
        allowedLocalities: pub.allowedLocalities ?? ['loc_in_ga'],
        note: this.editNote,
      });
      this.snack.open('Publisher metadata & publishing permissions saved', 'OK', { duration: 2500 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Save failed', 'Close', {
        duration: 4500,
      });
    }
  }

  formatTime(ts: number | null | undefined): string {
    return formatTimestampSafe(ts);
  }

  formatAllowedLocs(ids: string[] | undefined): string {
    if (!ids || ids.length === 0) return 'Goa';
    return ids.map((id) => formatLocalityLabel(id)).join(', ');
  }

  filteredDirectory(): SuggestedGoaPublisherPreset[] {
    const q = this.directoryQuery.trim().toLowerCase();
    if (!q) return [...this.goaDirectory];
    return this.goaDirectory.filter(
      (item) =>
        item.name.toLowerCase().includes(q) ||
        item.websiteUrl.toLowerCase().includes(q) ||
        item.feedUrl.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q)
    );
  }

  isDirectoryPresetAdded(item: SuggestedGoaPublisherPreset): boolean {
    const normSite = item.websiteUrl.replace(/^https?:\/\/(www\.)?/, '').replace(/\/+$/, '').toLowerCase();
    return this.publishers.some(
      (p) =>
        p.websiteUrl
          .replace(/^https?:\/\/(www\.)?/, '')
          .replace(/\/+$/, '')
          .toLowerCase() === normSite
    );
  }

  selectedDirectoryKeys(): string[] {
    return this.goaDirectory
      .filter((item) => !this.isDirectoryPresetAdded(item) && this.directorySelected[item.key] === true)
      .map((item) => item.key);
  }

  prefillWizardFromDirectory(item: SuggestedGoaPublisherPreset): void {
    this.resetWizard();
    this.wizName = item.name;
    this.wizWebsite = item.websiteUrl;
    this.wizType = item.type;
    this.wizDescription = item.description;
    this.wizCategories = [...item.defaultCategories];
    this.wizLocalities = ['loc_in_ga'];
    this.manualFeedUrl = item.feedUrl;
    this.selectedCandidateUrl = item.feedUrl;
    this.manualFeedType = item.sourceType;
    this.wizardOpen = true;
    this.selectedPublisher = null;
    void this.runTestSelectedSource();
  }

  async addSelectedDirectoryPublishers(): Promise<void> {
    const keys = new Set(this.selectedDirectoryKeys());
    const chosen = this.goaDirectory.filter((item) => keys.has(item.key));
    if (chosen.length === 0) return;

    this.addingDirectory = true;
    this.cdr.detectChanges();
    let createdCount = 0;
    let sourceCount = 0;
    const errors: string[] = [];

    try {
      for (const item of chosen) {
        try {
          const created = await this.newsService.createPublisher({
            name: item.name,
            websiteUrl: item.websiteUrl,
            logoUrl: null,
            description: item.description,
            country: 'India',
            stateId: 'loc_in_ga',
            districtIds: [],
            contactEmail: null,
            contactPhone: null,
            type: item.type,
            allowedCategories: [...item.defaultCategories],
            allowedLocalities: ['loc_in_ga'],
          });
          createdCount += 1;

          const tested = await this.newsService.testSourceConnection({
            feedUrl: item.feedUrl,
            sourceType: item.sourceType,
          });

          if (tested.validStructure && tested.robotsAllowed) {
            await this.newsService.registerSource({
              publisherId: created.id,
              sourceUrl: item.websiteUrl,
              feedUrl: tested.feedUrl || item.feedUrl,
              sourceType: tested.sourceType,
              contentClassification: tested.contentClassification,
              title: tested.feedTitle || `${item.name} Feed`,
              description: tested.feedDescription || item.description,
              syncFrequencyMinutes: 30,
              autoSyncEnabled: tested.contentClassification !== 'podcast_audio',
              isActive: tested.contentClassification !== 'podcast_audio',
              discoveryStatus: 'confirmed',
            });
            sourceCount += 1;
          }
          this.directorySelected[item.key] = false;
        } catch (err) {
          errors.push(`${item.name}: ${err instanceof Error ? err.message : 'failed'}`);
        }
      }

      const summary = `Added ${createdCount} publisher(s) in REVIEW_REQUIRED & ${sourceCount} source(s).`;
      this.snack.open(
        errors.length > 0 ? `${summary} Errors: ${errors.join('; ')}` : summary,
        'OK',
        { duration: 5000 }
      );
      await this.loadAll();
    } finally {
      this.addingDirectory = false;
      this.cdr.detectChanges();
    }
  }
}
