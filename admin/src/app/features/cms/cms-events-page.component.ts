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
import {
  EventCoverPlaceholderComponent,
  sortEventsByClosestUpcoming,
} from '../../shared';
import {
  buildCmsEventSeriesDedupeKeys,
  buildCmsEventSeriesRecordLocal,
  findDuplicateMatch,
} from '../../core/services/admin-firestore-helpers';
import { CmsFoundationService } from '../../core/services/cms-foundation.service';
import { EVENT_CATEGORY_OPTIONS } from '../news/news-ui-helpers';

interface JsonEventPreviewRow {
  index: number;
  name: string;
  category: string;
  recurrencePattern: string;
  typicalMonth: number;
  startDateIso: string | null;
  localityIds: string[];
  valid: boolean;
  error?: string;
  duplicateOf?: string;
  duplicateSource?: 'existing' | 'batch';
  raw?: Record<string, unknown>;
}

const SAMPLE_EVENTS_JSON = JSON.stringify(
  [
    {
      name: 'Ponda Zatra & Heritage Walk',
      category: 'festivals',
      recurrencePattern: 'annual_lunar',
      typicalMonth: 2,
      startDateIso: '2027-02-18',
      localityIds: ['loc_in_ga_sg_ponda_ponda_town'],
      venue: 'Shanta Durga & Ponda Market',
      description: 'Annual cultural fair, folk performances, and traditional market stalls.',
      confirmationStatus: 'confirmed',
    },
    {
      name: 'Panjim Monsoon Music Evening',
      category: 'music',
      recurrencePattern: 'one_time',
      startDateIso: '2027-07-12',
      localityIds: ['loc_in_ga_ng_tiswadi_panaji'],
      venue: 'Kala Academy Open Courtyard',
      description: 'Community acoustic konkani & classical music showcase.',
    },
  ],
  null,
  2
);

