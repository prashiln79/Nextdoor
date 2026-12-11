import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  GOA_LOCALITIES_SEED,
  NEWS_CATEGORIES,
  NEWS_LABELS,
  NEWS_SOURCE_TYPES,
  formatIndianDateTime,
  type NewsCategory,
  type NewsItem,
  type NewsLabel,
  type NewsSourceType,
  type Publisher,
} from '../../shared';
import { AdminDataService } from '../../core/firebase/admin-data.service';

@Component({
  selector: 'app-news-publishers',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatTabsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSnackBarModule,
  ],
  template: `
    <h1>News Editorial & Approved Publishers</h1>

    <mat-tab-group>
      <mat-tab label="News Feed & Publishing ({{ newsList.length }})">
        <div class="tab-body stack">
          <mat-card class="panel">
            <h2>Publish Local or Goa News Story</h2>
            <p class="muted">
              Only publish a short permitted excerpt (max 500 chars) and link directly to the
              original publisher URL. Never reproduce full copyrighted newspaper articles.
            </p>
            <div class="form-grid">
              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Headline</mat-label>
                <input matInput [(ngModel)]="newHeadline" maxlength="160" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Category</mat-label>
                <mat-select [(ngModel)]="newCategory">
                  @for (cat of categories; track cat) {
                    <mat-option [value]="cat">{{ cat }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Verification Label</mat-label>
                <mat-select [(ngModel)]="newLabel">
                  @for (lbl of labels; track lbl) {
                    <mat-option [value]="lbl">{{ lbl }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Source Type</mat-label>
                <mat-select [(ngModel)]="newSourceType">
                  @for (st of sourceTypes; track st) {
                    <mat-option [value]="st">{{ st }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Goa Locality</mat-label>
                <mat-select [(ngModel)]="newLocalityId">
                  @for (loc of localityOptions; track loc.id) {
                    <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Publisher / Source Name</mat-label>
                <input matInput [(ngModel)]="newSourceName" placeholder="e.g. Herald Goa / DIP Goa" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Original Article URL (https://)</mat-label>
                <input matInput [(ngModel)]="newSourceUrl" placeholder="https://..." />
              </mat-form-field>

              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Thumbnail Image URL (optional)</mat-label>
                <input matInput [(ngModel)]="newThumbnailUrl" />
              </mat-form-field>

              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Permitted Short Excerpt (max 500 chars)</mat-label>
                <textarea matInput rows="3" maxlength="500" [(ngModel)]="newExcerpt"></textarea>
              </mat-form-field>
            </div>

            <button mat-flat-button color="primary" type="button" (click)="publishNews()">
              Publish News Story
            </button>
          </mat-card>

          @for (item of newsList; track item.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div class="flex-1">
                  <span class="pill">{{ item.label }}</span>
                  <span class="pill">{{ item.category }}</span>
                  <span class="pill">{{ item.status }}</span>
                  <h3>{{ item.headline }}</h3>
                  <p class="excerpt">{{ item.excerpt }}</p>
                  <div class="muted">
                    {{ item.sourceName }} · {{ item.localitySnapshot.name }} · Source time:
                    {{ formatTime(item.sourcePublishedAt) }} ·
                    <a [href]="item.sourceUrl" target="_blank" rel="noopener">Original Link</a>
                  </div>
                </div>
                <div class="btn-col">
                  @if (item.status === 'pending_review') {
                    <button
                      mat-flat-button
                      color="primary"
                      type="button"
                      (click)="setStatus(item, 'published')"
                    >
                      Approve & Publish
                    </button>
                  }
                  <button
                    mat-stroked-button
                    type="button"
                    (click)="startCorrection(item)"
                  >
                    Issue Correction
                  </button>
                  @if (item.status !== 'removed') {
                    <button
                      mat-stroked-button
                      color="warn"
                      type="button"
                      (click)="setStatus(item, 'removed')"
                    >
                      Remove
                    </button>
                  }
                </div>
              </div>

              @if (editingCorrectionId === item.id) {
                <div class="correction-box">
                  <mat-form-field appearance="outline" class="full-width">
                    <mat-label>Updated Headline</mat-label>
                    <input matInput [(ngModel)]="correctionHeadline" />
                  </mat-form-field>
                  <mat-form-field appearance="outline" class="full-width">
                    <mat-label>Updated Excerpt</mat-label>
                    <textarea matInput rows="2" [(ngModel)]="correctionExcerpt"></textarea>
                  </mat-form-field>
                  <mat-form-field appearance="outline" class="full-width">
                    <mat-label>Correction Reason / Editorial Note</mat-label>
                    <input matInput [(ngModel)]="correctionNote" />
                  </mat-form-field>
                  <div class="btn-row">
                    <button
                      mat-flat-button
                      color="primary"
                      type="button"
                      (click)="submitCorrection(item)"
                    >
                      Save Correction Record
                    </button>
                    <button mat-button type="button" (click)="editingCorrectionId = null">
                      Cancel
                    </button>
                  </div>
                </div>
              }
            </mat-card>
          }
        </div>
      </mat-tab>

      <mat-tab label="Publishers ({{ publishers.length }})">
        <div class="tab-body stack">
          <mat-card class="panel">
            <h2>Register Approved Publisher / Journalist</h2>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Publisher Name</mat-label>
                <input matInput [(ngModel)]="pubName" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Type</mat-label>
                <mat-select [(ngModel)]="pubType">
                  <mat-option value="organization">Organization</mat-option>
                  <mat-option value="journalist">Journalist</mat-option>
                  <mat-option value="official">Official Govt</mat-option>
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Website URL</mat-label>
                <input matInput [(ngModel)]="pubWebsite" placeholder="https://..." />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Short Bio</mat-label>
                <input matInput [(ngModel)]="pubBio" />
              </mat-form-field>
            </div>
            <button mat-flat-button color="primary" type="button" (click)="createPublisher()">
              Add Approved Publisher
            </button>
          </mat-card>

          @for (pub of publishers; track pub.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div>
                  <strong>{{ pub.name }}</strong> ({{ pub.type }})
                  <span class="pill">{{ pub.status }}</span>
                  @if (pub.isVerified) {
                    <span class="pill ok">Verified</span>
                  }
                  <div class="muted">{{ pub.websiteUrl }} · {{ pub.bio }}</div>
                </div>
                <div class="btn-row">
                  <button
                    mat-stroked-button
                    color="primary"
                    type="button"
                    (click)="setPublisherStatus(pub, 'active', true)"
                  >
                    Approve & Verify
                  </button>
                  <button
                    mat-stroked-button
                    color="warn"
                    type="button"
                    (click)="setPublisherStatus(pub, 'suspended', false)"
                  >
                    Suspend
                  </button>
                </div>
              </div>
            </mat-card>
          }
        </div>
      </mat-tab>
    </mat-tab-group>
  `,
  styles: [
    `
      h1 {
        margin: 0 0 16px;
        font-size: 22px;
      }
      .tab-body {
        padding-top: 16px;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .panel {
        padding: 18px;
        border-radius: 12px;
        border: 1px solid var(--gc-border);
      }
      .panel h2,
      .panel h3 {
        margin: 6px 0;
      }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 10px;
        margin-top: 12px;
      }
      .span-2 {
        grid-column: span 2;
      }
      .full-width {
        width: 100%;
      }
      .row-between {
        display: flex;
        justify-content: space-between;
        gap: 16px;
        flex-wrap: wrap;
      }
      .flex-1 {
        flex: 1;
        min-width: 260px;
      }
      .btn-col {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }
      .btn-row {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: #eef2ee;
        margin-right: 6px;
      }
      .pill.ok {
        background: var(--gc-primary-light);
        color: var(--gc-primary-dark);
      }
      .excerpt {
        margin: 6px 0;
        font-size: 14px;
      }
      .muted {
        font-size: 12px;
        color: var(--gc-text-secondary);
      }
      .correction-box {
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--gc-border);
      }
    `,
  ],
})
export class NewsPublishersComponent implements OnInit {
  private readonly adminData = inject(AdminDataService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly categories = NEWS_CATEGORIES;
  readonly labels = NEWS_LABELS;
  readonly sourceTypes = NEWS_SOURCE_TYPES;
  readonly localityOptions = GOA_LOCALITIES_SEED.filter(
    (l) => l.level === 'state' || l.level === 'district' || l.level === 'taluka' || l.level === 'city_village'
  );

  newsList: NewsItem[] = [];
  publishers: Publisher[] = [];

  newHeadline = '';
  newExcerpt = '';
  newCategory: NewsCategory = 'goa_news';
  newLabel: NewsLabel = 'verified_news';
  newSourceType: NewsSourceType = 'admin';
  newLocalityId = 'loc_in_ga';
  newSourceName = '';
  newSourceUrl = '';
  newThumbnailUrl = '';

  editingCorrectionId: string | null = null;
  correctionHeadline = '';
  correctionExcerpt = '';
  correctionNote = '';

  pubName = '';
  pubType: Publisher['type'] = 'organization';
  pubWebsite = '';
  pubBio = '';

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    try {
      const [n, p] = await Promise.all([
        this.adminData.fetchNewsList(),
        this.adminData.fetchPublishers(),
      ]);
      this.newsList = n;
      this.publishers = p;
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to load news/publishers', 'Close', {
        duration: 4000,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  async publishNews(): Promise<void> {
    if (
      this.newHeadline.trim().length < 5 ||
      this.newExcerpt.trim().length < 10 ||
      !/^https?:\/\//i.test(this.newSourceUrl.trim())
    ) {
      this.snack.open(
        'Enter valid headline (5+ chars), excerpt (10+ chars), and http(s) source URL.',
        'Close',
        { duration: 3500 }
      );
      return;
    }

    try {
      await this.adminData.publishNewsItem({
        headline: this.newHeadline,
        excerpt: this.newExcerpt,
        category: this.newCategory,
        label: this.newLabel,
        sourceType: this.newSourceType,
        publisherId: null,
        sourceName: this.newSourceName || 'Goa Connect Editorial',
        sourceUrl: this.newSourceUrl,
        thumbnailUrl: this.newThumbnailUrl || null,
        localityId: this.newLocalityId,
      });
      this.newHeadline = '';
      this.newExcerpt = '';
      this.newSourceUrl = '';
      this.newThumbnailUrl = '';
      this.snack.open('News story published!', 'OK', { duration: 3000 });
      await this.load();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Publish failed', 'Close', {
        duration: 4000,
      });
    }
  }

