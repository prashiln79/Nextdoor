import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { MatIconModule } from '@angular/material/icon';
import { getPublicAgencyPlaceholderTheme } from '../utils/communityCommerce';

@Component({
  selector: 'app-agency-placeholder-badge',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [MatIconModule],
  template: `
    @if (mode() === 'banner') {
      <div
        class="agency-banner"
        [style.height.px]="bannerHeight()"
        [style.background]="gradient()"
        [style.color]="theme().heroTextHex"
      >
        <div class="agency-emblem">
          <mat-icon class="agency-icon">{{ theme().materialIcon }}</mat-icon>
        </div>
        <div class="agency-banner-meta">
          <span class="agency-code">{{ theme().initials }}</span>
          <span class="agency-dept">{{ theme().departmentLabel }}</span>
        </div>
      </div>
    } @else {
      <div
        class="agency-thumb"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [style.background]="gradient()"
        [style.color]="theme().heroTextHex"
        [attr.title]="theme().departmentLabel"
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
      .agency-banner {
        width: 100%;
        padding: 0 16px;
        box-sizing: border-box;
        display: flex;
        align-items: center;
        gap: 12px;
        border-bottom: 1px solid #f1f3f1;
      }
      .agency-emblem {
        width: 44px;
        height: 44px;
        border-radius: 12px;
        background: rgba(255, 255, 255, 0.16);
        border: 1px solid rgba(255, 255, 255, 0.28);
        display: flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .agency-icon {
        font-size: 24px;
        width: 24px;
        height: 24px;
      }
      .agency-banner-meta {
        display: flex;
        flex-direction: column;
        gap: 1px;
        min-width: 0;
      }
      .agency-code {
        font-size: 13px;
        font-weight: 800;
        letter-spacing: 0.05em;
      }
      .agency-dept {
        font-size: 11px;
        font-weight: 600;
        opacity: 0.92;
      }
      .agency-thumb {
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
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
export class AgencyPlaceholderBadgeComponent {
  readonly sourceType = input<string | null | undefined>(null);
  readonly name = input<string | null | undefined>(null);
  readonly agencyId = input<string | null | undefined>(null);
  readonly mode = input<'banner' | 'thumb'>('banner');
  readonly bannerHeight = input<number>(84);
  readonly size = input<number>(42);

  protected readonly theme = computed(() =>
    getPublicAgencyPlaceholderTheme(this.sourceType(), this.name(), this.agencyId())
  );

  protected gradient(): string {
    const t = this.theme();
    return `linear-gradient(135deg, ${t.heroStartHex} 0%, ${t.heroEndHex} 100%)`;
  }
}
