import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { MatIconModule } from '@angular/material/icon';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import { WebAuthService } from '../services/web-auth.service';
import {
  EVENT_CATEGORIES,
  MARKETPLACE_CATEGORIES,
  WebCommunityService,
} from '../services/web-community.service';
import { WEB_POST_CATEGORIES, WebDataService, type WebPostCategory } from '../services/web-data.service';
import {
  combineDateAndTimeLocal,
  extractDateFromLocalDateTime,
  extractTimeFromLocalDateTime,
  fromDatePickerValue,
  toDatePickerValue,
  type EventCategory,
  type MarketplaceCategory,
} from '../../shared';

type ComposeKind = 'post' | 'listing' | 'question' | 'event' | 'lost_found';

@Component({
  selector: 'app-global-composer-dialog',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  providers: [provideNativeDateAdapter()],
  imports: [CommonModule, FormsModule, RouterLink, MatDialogModule, MatIconModule, MatDatepickerModule],
  template: `
    <div class="p-5 max-w-xl w-full bg-white">
      <div class="flex items-center justify-between border-b border-[var(--gc-border)] pb-3 mb-4">
        <h2 class="m-0 text-lg font-bold text-[var(--gc-text)]">Create on Goa Connect</h2>
        <button type="button" class="icon-close" mat-dialog-close aria-label="Close">
          <mat-icon>close</mat-icon>
        </button>
      </div>

      @if (!canCreateSelected()) {
        <div class="p-4 rounded-xl bg-[var(--gc-primary-light)] flex flex-col gap-3">
          <div class="font-semibold text-[var(--gc-primary-dark)]">
            Create your free account to post with {{ data.activeLocality().name }}
          </div>
          <p class="m-0 text-sm text-[var(--gc-text-secondary)]">
            Guests can browse all public feeds, local news, listings, and alerts. Sign in or register to publish posts, list items, or ask questions.
          </p>
          <div class="flex gap-2 flex-wrap">
            <a routerLink="/register" mat-dialog-close class="gc-pill-primary">Create account</a>
            <a routerLink="/login" mat-dialog-close class="gc-pill-outline">Log in</a>
          </div>
        </div>
      } @else {
        <!-- Kind tabs -->
        <div class="flex flex-wrap gap-2 mb-4">
          @for (opt of visibleComposeKinds(); track opt.id) {
            <button
              type="button"
              class="kind-chip"
              [class.active]="kind() === opt.id"
              (click)="kind.set(opt.id)"
            >
              <mat-icon>{{ opt.icon }}</mat-icon>
              <span>{{ opt.label }}</span>
            </button>
          }
        </div>

        <!-- Locality selector -->
        <label class="field-label">Locality</label>
        <select class="field-ctrl mb-3" [(ngModel)]="localityId">
          @for (loc of localityOptions; track loc.id) {
            <option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</option>
          }
        </select>

        @if (kind() === 'post' || kind() === 'lost_found') {
          @if (kind() === 'post') {
            <label class="field-label">Category</label>
            <select class="field-ctrl mb-3" [(ngModel)]="postCategory">
              @for (c of postCategories; track c) {
                <option [value]="c">{{ formatLabel(c) }}</option>
              }
            </select>
          }
          <label class="field-label">{{ kind() === 'lost_found' ? 'Lost & Found details' : 'Post details' }}</label>
          <textarea
            class="field-ctrl mb-3"
            rows="4"
            [(ngModel)]="body"
            [placeholder]="kind() === 'lost_found' ? 'Describe the lost/found item, landmark, and time...' : 'Share an update with your neighbours...'"
          ></textarea>
        } @else if (kind() === 'question') {
          <label class="field-label">Question Category</label>
          <select class="field-ctrl mb-3" [(ngModel)]="postCategory">
            <option value="general_community">General Question</option>
            <option value="local_updates">Local Recommendation</option>
            <option value="water_electricity">Water &amp; Electricity</option>
            <option value="traffic_transport">Transport &amp; Roads</option>
            <option value="public_information">Public Services</option>
          </select>
          <label class="field-label">Your Question</label>
          <textarea
            class="field-ctrl mb-3"
            rows="4"
            [(ngModel)]="body"
            placeholder="e.g. Can anyone recommend a reliable electrician in Ponda?"
          ></textarea>
        } @else if (kind() === 'listing') {
          <label class="field-label">Listing Title</label>
          <input class="field-ctrl mb-3" [(ngModel)]="listingTitle" placeholder="e.g. Wooden Study Desk" />

          <div class="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label class="field-label">Category</label>
              <select class="field-ctrl" [(ngModel)]="listingCategory">
                @for (c of listingCategories; track c) {
                  <option [value]="c">{{ formatLabel(c) }}</option>
                }
              </select>
            </div>
            <div>
              <label class="field-label">Price (INR ₹)</label>
              <input
                class="field-ctrl"
                type="number"
                min="0"
                [disabled]="listingFree"
                [(ngModel)]="listingPrice"
                placeholder="1500"
              />
            </div>
          </div>

          <label class="flex items-center gap-2 text-sm mb-3 cursor-pointer">
            <input type="checkbox" [(ngModel)]="listingFree" />
            <span>List as Free item</span>
          </label>

          <label class="field-label">Description</label>
          <textarea
            class="field-ctrl mb-3"
            rows="3"
            [(ngModel)]="body"
            placeholder="Condition, dimensions, pickup area..."
          ></textarea>

          <label class="field-label">Photos (uploaded via Cloudflare R2)</label>
          <input type="file" accept="image/*" multiple (change)="onFilesSelected($event)" class="text-xs mb-2" />
          @if (selectedFiles.length > 0) {
            <div class="text-xs text-[var(--gc-text-secondary)] mb-2">{{ selectedFiles.length }} photo(s) selected</div>
          }
        } @else if (kind() === 'event') {
          <label class="field-label">Event Title</label>
          <input class="field-ctrl mb-3" [(ngModel)]="eventTitle" placeholder="e.g. Ponda Heritage Walk" />

          <div class="grid grid-cols-2 gap-3 mb-3">
            <div>
              <label class="field-label">Category</label>
              <select class="field-ctrl" [(ngModel)]="eventCategory">
                @for (c of eventCategories; track c) {
                  <option [value]="c">{{ formatLabel(c) }}</option>
                }
              </select>
            </div>
            <div>
              <label class="field-label">Venue</label>
              <input class="field-ctrl" [(ngModel)]="eventVenue" placeholder="Location or hall" />
            </div>
          </div>

          <label class="field-label">Start Date &amp; Time</label>
          <div class="grid grid-cols-2 gap-3 mb-3">
            <div class="field-ctrl flex items-center gap-1" style="padding: 2px 6px;">
              <input
                class="w-full border-0 outline-none bg-transparent text-sm"
                [matDatepicker]="composerEventDatePicker"
                [ngModel]="toDatePickerValue(extractDateFromLocalDateTime(eventStartLocal))"
                (ngModelChange)="onEventDateChange($event)"
                (click)="composerEventDatePicker.open()"
                placeholder="Start Date"
              />
              <mat-datepicker-toggle [for]="composerEventDatePicker"></mat-datepicker-toggle>
              <mat-datepicker #composerEventDatePicker></mat-datepicker>
            </div>
            <input
              class="field-ctrl"
              type="time"
              [ngModel]="extractTimeFromLocalDateTime(eventStartLocal, '09:00')"
              (ngModelChange)="onEventTimeChange($event)"
            />
          </div>

          <label class="field-label">Description</label>
          <textarea
            class="field-ctrl mb-3"
            rows="3"
            [(ngModel)]="body"
            placeholder="Schedule, organizer info, entry details..."
          ></textarea>

          <label class="field-label">Event Cover Photo (uploaded via Cloudflare R2)</label>
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            (change)="onEventCoverSelected($event)"
            class="text-xs mb-2"
          />
          @if (eventCoverFile) {
            <div class="text-xs text-[var(--gc-text-secondary)] mb-2">{{ eventCoverFile.name }}</div>
          }
          <input
            class="field-ctrl mb-3"
            [(ngModel)]="eventCoverUrl"
            placeholder="Or paste cover image URL (https://...)"
          />
        }

        @if (errorMsg()) {
          <div class="p-2.5 rounded-lg bg-red-50 text-red-700 text-xs mb-3">{{ errorMsg() }}</div>
        }

        <div class="flex justify-end gap-2">
          <button type="button" class="gc-pill-outline" mat-dialog-close>Cancel</button>
          <button type="button" class="gc-pill-primary" [disabled]="submitting()" (click)="submit()">
            {{ submitting() ? 'Publishing...' : 'Publish' }}
          </button>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .icon-close { background: transparent; border: none; cursor: pointer; color: #4b5563; display: inline-flex; padding: 4px; border-radius: 999px; }
      .kind-chip { display: inline-flex; align-items: center; gap: 6px; padding: 6px 12px; border-radius: 999px; border: 1px solid var(--gc-border); background: #f8faf8; font-size: 13px; cursor: pointer; }
      .kind-chip mat-icon { font-size: 17px; width: 17px; height: 17px; }
      .kind-chip.active { background: var(--gc-primary); border-color: var(--gc-primary); color: #fff; }
      .field-label { display: block; font-size: 12px; font-weight: 600; color: #374151; margin-bottom: 4px; }
      .field-ctrl { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 9px 11px; font-size: 14px; font-family: inherit; background: #fff; }
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 8px 18px; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
      .gc-pill-outline { background: #fff; color: #111827; border: 1px solid var(--gc-border); border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; display: inline-flex; align-items: center; }
    `,
  ],
})
export class GlobalComposerDialogComponent {
  readonly auth = inject(WebAuthService);
  readonly appSettings = inject(WebAppSettingsService);
  readonly data = inject(WebDataService);
  private readonly community = inject(WebCommunityService);
  private readonly dialogRef = inject(MatDialogRef<GlobalComposerDialogComponent>);
  private readonly router = inject(Router);