@Component({
  selector: 'app-cms-events-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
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
      <button mat-flat-button color="primary" type="button" [disabled]="busy" (click)="seedFestivals()">
        <mat-icon>celebration</mat-icon>
        Seed Goa Annual Festivals
      </button>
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

    <!-- Add Events by JSON (with Duplicate Prevention) -->
    <mat-card class="panel stack">
      <div class="header-row" style="margin-bottom: 0;">
        <div>
          <h2 style="margin: 0;">Import Events by JSON</h2>
          <p class="muted" style="margin: 4px 0 0;">
            Upload a <code>.json</code> file or paste an array of events (<code>name</code> / <code>title</code>,
            optional <code>category</code>, <code>recurrencePattern</code>, <code>typicalMonth</code>,
            <code>startDateIso</code> (YYYY-MM-DD), <code>localityIds</code>, <code>venue</code>, <code>coverUrl</code>).
            Existing events &amp; in-file duplicates are automatically skipped.
          </p>
        </div>
        <button mat-stroked-button type="button" (click)="loadSampleJson()" [disabled]="jsonImporting">
          Load Sample JSON
        </button>
      </div>

      <div class="json-upload-row">
        <input
          type="file"
          accept=".json,application/json"
          [disabled]="jsonImporting"
          (change)="onJsonFileSelected($event)"
        />
        @if (jsonFileName) {
          <span class="muted">Loaded: <strong>{{ jsonFileName }}</strong></span>
        }
      </div>

      <mat-form-field appearance="outline">
        <mat-label>Paste Events JSON Array (or &#123; "events": [...] &#125;)</mat-label>
        <textarea
          matInput
          rows="6"
          [(ngModel)]="jsonRawInput"
          placeholder='[{"name":"Ponda Zatra","category":"festivals","recurrencePattern":"annual_lunar","typicalMonth":2,"startDateIso":"2027-02-18","localityIds":["loc_in_ga_sg_ponda_ponda_town"],"description":"Annual temple fair"}]'
        ></textarea>
      </mat-form-field>

      <div class="btn-row">
        <button mat-stroked-button type="button" (click)="parseJsonInput()" [disabled]="jsonImporting">
          <mat-icon>preview</mat-icon>
          Parse &amp; Preview
        </button>
        <button
          mat-flat-button
          color="primary"
          type="button"
          [disabled]="jsonImporting || readyJsonCount === 0"
          (click)="importJsonEvents()"
        >
          <mat-icon>upload</mat-icon>
          Import {{ readyJsonCount }} New Event(s)
        </button>
        @if (jsonPreviewRows.length > 0) {
          <span class="muted">
            Ready: <strong>{{ readyJsonCount }}</strong> ·
            Duplicates (Skipped): <strong>{{ duplicateJsonCount }}</strong> ·
            Invalid: <strong>{{ invalidJsonCount }}</strong>
          </span>
        }
      </div>

      @if (jsonParseError) {
        <p class="error-text">{{ jsonParseError }}</p>
      }

      @if (jsonImporting) {
        <mat-progress-bar mode="indeterminate"></mat-progress-bar>
      }

      @if (jsonPreviewRows.length > 0) {
        <div class="preview-list">
          @for (row of jsonPreviewRows; track row.index) {
            <div class="row-item series-row">
              <div class="series-meta">
                <strong>#{{ row.index + 1 }} · {{ row.name || '(missing name)' }}</strong>
                <span class="pill">{{ row.category }}</span>
                <span class="pill">{{ row.recurrencePattern }}</span>
                <div class="muted">
                  Month: {{ row.typicalMonth }}
                  @if (row.startDateIso) {
                    · Occurrence: {{ row.startDateIso }}
                  }
                  · Localities: {{ row.localityIds.join(', ') }}
                </div>
                @if (!row.valid && row.error) {
                  <div class="error-text">{{ row.error }}</div>
                } @else if (row.duplicateOf) {
                  <div class="warn-text">
                    {{ row.duplicateSource === 'batch' ? 'Duplicate in JSON' : 'Already exists' }}: {{ row.duplicateOf }}
                  </div>
                }
              </div>
              <span
                class="status-pill"
                [class.done]="row.valid && !row.duplicateOf"
                [class.duplicate]="row.valid && !!row.duplicateOf"
                [class.invalid]="!row.valid"
              >
                {{ !row.valid ? 'Invalid' : row.duplicateOf ? 'Duplicate' : 'Ready' }}
              </span>
            </div>
          }
        </div>
      }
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
      .preview-list {
        max-height: 280px;
        overflow-y: auto;
        border: 1px solid var(--gc-border);
        border-radius: 8px;
        padding: 8px 12px;
      }
      .status-pill {
        display: inline-block;
        padding: 2px 9px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 700;
      }
      .status-pill.done { background: #e6f4eb; color: #0d6538; }
      .status-pill.duplicate { background: #fff7ed; color: #b45309; }
      .status-pill.invalid { background: #fee2e2; color: #b91c1c; }
      .error-text { font-size: 12px; color: #b91c1c; margin: 2px 0 0; }
      .warn-text { font-size: 12px; color: #b45309; margin: 2px 0 0; }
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
  jsonImporting = false;
  series: Record<string, unknown>[] = [];
  occurrences: Record<string, unknown>[] = [];

  jsonRawInput = '';
  jsonFileName = '';
  jsonParseError = '';
  jsonPreviewRows: JsonEventPreviewRow[] = [];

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

  get readyJsonCount(): number {
    return this.jsonPreviewRows.filter((r) => r.valid && !r.duplicateOf).length;
  }

  get duplicateJsonCount(): number {
    return this.jsonPreviewRows.filter((r) => r.valid && !!r.duplicateOf).length;
  }

  get invalidJsonCount(): number {
    return this.jsonPreviewRows.filter((r) => !r.valid).length;
  }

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
      if (this.jsonRawInput.trim()) {
        this.parseJsonInput();
      }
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

  loadSampleJson(): void {
    this.jsonFileName = 'sample-goa-events.json';
    this.jsonRawInput = SAMPLE_EVENTS_JSON;
    this.parseJsonInput();
  }

  onJsonFileSelected(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    const file = input?.files?.[0];
    if (!file) return;
    this.jsonFileName = file.name;
    const reader = new FileReader();
    reader.onload = () => {
      this.jsonRawInput = typeof reader.result === 'string' ? reader.result : '';
      this.parseJsonInput();
      this.cdr.detectChanges();
    };
    reader.onerror = () => {
      this.jsonParseError = 'Could not read selected JSON file.';
      this.cdr.detectChanges();
    };
    reader.readAsText(file);
  }

  parseJsonInput(): void {
    this.jsonParseError = '';
    this.jsonPreviewRows = [];
    const raw = this.jsonRawInput.trim();
    if (!raw) return;

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      this.jsonParseError =
        err instanceof Error ? `Invalid JSON: ${err.message}` : 'Invalid JSON syntax.';
      return;
    }

    const list = Array.isArray(parsed)
      ? parsed
      : parsed && typeof parsed === 'object' && Array.isArray((parsed as Record<string, unknown>)['events'])
        ? ((parsed as Record<string, unknown>)['events'] as unknown[])
        : null;

    if (!list) {
      this.jsonParseError =
        'Expected a JSON array of event objects (or { "events": [...] }).';
      return;
    }
    if (list.length > 250) {
      this.jsonParseError = 'Please upload at most 250 events per JSON batch.';
      return;
    }

    const existingKeys = new Map<string, string>();
    for (const s of this.series) {
      const label = String(s['name'] ?? s['title'] ?? s['id'] ?? 'Existing event');
      for (const k of buildCmsEventSeriesDedupeKeys({
        id: s['id'],
        name: s['name'],
        title: s['title'],
        typicalMonth: s['typicalMonth'],
      })) {
        existingKeys.set(k, label);
      }
    }
    const batchKeys = new Map<string, string>();

    this.jsonPreviewRows = list.map((entry, index) => {
      if (!entry || typeof entry !== 'object') {
        return {
          index,
          name: '',
          category: 'cultural',
          recurrencePattern: 'one_time',
          typicalMonth: 1,
          startDateIso: null,
          localityIds: ['loc_in_ga'],
          valid: false,
          error: 'Each item must be a JSON object.',
        };
      }
      const obj = entry as Record<string, unknown>;
      try {
        const built = buildCmsEventSeriesRecordLocal({
          ...obj,
          createdBy: 'preview',
        });
        const keys = buildCmsEventSeriesDedupeKeys({
          id: obj['id'],
          name: built.series.name,
          typicalMonth: built.series.typicalMonth,
          startDateIso: obj['startDateIso'],
        });
        const dup = findDuplicateMatch(keys, existingKeys, batchKeys);
        if (!dup) {
          for (const k of keys) {
            batchKeys.set(k, built.series.name);
          }
        }
        return {
          index,
          name: built.series.name,
          category: built.series.category,
          recurrencePattern: built.series.recurrencePattern,
          typicalMonth: built.series.typicalMonth,
          startDateIso: built.occurrence?.startDateIso ?? null,
          localityIds: built.series.localityIds,
          valid: true,
          duplicateOf: dup?.matchedLabel,
          duplicateSource: dup?.source,
          raw: obj,
        };
      } catch (err) {
        return {
          index,
          name: String(obj['name'] ?? obj['title'] ?? ''),
          category: String(obj['category'] ?? 'cultural'),
          recurrencePattern: String(obj['recurrencePattern'] ?? 'one_time'),
          typicalMonth: Number(obj['typicalMonth'] ?? 1) || 1,
          startDateIso: typeof obj['startDateIso'] === 'string' ? obj['startDateIso'] : null,
          localityIds: ['loc_in_ga'],
          valid: false,
          error: err instanceof Error ? err.message : 'Invalid event entry',
        };
      }
    });
  }

  async importJsonEvents(): Promise<void> {
    const readyItems = this.jsonPreviewRows
      .filter((r) => r.valid && !r.duplicateOf && r.raw)
      .map((r) => r.raw!);
    if (readyItems.length === 0) return;

    this.jsonImporting = true;
    this.cdr.detectChanges();
    try {
      const res = await this.cms.importEventsFromJson(readyItems);
      this.snack.open(
        `Imported ${res.createdCount} event(s) (${res.occurrencesCreatedCount} dated occurrence(s), ${res.skippedDuplicateCount} duplicate(s) skipped).`,
        'OK',
        { duration: 4500 }
      );
      this.jsonRawInput = '';
      this.jsonFileName = '';
      this.jsonPreviewRows = [];
      await this.load();
    } catch (error) {
      this.showWorkerError(error);
    } finally {
      this.jsonImporting = false;
      this.cdr.detectChanges();
    }
  }
}
