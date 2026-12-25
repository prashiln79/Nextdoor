import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { getEventPlaceholderTheme } from '../utils/communityCommerce';

@Component({
  selector: 'app-event-cover-placeholder',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    @if (mode() === 'banner') {
      <div
        class="event-banner"
        [style.height.px]="bannerHeight()"
        [style.background]="gradient()"
        [style.color]="theme().heroTextHex"
      >
        @if (theme().monthShort && theme().dayNum) {
          <div class="date-badge" [style.borderColor]="theme().borderHex">
            <span class="date-month" [style.color]="theme().accentHex">{{ theme().monthShort }}</span>
            <span class="date-day">{{ theme().dayNum }}</span>
          </div>
        }
        <mat-icon class="banner-icon">{{ theme().materialIcon }}</mat-icon>
        <span class="banner-label">{{ theme().categoryLabel }}</span>
      </div>
    } @else {
      <div
        class="event-thumb-box"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [style.background]="gradient()"
        [style.color]="theme().heroTextHex"
        [attr.title]="theme().categoryLabel"
      >
        @if (theme().monthShort && theme().dayNum) {
          <span class="thumb-month">{{ theme().monthShort }}</span>
          <span class="thumb-day">{{ theme().dayNum }}</span>
        } @else {
          <mat-icon class="thumb-icon">{{ theme().materialIcon }}</mat-icon>
        }
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: block;
        flex-shrink: 0;
      }
      .event-banner {
        position: relative;
        width: 100%;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        overflow: hidden;
        border-bottom: 1px solid #f1f3f1;
      }
      .banner-icon {
        font-size: 36px;
        width: 36px;
        height: 36px;
      }
      .banner-label {
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.04em;
        text-transform: uppercase;
      }
      .date-badge {
        position: absolute;
        top: 10px;
        left: 10px;
        background: rgba(255, 255, 255, 0.96);
        color: #111827;
        border: 1px solid transparent;
        border-radius: 10px;
        min-width: 42px;
        padding: 4px 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        line-height: 1.1;
      }
      .date-month {
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.06em;
      }
      .date-day {
        font-size: 15px;
        font-weight: 800;
      }
      .event-thumb-box {
        border-radius: 8px;
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        line-height: 1.05;
        overflow: hidden;
        flex-shrink: 0;
      }
      .thumb-month {
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.05em;
        opacity: 0.92;
      }
      .thumb-day {
        font-size: 15px;
        font-weight: 900;
      }
      .thumb-icon {
        font-size: 22px;
        width: 22px;
        height: 22px;
      }
    `,
  ],
})
export class EventCoverPlaceholderComponent {
  readonly category = input<string | null | undefined>(null);
  readonly title = input<string | null | undefined>(null);
  readonly startAt = input<number | string | null | undefined>(null);
  readonly mode = input<'banner' | 'thumb'>('banner');
  readonly bannerHeight = input<number>(176);
  readonly size = input<number>(48);

  protected readonly theme = computed(() =>
    getEventPlaceholderTheme(this.category(), this.title(), this.startAt())
  );

  protected gradient(): string {
    const t = this.theme();
    return `linear-gradient(135deg, ${t.heroStartHex} 0%, ${t.heroEndHex} 100%)`;
  }
}
