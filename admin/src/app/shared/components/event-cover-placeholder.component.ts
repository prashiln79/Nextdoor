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
        <img
          [src]="theme().coverAssetPath"
          [alt]="title() || theme().categoryLabel"
          class="banner-art"
          loading="lazy"
        />
        <div class="banner-scrim"></div>
        @if (theme().monthShort && theme().dayNum) {
          <div class="cal-tile">
            <span class="cal-month">{{ theme().monthShort }}</span>
            <span class="cal-day">{{ theme().dayNum }}</span>
          </div>
        }
        <span class="banner-pill" [style.borderColor]="theme().borderHex">
          <mat-icon class="pill-icon">{{ theme().materialIcon }}</mat-icon>
          <span>{{ theme().categoryLabel }}</span>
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
        align-items: flex-end;
        justify-content: flex-start;
        overflow: hidden;
        border-bottom: 1px solid var(--gc-border, #e5e8e5);
      }
      .banner-art {
        position: absolute;
        inset: 0;
        width: 100%;
        height: 100%;
        object-fit: cover;
        display: block;
      }
      .banner-scrim {
        position: absolute;
        inset: 0;
        background: linear-gradient(180deg, rgba(16, 28, 20, 0.08) 0%, rgba(16, 28, 20, 0.42) 100%);
        pointer-events: none;
      }
      .banner-pill {
        position: relative;
        z-index: 1;
        margin: 10px;
        display: inline-flex;
        align-items: center;
        gap: 5px;
        background: rgba(255, 255, 255, 0.94);
        border: 1px solid #d5e5da;
        border-radius: 999px;
        padding: 4px 10px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.02em;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.12);
      }
      .pill-icon {
        font-size: 14px;
        width: 14px;
        height: 14px;
      }
      .cal-tile {
        position: absolute;
        z-index: 1;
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
