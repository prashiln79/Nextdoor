import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import type { BusinessBrandTheme } from '../utils/communityCommerce';

@Component({
  selector: 'app-business-brand-logo',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (theme().brandAssetPath; as assetPath) {
      <div
        class="brand-png-box"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [style.borderRadius.px]="radius()"
        [style.borderColor]="theme().borderHex"
        [style.padding.px]="pngPadding()"
      >
        <img
          [src]="assetPath"
          [alt]="theme().brandName || theme().categoryLabel"
          class="brand-png-img"
          loading="lazy"
        />
      </div>
    } @else if (theme().svgShapes; as shapes) {
      <div
        class="brand-svg-box"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [style.borderRadius.px]="radius()"
        [style.borderColor]="theme().borderHex"
        [attr.aria-label]="theme().brandName || theme().categoryLabel"
      >
        <svg [attr.width]="size()" [attr.height]="size()" viewBox="0 0 64 64" aria-hidden="true">
          @for (shape of shapes; track $index) {
            @switch (shape.kind) {
              @case ('rect') {
                <svg:rect
                  [attr.x]="shape.x"
                  [attr.y]="shape.y"
                  [attr.width]="shape.width"
                  [attr.height]="shape.height"
                  [attr.rx]="shape.rx ?? null"
                  [attr.fill]="shape.fill"
                  [attr.stroke]="shape.stroke ?? null"
                  [attr.stroke-width]="shape.strokeWidth ?? null"
                />
              }
              @case ('circle') {
                <svg:circle
                  [attr.cx]="shape.cx"
                  [attr.cy]="shape.cy"
                  [attr.r]="shape.r"
                  [attr.fill]="shape.fill"
                  [attr.stroke]="shape.stroke ?? null"
                  [attr.stroke-width]="shape.strokeWidth ?? null"
                />
              }
              @case ('path') {
                <svg:path
                  [attr.d]="shape.d"
                  [attr.fill]="shape.fill ?? 'none'"
                  [attr.stroke]="shape.stroke ?? null"
                  [attr.stroke-width]="shape.strokeWidth ?? null"
                  [attr.stroke-linecap]="shape.strokeLinecap ?? null"
                  [attr.stroke-linejoin]="shape.strokeLinejoin ?? null"
                />
              }
              @case ('polygon') {
                <svg:polygon
                  [attr.points]="shape.points"
                  [attr.fill]="shape.fill"
                  [attr.stroke]="shape.stroke ?? null"
                  [attr.stroke-width]="shape.strokeWidth ?? null"
                />
              }
              @case ('text') {
                <svg:text
                  [attr.x]="shape.x"
                  [attr.y]="shape.y"
                  [attr.fill]="shape.fill"
                  [attr.font-size]="shape.fontSize"
                  [attr.font-weight]="shape.fontWeight ?? '900'"
                  [attr.letter-spacing]="shape.letterSpacing ?? null"
                  [attr.text-anchor]="shape.textAnchor ?? 'middle'"
                  font-family="system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif"
                >
                  {{ shape.content }}
                </svg:text>
              }
            }
          }
        </svg>
      </div>
    } @else {
      <div
        class="brand-monogram-box"
        [style.width.px]="size()"
        [style.height.px]="size()"
        [style.borderRadius.px]="radius()"
        [style.background]="theme().tintHex"
        [style.color]="theme().accentHex"
        [style.borderColor]="theme().borderHex"
        [style.fontSize.px]="fontSize()"
      >
        {{ theme().initials }}
      </div>
    }
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        flex-shrink: 0;
      }
      .brand-png-box {
        background: #ffffff;
        box-sizing: border-box;
        overflow: hidden;
        border: 1px solid transparent;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .brand-png-img {
        width: 100%;
        height: 100%;
        object-fit: contain;
        display: block;
      }
      .brand-svg-box {
        overflow: hidden;
        border: 1px solid transparent;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
      }
      .brand-monogram-box {
        border: 1px solid transparent;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        font-weight: 800;
        letter-spacing: 0.03em;
        flex-shrink: 0;
      }
    `,
  ],
})
export class BusinessBrandLogoComponent {
  readonly theme = input.required<BusinessBrandTheme>();
  readonly size = input<number>(46);

  protected radius(): number {
    return Math.round(this.size() * 0.25);
  }

  protected pngPadding(): number {
    return Math.max(3, Math.round(this.size() * 0.08));
  }

  protected fontSize(): number {
    return Math.max(12, Math.round(this.size() * 0.33));
  }
}