  async setStatus(item: NewsItem, status: NewsItem['status']): Promise<void> {
    await this.adminData.updateNewsStatus(item, status, 'Admin status change');
    this.snack.open(`Updated story to ${status}`, 'OK', { duration: 2500 });
    await this.load();
  }

  startCorrection(item: NewsItem): void {
    this.editingCorrectionId = item.id;
    this.correctionHeadline = item.headline;
    this.correctionExcerpt = item.excerpt;
    this.correctionNote = '';
  }

  async submitCorrection(item: NewsItem): Promise<void> {
    if (this.correctionNote.trim().length < 5) {
      this.snack.open('Provide a clear correction reason.', 'Close', { duration: 3000 });
      return;
    }
    await this.adminData.issueNewsCorrection({
      news: item,
      updatedHeadline: this.correctionHeadline,
      updatedExcerpt: this.correctionExcerpt,
      correctionSummary: this.correctionNote,
    });
    this.editingCorrectionId = null;
    this.snack.open('Correction saved and logged.', 'OK', { duration: 3000 });
    await this.load();
  }

  async createPublisher(): Promise<void> {
    if (!this.pubName.trim()) {
      this.snack.open('Publisher name is required.', 'Close', { duration: 3000 });
      return;
    }
    await this.adminData.createOrUpdatePublisher({
      name: this.pubName,
      type: this.pubType,
      websiteUrl: this.pubWebsite,
      bio: this.pubBio,
      isVerified: true,
      status: 'active',
    });
    this.pubName = '';
    this.pubWebsite = '';
    this.pubBio = '';
    this.snack.open('Publisher added & verified.', 'OK', { duration: 3000 });
    await this.load();
  }

  async setPublisherStatus(
    pub: Publisher,
    status: Publisher['status'],
    isVerified: boolean
  ): Promise<void> {
    await this.adminData.updatePublisherStatus(pub, status, isVerified);
    this.snack.open(`${pub.name} updated.`, 'OK', { duration: 2500 });
    await this.load();
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }
}
