import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatIconModule } from '@angular/material/icon';
import { RouterLink } from '@angular/router';
import {
  EVENT_CATEGORIES,
  EventCoverPlaceholderComponent,
  combineDateAndTimeLocal,
  extractDateFromLocalDateTime,
  extractTimeFromLocalDateTime,
  fromDatePickerValue,
  toDatePickerValue,
  type EventCategory,
} from '../../shared';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import { WebAuthService } from '../services/web-auth.service';
import { WebCommunityService } from '../services/web-community.service';
import { WebDataService, type WebEventItem } from '../services/web-data.service';

@Component({
  selector: 'app-web-events',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideNativeDateAdapter()],
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule, MatDatepickerModule, EventCoverPlaceholderComponent],
  template: `
    <div class="max-w-5xl flex flex-col gap-4">
      @if (!appSettings.featureFlags().eventsEnabled) {
        <div class="p-8 text-center rounded-2xl border border-[var(--gc-border)] bg-white">
          <h1 class="m-0 text-lg font-bold">Local Events &amp; Festivals are currently disabled</h1>
          <p class="text-sm text-[var(--gc-text-secondary)] mt-1">
            Enable <code>eventsEnabled</code> in Admin Application Settings &amp; Feature Flags to unlock Events across Mobile and Web.
          </p>
        </div>
      } @else {
      <div class="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 class="m-0 text-2xl font-bold">Local Events &amp; Festivals</h1>
          <p class="m-0 mt-1 text-sm text-[var(--gc-text-secondary)]">
            Upcoming community events, zatras, feasts, workshops, and festivals across Goa.
          </p>
        </div>
        <button type="button" class="gc-pill-primary" (click)="showCreate.set(!showCreate())">
          {{ showCreate() ? 'Close' : 'Add Event' }}
        </button>
      </div>

      @if (showCreate()) {
        <div class="p-4 rounded-2xl border border-[var(--gc-border)] bg-[#fafbfa] flex flex-col gap-3">
          @if (!auth.isRegistered()) {
            <p class="m-0 text-sm">
              <a routerLink="/register" class="font-semibold text-[var(--gc-primary)]">Create an account</a> to submit a community event.
            </p>
          } @else {
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input class="ctrl" [(ngModel)]="newTitle" placeholder="Event title" />
              <select class="ctrl" [(ngModel)]="newCategory">
                @for (cat of categories; track cat) {
                  <option [value]="cat">{{ formatLabel(cat) }}</option>
                }
              </select>
              <div class="flex items-center gap-1.5">
                <div class="ctrl flex items-center gap-1 flex-1" style="padding: 2px 6px;">
                  <input
                    class="w-full border-0 outline-none bg-transparent text-sm"
                    [matDatepicker]="webEventDatePicker"
                    [ngModel]="toDatePickerValue(extractDateFromLocalDateTime(newStartLocal))"
                    (ngModelChange)="onEventDateChange($event)"
                    (click)="webEventDatePicker.open()"
                    placeholder="Event Date"
                  />
                  <mat-datepicker-toggle [for]="webEventDatePicker"></mat-datepicker-toggle>
                  <mat-datepicker #webEventDatePicker></mat-datepicker>
                </div>
                <input
                  class="ctrl"
                  style="width: 112px;"
                  type="time"
                  [ngModel]="extractTimeFromLocalDateTime(newStartLocal, '09:00')"
                  (ngModelChange)="onEventTimeChange($event)"
                />
              </div>
            </div>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3">
              <input class="ctrl" [(ngModel)]="newVenue" placeholder="Venue" />
              <select class="ctrl" [(ngModel)]="newLocalityId">
                @for (loc of localityOptions; track loc.id) {
                  <option [value]="loc.id">{{ loc.name }}</option>
                }
              </select>
            </div>
            <textarea class="ctrl" rows="2" [(ngModel)]="newDesc" placeholder="Description..."></textarea>
            <div class="grid grid-cols-1 md:grid-cols-2 gap-3 items-center">
              <div>
                <label class="block text-xs font-semibold text-[#374151] mb-1">
                  Event Cover Image (uploaded via Cloudflare R2)
                </label>
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  (change)="onCoverSelected($event)"
                  class="text-xs"
                />
              </div>
              <input
                class="ctrl"
                [(ngModel)]="newCoverUrl"
                placeholder="Or paste cover image URL (https://...)"
              />
            </div>
            @if (coverPreviewUrl || newCoverUrl.trim()) {
              <div class="flex items-center gap-3">
                <img
                  [src]="coverPreviewUrl || newCoverUrl.trim()"
                  alt="Event cover preview"
                  class="w-28 h-16 object-cover rounded-lg border border-[var(--gc-border)]"
                />
                <button type="button" class="gc-pill-outline" (click)="clearSelectedCover()">
                  Remove Image
                </button>
              </div>
            }
            <div class="flex justify-end">
              <button type="button" class="gc-pill-primary" [disabled]="creating()" (click)="submitEvent()">
                {{ creating() ? 'Saving...' : 'Publish Event' }}
              </button>
            </div>
          }
          @if (feedback()) {
            <div class="text-xs text-[var(--gc-primary-dark)]">{{ feedback() }}</div>
          }
        </div>
      }

      <div class="flex items-center gap-2 flex-wrap">
        <input
          class="ctrl max-w-xs"
          [ngModel]="searchText()"
          (ngModelChange)="searchText.set($event)"
          placeholder="Search events or venue..."
        />
        <button type="button" class="chip" [class.active]="selectedCategory() === 'all'" (click)="selectedCategory.set('all')">
          All
        </button>
        @for (cat of categories; track cat) {
          <button type="button" class="chip" [class.active]="selectedCategory() === cat" (click)="selectedCategory.set(cat)">
            {{ formatLabel(cat) }}
          </button>
        }
      </div>

      @if (loading()) {
        <div class="h-36 rounded-2xl bg-[#eef2ee]"></div>
      } @else {
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          @for (ev of filteredEvents(); track ev.id) {
            <article class="rounded-2xl border border-[var(--gc-border)] bg-white overflow-hidden flex flex-col">
              @if (ev.coverUrl && !failedCoverIds().has(ev.id)) {
                <img
                  [src]="ev.coverUrl"
                  [alt]="ev.title"
                  loading="lazy"
                  class="w-full h-44 object-cover border-b border-[#f1f3f1]"
                  (error)="markCoverFailed(ev.id)"
                />
              } @else {
                <app-event-cover-placeholder
                  [category]="ev.category"
                  [title]="ev.title"
                  [startAt]="ev.startAt"
                  mode="banner"
                  [bannerHeight]="176"
                />
              }
              <div class="p-4 flex flex-col gap-2 flex-1">
                <div class="flex items-center justify-between gap-2">
                  <span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--gc-primary-light)] text-[var(--gc-primary-dark)]">
                    {{ formatLabel(ev.category || 'event') }}
                  </span>
                  <span class="text-xs text-[var(--gc-text-secondary)]">{{ ev.confirmationStatus || 'listed' }}</span>
                </div>
                <h2 class="m-0 text-base font-bold">{{ ev.title }}</h2>
                @if (ev.description) {
                  <p class="m-0 text-xs text-[#374151] leading-relaxed">{{ ev.description }}</p>
                }
                <div class="text-xs text-[var(--gc-text-secondary)] flex items-center gap-1.5">
                  <mat-icon style="font-size: 15px; width: 15px; height: 15px;">place</mat-icon>
                  <span>{{ ev.venue || 'Goa' }}</span>
                </div>
                @if (ev.startAt) {
                  <div class="text-xs text-[var(--gc-text-secondary)] flex items-center gap-1.5">
                    <mat-icon style="font-size: 15px; width: 15px; height: 15px;">schedule</mat-icon>
                    <span>{{ formatDate(ev.startAt) }}</span>
                  </div>
                }
                <div class="mt-auto pt-2 border-t border-[#f1f3f1] flex gap-2">
                  <button type="button" class="gc-pill-outline" (click)="rsvp(ev.id, 'going')">Going</button>
                  <button type="button" class="gc-pill-outline" (click)="saveEvent(ev)">Save</button>
                  <button type="button" class="gc-pill-outline" (click)="shareEvent(ev)">Share</button>
                </div>
              </div>
            </article>
          } @empty {
            <div class="col-span-full p-8 text-center rounded-2xl border border-[var(--gc-border)]">
              <h3 class="m-0 text-base font-bold">No matching events found</h3>
              <p class="text-sm text-[var(--gc-text-secondary)] mt-1">Clear filters or add a verified community event.</p>
            </div>
          }
        </div>
      }
      }
    </div>
  `,
  styles: [
    `
      .ctrl { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 8px 11px; font-size: 13px; background: #fff; font-family: inherit; }
      .chip { border: 1px solid var(--gc-border); background: #f8faf8; border-radius: 999px; padding: 5px 12px; font-size: 12px; cursor: pointer; }
      .chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
      .gc-pill-outline { background: #fff; color: #111827; border: 1px solid var(--gc-border); border-radius: 999px; padding: 5px 11px; font-size: 12px; font-weight: 600; cursor: pointer; }
    `,
  ],
})
export class WebEventsComponent implements OnInit, OnDestroy {
  readonly auth = inject(WebAuthService);
  readonly appSettings = inject(WebAppSettingsService);
  readonly data = inject(WebDataService);
  private readonly community = inject(WebCommunityService);

