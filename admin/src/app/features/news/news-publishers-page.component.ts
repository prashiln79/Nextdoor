import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnDestroy, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { Subscription } from 'rxjs';
import { AgGridAngular } from 'ag-grid-angular';
import type { ColDef, GridApi, GridReadyEvent, ModelUpdatedEvent } from 'ag-grid-community';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatStepperModule } from '@angular/material/stepper';
import {
  AdminActionButtonsCellComponent,
  AdminAutoGridHeightDirective,
  GOA_AG_GRID_THEME,
  GOA_DATE_FILTER_PARAMS,
  GOA_DEFAULT_COL_DEF,
  createGridPill,
  type AdminGridAction,
} from '../../shared/components/admin-ag-grid';
import {
  GOA_LOCALITIES_SEED,
  PUBLISHER_TRUST_LEVELS,
  PUBLISHING_MODES,
  YouTubeIconComponent,
  isYouTubeFeedUrl,
  isYouTubeSourceRecord,
  type NewsArticle,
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
  type PublisherTypeOption,
  type SourceTestResponse,
} from './admin-news.service';
import {
  GOA_ASSIGNABLE_LOCALITIES,
  NEWS_ONBOARDING_CATEGORIES,
  SUGGESTED_GOA_PUBLISHERS,
  SYNC_FREQUENCY_OPTIONS,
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
    AgGridAngular,
    AdminAutoGridHeightDirective,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatIconModule,
    YouTubeIconComponent,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Publishers & Sources</h1>
        <p class="muted">
          Manage organizations and individuals that publish news, notices, events, audio, video, and local information.
        </p>
      </div>
      <div class="btn-row">
        <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading">
          <mat-icon>refresh</mat-icon>
          Refresh
        </button>
        <button mat-stroked-button type="button" (click)="publisherTypeManagerOpen = !publisherTypeManagerOpen">
          Publisher Types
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
          mat-stroked-button
          type="button"
          (click)="youtubeOpen = !youtubeOpen; wizardOpen = false; selectedPublisher = null"
        >
          <app-youtube-icon [size]="18" />
          {{ youtubeOpen ? 'Close YouTube Form' : 'Add YouTube Channel' }}
        </button>
        <button
          mat-flat-button
          color="primary"
          type="button"
          (click)="wizardOpen = !wizardOpen; youtubeOpen = false; selectedPublisher = null"
        >
          <mat-icon>{{ wizardOpen ? 'close' : 'add' }}</mat-icon>
          {{ wizardOpen ? 'Close Add Publisher Wizard' : 'Add Publisher' }}
        </button>
      </div>
    </div>

    @if (publisherTypeManagerOpen) {
      <mat-card class="panel stack" style="margin-bottom: 16px;">
        <h2>Configurable Publisher Types</h2>
        <p class="muted">Add future publisher categories without changing application code. Existing legacy types remain available.</p>
        <div class="form-grid">
          <mat-form-field appearance="outline">
            <mat-label>New publisher type</mat-label>
            <input matInput [(ngModel)]="newPublisherTypeLabel" placeholder="e.g. Cultural Trust" />
          </mat-form-field>
          <button mat-flat-button color="primary" type="button" [disabled]="savingPublisherType || !newPublisherTypeLabel.trim()" (click)="addPublisherType()">
            {{ savingPublisherType ? 'Saving…' : 'Add Type' }}
          </button>
        </div>
        <div class="chip-grid">
          @for (type of publisherTypes; track type.id) {
            <span class="pill">{{ type.label }}</span>
          }
        </div>
        <h3>Configurable Content Types</h3>
        <div class="form-grid">
          <mat-form-field appearance="outline">
            <mat-label>New content type</mat-label>
            <input matInput [(ngModel)]="newContentTypeLabel" placeholder="e.g. Public consultation" />
          </mat-form-field>
          <button mat-stroked-button type="button" [disabled]="savingContentType || !newContentTypeLabel.trim()" (click)="addContentType()">
            {{ savingContentType ? 'Saving…' : 'Add Content Type' }}
          </button>
        </div>
        <div class="chip-grid">
          @for (type of publisherContentTypes; track type.id) {
            <span class="pill">{{ type.label }}</span>
          }
        </div>
      </mat-card>
    }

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

    @if (youtubeOpen) {
      <mat-card class="panel wizard-card">
        <div class="row-between">
          <div>
            <h2>Add a YouTube Channel (RSS Video Feed)</h2>
            <p class="muted" style="margin: 2px 0 8px;">
              Register any public YouTube channel using its Channel URL, <code>&#64;handle</code>,
              <code>UC...</code> Channel ID, or <code>feeds/videos.xml?channel_id=...</code> URL.
              Latest public videos are fetched via YouTube RSS feeds automatically.
            </p>
          </div>
          <button mat-button type="button" (click)="youtubeOpen = false">Close</button>
        </div>

        <div class="form-grid">
          <mat-form-field appearance="outline" class="span-2">
            <mat-label>YouTube Channel URL, Handle, Channel ID, or RSS URL *</mat-label>
            <input
              matInput
              [(ngModel)]="ytChannelInput"
              (ngModelChange)="ytTestResult = null"
              placeholder="e.g. https://www.youtube.com/@HeraldGoa or UC... or https://www.youtube.com/feeds/videos.xml?channel_id=UC..."
            />
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Target Publisher</mat-label>
            <mat-select [(ngModel)]="ytTargetPublisherId">
              <mat-option value="__new__">+ Create New Publisher for Channel</mat-option>
              @for (p of publishers; track p.id) {
                <mat-option [value]="p.id">{{ p.name }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          @if (ytTargetPublisherId === '__new__') {
            <mat-form-field appearance="outline">
              <mat-label>New Publisher Name (auto-filled if empty)</mat-label>
              <input matInput [(ngModel)]="ytNewPublisherName" placeholder="e.g. Prudent Media Goa" />
            </mat-form-field>
          }

          <mat-form-field appearance="outline">
            <mat-label>Sync Frequency (Days)</mat-label>
            <mat-select [(ngModel)]="ytSyncMinutes">
              @for (opt of syncFrequencyOptions; track opt.minutes) {
                <mat-option [value]="opt.minutes">{{ opt.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>

        <div style="display: flex; gap: 16px; flex-wrap: wrap; margin: 10px 0;">
          <mat-checkbox [(ngModel)]="ytAutoSyncEnabled">
            Automatically fetch latest public videos via scheduled cron
          </mat-checkbox>
          <mat-checkbox [(ngModel)]="ytSyncImmediately">
            Fetch latest videos immediately after registering
          </mat-checkbox>
        </div>

        <div class="btn-row">
          <button
            mat-stroked-button
            color="primary"
            type="button"
            [disabled]="ytTesting || !ytChannelInput.trim()"
            (click)="testYouTubeChannel()"
          >
            <mat-icon>play_circle</mat-icon>
            {{ ytTesting ? 'Resolving & Testing...' : 'Resolve & Preview Videos' }}
          </button>
          <button
            mat-flat-button
            color="primary"
            type="button"
            [disabled]="ytSaving || ytTesting || !ytChannelInput.trim()"
            (click)="registerYouTubeChannel()"
          >
            <mat-icon>add_circle</mat-icon>
            {{ ytSaving ? 'Registering & Fetching...' : 'Register YouTube Channel' }}
          </button>
        </div>

        @if (ytTestResult; as tr) {
          <div class="stack" style="margin-top: 12px;">
            <div class="row-between">
              <div>
                @if (tr.contentClassification === 'video' || tr.channelIdValid) {
                  <span class="pill yt-pill"><app-youtube-icon [size]="12" /> YouTube RSS</span>
                } @else {
                  <span class="pill warn">Not a YouTube Feed</span>
                }
                <span class="pill">{{ tr.contentClassification }}</span>
                <strong>{{ tr.feedTitle || tr.feedUrl }}</strong>
                <div class="muted">
                  RSS Feed: <code>{{ tr.feedUrl }}</code> · Channel: <code>{{ tr.sourceUrl }}</code>
                </div>
              </div>
            </div>
            @if (tr.errors.length > 0) {
              <div class="error-box">
                @if (tr.httpStatus) {
                  <div>
                    <strong>
                      {{ tr.failureCategory === 'temporary' ? 'Temporary Upstream Failure' : 'Permanent Feed Error' }}
                      (HTTP {{ tr.httpStatus }})
                    </strong>
                    @if (tr.channelIdValid) {
                      <span> · Channel ID is valid</span>
                    }
                    @if (tr.responseTimeMs !== null && tr.responseTimeMs !== undefined) {
                      <span> · {{ tr.responseTimeMs }}ms</span>
                    }
                    @if (tr.retryAttempts) {
                      <span> · {{ tr.retryAttempts }} retry attempt(s)</span>
                    }
                  </div>
                }
                @for (e of tr.errors; track e) {
                  <div>{{ e }}</div>
                }
                <div style="margin-top: 8px;">
                  <button
                    mat-stroked-button
                    color="primary"
                    type="button"
                    [disabled]="ytTesting || !ytChannelInput.trim()"
                    (click)="testYouTubeChannel()"
                  >
                    <mat-icon>refresh</mat-icon>
                    Retry Validation
                  </button>
                </div>
              </div>
            }
            @for (sample of tr.samples.slice(0, 4); track sample.originalUrl) {
              <mat-card class="sub-card">
                <div class="sample-row">
                  @if (sample.thumbnailUrl) {
                    <img [src]="sample.thumbnailUrl" alt="video thumbnail" class="sample-thumb" />
                  }
                  <div class="flex-1">
                    <strong>{{ sample.title }}</strong>
                    <p class="muted">{{ sample.description || '(No video description)' }}</p>
                    <div class="muted">
                      Published: {{ formatTime(sample.publishedAt) }} ·
                      <a [href]="sample.originalUrl" target="_blank" rel="noopener">Watch on YouTube ↗</a>
                    </div>
                  </div>
                </div>
              </mat-card>
            }
          </div>
        }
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
        <h2>Add Publisher (5-Step Onboarding)</h2>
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
                @for (t of publisherTypes; track t.id) {
                    <mat-option [value]="t.id">{{ t.label }}</mat-option>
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
                  <mat-option value="in_progress">verification in progress</mat-option>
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
                        @if (isYouTubeSource(src)) {
                          <span class="pill yt-pill"><app-youtube-icon [size]="13" /> YouTube RSS</span>
                        } @else {
                          <span class="pill">{{ src.sourceType }}</span>
                        }
                        <span
                          class="pill"
                          [class.warn]="src.contentClassification === 'podcast_audio'"
                          [class.ok]="src.contentClassification === 'news_article' || src.contentClassification === 'video'"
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
                  <mat-option value="atom">Atom 1.0 Feed / YouTube RSS</mat-option>
                  <mat-option value="sitemap">XML Sitemap / News Sitemap</mat-option>
                  <mat-option value="api">JSON API Adapter</mat-option>
                  <mat-option value="manual_url">Single Article URL</mat-option>
                </mat-select>
              </mat-form-field>
            </div>
            <div style="margin: 6px 0 10px;">
              <mat-checkbox [(ngModel)]="wizOverrideRobotsTxt">
                Override disallowed robots.txt rule (admin authorized)
              </mat-checkbox>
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
                    <div class="btn-row" style="margin-top: 8px; display: flex; flex-wrap: wrap; gap: 8px;">
                      <button
                        mat-stroked-button
                        color="primary"
                        type="button"
                        [disabled]="testingSource"
                        (click)="runTestSelectedSource()"
                      >
                        <mat-icon>refresh</mat-icon>
                        Retry Validation
                      </button>
                      @if (!testResult.robotsAllowed && !wizOverrideRobotsTxt) {
                        <button
                          mat-stroked-button
                          color="warn"
                          type="button"
                          [disabled]="testingSource"
                          (click)="overrideAndRetestSource()"
                        >
                          <mat-icon>gpp_maybe</mat-icon>
                          Override Disallowed Rule & Re-Test
                        </button>
                      }
                    </div>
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
                <mat-label>Sync Frequency (Days)</mat-label>
                <mat-select [(ngModel)]="wizSyncMinutes">
                  @for (opt of syncFrequencyOptions; track opt.minutes) {
                    <mat-option [value]="opt.minutes">{{ opt.label }}</mat-option>
                  }
                </mat-select>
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

            <h3>Supported Content Types</h3>
            <div class="chip-grid">
              @for (contentType of publisherContentTypes; track contentType.id) {
                <mat-checkbox [checked]="wizContentTypes.includes(contentType.id)" (change)="toggleArrayValue(wizContentTypes, contentType.id, $event.checked)">
                  {{ contentType.label }}
                </mat-checkbox>
              }
            </div>

            <h3>Supported Formats & Languages</h3>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Formats</mat-label>
                <mat-select multiple [(ngModel)]="wizContentFormats">
                  @for (format of publisherContentFormats; track format.id) {
                    <mat-option [value]="format.id">{{ format.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Languages</mat-label>
                <mat-select multiple [(ngModel)]="wizLanguages">
                  @for (language of languageOptions; track language.id) {
                    <mat-option [value]="language.id">{{ language.label }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Verification evidence URL (optional)</mat-label>
                <input matInput [(ngModel)]="wizVerificationEvidenceUrl" placeholder="https://..." />
              </mat-form-field>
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

    @if (loading) {
      <div class="center-pad"><mat-spinner diameter="32"></mat-spinner></div>
    } @else {
      <mat-card class="panel table-card">
        <div class="table-toolbar">
          <input
            type="search"
            class="grid-quick-input"
            [(ngModel)]="quickFilterText"
            placeholder="Search publisher name, website, type, coverage location, format, verification, trust..."
          />
          <span class="muted">
            Showing <strong>{{ gridDisplayedCount }}</strong> of <strong>{{ publishers.length }}</strong> publisher(s) · Use column filters below headers to filter
          </span>
          <div class="slide-controls">
            @if (hasActiveFilters) {
              <button
                mat-stroked-button
                type="button"
                (click)="resetFilters()"
              >
                Reset Filters
              </button>
            }
            <button
              mat-stroked-button
              type="button"
              (click)="scrollTableBy(-420)"
              aria-label="Slide table left"
            >
              <mat-icon>chevron_left</mat-icon>
              Left
            </button>
            <button
              mat-stroked-button
              type="button"
              (click)="scrollTableBy(420)"
              aria-label="Slide table right"
            >
              Right
              <mat-icon>chevron_right</mat-icon>
            </button>
          </div>
        </div>
        <ag-grid-angular
          class="pub-ag-grid"
          appAutoGridHeight
          [theme]="gridTheme"
          [rowData]="publishers"
          [columnDefs]="publisherColDefs"
          [defaultColDef]="defaultColDef"
          [quickFilterText]="quickFilterText"
          [rowHeight]="92"
          [headerHeight]="48"
          [pagination]="true"
          [paginationPageSize]="100"
          [paginationPageSizeSelector]="[25, 50, 100, 250]"
          [getRowId]="getPublisherRowId"
          (gridReady)="onGridReady($event)"
          (modelUpdated)="onModelUpdated($event)"
        ></ag-grid-angular>
      </mat-card>
    }

    <!-- Selected Publisher Governance, Trust & Edit Modal Popup -->
    @if (selectedPublisher; as sp) {
      <div class="drawer-backdrop" (click)="selectedPublisher = null">
        <mat-card class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <div class="muted">Publisher Governance &amp; Trust</div>
              <h2 style="margin: 2px 0 0;">{{ sp.name }}</h2>
            </div>
            <button
              mat-icon-button
              type="button"
              (click)="selectedPublisher = null"
              aria-label="Close publisher details popup"
            >
              <mat-icon>close</mat-icon>
            </button>
          </div>

          <div class="drawer-body">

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
            <mat-label>Publisher Type</mat-label>
            <mat-select [(ngModel)]="editType">
              @for (type of publisherTypes; track type.id) {
                <mat-option [value]="type.id">{{ type.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Languages</mat-label>
            <mat-select multiple [(ngModel)]="editLanguages">
              @for (language of languageOptions; track language.id) {
                <mat-option [value]="language.id">{{ language.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Supported Content Types</mat-label>
            <mat-select multiple [(ngModel)]="editContentTypes">
              @for (contentType of publisherContentTypes; track contentType.id) {
                <mat-option [value]="contentType.id">{{ contentType.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Supported Formats</mat-label>
            <mat-select multiple [(ngModel)]="editContentFormats">
              @for (format of publisherContentFormats; track format.id) {
                <mat-option [value]="format.id">{{ format.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Supported Categories</mat-label>
            <mat-select multiple [(ngModel)]="editCategories">
              @for (category of categoryOptions; track category.value) {
                <mat-option [value]="category.value">{{ category.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Coverage Localities</mat-label>
            <mat-select multiple [(ngModel)]="editLocalities">
              @for (locality of assignableLocalities; track locality.id) {
                <mat-option [value]="locality.id">{{ locality.name }} ({{ locality.level }})</mat-option>
              }
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Verification Status</mat-label>
            <mat-select [(ngModel)]="editVerificationStatus">
              <mat-option value="unverified">unverified</mat-option>
              <mat-option value="pending">pending</mat-option>
              <mat-option value="in_progress">in progress</mat-option>
              <mat-option value="verified">verified</mat-option>
              <mat-option value="rejected">rejected</mat-option>
              <mat-option value="suspended">suspended</mat-option>
            </mat-select>
          </mat-form-field>
          <mat-form-field appearance="outline">
            <mat-label>Verification Evidence URL</mat-label>
            <input matInput [(ngModel)]="editVerificationEvidenceUrl" placeholder="https://..." />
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
            <mat-select
              [(ngModel)]="editPublishingMode"
              (selectionChange)="editAutoPublishEnabled = editPublishingMode === 'AUTO_PUBLISH'"
            >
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

        <mat-card class="sub-card stack">
          <h3>Connected Sources ({{ sourcesFor(sp.id).length }})</h3>
          @for (source of sourcesFor(sp.id); track source.id) {
            <div class="row-item row-between">
              <div class="flex-1">
                <strong class="yt-inline">
                  @if (isYouTubeSource(source)) {
                    <app-youtube-icon [size]="15" />
                  }
                  <span>{{ source.title }}</span>
                </strong>
                @if (isYouTubeSource(source)) {
                  <span class="pill yt-pill"><app-youtube-icon [size]="12" /> YouTube RSS</span>
                }
                <span class="pill">{{ (source.contentTypes ?? ['news']).join(', ') }}</span>
                <span class="pill">{{ source.verificationStatus ?? 'pending' }}</span>
                <div class="muted"><a [href]="source.feedUrl" target="_blank" rel="noopener noreferrer">{{ source.feedUrl }}</a> · {{ source.isActive ? 'Active' : 'Inactive' }}</div>
              </div>
              <button
                mat-stroked-button
                color="warn"
                type="button"
                (click)="deleteConnectedSource(source)"
                [disabled]="deletingSourceId === source.id"
              >
                {{ deletingSourceId === source.id ? 'Deleting...' : 'Delete Source' }}
              </button>
            </div>
          } @empty {
            <p class="muted">No sources connected yet. Manage integrations in Sources & Feeds.</p>
          }
        </mat-card>

        <mat-card class="sub-card stack">
          <h3>Independent Verification Records</h3>
          <p class="muted">Publisher identity, ownership authorization, source authenticity, and article authenticity are tracked separately. Article records do not publish or approve content.</p>
          <div class="form-grid">
            <mat-form-field appearance="outline">
              <mat-label>Verification Track</mat-label>
              <mat-select [(ngModel)]="verificationForm.verificationType">
                <mat-option value="publisher_identity">Publisher identity</mat-option>
                <mat-option value="publisher_authorization">Ownership / authorization</mat-option>
                <mat-option value="source_authenticity">Source authenticity</mat-option>
                <mat-option value="content_authenticity">Content authenticity</mat-option>
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Verification Status</mat-label>
              <mat-select [(ngModel)]="verificationForm.verificationStatus">
                <mat-option value="pending">Pending</mat-option>
                <mat-option value="in_progress">In progress</mat-option>
                <mat-option value="verified">Verified</mat-option>
                <mat-option value="rejected">Rejected</mat-option>
                <mat-option value="suspended">Suspended</mat-option>
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Target ID (publisher UID for verified authorization; source/article ID otherwise)</mat-label>
              <input matInput [(ngModel)]="verificationForm.targetId" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Evidence URL</mat-label>
              <input matInput [(ngModel)]="verificationForm.evidenceUrl" placeholder="https://..." />
            </mat-form-field>
            <mat-form-field appearance="outline" class="span-2">
              <mat-label>Reviewer note</mat-label>
              <input matInput [(ngModel)]="verificationForm.note" />
            </mat-form-field>
          </div>
          <button mat-stroked-button color="primary" type="button" [disabled]="savingVerificationRecord" (click)="addVerificationRecord(sp)">
            {{ savingVerificationRecord ? 'Saving…' : 'Record Verification Review' }}
          </button>
          @for (record of verificationHistory; track record['id']) {
            <div class="row-item">
              <strong>{{ record['verificationType'] }}</strong>
              <span class="pill">{{ record['verificationStatus'] }}</span>
              <div class="muted">Reviewer: {{ record['reviewerEmail'] || record['reviewerUid'] }} · {{ formatTime($any(record['reviewedAt'])) }} · {{ record['note'] }}</div>
              @if (record['evidenceUrl']) { <a [href]="$any(record['evidenceUrl'])" target="_blank" rel="noopener noreferrer">Evidence</a> }
            </div>
          } @empty {
            <p class="muted">No verification history recorded.</p>
          }
        </mat-card>

        <mat-card class="sub-card stack" style="margin-top: 12px;">
          <button
            type="button"
            class="collapse-head"
            (click)="contentHistoryExpanded = !contentHistoryExpanded"
            [attr.aria-expanded]="contentHistoryExpanded"
          >
            <h3 style="margin: 0;">
              Content History ({{ publisherContentHistory.length }}
              @if (contentHistoryStats.nonPublished > 0) {
                · {{ contentHistoryStats.nonPublished }} not published
              })
            </h3>
            <span class="collapse-hint">
              <span>{{ contentHistoryExpanded ? 'Hide' : 'Show' }}</span>
              <mat-icon>{{ contentHistoryExpanded ? 'expand_less' : 'expand_more' }}</mat-icon>
            </span>
          </button>
          @if (contentHistoryExpanded) {
            <div class="btn-row" style="margin: 4px 0 6px;">
              <button
                mat-stroked-button
                type="button"
                [color]="contentHistoryFilter === 'all' ? 'primary' : undefined"
                (click)="contentHistoryFilter = 'all'"
              >
                All ({{ contentHistoryStats.total }})
              </button>
              <button
                mat-stroked-button
                type="button"
                [color]="contentHistoryFilter === 'non_published' ? 'primary' : undefined"
                (click)="contentHistoryFilter = 'non_published'"
              >
                Not Published ({{ contentHistoryStats.nonPublished }})
              </button>
              <button
                mat-stroked-button
                type="button"
                [color]="contentHistoryFilter === 'queued' ? 'primary' : undefined"
                (click)="contentHistoryFilter = 'queued'"
              >
                Queued ({{ contentHistoryStats.queued }})
              </button>
              <button
                mat-stroked-button
                type="button"
                [color]="contentHistoryFilter === 'rejected' ? 'primary' : undefined"
                (click)="contentHistoryFilter = 'rejected'"
              >
                Rejected ({{ contentHistoryStats.rejected }})
              </button>
              <button
                mat-stroked-button
                type="button"
                [color]="contentHistoryFilter === 'published' ? 'primary' : undefined"
                (click)="contentHistoryFilter = 'published'"
              >
                Published ({{ contentHistoryStats.published }})
              </button>
            </div>
            @for (article of filteredContentHistory; track article.id) {
              <div class="row-item">
                <div>
                  <strong>{{ article.title }}</strong>
                  <span
                    class="pill"
                    [class.ok]="article.publishingStatus === 'published' && !article.isWithdrawn"
                    [class.warn]="article.publishingStatus === 'queued'"
                    [class.err]="article.publishingStatus === 'rejected' || article.isWithdrawn"
                  >
                    {{ article.isWithdrawn ? 'withdrawn' : article.publishingStatus }}
                  </span>
                </div>
                <div class="muted">
                  {{ article.categoryLabel }} · {{ formatTime(article.importedAt) }}
                  @if (article.originalUrl) {
                    · <a [href]="article.originalUrl" target="_blank" rel="noopener noreferrer">Source link ↗</a>
                  }
                </div>
                @if (article.rejectionReason) {
                  <div class="err-text">Reason / Note: {{ article.rejectionReason }}</div>
                }
                @if (article.validationErrors && article.validationErrors.length > 0) {
                  <div class="err-text">Validation: {{ article.validationErrors.join(' · ') }}</div>
                }
                @if (article.duplicateOfArticleId) {
                  <div class="warn-text">Duplicate of article: {{ article.duplicateOfArticleId }}</div>
                }
                @if (
                  article.publishingStatus === 'queued' &&
                  !article.rejectionReason &&
                  (!article.validationErrors || article.validationErrors.length === 0)
                ) {
                  <div class="warn-text">
                    Waiting in Editorial Queue for manual review / approval.
                  </div>
                }
              </div>
            } @empty {
              <p class="muted">No matching articles in Content History for this filter.</p>
            }
          }
        </mat-card>
          </div>

          <div class="drawer-foot">
            <button mat-button type="button" (click)="selectedPublisher = null">
              Close
            </button>
            <button mat-stroked-button type="button" (click)="savePublisherVerification(sp)">
              Save Verification &amp; Trust
            </button>
            <button mat-flat-button color="primary" type="button" (click)="savePublisherMetadataAndConfig(sp)">
              Save Metadata &amp; Publishing Config
            </button>
          </div>
        </mat-card>
      </div>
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
      .collapse-head {
        display: flex; align-items: center; justify-content: space-between; gap: 12px; width: 100%;
        padding: 2px 0; border: none; background: transparent; cursor: pointer; text-align: left; color: inherit;
      }
      .collapse-hint { display: inline-flex; align-items: center; gap: 4px; font-size: 12px; font-weight: 600; color: var(--gc-primary-dark); }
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
      .table-card { width: 100%; padding: 0; overflow: hidden; }
      .table-toolbar {
        display: flex; justify-content: space-between; align-items: center; gap: 12px; flex-wrap: wrap;
        padding: 12px 14px; border-bottom: 1px solid var(--gc-border); background: #fafcfa;
      }
      .grid-quick-input {
        flex: 1;
        min-width: 260px;
        height: 40px;
        padding: 0 14px;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        font-size: 15px;
        background: #ffffff;
        color: #0f172a;
        outline: none;
      }
      .grid-quick-input:focus { border-color: #16834a; }
      .slide-controls { display: inline-flex; align-items: center; gap: 6px; flex-wrap: wrap; }
      .pub-ag-grid { width: 100%; height: 520px; display: block; }
      .pub-logo { width: 34px; height: 34px; border-radius: 8px; object-fit: cover; }
      .pub-avatar { width: 34px; height: 34px; border-radius: 8px; background: var(--gc-primary-light); color: var(--gc-primary-dark); display: grid; place-items: center; font-weight: 700; font-size: 12px; }
      .pill { display: inline-flex; align-items: center; gap: 4px; padding: 2px 8px; border-radius: 999px; font-size: 11px; font-weight: 600; background: #eef2ee; margin-right: 4px; vertical-align: middle; }
      .pill.ok { background: var(--gc-primary-light); color: var(--gc-primary-dark); }
      .pill.warn { background: #fff3e0; color: #a15500; }
      .pill.err { background: #fee2e2; color: #991b1b; }
      .err-text { color: #b91c1c; font-size: 12px; margin-top: 3px; font-weight: 500; }
      .pill.yt-pill { background: #fef2f2; color: #b91c1c; border: 1px solid #fecaca; }
      .yt-inline { display: inline-flex; align-items: center; gap: 6px; vertical-align: middle; }
      .muted { font-size: 12px; color: var(--gc-text-secondary); }
      .sample-row { display: flex; gap: 12px; align-items: flex-start; }
      .sample-thumb { width: 96px; height: 64px; object-fit: cover; border-radius: 8px; }
      .flex-1 { flex: 1; }
      .metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(150px, 1fr)); gap: 10px; margin-top: 12px; }
      .metric-box { padding: 10px; border-radius: 8px; background: var(--gc-bg); border: 1px solid var(--gc-border); font-size: 12px; }
      .dir-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 10px; }
      .dir-card { padding: 12px; border-radius: 10px; border: 1px solid var(--gc-border); background: var(--gc-bg); }
      .center-pad { padding: 32px; display: flex; justify-content: center; }
      .drawer-backdrop {
        position: fixed;
        inset: 0;
        z-index: 900;
        background: rgba(15, 23, 42, 0.45);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }
      .drawer-modal {
        width: 100%;
        max-width: 980px;
        max-height: 90vh;
        display: flex;
        flex-direction: column;
        padding: 0;
        border-radius: 16px;
        background: #ffffff;
        box-shadow: 0 24px 48px rgba(15, 23, 42, 0.22);
        overflow: hidden;
      }
      .drawer-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        padding: 16px 20px 12px;
        border-bottom: 1px solid #e2e8f0;
        background: #ffffff;
        flex-shrink: 0;
      }
      .drawer-body {
        flex: 1;
        min-height: 0;
        padding: 16px 20px 20px;
        overflow-y: auto;
      }
      .drawer-foot {
        display: flex;
        justify-content: flex-end;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        padding: 12px 20px;
        border-top: 1px solid #e2e8f0;
        background: #fafcfa;
        flex-shrink: 0;
      }
    `,
  ],
})
export class NewsPublishersPageComponent implements OnInit, OnDestroy {
  private readonly newsService = inject(AdminNewsService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);
  private sourcesChangedSub: Subscription | null = null;
  private loadInFlight: Promise<void> | null = null;
  private gridApi: GridApi<Publisher> | null = null;

  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly getPublisherRowId = (params: { data: Publisher }): string => params.data.id;

  readonly publisherColDefs: ColDef<Publisher>[] = [
    {
      colId: 'publisher',
      headerName: 'Publisher',
      width: 440,
      minWidth: 420,
      pinned: typeof window !== 'undefined' && window.innerWidth >= 1100 ? 'left' : undefined,
      valueGetter: (params) => {
        const pub = params.data;
        if (!pub) return '';
        return `${pub.name} ${pub.websiteUrl || ''}`.trim();
      },
      cellRenderer: (params: { data?: Publisher }) => {
        const pub = params.data;
        if (!pub) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.alignItems = 'center';
        wrap.style.gap = '10px';
        wrap.style.lineHeight = '1.35';
        wrap.style.padding = '4px 0';

        if (pub.logoUrl && /^https?:\/\//i.test(pub.logoUrl)) {
          const img = document.createElement('img');
          img.src = pub.logoUrl;
          img.alt = pub.name;
          img.style.width = '34px';
          img.style.height = '34px';
          img.style.borderRadius = '8px';
          img.style.objectFit = 'cover';
          img.style.flexShrink = '0';
          wrap.appendChild(img);
        } else {
          const avatar = document.createElement('div');
          avatar.textContent = pub.name.slice(0, 2).toUpperCase();
          avatar.style.width = '34px';
          avatar.style.height = '34px';
          avatar.style.borderRadius = '8px';
          avatar.style.background = '#dcfce7';
          avatar.style.color = '#14532d';
          avatar.style.display = 'grid';
          avatar.style.placeItems = 'center';
          avatar.style.fontWeight = '700';
          avatar.style.fontSize = '12px';
          avatar.style.flexShrink = '0';
          wrap.appendChild(avatar);
        }

        const info = document.createElement('div');
        info.style.minWidth = '0';
        info.style.flex = '1';
        const title = document.createElement('strong');
        title.textContent = pub.name;
        title.style.display = 'block';
        title.style.fontSize = '15px';
        title.style.whiteSpace = 'nowrap';
        title.style.overflow = 'hidden';
        title.style.textOverflow = 'ellipsis';
        info.appendChild(title);

        const metaRow = document.createElement('div');
        metaRow.style.display = 'flex';
        metaRow.style.alignItems = 'center';
        metaRow.style.gap = '4px';
        metaRow.style.flexWrap = 'wrap';
        metaRow.style.marginTop = '2px';
        metaRow.appendChild(createGridPill(this.publisherTypeLabel(pub.type), 'neutral'));
        if (this.hasYouTubeSource(pub.id)) {
          metaRow.appendChild(createGridPill('YouTube', 'yt'));
        }
        const typesSpan = document.createElement('span');
        typesSpan.textContent = (pub.supportedContentTypes ?? ['news']).join(', ');
        typesSpan.style.fontSize = '11px';
        typesSpan.style.color = '#64748b';
        metaRow.appendChild(typesSpan);
        info.appendChild(metaRow);

        if (pub.websiteUrl && /^https?:\/\//i.test(pub.websiteUrl)) {
          const link = document.createElement('a');
          link.href = pub.websiteUrl;
          link.target = '_blank';
          link.rel = 'noopener noreferrer';
          link.textContent = pub.websiteUrl;
          link.title = pub.websiteUrl;
          link.style.display = 'inline-block';
          link.style.maxWidth = '360px';
          link.style.overflow = 'hidden';
          link.style.textOverflow = 'ellipsis';
          link.style.whiteSpace = 'nowrap';
          link.style.fontSize = '11px';
          link.style.color = '#16834a';
          info.appendChild(link);
        }

        wrap.appendChild(info);
        return wrap;
      },
    },
     {
      colId: 'counts',
      headerName: 'Imported / Published',
      width: 185,
      valueGetter: (params) => {
        const p = params.data;
        if (!p) return 0;
        return this.importedCountFor(p) * 100000 + this.publishedCountFor(p);
      },
      valueFormatter: (params) => {
        const p = params.data;
        return p ? `${this.importedCountFor(p)} / ${this.publishedCountFor(p)}` : '0 / 0';
      },
    },
    {
      colId: 'publisherType',
      headerName: 'Publisher Type',
      width: 175,
      valueGetter: (params) => (params.data ? this.publisherTypeLabel(params.data.type) : ''),
      cellRenderer: (params: { value?: string }) => createGridPill(params.value || 'Other', 'neutral'),
    },
    {
      colId: 'coverageLocation',
      headerName: 'Coverage Location',
      width: 230,
      valueGetter: (params) => (params.data ? this.coverageLabelsFor(params.data) : ''),
      cellStyle: {
        whiteSpace: 'normal',
        lineHeight: '1.35',
        display: 'flex',
        alignItems: 'center',
      },
    },
    {
      colId: 'contentFormat',
      headerName: 'Content Format',
      width: 195,
      valueGetter: (params) => (params.data ? this.contentFormatLabelsFor(params.data) : ''),
      cellStyle: {
        whiteSpace: 'normal',
        lineHeight: '1.35',
        display: 'flex',
        alignItems: 'center',
      },
    },
    {
      colId: 'verification',
      headerName: 'Verification',
      width: 145,
      valueGetter: (params) => {
        const p = params.data;
        if (!p) return '';
        return p.status === 'suspended' || p.isActive === false
          ? 'suspended'
          : p.verificationStatus ?? (p.isVerified ? 'verified' : 'unverified');
      },
      cellRenderer: (params: { value?: string }) =>
        createGridPill(
          params.value ?? 'unverified',
          params.value === 'verified' ? 'ok' : params.value === 'suspended' ? 'warn' : 'neutral'
        ),
    },
    {
      colId: 'trust',
      headerName: 'Trust Level',
      width: 175,
      valueGetter: (params) => {
        const p = params.data;
        return p ? `${p.trustLevel ?? 'UNVERIFIED'} (${p.trustScore ?? 0})` : '';
      },
      cellRenderer: (params: { data?: Publisher; value?: string }) =>
        createGridPill(
          params.value ?? 'UNVERIFIED (0)',
          params.data?.trustLevel === 'SUSPENDED' ? 'warn' : 'neutral'
        ),
    },
    {
      colId: 'publishingMode',
      headerName: 'Publishing Mode',
      width: 230,
      minWidth: 220,
      valueGetter: (params) => params.data?.publishingMode ?? 'REVIEW_REQUIRED',
      cellRenderer: (params: { data?: Publisher }) => {
        const p = params.data;
        if (!p) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.justifyContent = 'center';
        wrap.style.gap = '3px';
        wrap.style.lineHeight = '1.25';

        const mode = p.publishingMode ?? 'REVIEW_REQUIRED';
        const isAutoLive = mode === 'AUTO_PUBLISH' && p.autoPublishEnabled && !this.globalPaused;
        wrap.appendChild(createGridPill(mode, isAutoLive ? 'ok' : 'neutral'));

        const note = document.createElement('div');
        note.style.fontSize = '11px';
        note.style.fontWeight = '600';
        if (mode === 'AUTO_PUBLISH') {
          if (this.globalPaused) {
            note.textContent = 'Blocked: Global Pause ON';
            note.style.color = '#b25e00';
          } else if (
            (p.verificationStatus ?? (p.isVerified ? 'verified' : 'unverified')) !== 'verified' ||
            (p.trustLevel !== 'VERIFIED' && p.trustLevel !== 'TRUSTED')
          ) {
            note.textContent = 'Blocked: Needs VERIFIED/TRUSTED';
            note.style.color = '#b25e00';
          } else if (!p.autoPublishEnabled) {
            note.textContent = 'Blocked: Authorization OFF';
            note.style.color = '#b25e00';
          } else {
            note.textContent = 'Auto-publish ON';
            note.style.color = '#14532d';
          }
          wrap.appendChild(note);
        } else if (p.autoPublishEnabled) {
          note.textContent = 'Auto-publish ON';
          note.style.color = '#14532d';
          wrap.appendChild(note);
        }
        return wrap;
      },
    },
    {
      colId: 'sources',
      headerName: 'Sources',
      width: 135,
      valueGetter: (params) => (params.data ? this.sourceCountFor(params.data.id) : 0),
      cellRenderer: (params: { data?: Publisher }) => {
        const p = params.data;
        if (!p) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'inline-flex';
        wrap.style.alignItems = 'center';
        wrap.style.gap = '6px';
        const countSpan = document.createElement('span');
        countSpan.textContent = String(this.sourceCountFor(p.id));
        wrap.appendChild(countSpan);
        const ytCount = this.youtubeSourceCountFor(p.id);
        if (ytCount > 0) {
          wrap.appendChild(createGridPill(`${ytCount} YT`, 'yt'));
        }
        return wrap;
      },
    },
    {
      colId: 'lastSync',
      headerName: 'Last Sync',
      width: 215,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueGetter: (params) => params.data?.lastSuccessfulSyncAt ?? 0,
      valueFormatter: (params) => this.formatTime(params.value ? Number(params.value) : null),
    },
   
    {
      colId: 'status',
      headerName: 'Status',
      width: 130,
      valueGetter: (params) => {
        const p = params.data;
        if (!p) return '';
        return p.isActive === false ? 'disconnected' : p.status;
      },
      cellRenderer: (params: { data?: Publisher; value?: string }) => {
        const p = params.data;
        const ok = p?.isActive !== false && p?.status === 'active';
        const warn = p?.status === 'suspended';
        return createGridPill(params.value ?? 'active', ok ? 'ok' : warn ? 'warn' : 'neutral');
      },
    },
    {
      colId: 'actions',
      headerName: 'Actions',
      width: 580,
      minWidth: 580,
      sortable: false,
      filter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (pub: Publisher): AdminGridAction[] => [
          {
            label: 'Details / Trust',
            onClick: () => void this.openInspector(pub),
          },
          {
            label: 'Verify',
            tone: 'primary',
            onClick: () => void this.quickVerify(pub),
          },
          {
            label: pub.isActive === false || pub.status === 'suspended' ? 'Activate' : 'Deactivate',
            onClick: () => void this.toggleActiveState(pub),
          },
          {
            label: 'Disconnect',
            tone: 'warn',
            onClick: () => void this.disconnect(pub),
          },
          {
            label: this.deletingPublisherId === pub.id ? 'Deleting...' : 'Delete',
            tone: 'warn',
            disabled: this.deletingPublisherId === pub.id,
            onClick: () => void this.deletePublisher(pub),
          },
        ],
      },
    },
  ];

  onGridReady(event: GridReadyEvent<Publisher>): void {
    this.gridApi = event.api;
    queueMicrotask(() => {
      this.gridDisplayedCount = event.api.getDisplayedRowCount();
      this.cdr.detectChanges();
    });
  }

  onModelUpdated(event: ModelUpdatedEvent<Publisher>): void {
    const count = event.api.getDisplayedRowCount();
    if (count === this.gridDisplayedCount) return;
    queueMicrotask(() => {
      this.gridDisplayedCount = count;
      this.cdr.detectChanges();
    });
  }

  get hasActiveFilters(): boolean {
    return (
      Boolean(this.quickFilterText.trim()) ||
      Boolean(this.gridApi?.isAnyFilterPresent())
    );
  }

  resetFilters(): void {
    this.quickFilterText = '';
    this.gridApi?.setFilterModel(null);
    this.gridApi?.setGridOption('quickFilterText', '');
  }

  scrollTableBy(deltaX: number): void {
    const viewport = document.querySelector<HTMLElement>(
      '.pub-ag-grid .ag-center-cols-viewport'
    );
    if (!viewport) return;
    viewport.scrollBy({ left: deltaX, behavior: 'smooth' });
  }

  publisherContentTypes: PublisherTypeOption[] = [];
  readonly publisherContentFormats = [
    { id: 'articles', label: 'Articles / Text' },
    { id: 'image', label: 'Images' },
    { id: 'video', label: 'Video' },
    { id: 'audio', label: 'Audio / Podcasts' },
    { id: 'pdf', label: 'PDF / Documents' },
    { id: 'live_stream', label: 'Live Stream' },
  ];
  readonly languageOptions = [
    { id: 'en', label: 'English' },
    { id: 'kok', label: 'Konkani' },
    { id: 'mr', label: 'Marathi' },
    { id: 'hi', label: 'Hindi' },
    { id: 'pt', label: 'Portuguese' },
  ];
  readonly assignableLocalities = GOA_ASSIGNABLE_LOCALITIES;
  publisherTypes: PublisherTypeOption[] = [];
  readonly trustLevels = PUBLISHER_TRUST_LEVELS;
  readonly publishingModes = PUBLISHING_MODES;
  readonly categoryOptions = NEWS_ONBOARDING_CATEGORIES;
  readonly states = GOA_LOCALITIES_SEED.filter((l) => l.level === 'state');
  readonly districts = GOA_LOCALITIES_SEED.filter((l) => l.level === 'district');

  loading = false;
  globalPaused = false;
  publisherTypeManagerOpen = false;
  savingPublisherType = false;
  newPublisherTypeLabel = '';
  savingContentType = false;
  newContentTypeLabel = '';
  deletingPublisherId: string | null = null;
  deletingSourceId: string | null = null;
  publishers: Publisher[] = [];
  sources: PublisherSource[] = [];
  articles: NewsArticle[] = [];
  readonly articleFetchLimit = 500;
  private articleStatsByPublisher = new Map<string, { imported: number; published: number }>();
  quickFilterText = '';
  gridDisplayedCount = 0;

  // Goa Directory state
  readonly goaDirectory = SUGGESTED_GOA_PUBLISHERS;
  directoryOpen = false;
  directoryQuery = '';
  directorySelected: Record<string, boolean> = {};
  addingDirectory = false;

  readonly syncFrequencyOptions = SYNC_FREQUENCY_OPTIONS;

  // Add YouTube Channel panel state
  youtubeOpen = false;
  ytTesting = false;
  ytSaving = false;
  ytChannelInput = '';
  ytTargetPublisherId = '__new__';
  ytNewPublisherName = '';
  ytSyncMinutes = 1440;
  ytAutoSyncEnabled = true;
  ytSyncImmediately = true;
  ytTestResult: SourceTestResponse | null = null;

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
  wizLanguages = ['en'];
  wizContentTypes = ['news'];
  wizContentFormats = ['articles'];
  wizVerificationEvidenceUrl = '';

  discoveredSources: DiscoveredSourceDto[] = [];
  selectedCandidateUrl = '';
  manualFeedUrl = '';
  manualFeedType: PublisherSourceType = 'rss';
  testResult: SourceTestResponse | null = null;
  wizSourceConfirmed = false;
  wizOverrideRobotsTxt = false;

  wizPublishingMode: PublishingMode = 'REVIEW_REQUIRED';
  wizTrustLevel: PublisherTrustLevel = 'UNVERIFIED';
  wizAutoPublishAuthorized = false;
  wizMaxPerSync = 20;
  wizSyncMinutes = 1440;
  wizCategories: string[] = ['goa_news', 'local_news'];
  wizLocalities: string[] = ['loc_in_ga'];
  geoLevelFilter: LocalityLevel | 'all' = 'all';

  // Selected Inspector / Editor
  selectedPublisher: Publisher | null = null;
  verificationHistory: Record<string, unknown>[] = [];
  publisherContentHistory: NewsArticle[] = [];
  contentHistoryExpanded = false;
  contentHistoryFilter: 'all' | 'non_published' | 'queued' | 'rejected' | 'published' = 'all';

  get contentHistoryStats(): {
    total: number;
    published: number;
    queued: number;
    rejected: number;
    nonPublished: number;
  } {
    let published = 0;
    let queued = 0;
    let rejected = 0;
    for (const art of this.publisherContentHistory) {
      if (art.publishingStatus === 'published' && !art.isWithdrawn) {
        published += 1;
      } else if (art.publishingStatus === 'queued') {
        queued += 1;
      } else if (art.publishingStatus === 'rejected') {
        rejected += 1;
      }
    }
    const total = this.publisherContentHistory.length;
    return {
      total,
      published,
      queued,
      rejected,
      nonPublished: total - published,
    };
  }

  get filteredContentHistory(): NewsArticle[] {
    switch (this.contentHistoryFilter) {
      case 'published':
        return this.publisherContentHistory.filter(
          (a) => a.publishingStatus === 'published' && !a.isWithdrawn
        );
      case 'queued':
        return this.publisherContentHistory.filter((a) => a.publishingStatus === 'queued');
      case 'rejected':
        return this.publisherContentHistory.filter((a) => a.publishingStatus === 'rejected');
      case 'non_published':
        return this.publisherContentHistory.filter(
          (a) => a.publishingStatus !== 'published' || a.isWithdrawn
        );
      default:
        return this.publisherContentHistory;
    }
  }
  savingVerificationRecord = false;
  editName = '';
  editWebsite = '';
  editLogoUrl = '';
  editType: PublisherType = 'news_agency';
  editLanguages: string[] = ['en'];
  editContentTypes: string[] = ['news'];
  editContentFormats: string[] = ['articles'];
  editCategories: string[] = [];
  editLocalities: string[] = [];
  editVerificationEvidenceUrl = '';
  editVerificationStatus: PublisherVerificationStatus = 'unverified';
  editTrustLevel: PublisherTrustLevel = 'UNVERIFIED';
  editPublishingMode: PublishingMode = 'REVIEW_REQUIRED';
  editAutoPublishEnabled = false;
  editMaxPerSync = 20;
  editNote = '';
  verificationForm: {
    verificationType: 'publisher_identity' | 'publisher_authorization' | 'source_authenticity' | 'content_authenticity';
    verificationStatus: PublisherVerificationStatus;
    targetId: string;
    evidenceUrl: string;
    note: string;
  } = {
    verificationType: 'publisher_identity',
    verificationStatus: 'pending',
    targetId: '',
    evidenceUrl: '',
    note: '',
  };

  get filteredGeoLocalities() {
    if (this.geoLevelFilter === 'all') return GOA_ASSIGNABLE_LOCALITIES;
    return GOA_ASSIGNABLE_LOCALITIES.filter((l) => l.level === this.geoLevelFilter);
  }

  async ngOnInit(): Promise<void> {
    this.sourcesChangedSub = this.newsService.sourcesChanged$.subscribe(() => {
      void this.loadAll();
    });
    await this.loadAll();
  }

  ngOnDestroy(): void {
    this.sourcesChangedSub?.unsubscribe();
  }

  async loadAll(): Promise<void> {
    if (this.loadInFlight) {
      return this.loadInFlight;
    }
    this.loading = true;
    this.cdr.detectChanges();
    this.loadInFlight = (async () => {
      try {
        const [pubs, srcs, articles, settings, types, contentTypes] = await Promise.all([
          this.newsService.fetchPublishers(),
          this.newsService.fetchSources(),
          this.newsService.fetchArticles(this.articleFetchLimit).catch(() => [] as NewsArticle[]),
          this.newsService.fetchPublishingSettings(),
          this.newsService.fetchPublisherTypes(),
          this.newsService.fetchContentTypes(),
        ]);
        this.publishers = pubs;
        this.sources = srcs;
        this.articles = articles;
        this.rebuildArticleStats();
        this.globalPaused = settings.pauseAllAutoPublishing;
        this.publisherTypes = types;
        this.publisherContentTypes = contentTypes;
        if (this.selectedPublisher) {
          this.selectedPublisher =
            pubs.find((p) => p.id === this.selectedPublisher!.id) ?? null;
        }
        if (!this.publisherTypes.some((type) => type.id === this.wizType)) {
          this.wizType = this.publisherTypes[0]?.id ?? 'other';
        }
        this.refreshGrid();
      } catch (err) {
        this.snack.open(err instanceof Error ? err.message : 'Failed loading publishers', 'Close', {
          duration: 4000,
        });
      } finally {
        this.loading = false;
        this.loadInFlight = null;
        this.cdr.detectChanges();
      }
    })();
    return this.loadInFlight;
  }

  refreshGrid(): void {
    this.publishers = [...this.publishers];
    queueMicrotask(() => {
      this.gridApi?.refreshCells({ force: true });
      this.gridDisplayedCount = this.gridApi?.getDisplayedRowCount() ?? this.publishers.length;
      this.cdr.detectChanges();
    });
  }

  coverageLabelsFor(pub: Publisher): string {
    const ids = pub.allowedLocalities ?? pub.approvedLocalityIds ?? [];
    if (ids.length === 0) return 'All Goa';
    return ids
      .map((id) => this.assignableLocalities.find((loc) => loc.id === id)?.name ?? id)
      .join(', ');
  }

  contentFormatLabelsFor(pub: Publisher): string {
    const formats = pub.supportedContentFormats ?? pub.supportedContentTypes ?? [];
    if (formats.length === 0) return 'Articles / Text';
    return formats
      .map((id) => this.publisherContentFormats.find((fmt) => fmt.id === id)?.label ?? id)
      .join(', ');
  }

  publisherTypeLabel(typeId: string): string {
    return this.publisherTypes.find((type) => type.id === typeId)?.label ?? typeId.replace(/_/g, ' ');
  }

  toggleArrayValue(values: string[], value: string, checked: boolean): void {
    const next = checked ? Array.from(new Set([...values, value])) : values.filter((item) => item !== value);
    values.splice(0, values.length, ...next);
  }

  async addPublisherType(): Promise<void> {
    const label = this.newPublisherTypeLabel.trim();
    if (!label) return;
    this.savingPublisherType = true;
    try {
      const created = await this.newsService.createPublisherType(label);
      this.publisherTypes = [...this.publisherTypes.filter((type) => type.id !== created.id), created];
      this.newPublisherTypeLabel = '';
      this.snack.open(`Added publisher type: ${created.label}`, 'OK', { duration: 3000 });
    } catch (error) {
      this.snack.open(error instanceof Error ? error.message : 'Could not add publisher type', 'Close', { duration: 4000 });
    } finally {
      this.savingPublisherType = false;
      this.cdr.detectChanges();
    }
  }

  async addContentType(): Promise<void> {
    const label = this.newContentTypeLabel.trim();
    if (!label || this.savingContentType) return;
    this.savingContentType = true;
    try {
      const created = await this.newsService.createContentType(label);
      this.publisherContentTypes = [...this.publisherContentTypes.filter((type) => type.id !== created.id), created];
      this.newContentTypeLabel = '';
      this.snack.open(`Added content type: ${created.label}`, 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not add content type', 'Close', { duration: 4000 });
    } finally {
      this.savingContentType = false;
      this.cdr.detectChanges();
    }
  }

  private rebuildArticleStats(): void {
    const next = new Map<string, { imported: number; published: number }>();
    for (const art of this.articles) {
      if (!art.publisherId) continue;
      const entry = next.get(art.publisherId) ?? { imported: 0, published: 0 };
      entry.imported += 1;
      if (art.publishingStatus === 'published' && !art.isWithdrawn) {
        entry.published += 1;
      }
      next.set(art.publisherId, entry);
    }
    this.articleStatsByPublisher = next;
  }

  importedCountFor(pub: Publisher): number {
    const live = this.articleStatsByPublisher.get(pub.id)?.imported ?? 0;
    if (this.articles.length < this.articleFetchLimit) return live;
    return Math.max(pub.importedArticleCount ?? 0, live);
  }

  publishedCountFor(pub: Publisher): number {
    const live = this.articleStatsByPublisher.get(pub.id)?.published ?? 0;
    if (this.articles.length < this.articleFetchLimit) return live;
    return Math.max(pub.publishedArticleCount ?? 0, live);
  }

  sourceCountFor(pubId: string): number {
    return this.sources.filter((s) => s.publisherId === pubId).length;
  }

  sourcesFor(pubId: string): PublisherSource[] {
    return this.sources.filter((source) => source.publisherId === pubId);
  }

  isYouTubeSource(source: {
    feedUrl?: string | null;
    sourceUrl?: string | null;
    contentClassification?: string | null;
  }): boolean {
    return isYouTubeSourceRecord(source);
  }

  hasYouTubeSource(pubId: string): boolean {
    return this.youtubeSourceCountFor(pubId) > 0;
  }

  youtubeSourceCountFor(pubId: string): number {
    return this.sources.filter((s) => s.publisherId === pubId && this.isYouTubeSource(s)).length;
  }

  async deleteConnectedSource(source: PublisherSource): Promise<void> {
    const confirmed = window.confirm(
      `Delete source "${source.title}" (${source.feedUrl})? Imported articles will be preserved.`
    );
    if (!confirmed) return;
    this.deletingSourceId = source.id;
    this.cdr.detectChanges();
    try {
      await this.newsService.deleteSource(source.id);
      this.sources = this.sources.filter((s) => s.id !== source.id);
      this.snack.open(`Deleted source "${source.title}".`, 'OK', { duration: 3000 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed deleting source', 'Close', {
        duration: 4500,
      });
    } finally {
      this.deletingSourceId = null;
      this.cdr.detectChanges();
    }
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
        ...(this.wizOverrideRobotsTxt ? { respectRobotsTxt: false } : {}),
      });
      this.wizSourceConfirmed =
        this.testResult.validStructure && (this.testResult.robotsAllowed || this.wizOverrideRobotsTxt);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Source connection test failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.testingSource = false;
      this.cdr.detectChanges();
    }
  }

  async overrideAndRetestSource(): Promise<void> {
    this.wizOverrideRobotsTxt = true;
    await this.runTestSelectedSource();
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
        languages: this.wizLanguages,
        supportedContentTypes: this.wizContentTypes,
        supportedContentFormats: this.wizContentFormats,
        verificationEvidenceUrls: this.wizVerificationEvidenceUrl.trim()
          ? [this.wizVerificationEvidenceUrl.trim()]
          : [],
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
          sourceUrl: this.testResult?.sourceUrl || this.wizWebsite.trim(),
          feedUrl: this.testResult?.feedUrl || sourceUrlToSave,
          sourceType: this.testResult?.sourceType ?? this.manualFeedType,
          contentClassification: this.testResult?.contentClassification ?? 'news_article',
          contentTypes:
            this.testResult?.contentClassification === 'podcast_audio'
              ? ['podcast']
              : this.testResult?.contentClassification === 'video' || isYouTubeFeedUrl(this.testResult?.feedUrl || sourceUrlToSave)
                ? ['video']
                : ['news'],
          title: this.testResult?.feedTitle || `${created.name} Feed`,
          description: this.testResult?.feedDescription || '',
          syncFrequencyMinutes: this.wizSyncMinutes,
          autoSyncEnabled: true,
          isActive: true,
          discoveryStatus: 'confirmed',
          overrideRobotsTxt: this.wizOverrideRobotsTxt,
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

  async testYouTubeChannel(): Promise<void> {
    const raw = this.ytChannelInput.trim();
    if (!raw) return;
    this.ytTesting = true;
    this.ytTestResult = null;
    this.cdr.detectChanges();
    try {
      const tested = await this.newsService.testSourceConnection({
        feedUrl: raw,
        sourceType: 'atom',
        youtubeMode: true,
      });
      this.ytTestResult = tested;
      if (this.ytTargetPublisherId === '__new__' && !this.ytNewPublisherName.trim() && tested.feedTitle) {
        this.ytNewPublisherName = tested.feedTitle;
      }
      if (!tested.validStructure) {
        this.snack.open(tested.errors[0] || 'No public videos found in YouTube RSS feed.', 'Close', {
          duration: 4500,
        });
      }
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not resolve YouTube channel', 'Close', {
        duration: 4500,
      });
    } finally {
      this.ytTesting = false;
      this.cdr.detectChanges();
    }
  }

  async registerYouTubeChannel(): Promise<void> {
    const raw = this.ytChannelInput.trim();
    if (!raw) return;
    this.ytSaving = true;
    this.cdr.detectChanges();
    try {
      const tested =
        this.ytTestResult ??
        (await this.newsService.testSourceConnection({
          feedUrl: raw,
          sourceType: 'atom',
          youtubeMode: true,
        }));
      if (!tested.validStructure || !tested.feedUrl) {
        this.ytTestResult = tested;
        this.snack.open(
          tested.errors[0] || 'Could not validate YouTube RSS feed. Source was not activated — click Retry Validation.',
          'Close',
          { duration: 5500 }
        );
        return;
      }

      let publisherId = this.ytTargetPublisherId;
      if (!publisherId || publisherId === '__new__') {
        const channelName = (this.ytNewPublisherName || tested.feedTitle || 'Goa YouTube Channel').trim();
        const createdPub = await this.newsService.createPublisher({
          name: channelName,
          websiteUrl: tested.sourceUrl || tested.feedUrl,
          logoUrl: null,
          description: tested.feedDescription || `Official YouTube channel: ${channelName}`,
          country: 'India',
          stateId: 'loc_in_ga',
          districtIds: [],
          contactEmail: null,
          contactPhone: null,
          type: 'podcast_media_creator',
          allowedCategories: ['goa_news', 'local_news', 'events', 'tourism', 'food', 'sports', 'education', 'business', 'environment'],
          allowedLocalities: ['loc_in_ga'],
          languages: ['en', 'kok'],
          supportedContentTypes: ['video', 'news'],
          supportedContentFormats: ['video'],
        });
        publisherId = createdPub.id;
      }

      const sourceDoc = await this.newsService.registerSource({
        publisherId,
        sourceUrl: tested.sourceUrl || tested.feedUrl,
        feedUrl: tested.feedUrl,
        sourceType: 'atom',
        contentClassification: 'video',
        contentTypes: ['video'],
        title: tested.feedTitle || 'YouTube Channel Videos',
        description: tested.feedDescription || 'YouTube channel public videos via RSS',
        syncFrequencyMinutes: this.ytSyncMinutes,
        autoSyncEnabled: this.ytAutoSyncEnabled,
        isActive: true,
        discoveryStatus: 'confirmed',
      });

      let syncNote = '';
      if (this.ytSyncImmediately) {
        try {
          const syncRes = await this.newsService.syncSourceNow(sourceDoc.id);
          syncNote = ` Fetched ${syncRes.discovered} video(s): ${syncRes.published} published, ${syncRes.queued} queued for review.`;
        } catch (syncErr) {
          syncNote = ` Connected, initial sync warning: ${syncErr instanceof Error ? syncErr.message : 'check Sync Now'}`;
        }
      }

      this.snack.open(`YouTube channel "${sourceDoc.title}" registered.${syncNote}`, 'OK', {
        duration: 5000,
      });
      this.youtubeOpen = false;
      this.ytChannelInput = '';
      this.ytNewPublisherName = '';
      this.ytTestResult = null;
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed registering YouTube channel', 'Close', {
        duration: 4500,
      });
    } finally {
      this.ytSaving = false;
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
    this.wizOverrideRobotsTxt = false;
    this.wizLanguages = ['en'];
    this.wizContentTypes = ['news'];
    this.wizContentFormats = ['articles'];
    this.wizVerificationEvidenceUrl = '';
    this.wizPublishingMode = 'REVIEW_REQUIRED';
    this.wizTrustLevel = 'UNVERIFIED';
    this.wizAutoPublishAuthorized = false;
  }

  async openInspector(pub: Publisher): Promise<void> {
    this.selectedPublisher = pub;
    this.editName = pub.name;
    this.editWebsite = pub.websiteUrl;
    this.editLogoUrl = pub.logoUrl ?? '';
    this.editType = pub.type;
    this.editLanguages = [...(pub.languages ?? ['en'])];
    this.editContentTypes = [...(pub.supportedContentTypes ?? ['news'])];
    this.editContentFormats = [...(pub.supportedContentFormats ?? ['articles'])];
    this.editCategories = [...(pub.allowedCategories ?? ['goa_news', 'local_news'])];
    this.editLocalities = [...(pub.allowedLocalities ?? pub.approvedLocalityIds ?? ['loc_in_ga'])];
    this.editVerificationStatus =
      pub.verificationStatus ?? (pub.isVerified ? 'verified' : 'unverified');
    this.editVerificationEvidenceUrl = pub.verificationEvidenceUrls?.[0] ?? '';
    this.editTrustLevel = pub.trustLevel ?? 'UNVERIFIED';
    this.editPublishingMode = pub.publishingMode ?? 'REVIEW_REQUIRED';
    this.editAutoPublishEnabled = Boolean(pub.autoPublishEnabled);
    this.editMaxPerSync = pub.maxArticlesPerSync ?? 20;
    this.editNote = '';
    this.verificationForm = {
      verificationType: 'publisher_identity',
      verificationStatus: 'pending',
      targetId: '',
      evidenceUrl: '',
      note: '',
    };
    this.verificationHistory = [];
    this.publisherContentHistory = [];
    this.contentHistoryExpanded = false;
    this.contentHistoryFilter = 'all';
    this.cdr.detectChanges();
    const [verificationHistory, contentHistory] = await Promise.all([
      this.newsService.fetchPublisherVerifications(pub.id).catch(() => []),
      this.newsService.fetchPublisherContent(pub.id).catch(() => []),
    ]);
    if (this.selectedPublisher?.id !== pub.id) return;
    this.verificationHistory = verificationHistory;
    this.publisherContentHistory = contentHistory;
    this.cdr.detectChanges();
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
    this.gridApi?.refreshCells({ force: true });
    this.cdr.detectChanges();
    try {
      await this.newsService.deletePublisher(pub.id);
      this.publishers = this.publishers.filter((item) => item.id !== pub.id);
      this.sources = this.sources.filter((source) => source.publisherId !== pub.id);
      if (this.selectedPublisher?.id === pub.id) this.selectedPublisher = null;
      this.refreshGrid();
      this.snack.open(`Deleted ${pub.name}. Imported articles were preserved.`, 'OK', {
        duration: 3500,
      });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Publisher deletion failed', 'Close', {
        duration: 4500,
      });
    } finally {
      this.deletingPublisherId = null;
      this.gridApi?.refreshCells({ force: true });
      this.cdr.detectChanges();
    }
  }

  async savePublisherVerification(pub: Publisher): Promise<void> {
    try {
      await this.newsService.verifyPublisher(pub.id, {
        verificationStatus: this.editVerificationStatus,
        trustLevel: this.editTrustLevel,
        reason: this.editNote || 'Updated verification/trust governance',
        evidenceUrl: this.editVerificationEvidenceUrl.trim() || undefined,
      });
      this.snack.open('Verification & trust updated', 'OK', { duration: 2500 });
      await this.loadAll();
      this.verificationHistory = await this.newsService.fetchPublisherVerifications(pub.id).catch(() => this.verificationHistory);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Trust update failed', 'Close', {
        duration: 4000,
      });
    }
  }

  async addVerificationRecord(pub: Publisher): Promise<void> {
    const targetNeeded =
      this.verificationForm.verificationType === 'source_authenticity' ||
      this.verificationForm.verificationType === 'content_authenticity' ||
      (this.verificationForm.verificationType === 'publisher_authorization' && this.verificationForm.verificationStatus === 'verified');
    if (targetNeeded && !this.verificationForm.targetId.trim()) {
      this.snack.open('Enter the Firebase user UID or source/article ID required by this verification track.', 'Close', { duration: 3500 });
      return;
    }
    if (this.verificationForm.verificationType === 'publisher_authorization' && this.verificationForm.verificationStatus === 'verified' && !this.verificationForm.evidenceUrl.trim()) {
      this.snack.open('Add the authorization evidence URL before approving an account.', 'Close', { duration: 3500 });
      return;
    }
    this.savingVerificationRecord = true;
    try {
      const record = await this.newsService.addPublisherVerification(pub.id, {
        verificationType: this.verificationForm.verificationType,
        verificationStatus: this.verificationForm.verificationStatus,
        targetId: this.verificationForm.targetId.trim() || undefined,
        evidenceUrl: this.verificationForm.evidenceUrl.trim() || undefined,
        note: this.verificationForm.note.trim() || undefined,
      });
      this.verificationHistory = [record, ...this.verificationHistory];
      this.verificationForm.targetId = '';
      this.verificationForm.evidenceUrl = '';
      this.verificationForm.note = '';
      this.snack.open('Verification review recorded.', 'OK', { duration: 3000 });
    } catch (error) {
      this.snack.open(error instanceof Error ? error.message : 'Could not record verification', 'Close', { duration: 4000 });
    } finally {
      this.savingVerificationRecord = false;
      this.cdr.detectChanges();
    }
  }

  async savePublisherMetadataAndConfig(pub: Publisher): Promise<void> {
    try {
      const currentVer =
        pub.verificationStatus ?? (pub.isVerified ? 'verified' : 'unverified');
      const currentTrust = pub.trustLevel ?? 'UNVERIFIED';
      if (this.editVerificationStatus !== currentVer || this.editTrustLevel !== currentTrust) {
        await this.newsService.verifyPublisher(pub.id, {
          verificationStatus: this.editVerificationStatus,
          trustLevel: this.editTrustLevel,
          reason: this.editNote || 'Updated verification/trust with publishing config',
          evidenceUrl: this.editVerificationEvidenceUrl.trim() || undefined,
        });
      }
      await this.newsService.updatePublisher(pub.id, {
        name: this.editName,
        websiteUrl: this.editWebsite,
        logoUrl: this.editLogoUrl.trim() || null,
        type: this.editType,
        languages: this.editLanguages,
        supportedContentTypes: this.editContentTypes,
        supportedContentFormats: this.editContentFormats,
        allowedCategories: this.editCategories.length ? this.editCategories : ['goa_news'],
        allowedLocalities: this.editLocalities.length ? this.editLocalities : ['loc_in_ga'],
      });
      await this.newsService.updatePublishingConfig(pub.id, {
        publishingMode: this.editPublishingMode,
        autoPublishEnabled:
          this.editPublishingMode === 'AUTO_PUBLISH' && this.editAutoPublishEnabled,
        maxArticlesPerSync: this.editMaxPerSync,
        allowedCategories: this.editCategories.length ? this.editCategories : ['goa_news'],
        allowedLocalities: this.editLocalities.length ? this.editLocalities : ['loc_in_ga'],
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
              syncFrequencyMinutes: 1440,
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
