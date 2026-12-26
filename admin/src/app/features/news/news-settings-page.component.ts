import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import type {
  NewsCategory,
  NewsCategoryConfig,
  NewsPublishingSettings,
} from '../../shared';
import {
  AdminNewsService,
  DEFAULT_ADMIN_NEWS_SETTINGS,
} from './admin-news.service';
import {
  NEWS_CATEGORY_OPTIONS,
  SYNC_FREQUENCY_OPTIONS,
  formatSyncFrequencyLabel,
  formatTimestampSafe,
  hasPresetSyncFrequency,
} from './news-ui-helpers';

@Component({
  selector: 'app-news-settings-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSlideToggleModule,
    MatProgressSpinnerModule,
    MatSnackBarModule,
    MatIconModule,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>News Publishing Settings</h1>
        <p class="muted">
          Global emergency controls, Cloudflare Cron sync defaults, automatic trust deterioration
          thresholds, and configurable Goa Connect news categories.
        </p>
      </div>
      <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading">
        <mat-icon>refresh</mat-icon>
        Refresh
      </button>
    </div>

    @if (loading) {
      <div class="center-loader"><mat-spinner diameter="36" /></div>
    } @else {
      <!-- Global Emergency Kill Switch -->
      <mat-card class="kill-switch-card" [class.paused]="settings.pauseAllAutoPublishing">
        <div class="switch-header">
          <div>
            <h2>Global Emergency Switch: <code>PAUSE_ALL_AUTO_PUBLISHING</code></h2>
            <p class="muted">
              @if (settings.pauseAllAutoPublishing) {
                AUTO-PUBLISHING IS CURRENTLY PAUSED across all publishers (even AUTO_PUBLISH sources).
                Imported items route into the Import Queue. Existing published articles remain live.
              } @else {
                Auto-publishing is active for explicitly authorized AUTO_PUBLISH publishers that pass
                all validation and trust checks.
              }
            </p>
            @if (settings.pausedAt) {
              <div class="meta-line">
                Last paused: {{ formatTime(settings.pausedAt) }} by {{ settings.pausedBy || 'Admin' }}
                @if (settings.pauseReason) {
                  — Reason: {{ settings.pauseReason }}
                }
              </div>
            }
          </div>
          <mat-slide-toggle [(ngModel)]="settings.pauseAllAutoPublishing" color="warn">
            Pause All Auto-Publishing
          </mat-slide-toggle>
        </div>

        <mat-form-field appearance="outline" class="full-width">
          <mat-label>Pause / Resume Reason (recorded in audit log & alerts)</mat-label>
          <input matInput [(ngModel)]="pauseReasonInput" />
        </mat-form-field>
      </mat-card>

      <!-- Sync Defaults & Trust Thresholds -->
      <div class="two-col">
        <mat-card class="panel">
          <h3>Scheduled Sync & Compliance Defaults</h3>
          <div class="toggle-list">
            <mat-slide-toggle [(ngModel)]="settings.scheduledSyncEnabled">
              Enable Cloudflare Workers Scheduled Cron Sync
            </mat-slide-toggle>
            <mat-slide-toggle [(ngModel)]="settings.communityPostSchedulingEnabled">
              Allow scheduled community posts
            </mat-slide-toggle>
            <mat-slide-toggle [(ngModel)]="settings.respectRobotsTxt">
              Enforce publisher robots.txt rules
            </mat-slide-toggle>
          </div>

          <div class="grid-2">
            <mat-form-field appearance="outline">
              <mat-label>Default Sync Frequency (Days)</mat-label>
              <mat-select [(ngModel)]="settings.defaultSyncFrequencyMinutes">
                @if (!hasPresetFrequency(settings.defaultSyncFrequencyMinutes)) {
                  <mat-option [value]="settings.defaultSyncFrequencyMinutes">
                    Every {{ formatSyncFrequency(settings.defaultSyncFrequencyMinutes) }}
                  </mat-option>
                }
                @for (opt of syncFrequencyOptions; track opt.minutes) {
                  <mat-option [value]="opt.minutes">{{ opt.label }}</mat-option>
                }
              </mat-select>
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Default Max Articles Per Sync</mat-label>
              <input
                matInput
                type="number"
                [(ngModel)]="settings.defaultMaxArticlesPerSync"
              />
            </mat-form-field>
          </div>

          <p class="muted small-note">
            Trust levels and publishing modes remain strictly independent: automated trust metrics
            may downgrade/pause a publisher to REVIEW_REQUIRED, never promote one to AUTO_PUBLISH.
          </p>
          <p class="muted small-note">
            Community post scheduling is disabled by default. When enabled, due posts are checked
            alongside the daily Worker run, so publication may be delayed by up to one day.
          </p>
        </mat-card>

        <mat-card class="panel">
          <h3>Automatic Trust Deterioration Thresholds</h3>
          <div class="grid-2">
            <mat-form-field appearance="outline">
              <mat-label>Min Trust Score (0-100)</mat-label>
              <input
                matInput
                type="number"
                [(ngModel)]="settings.trustThresholds.minTrustScoreForAutoPublish"
              />
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Max Invalid Article %</mat-label>
              <input
                matInput
                type="number"
                [(ngModel)]="settings.trustThresholds.maxInvalidArticlePct"
              />
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Max Duplicate Article %</mat-label>
              <input
                matInput
                type="number"
                [(ngModel)]="settings.trustThresholds.maxDuplicateArticlePct"
              />
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Max Broken URL %</mat-label>
              <input
                matInput
                type="number"
                [(ngModel)]="settings.trustThresholds.maxBrokenUrlPct"
              />
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Max Malformed Article %</mat-label>
              <input
                matInput
                type="number"
                [(ngModel)]="settings.trustThresholds.maxMalformedArticlePct"
              />
            </mat-form-field>

            <mat-form-field appearance="outline">
              <mat-label>Max Consecutive Sync Failures</mat-label>
              <input
                matInput
                type="number"
                [(ngModel)]="settings.trustThresholds.maxConsecutiveFailures"
              />
            </mat-form-field>
          </div>
        </mat-card>
      </div>

      <div class="save-bar">
        <button mat-flat-button color="primary" type="button" [disabled]="saving" (click)="saveSettings()">
          {{ saving ? 'Saving Settings...' : 'Save Global Publishing Settings' }}
        </button>
      </div>

      <!-- Configurable News Categories -->
      <mat-card class="panel">
        <h2>Configurable News Categories</h2>
        <p class="muted">
          Map editorial category labels (Local News, Politics, Crime, Weather, Events, etc.) onto
          public Goa Connect feed category buckets.
        </p>

        <div class="cat-form">
          <mat-form-field appearance="outline">
            <mat-label>Category Label</mat-label>
            <input matInput [(ngModel)]="newCatLabel" placeholder="e.g. Crime & Safety" />
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Slug</mat-label>
            <input matInput [(ngModel)]="newCatSlug" placeholder="crime_safety" />
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Public Feed Bucket</mat-label>
            <mat-select [(ngModel)]="newCatFeedBucket">
              @for (opt of feedBuckets; track opt.value) {
                <mat-option [value]="opt.value">{{ opt.label }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Sort Order</mat-label>
            <input matInput type="number" [(ngModel)]="newCatSortOrder" />
          </mat-form-field>

          <button
            mat-flat-button
            color="primary"
            type="button"
            [disabled]="savingCat || !newCatLabel.trim()"
            (click)="addOrUpdateCategory()"
          >
            Save Category
          </button>
        </div>

        <div class="cat-list">
          @for (cat of categories; track cat.id) {
            <div class="cat-row">
              <div>
                <strong>{{ cat.label }}</strong>
                <span class="badge neutral">{{ cat.slug }}</span>
                <span class="badge neutral">-> {{ cat.mappedFeedCategory }}</span>
              </div>
              <button mat-stroked-button type="button" (click)="toggleCategoryActive(cat)">
                {{ cat.isActive ? 'Disable' : 'Enable' }}
              </button>
            </div>
          } @empty {
            <div class="muted">Default app categories will appear once saved.</div>
          }
        </div>
      </mat-card>
    }
  `,
  styles: [
    `
      .page-head {
        display: flex; justify-content: space-between; align-items: flex-start;
        gap: 16px; margin-bottom: 16px; flex-wrap: wrap;
      }
      .page-head h1 { margin: 0 0 4px; font-size: 24px; font-weight: 700; }
      .muted { color: #64748b; }
      .center-loader { display: flex; justify-content: center; padding: 48px; }
      .kill-switch-card {
        padding: 18px; margin-bottom: 16px; border: 1px solid #e2e8f0;
      }
      .kill-switch-card.paused {
        background: #fef2f2; border-color: #ef4444;
      }
      .switch-header {
        display: flex; justify-content: space-between; align-items: flex-start;
        gap: 16px; margin-bottom: 12px; flex-wrap: wrap;
      }
      .switch-header h2 { margin: 0 0 6px; font-size: 18px; }
      .meta-line { font-size: 12px; color: #991b1b; font-weight: 600; margin-top: 6px; }
      .full-width { width: 100%; }
      .two-col { display: grid; grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); gap: 16px; }
      .panel { padding: 18px; margin-bottom: 16px; }
      .panel h2, .panel h3 { margin: 0 0 12px; }
      .toggle-list { display: flex; flex-direction: column; gap: 10px; margin-bottom: 16px; }
      .grid-2 { display: grid; grid-template-columns: repeat(2, minmax(150px, 1fr)); gap: 10px; }
      .small-note { font-size: 12px; margin-top: 8px; }
      .save-bar { display: flex; justify-content: flex-end; margin-bottom: 18px; }
      .cat-form { display: flex; gap: 10px; flex-wrap: wrap; align-items: flex-start; margin-bottom: 14px; }
      .cat-list { display: flex; flex-direction: column; gap: 8px; }
      .cat-row {
        display: flex; justify-content: space-between; align-items: center;
        padding: 8px 10px; border: 1px solid #e2e8f0; border-radius: 8px;
      }
      .badge.neutral {
        display: inline-block; margin-left: 6px; padding: 2px 8px;
        border-radius: 999px; background: #f1f5f9; color: #334155; font-size: 11px;
      }
    `,
  ],
})
export class NewsSettingsPageComponent implements OnInit {
  private readonly newsService = inject(AdminNewsService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly feedBuckets = NEWS_CATEGORY_OPTIONS;
  readonly syncFrequencyOptions = SYNC_FREQUENCY_OPTIONS;

  formatSyncFrequency(minutes: number | null | undefined): string {
    return formatSyncFrequencyLabel(minutes);
  }

  hasPresetFrequency(minutes: number | null | undefined): boolean {
    return hasPresetSyncFrequency(minutes);
  }

  loading = true;
  saving = false;
  savingCat = false;

  settings: NewsPublishingSettings = structuredClone(DEFAULT_ADMIN_NEWS_SETTINGS);
  pauseReasonInput = '';
  categories: NewsCategoryConfig[] = [];

  newCatLabel = '';
  newCatSlug = '';
  newCatFeedBucket: NewsCategory = 'local_news';
  newCatSortOrder = 20;

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
    this.loading = true;
    this.cdr.detectChanges();
    try {
      const [settings, categories] = await Promise.all([
        this.newsService.fetchPublishingSettings(),
        this.newsService.fetchCategories(),
      ]);
      this.settings = {
        ...DEFAULT_ADMIN_NEWS_SETTINGS,
        ...settings,
        trustThresholds: {
          ...DEFAULT_ADMIN_NEWS_SETTINGS.trustThresholds,
          ...(settings.trustThresholds ?? {}),
        },
      };
      this.pauseReasonInput = settings.pauseReason ?? '';
      this.categories = categories;
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to load settings', 'Close', {
        duration: 4000,
      });
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async saveSettings(): Promise<void> {
    this.saving = true;
    this.cdr.detectChanges();
    try {
      this.settings = await this.newsService.savePublishingSettings({
        pauseAllAutoPublishing: this.settings.pauseAllAutoPublishing,
        scheduledSyncEnabled: this.settings.scheduledSyncEnabled,
        communityPostSchedulingEnabled: this.settings.communityPostSchedulingEnabled,
        defaultSyncFrequencyMinutes: this.settings.defaultSyncFrequencyMinutes,
        defaultMaxArticlesPerSync: this.settings.defaultMaxArticlesPerSync,
        respectRobotsTxt: this.settings.respectRobotsTxt,
        trustThresholds: this.settings.trustThresholds,
        pauseReason: this.pauseReasonInput.trim(),
      });
      this.snack.open('Global publishing settings saved.', 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Save failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.saving = false;
      this.cdr.detectChanges();
    }
  }

  async addOrUpdateCategory(): Promise<void> {
    this.savingCat = true;
    this.cdr.detectChanges();
    try {
      await this.newsService.saveCategory({
        slug: this.newCatSlug.trim() || undefined,
        label: this.newCatLabel.trim(),
        mappedFeedCategory: this.newCatFeedBucket,
        isActive: true,
        sortOrder: this.newCatSortOrder,
      });
      this.newCatLabel = '';
      this.newCatSlug = '';
      this.snack.open('Category saved.', 'OK', { duration: 3000 });
      this.categories = await this.newsService.fetchCategories();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to save category', 'Close', {
        duration: 4000,
      });
    } finally {
      this.savingCat = false;
      this.cdr.detectChanges();
    }
  }

  async toggleCategoryActive(cat: NewsCategoryConfig): Promise<void> {
    try {
      await this.newsService.saveCategory({
        id: cat.id,
        slug: cat.slug,
        label: cat.label,
        mappedFeedCategory: cat.mappedFeedCategory,
        isActive: !cat.isActive,
        sortOrder: cat.sortOrder,
      });
      this.categories = await this.newsService.fetchCategories();
      this.cdr.detectChanges();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', {
        duration: 4000,
      });
    }
  }

  formatTime(ts: number | null | undefined): string {
    return formatTimestampSafe(ts);
  }
}