  readonly categories = EVENT_CATEGORIES;
  readonly toDatePickerValue = toDatePickerValue;
  readonly extractDateFromLocalDateTime = extractDateFromLocalDateTime;
  readonly extractTimeFromLocalDateTime = extractTimeFromLocalDateTime;

  onEventDateChange(val: Date | string | null): void {
    const ymd = fromDatePickerValue(val);
    const time = extractTimeFromLocalDateTime(this.newStartLocal, '09:00');
    this.newStartLocal = combineDateAndTimeLocal(ymd, time, '09:00');
  }

  onEventTimeChange(time: string): void {
    const ymd =
      extractDateFromLocalDateTime(this.newStartLocal) || fromDatePickerValue(new Date());
    this.newStartLocal = combineDateAndTimeLocal(ymd, time, '09:00');
  }
  readonly localityOptions = this.data.allLocalities.filter(
    (l) => l.level === 'taluka' || l.level === 'city_village'
  );

  readonly loading = signal(true);
  readonly showCreate = signal(false);
  readonly creating = signal(false);
  readonly feedback = signal('');
  readonly events = signal<WebEventItem[]>([]);
  readonly failedCoverIds = signal<Set<string>>(new Set());
  readonly searchText = signal('');
  readonly selectedCategory = signal('all');

