import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

@Component({
  selector: 'app-youtube-icon',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span
      class="yt-svg-wrap"
      [style.width.px]="size()"
      [style.height.px]="heightPx()"
      role="img"
      aria-label="YouTube"
      title="YouTube"
    >
      <svg
        [attr.width]="size()"
        [attr.height]="heightPx()"
        viewBox="0 0 24 18"
        fill="none"
        aria-hidden="true"
      >
        <rect width="24" height="18" rx="4.5" fill="#FF0000" />
        <polygon points="9.75,5.1 16.5,9 9.75,12.9" fill="#FFFFFF" />
      </svg>
    </span>
  `,
  styles: [
    `
      :host {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        line-height: 0;
        vertical-align: middle;
      }
      .yt-svg-wrap {
        display: inline-flex;
        align-items: center;
        justify-content: center;
        flex-shrink: 0;
        line-height: 0;
      }
    `,
  ],
})
export class YouTubeIconComponent {
  readonly size = input<number>(16);
  readonly heightPx = computed(() => Math.max(9, Math.round(this.size() * 0.75)));
}
