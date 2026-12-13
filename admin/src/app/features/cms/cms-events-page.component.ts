import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { CmsFoundationService } from '../../core/services/cms-foundation.service';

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
    MatSelectModule,
    MatIconModule,
    MatSnackBarModule,
  ],
  template: `
    <div class="header-row">
      <div>
        <h1>Goa Annual Events & Festivals Calendar</h1>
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
      <h2>Add Event / Local Festival</h2>
      <div class="form-grid">
        <mat-form-field appearance="outline">
          <mat-label>Event / Festival Name</mat-label>
          <input matInput [(ngModel)]="form.name" placeholder="e.g. Ponda Zatra" />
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
      <mat-form-field appearance="outline">
        <mat-label>Description</mat-label>
        <input matInput [(ngModel)]="form.description" />
      </mat-form-field>
      <div>
        <button mat-stroked-button color="primary" type="button" [disabled]="busy" (click)="addEvent()">
          Save Event Series
        </button>
      </div>
    </mat-card>

    <div class="grid-two">
      <mat-card class="panel stack">
        <h2>Recurring & One-Time Series ({{ series.length }})</h2>
        @for (s of series; track s['id']) {
          <div class="row-item">
            <div>
              <strong>{{ s['name'] }}</strong>
              <span class="pill">{{ s['recurrencePattern'] }}</span>
              <div class="muted">Month: {{ s['typicalMonth'] }} · {{ s['description'] }}</div>
            </div>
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

  busy = false;
  series: Record<string, unknown>[] = [];
  occurrences: Record<string, unknown>[] = [];

  form = {
    name: '',
    recurrencePattern: 'annual_lunar',
    typicalMonth: 3,
    description: '',
  };

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    this.busy = true;
    try {
      const res = await this.cms.fetchEvents();
      this.series = res.series;
      this.occurrences = res.occurrences;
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

  async addEvent(): Promise<void> {
    if (!this.form.name.trim()) return;
    this.busy = true;
    try {
      await this.cms.saveEvent(this.form);
      this.form.name = '';
      this.form.description = '';
      this.snack.open('Event saved.', 'OK', { duration: 3000 });
      await this.load();
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
