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
        [style.color]="theme().accentHex"
      >
        @if (theme().monthShort && theme().dayNum) {
          <div class="cal-tile">
            <span class="cal-month">{{ theme().monthShort }}</span>
            <span class="cal-day">{{ theme().dayNum }}</span>
          </div>
        }
        <div class="banner-emblem" [style.borderColor]="theme().borderHex">
          <mat-icon class="banner-icon">{{ theme().materialIcon }}</mat-icon>
        </div>
        <span class="banner-pill" [style.borderColor]="theme().borderHex">
          {{ theme().categoryLabel }}
        </span>
      </div>
    } @else if (theme().monthShort && theme().dayNum) {
      <div
        class="cal-thumb"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [attr.title]="theme().categoryLabel"
      >
        <span class="cal-thumb-month">{{ theme().monthShort }}</span>
        <span class="cal-thumb-day">{{ theme().dayNum }}</span>
      </div>
    } @else {
      <div
        class="icon-thumb"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [style.background]="theme().tintHex"
        [style.color]="theme().accentHex"
        [style.borderColor]="theme().borderHex"
        [attr.title]="theme().categoryLabel"
      >
        <mat-icon class="thumb-icon">{{ theme().materialIcon }}</mat-icon>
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
        gap: 8px;
        overflow: hidden;
        border-bottom: 1px solid var(--gc-border, #e5e8e5);
      }
      .banner-emblem {
        width: 52px;
        height: 52px;
        border-radius: 999px;
        background: #ffffff;
        border: 1px solid #d5e5da;
        display: flex;
        align-items: center;
        justify-content: center;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.04);
      }
      .banner-icon {
        font-size: 26px;
        width: 26px;
        height: 26px;
      }
      .banner-pill {
        background: rgba(255, 255, 255, 0.92);
        border: 1px solid #d5e5da;
        border-radius: 999px;
        padding: 3px 10px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      .cal-tile {
        position: absolute;
        top: 10px;
        left: 10px;
        width: 44px;
        background: #ffffff;
        border: 1px solid var(--gc-border, #e5e8e5);
        border-radius: 10px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        align-items: center;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.05);
      }
      .cal-month {
        width: 100%;
        text-align: center;
        background: var(--gc-primary, #16834a);
        color: #ffffff;
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.06em;
        padding: 2px 0;
      }
      .cal-day {
        color: var(--gc-text, #1b241d);
        font-size: 15px;
        font-weight: 800;
        line-height: 22px;
      }
      .cal-thumb {
        background: #ffffff;
        border: 1px solid var(--gc-border, #e5e8e5);
        border-radius: 10px;
        overflow: hidden;
        display: flex;
        flex-direction: column;
        align-items: center;
        box-sizing: border-box;
        flex-shrink: 0;
      }
      .cal-thumb-month {
        width: 100%;
        text-align: center;
        background: var(--gc-primary, #16834a);
        color: #ffffff;
        font-size: 9px;
        font-weight: 800;
        letter-spacing: 0.05em;
        line-height: 15px;
      }
      .cal-thumb-day {
        flex: 1;
        display: flex;
        align-items: center;
        justify-content: center;
        color: var(--gc-text, #1b241d);
        font-size: 15px;
        font-weight: 800;
        line-height: 1;
      }
      .icon-thumb {
        border: 1px solid transparent;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
        box-sizing: border-box;
        flex-shrink: 0;
      }
      .thumb-icon {
        font-size: 20px;
        width: 20px;
        height: 20px;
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
