import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { RouterLink } from '@angular/router';
import {
  EventCoverPlaceholderComponent,
  sortEventsByClosestUpcoming,
} from '../../shared';
import { CmsFoundationService } from '../../core/services/cms-foundation.service';
import { EVENT_CATEGORY_OPTIONS } from '../news/news-ui-helpers';

@Component({
  selector: 'app-cms-events-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatProgressBarModule,
    MatSelectModule,
    MatIconModule,
    MatSnackBarModule,
    EventCoverPlaceholderComponent,
  ],
  template: `
    <div class="header-row">
      <div>
        <h1>Goa Annual Events &amp; Festivals Calendar</h1>
        <p class="muted">
          Separates recurring festival series (Carnival, Shigmo, Sao Joao, Chavoth, Bonderam, Chikhal Kalo) from yearly dated occurrences.
        </p>
      </div>
      <div class="btn-row">
        <a mat-stroked-button routerLink="/dashboard/cms/discovery">
          <mat-icon>hub</mat-icon>
          Bulk Import JSON
        </a>
        <button mat-flat-button color="primary" type="button" [disabled]="busy" (click)="seedFestivals()">
          <mat-icon>celebration</mat-icon>
          Seed Goa Annual Festivals
        </button>
      </div>
    </div>

    <mat-card class="panel stack">
      <h2>{{ form.id ? 'Edit Event / Local Festival' : 'Add Event / Local Festival' }}</h2>
      <div class="form-grid">
        <mat-form-field appearance="outline">
          <mat-label>Event / Festival Name</mat-label>
          <input matInput [(ngModel)]="form.name" placeholder="e.g. Ponda Zatra" />
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Category</mat-label>
          <mat-select [(ngModel)]="form.category">
            @for (cat of categoryOptions; track cat.value) {
              <mat-option [value]="cat.value">{{ cat.label }}</mat-option>
            }
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Recurrence</mat-label>
          <mat-select [(ngModel)]="form.recurrencePattern">
            <mat-option value="one_time">One-time</mat-option>
            <mat-option value="annual_fixed">Annual (Fixed Date)</mat-option>
            <mat-option value="annual_lunar">Annual (Lunar Calendar)</mat-option>
            <mat-option value="annual_movable">Annual (Movable)</mat-option>
          </mat-select>
        </mat-form-field>
        <mat-form-field appearance="outline">
          <mat-label>Typical Month (1-12)</mat-label>
          <input matInput type="number" min="1" max="12" [(ngModel)]="form.typicalMonth" />
        </mat-form-field>
      </div>
      <div class="form-grid">
        <mat-form-field appearance="outline">
          <mat-label>Cover Image URL (Optional)</mat-label>
          <input matInput [(ngModel)]="form.coverUrl" placeholder="https://..." />
        </mat-form-field>
        <div class="upload-box">
          <label class="upload-label">Or Upload Cover Photo (Cloudflare R2)</label>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            [disabled]="uploadingCover"
            (change)="onCoverSelected($event)"
          />
          @if (uploadingCover) {
            <span class="muted">Uploading cover photo...</span>
          }
        </div>
      </div>
      @if (form.coverUrl.trim()) {
        <div class="cover-preview-row">
          <img [src]="form.coverUrl" alt="Event cover preview" class="cover-preview" />
          <button mat-stroked-button type="button" (click)="form.coverUrl = ''">Remove Cover</button>
        </div>
      }
      <mat-form-field appearance="outline">
        <mat-label>Description</mat-label>
        <input matInput [(ngModel)]="form.description" />
      </mat-form-field>
      <div class="btn-row">
        <button mat-stroked-button color="primary" type="button" [disabled]="busy || uploadingCover" (click)="addEvent()">
          Save Event Series
        </button>
        @if (form.id) {
          <button mat-button type="button" (click)="resetForm()">Cancel Edit</button>
        }
      </div>
    </mat-card>

    <div class="grid-two">
      <mat-card class="panel stack">
        <h2>Recurring &amp; One-Time Series ({{ series.length }})</h2>
        @for (s of series; track s['id']) {
          <div class="row-item series-row">
            @if (s['coverUrl']) {
              <img [src]="s['coverUrl']" [alt]="s['name'] || 'Event'" class="row-thumb" />
            } @else {
              <app-event-cover-placeholder
                [category]="s['category'] ? '' + s['category'] : null"
                [title]="s['name'] ? '' + s['name'] : null"
                mode="thumb"
                [size]="44"
              />
            }
            <div class="series-meta">
              <strong>{{ s['name'] }}</strong>
              <span class="pill">{{ s['recurrencePattern'] }}</span>
              <div class="muted">Month: {{ s['typicalMonth'] }} · {{ s['description'] }}</div>
            </div>
            <button mat-stroked-button type="button" (click)="editSeries(s)">Edit</button>
          </div>
        }
      </mat-card>

      <mat-card class="panel stack">
        <h2>Dated Occurrences ({{ occurrences.length }})</h2>
        @for (o of occurrences; track o['id']) {
          <div class="row-item">
            <div>
              <strong>{{ o['eventName'] || o['eventId'] }}</strong> ({{ o['year'] }})
              <span class="pill">{{ o['confirmationStatus'] }}</span>
              <div class="muted">Date: {{ o['startDateIso'] }}</div>
            </div>
          </div>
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
        flex-wrap: wrap;
      }
      h1 { margin: 0; font-size: 22px; }
      .panel { padding: 18px; border-radius: 12px; margin-bottom: 16px; }
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 12px;
      }
      .grid-two {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(320px, 1fr));
        gap: 16px;
      }
      .row-item {
        padding: 8px 0;
        border-bottom: 1px solid var(--gc-border);
      }
      .series-row {
        display: flex;
        align-items: center;
        gap: 12px;
      }
      .series-meta {
        flex: 1;
        min-width: 0;
      }
      .row-thumb {
        width: 64px;
        height: 44px;
        object-fit: cover;
        border-radius: 6px;
        border: 1px solid #e1e6e1;
        flex-shrink: 0;
      }
      .upload-box, .json-upload-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
      }
      .upload-box {
        flex-direction: column;
        align-items: flex-start;
        justify-content: center;
        gap: 4px;
      }
      .upload-label {
        font-size: 12px;
        font-weight: 600;
        color: #4b5563;
      }
      .cover-preview-row, .btn-row {
        display: flex;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }
      .cover-preview {
        width: 140px;
        height: 80px;
        object-fit: cover;
        border-radius: 8px;
        border: 1px solid #e1e6e1;
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: #e6f4eb;
        color: #0d6538;
        margin-left: 6px;
      }
      .muted { font-size: 12px; color: var(--gc-text-secondary); }
    `,
  ],
})
export class CmsEventsPageComponent implements OnInit {
  private readonly cms = inject(CmsFoundationService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly categoryOptions = EVENT_CATEGORY_OPTIONS;

  busy = false;
  uploadingCover = false;
  series: Record<string, unknown>[] = [];
  occurrences: Record<string, unknown>[] = [];

  form: {
    id?: string;
    name: string;
    recurrencePattern: string;
    typicalMonth: number;
    description: string;
    coverUrl: string;
    category: string;
    localityIds?: string[];
  } = {
    name: '',
    recurrencePattern: 'annual_lunar',
    typicalMonth: 3,
    description: '',
    coverUrl: '',
    category: 'cultural',
  };

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    this.busy = true;
    try {
      const res = await this.cms.fetchEvents();
      this.series = res.series;
      this.occurrences = sortEventsByClosestUpcoming(
        res.occurrences.map((occ) => ({
          ...occ,
          startAt:
            typeof occ['startDateIso'] === 'string' ? occ['startDateIso'] : undefined,
        }))
      );
    } catch (error) {
      this.showWorkerError(error);
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async seedFestivals(): Promise<void> {
    this.busy = true;
    try {
      const res = await this.cms.seedGoaFestivals();
      this.snack.open(`Seeded ${res.seeded} Goa festivals.`, 'OK', { duration: 3000 });
      await this.load();
    } catch (error) {
      this.showWorkerError(error);
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  private showWorkerError(error: unknown): void {
    const message = error instanceof Error ? error.message : 'Request failed.';
    const deploymentHint = /Method not allowed|Route not found/i.test(message)
      ? ' The deployed Worker may be out of date; deploy the current worker code.'
      : '';
    this.snack.open(`${message}${deploymentHint}`, 'Dismiss', { duration: 8000 });
  }

  async onCoverSelected(evt: Event): Promise<void> {
    const input = evt.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    this.uploadingCover = true;
    try {
      const entityId = this.form.id || `evt_${Date.now().toString(36)}`;
      this.form.coverUrl = await this.cms.uploadCmsImageToR2(file, 'event_image', entityId);
      this.snack.open('Cover photo uploaded to Cloudflare R2.', 'OK', { duration: 3000 });
    } catch (error) {
      this.showWorkerError(error);
    } finally {
      this.uploadingCover = false;
      this.cdr.detectChanges();
    }
  }

  editSeries(item: Record<string, unknown>): void {
    this.form = {
      id: String(item['id'] ?? ''),
      name: String(item['name'] ?? ''),
      recurrencePattern: String(item['recurrencePattern'] ?? 'one_time'),
      typicalMonth: Number(item['typicalMonth'] ?? 1),
      description: String(item['description'] ?? ''),
      coverUrl: typeof item['coverUrl'] === 'string' ? item['coverUrl'] : '',
      category: typeof item['category'] === 'string' ? item['category'] : 'cultural',
      localityIds: Array.isArray(item['localityIds']) ? (item['localityIds'] as string[]) : undefined,
    };
  }

  resetForm(): void {
    this.form = {
      name: '',
      recurrencePattern: 'annual_lunar',
      typicalMonth: 3,
      description: '',
      coverUrl: '',
      category: 'cultural',
    };
  }

  async addEvent(): Promise<void> {
    if (!this.form.name.trim()) return;
    this.busy = true;
    try {
      await this.cms.saveEvent(this.form);
      this.resetForm();
      this.snack.open('Event saved.', 'OK', { duration: 3000 });
      await this.load();
    } catch (error) {
      this.showWorkerError(error);
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
