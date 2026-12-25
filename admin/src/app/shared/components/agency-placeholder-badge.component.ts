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
      <div class="agency-header">
        <div
          class="agency-banner"
          [style.height.px]="bannerHeight()"
          [style.background]="gradient()"
        >
          <span class="agency-dept-pill" [style.color]="theme().accentHex" [style.borderColor]="theme().borderHex">
            {{ theme().departmentLabel }}
          </span>
        </div>
        <div class="agency-seal-row">
          <div class="agency-seal-outer" [style.borderColor]="theme().borderHex">
            <div class="agency-seal-inner" [style.background]="theme().tintHex" [style.color]="theme().accentHex">
              <mat-icon class="agency-icon">{{ theme().materialIcon }}</mat-icon>
            </div>
          </div>
          <span class="agency-abbr" [style.color]="theme().accentHex">{{ theme().initials }}</span>
        </div>
      </div>
    } @else {
      <div
        class="agency-thumb"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [style.background]="theme().tintHex"
        [style.color]="theme().accentHex"
        [style.borderColor]="theme().borderHex"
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
      .agency-header {
        display: flex;
        flex-direction: column;
      }
      .agency-banner {
        width: 100%;
        padding: 10px 14px;
        box-sizing: border-box;
        display: flex;
        align-items: flex-start;
        justify-content: flex-end;
        border-bottom: 1px solid var(--gc-border, #e5e8e5);
      }
      .agency-dept-pill {
        background: rgba(255, 255, 255, 0.92);
        border: 1px solid #cfe5d6;
        border-radius: 999px;
        padding: 2px 9px;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.01em;
      }
      .agency-seal-row {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        padding: 0 16px;
        margin-top: -26px;
      }
      .agency-seal-outer {
        width: 52px;
        height: 52px;
        border-radius: 14px;
        background: #ffffff;
        border: 1px solid #cfe5d6;
        padding: 3px;
        box-sizing: border-box;
        box-shadow: 0 1px 3px rgba(0, 0, 0, 0.06);
      }
      .agency-seal-inner {
        width: 100%;
        height: 100%;
        border-radius: 10px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .agency-icon {
        font-size: 24px;
        width: 24px;
        height: 24px;
      }
      .agency-abbr {
        font-size: 11px;
        font-weight: 800;
        letter-spacing: 0.05em;
        padding-bottom: 2px;
      }
      .agency-thumb {
        border: 1px solid #cfe5d6;
        border-radius: 10px;
        box-sizing: border-box;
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
  readonly bannerHeight = input<number>(64);
  readonly size = input<number>(42);

  protected readonly theme = computed(() =>
    getPublicAgencyPlaceholderTheme(this.sourceType(), this.name(), this.agencyId())
  );

  protected gradient(): string {
    const t = this.theme();
    return `linear-gradient(135deg, ${t.heroStartHex} 0%, ${t.heroEndHex} 100%)`;
  }
}
