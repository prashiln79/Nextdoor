import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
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

@Component({
  selector: 'app-cms-content-studio-page',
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
    MatSnackBarModule,
  ],
  template: `
    <div class="header-row">
      <div>
        <h1>Content Studio</h1>
        <p class="muted">
          Reusable editorial templates with multi-location Goa targeting, verification checklist, and full version history.
        </p>
      </div>
      <a mat-stroked-button routerLink="/dashboard/cms/content">Back to Content List</a>
    </div>

    <div class="studio-grid">
      <mat-card class="panel stack">
        <div class="form-grid">
          <mat-form-field appearance="outline">
            <mat-label>Content Template</mat-label>
            <mat-select [(ngModel)]="form.contentType">
              @for (t of contentTypes; track t) {
                <mat-option [value]="t">{{ t }}</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Language</mat-label>
            <mat-select [(ngModel)]="form.language">
              <mat-option value="en">English</mat-option>
              <mat-option value="kok">Konkani</mat-option>
              <mat-option value="mr">Marathi</mat-option>
              <mat-option value="hi">Hindi</mat-option>
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Feed Category</mat-label>
            <mat-select [(ngModel)]="form.mappedFeedCategory">
              @for (c of feedCategories; track c) {
                <mat-option [value]="c">{{ c }}</mat-option>
              }
            </mat-select>
          </mat-form-field>
        </div>

        <mat-form-field appearance="outline">
          <mat-label>Headline / Title</mat-label>
          <input matInput [(ngModel)]="form.title" placeholder="Clear, factual local headline" />
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Short Summary (Excerpt)</mat-label>
          <textarea matInput rows="2" [(ngModel)]="form.summary"></textarea>
        </mat-form-field>

        <mat-form-field appearance="outline">
          <mat-label>Body / Details</mat-label>
          <textarea matInput rows="6" [(ngModel)]="form.body"></textarea>
        </mat-form-field>

        <div class="form-grid">
          <mat-form-field appearance="outline">
            <mat-label>Affected Goa Locations (Multi-select)</mat-label>
            <mat-select multiple [(ngModel)]="form.localityIds">
              @for (loc of localityOptions; track loc.id) {
                <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
              }
            </mat-select>
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Source Attribution</mat-label>
            <input matInput [(ngModel)]="form.sourceAttribution" placeholder="e.g. Goa Electricity Dept / DIP Goa" />
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Original Source URL</mat-label>
            <input matInput [(ngModel)]="form.sourceUrl" placeholder="https://..." />
          </mat-form-field>

          <mat-form-field appearance="outline">
            <mat-label>Featured / Cover Image URL</mat-label>
            <input matInput [(ngModel)]="form.featuredImageUrl" placeholder="https://..." />
          </mat-form-field>
        </div>

        <div class="checks" style="align-items: center;">
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            [disabled]="uploadingCover"
            (change)="onCoverSelected($event)"
          />
          @if (form.featuredImageUrl.trim()) {
            <img [src]="form.featuredImageUrl" alt="Cover preview" style="width: 112px; height: 64px; object-fit: cover; border-radius: 8px; border: 1px solid #d1d5db;" />
            <button mat-stroked-button type="button" (click)="form.featuredImageUrl = ''">Remove Cover</button>
          }
        </div>

        @if (form.contentType === 'official_notice' || form.contentType === 'service_update') {
          <div class="template-box">
            <strong>{{ form.contentType === 'service_update' ? 'Verified Service Update Fields' : 'Government Notice Fields' }}</strong>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Department / Utility</mat-label>
                <input matInput [(ngModel)]="form.department" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Reference Number</mat-label>
                <input matInput [(ngModel)]="form.referenceNumber" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Official Document / Source URL</mat-label>
                <input matInput [(ngModel)]="form.officialDocumentUrl" />
              </mat-form-field>
            </div>
          </div>
        }

        @if (form.contentType === 'public_alert') {
          <div class="template-box">
            <strong>Public Alert Fields</strong>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Alert Type</mat-label>
                <input matInput [(ngModel)]="form.alertType" placeholder="Power Cut / Road Closure / Flood" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Severity</mat-label>
                <mat-select [(ngModel)]="form.severity">
                  <mat-option value="advisory">Advisory</mat-option>
                  <mat-option value="warning">Warning</mat-option>
                  <mat-option value="emergency">Emergency</mat-option>
                </mat-select>
              </mat-form-field>
            </div>
          </div>
        }

        @if (form.contentType === 'event') {
          <div class="template-box">
            <strong>Event / Festival Fields</strong>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Organizer</mat-label>
                <input matInput [(ngModel)]="form.organizerName" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Venue</mat-label>
                <input matInput [(ngModel)]="form.venueName" />
              </mat-form-field>
            </div>
          </div>
        }

        <div class="template-box">
          <strong>Human Verification Checklist</strong>
          <div class="checks">
            <mat-checkbox [(ngModel)]="form.sourceCrossChecked">Source URL / official bulletin cross-checked</mat-checkbox>
            <mat-checkbox [(ngModel)]="form.localityConfirmed">Affected Goa villages / talukas confirmed</mat-checkbox>
            <mat-checkbox [(ngModel)]="form.safetyReviewed">Safety, defamation &amp; copyright compliance reviewed</mat-checkbox>
          </div>
        </div>

        <mat-form-field appearance="outline">
          <mat-label>Version Change Note</mat-label>
          <input matInput [(ngModel)]="form.changeNote" placeholder="e.g. Initial Ponda notice draft" />
        </mat-form-field>

        <div class="btn-row">
          <button mat-stroked-button type="button" [disabled]="busy" (click)="saveDraft()">
            Save Draft (New Version)
          </button>
          <button mat-stroked-button color="primary" type="button" [disabled]="busy || !contentId" (click)="transition('pending_approval', false)">
            Submit for Approval
          </button>
          <button mat-flat-button color="primary" type="button" [disabled]="busy || !contentId" (click)="transition('published', true)">
            Verify &amp; Publish
          </button>
        </div>
      </mat-card>

      <mat-card class="panel stack">
        <h2>Version History ({{ versions.length }})</h2>
        <p class="muted">Every edit and workflow transition records an immutable snapshot.</p>
        @if (versions.length === 0) {
          <p class="muted">Save draft to create v1.</p>
        } @else {
          @for (ver of versions; track ver['id']) {
            <div class="version-row">
              <div>
                <strong>v{{ ver['version'] }}</strong> · <span class="pill">{{ ver['workflowState'] }}</span>
                <div class="muted">{{ ver['changeNote'] }} ({{ ver['editedByRole'] }})</div>
              </div>
              <span class="muted">{{ $any(ver['createdAt']) | date: 'short' }}</span>
            </div>
          }
        }
      </mat-card>
    </div>
  `,
  styles: [
    `
      .header-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 16px;
        margin-bottom: 16px;
      }
      h1 { margin: 0; font-size: 22px; }
      .studio-grid {
        display: grid;
        grid-template-columns: minmax(0, 2fr) minmax(260px, 1fr);
        gap: 16px;
        align-items: start;
      }
      @media (max-width: 960px) {
        .studio-grid { grid-template-columns: 1fr; }
      }
      .panel { padding: 18px; border-radius: 12px; }
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 12px;
      }
      .template-box {
        border: 1px solid var(--gc-border);
        border-radius: 10px;
        padding: 12px;
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .checks { display: flex; flex-direction: column; gap: 6px; }
      .btn-row { display: flex; gap: 10px; flex-wrap: wrap; }
      .version-row {
        display: flex;
        justify-content: space-between;
        padding: 8px 0;
        border-bottom: 1px solid var(--gc-border);
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: #eef2ee;
      }
      .muted { font-size: 12px; color: var(--gc-text-secondary); }
    `,
  ],
})
export class CmsContentStudioPageComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly cms = inject(CmsFoundationService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly contentTypes = CMS_CONTENT_TYPES;
  readonly feedCategories = NEWS_CATEGORIES;
  readonly localityOptions = GOA_LOCALITIES_SEED.filter(
    (l) => l.level === 'state' || l.level === 'district' || l.level === 'taluka' || l.level === 'city_village'
  ).slice(0, 120);

  contentId: string | null = null;
  busy = false;
  uploadingCover = false;
  versions: Record<string, unknown>[] = [];

  form: {
    contentType: CmsContentType;
    language: SupportedLanguage;
    mappedFeedCategory: NewsCategory;
    title: string;
    summary: string;
    body: string;
    localityIds: string[];
    sourceAttribution: string;
    sourceUrl: string;
    featuredImageUrl: string;
    department: string;
    referenceNumber: string;
    officialDocumentUrl: string;
    alertType: string;
    severity: 'advisory' | 'warning' | 'emergency';
    organizerName: string;
    venueName: string;
    sourceCrossChecked: boolean;
    localityConfirmed: boolean;
    safetyReviewed: boolean;
    changeNote: string;
  } = {
    contentType: 'editorial_original',
    language: 'en',
    mappedFeedCategory: 'local_news',
    title: '',
    summary: '',
    body: '',
    localityIds: ['loc_in_ga_sg_ponda'],
    sourceAttribution: 'Goa Connect Editorial',
    sourceUrl: '',
    featuredImageUrl: '',
    department: '',
    referenceNumber: '',
    officialDocumentUrl: '',
    alertType: '',
    severity: 'warning',
    organizerName: '',
    venueName: '',
    sourceCrossChecked: false,
    localityConfirmed: false,
    safetyReviewed: false,
    changeNote: '',
  };

  async ngOnInit(): Promise<void> {
    const id = this.route.snapshot.paramMap.get('id');
    if (id) {
      this.contentId = id;
      await this.loadExisting(id);
      return;
    }
    const qp = this.route.snapshot.queryParamMap;
    const ct = qp.get('contentType') as CmsContentType | null;
    if (ct && this.contentTypes.includes(ct)) {
      this.form.contentType = ct;
    }
    const loc = qp.get('localityId');
    if (loc) {
      this.form.localityIds = [loc];
    }
    const cat = qp.get('category') as NewsCategory | null;
    if (cat && this.feedCategories.includes(cat)) {
      this.form.mappedFeedCategory = cat;
    }
    const bucket = qp.get('seedingBucket');
    if (bucket) {
      this.form.changeNote = `Initial Content Seeding (${bucket})`;
    }
  }

  private async loadExisting(id: string): Promise<void> {
    this.busy = true;
    try {
      const [item, vers] = await Promise.all([
        this.cms.fetchContentItem(id),
        this.cms.fetchContentVersions(id),
      ]);
      this.versions = vers;
      const tpl = (item['templateFields'] as Record<string, unknown> | undefined) ?? {};
      const chk = (item['verificationChecklist'] as Record<string, boolean> | undefined) ?? {};
      this.form = {
        ...this.form,
        contentType: (item['contentType'] as CmsContentType) ?? 'editorial_original',
        language: (item['language'] as SupportedLanguage) ?? 'en',
        mappedFeedCategory: (item['mappedFeedCategory'] as NewsCategory) ?? 'local_news',
        title: String(item['title'] ?? ''),
        summary: String(item['summary'] ?? ''),
        body: String(item['body'] ?? ''),
        localityIds: Array.isArray(item['localityIds']) ? (item['localityIds'] as string[]) : ['loc_in_ga_sg_ponda'],
        sourceAttribution: String(item['sourceAttribution'] ?? ''),
        sourceUrl: String(item['sourceUrl'] ?? ''),
        featuredImageUrl: String(tpl['featuredImageUrl'] ?? ''),
        department: String(tpl['department'] ?? ''),
        referenceNumber: String(tpl['referenceNumber'] ?? ''),
        officialDocumentUrl: String(tpl['officialDocumentUrl'] ?? ''),
        alertType: String(tpl['alertType'] ?? ''),
        severity: (tpl['severity'] as 'advisory' | 'warning' | 'emergency') ?? 'warning',
        organizerName: String(tpl['organizerName'] ?? ''),
        venueName: String(tpl['venueName'] ?? ''),
        sourceCrossChecked: Boolean(chk['sourceCrossChecked']),
        localityConfirmed: Boolean(chk['localityConfirmed']),
        safetyReviewed: Boolean(chk['safetyReviewed']),
      };
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed loading content', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async saveDraft(): Promise<void> {
    this.busy = true;
    try {
      const saved = await this.cms.saveContentDraft({
        ...(this.contentId ? { id: this.contentId } : {}),
        contentType: this.form.contentType,
        language: this.form.language,
        mappedFeedCategory: this.form.mappedFeedCategory,
        title: this.form.title,
        summary: this.form.summary,
        body: this.form.body,
        localityIds: this.form.localityIds,
        sourceAttribution: this.form.sourceAttribution || null,
        sourceUrl: this.form.sourceUrl || null,
        verificationChecklist: {
          sourceCrossChecked: this.form.sourceCrossChecked,
          localityConfirmed: this.form.localityConfirmed,
          safetyReviewed: this.form.safetyReviewed,
        },
        templateFields: {
          department: this.form.department || undefined,
          referenceNumber: this.form.referenceNumber || undefined,
          officialDocumentUrl: this.form.officialDocumentUrl || undefined,
          alertType: this.form.alertType || undefined,
          severity: this.form.severity,
          organizerName: this.form.organizerName || undefined,
          venueName: this.form.venueName || undefined,
          featuredImageUrl: this.form.featuredImageUrl.trim() || null,
        },
        changeNote: this.form.changeNote || undefined,
      });
      const newId = String(saved['id']);
      this.contentId = newId;
      this.form.changeNote = '';
      this.versions = await this.cms.fetchContentVersions(newId);
      this.snack.open(`Saved v${saved['currentVersion']}.`, 'OK', { duration: 3000 });
      void this.router.navigate(['/dashboard/cms/studio', newId], { replaceUrl: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Save failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async onCoverSelected(evt: Event): Promise<void> {
    const input = evt.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    this.uploadingCover = true;
    try {
      const entityId = this.contentId || `cmsc_${Date.now().toString(36)}`;
      const scope = this.form.contentType === 'event' ? 'event_image' : 'news_image';
      this.form.featuredImageUrl = await this.cms.uploadCmsImageToR2(file, scope, entityId);
      this.snack.open('Cover image uploaded to Cloudflare R2.', 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Cover upload failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.uploadingCover = false;
      this.cdr.detectChanges();
    }
  }

  async transition(targetState: string, verifyNow: boolean): Promise<void> {
    if (!this.contentId) return;
    this.busy = true;
    try {
      await this.cms.transitionContent(this.contentId, { targetState, verifyNow });
      this.versions = await this.cms.fetchContentVersions(this.contentId);
      this.snack.open(`Content moved to ${targetState}.`, 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Transition failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