  readonly composeKinds: Array<{ id: ComposeKind; label: string; icon: string }> = [
    { id: 'post', label: 'Community Post', icon: 'edit_note' },
    { id: 'listing', label: 'For Sale / Free', icon: 'storefront' },
    { id: 'question', label: 'Ask Question', icon: 'help_outline' },
    { id: 'event', label: 'Event', icon: 'event' },
    { id: 'lost_found', label: 'Lost & Found', icon: 'pets' },
  ];

  readonly visibleComposeKinds = computed(() => {
    const flags = this.appSettings.featureFlags();
    return this.composeKinds.filter((opt) => {
      if (opt.id === 'listing' && !flags.marketplaceEnabled) return false;
      if (opt.id === 'event' && !flags.eventsEnabled) return false;
      return true;
    });
  });

  readonly canCreateSelected = computed(() => {
    const k = this.kind();
    const action =
      k === 'listing'
        ? 'marketplace'
        : k === 'event'
          ? 'create_event_or_group'
          : 'create_post';
    return this.appSettings.checkPermission(action).allowed;
  });

  readonly postCategories = WEB_POST_CATEGORIES;
  readonly toDatePickerValue = toDatePickerValue;
  readonly extractDateFromLocalDateTime = extractDateFromLocalDateTime;
  readonly extractTimeFromLocalDateTime = extractTimeFromLocalDateTime;