  newTitle = '';
  newCategory: EventCategory = 'cultural';
  newStartLocal = '';
  newVenue = '';
  newLocalityId = this.data.activeLocalityId();
  newDesc = '';
  newCoverUrl = '';
  selectedCoverFile: File | null = null;
  coverPreviewUrl: string | null = null;

  readonly filteredEvents = computed(() => {
    const q = this.searchText().trim().toLowerCase();
    const cat = this.selectedCategory();
    return this.events().filter((ev) => {
      if (cat !== 'all' && ev.category?.toLowerCase() !== cat) return false;
      if (q) {
        return `${ev.title} ${ev.description ?? ''} ${ev.venue ?? ''} ${ev.organizerName ?? ''}`.toLowerCase().includes(q);
      }
      return true;
    });
  });

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta(
      'Events & Festivals',
      'Discover upcoming events, zatras, workshops, and festivals in Goa.'
    );
    await this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      await this.appSettings.refresh();
      if (!this.appSettings.featureFlags().eventsEnabled) {
        this.events.set([]);
        return;
      }
      this.events.set(await this.community.fetchAllEvents(50));
    } finally {
      this.loading.set(false);
    }
  }

  ngOnDestroy(): void {
    this.revokePreviewUrl();
  }

  private revokePreviewUrl(): void {
    if (this.coverPreviewUrl) {
      URL.revokeObjectURL(this.coverPreviewUrl);
      this.coverPreviewUrl = null;
    }
  }

  onCoverSelected(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    const file = input?.files?.[0] ?? null;
    this.revokePreviewUrl();
    this.selectedCoverFile = file;
    this.coverPreviewUrl = file ? URL.createObjectURL(file) : null;
  }

  clearSelectedCover(): void {
    this.revokePreviewUrl();
    this.selectedCoverFile = null;
    this.newCoverUrl = '';
  }

  async submitEvent(): Promise<void> {
    this.creating.set(true);
    this.feedback.set('');
    try {
      const startAt = this.newStartLocal ? new Date(this.newStartLocal).getTime() : Date.now() + 86400_000;
      await this.community.createCommunityEvent({
        title: this.newTitle,
        description: this.newDesc,
        category: this.newCategory,
        venue: this.newVenue,
        startAt,
        localityId: this.newLocalityId,
        coverUrl: this.newCoverUrl.trim() || null,
        files: this.selectedCoverFile ? [this.selectedCoverFile] : undefined,
      });
      this.newTitle = '';
      this.newDesc = '';
      this.newVenue = '';
      this.clearSelectedCover();
      this.showCreate.set(false);
      await this.load();
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Failed to create event.');
    } finally {
      this.creating.set(false);
    }
  }

  async rsvp(eventId: string, status: 'going' | 'interested'): Promise<void> {
    try {
      await this.community.rsvpEvent(eventId, status);
      this.feedback.set(`RSVP saved (${status}).`);
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Sign in to RSVP.');
    }
  }

  async saveEvent(ev: WebEventItem): Promise<void> {
    try {
      const saved = await this.community.toggleBookmark('event', ev.id, ev.title, ev.venue || 'Goa');
      this.feedback.set(saved ? 'Event bookmarked.' : 'Bookmark removed.');
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Sign in to save events.');
    }
  }

  shareEvent(ev: WebEventItem): void {
    if (navigator.share) {
      void navigator.share({ title: ev.title, text: ev.venue || 'Goa Event', url: window.location.href });
    } else if (navigator.clipboard) {
      void navigator.clipboard.writeText(window.location.href);
      this.feedback.set('Event link copied.');
    }
  }

  formatDate(v: number | string): string {
    return new Date(v).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' });
  }

  formatLabel(val: string): string {
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  markCoverFailed(eventId: string): void {
    const next = new Set(this.failedCoverIds());
    next.add(eventId);
    this.failedCoverIds.set(next);
  }
}