  onEventDateChange(val: Date | string | null): void {
    const ymd = fromDatePickerValue(val);
    const time = extractTimeFromLocalDateTime(this.eventStartLocal, '09:00');
    this.eventStartLocal = combineDateAndTimeLocal(ymd, time, '09:00');
  }

  onEventTimeChange(time: string): void {
    const ymd =
      extractDateFromLocalDateTime(this.eventStartLocal) || fromDatePickerValue(new Date());
    this.eventStartLocal = combineDateAndTimeLocal(ymd, time, '09:00');
  }
  readonly listingCategories = MARKETPLACE_CATEGORIES;
  readonly eventCategories = EVENT_CATEGORIES;
  readonly localityOptions = this.data.allLocalities.filter(
    (l) => l.level === 'taluka' || l.level === 'city_village'
  );

  readonly kind = signal<ComposeKind>('post');
  readonly submitting = signal(false);
  readonly errorMsg = signal('');

  localityId = this.data.activeLocalityId();
  postCategory: WebPostCategory = 'local_updates';
  body = '';
  listingTitle = '';
  listingCategory: MarketplaceCategory = 'furniture';
  listingPrice = 500;
  listingFree = false;
  selectedFiles: File[] = [];
  eventTitle = '';
  eventCategory: EventCategory = 'community_meetings';
  eventVenue = '';
  eventStartLocal = '';
  eventCoverUrl = '';
  eventCoverFile: File | null = null;

  onFilesSelected(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.selectedFiles = input?.files ? Array.from(input.files).slice(0, 6) : [];
  }

  onEventCoverSelected(evt: Event): void {
    const input = evt.target as HTMLInputElement | null;
    this.eventCoverFile = input?.files?.[0] ?? null;
  }

  formatLabel(val: string): string {
    return val.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
  }

  async submit(): Promise<void> {
    this.submitting.set(true);
    this.errorMsg.set('');
    try {
      const activeKind = this.kind();
      if (activeKind === 'post' || activeKind === 'lost_found') {
        const id = await this.data.createCommunityPost({
          body: this.body,
          categoryTag: activeKind === 'lost_found' ? 'lost_found' : this.postCategory,
          localityId: this.localityId,
        });
        this.dialogRef.close({ created: true, route: `/post/${id}` });
        void this.router.navigate(['/post', id]);
        return;
      }
      if (activeKind === 'question') {
        const id = await this.community.askQuestion({
          body: this.body,
          categoryTag: this.postCategory,
          localityId: this.localityId,
        });
        this.dialogRef.close({ created: true });
        void this.router.navigate(['/post', id]);
        return;
      }
      if (activeKind === 'listing') {
        const id = await this.community.createMarketplaceListing({
          title: this.listingTitle,
          description: this.body,
          category: this.listingCategory,
          priceInr: Number(this.listingPrice) || 0,
          isFree: this.listingFree,
          localityId: this.localityId,
          files: this.selectedFiles,
        });
        this.dialogRef.close({ created: true });
        void this.router.navigate(['/marketplace/listing', id]);
        return;
      }
      if (activeKind === 'event') {
        const startAt = this.eventStartLocal ? new Date(this.eventStartLocal).getTime() : Date.now() + 86400_000;
        await this.community.createCommunityEvent({
          title: this.eventTitle,
          description: this.body,
          category: this.eventCategory,
          venue: this.eventVenue,
          startAt,
          localityId: this.localityId,
          coverUrl: this.eventCoverUrl.trim() || null,
          files: this.eventCoverFile ? [this.eventCoverFile] : undefined,
        });
        this.dialogRef.close({ created: true });
        void this.router.navigate(['/events']);
      }
    } catch (err) {
      this.errorMsg.set(err instanceof Error ? err.message : 'Submission failed.');
    } finally {
      this.submitting.set(false);
    }
  }
}
