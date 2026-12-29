import { CommonModule } from '@angular/common';
import {
  AfterViewInit,
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  Directive,
  ElementRef,
  Input,
  NgZone,
  OnDestroy,
  inject,
} from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { RouterLink } from '@angular/router';
import type { ICellRendererAngularComp } from 'ag-grid-angular';
import {
  AllCommunityModule,
  ModuleRegistry,
  themeQuartz,
  type ColDef,
  type ICellRendererParams,
  type IDateFilterParams,
} from 'ag-grid-community';

ModuleRegistry.registerModules([AllCommunityModule]);

export const GOA_AG_GRID_THEME = themeQuartz.withParams({
  accentColor: '#16834a',
  borderColor: '#e2e8f0',
  headerBackgroundColor: '#f8faf8',
  headerTextColor: '#1e293b',
  headerFontWeight: 600,
  rowHoverColor: '#f0fdf4',
  fontFamily: 'Inter, system-ui, -apple-system, sans-serif',
  fontSize: 16,
  headerFontSize: 16,
  cellHorizontalPaddingScale: 1.2,
});

export const GOA_DEFAULT_COL_DEF: ColDef = {
  sortable: true,
  filter: true,
  floatingFilter: true,
  resizable: true,
  minWidth: 100,
};

export const GOA_PAGINATION_PAGE_SIZE = 100;
export const GOA_PAGINATION_SIZE_SELECTOR = [25, 50, 100, 250];

export const GOA_DATE_FILTER_PARAMS: IDateFilterParams = {
  browserDatePicker: true,
  minValidYear: 2020,
  comparator: (filterLocalDateAtMidnight: Date, cellValue: unknown): number => {
    if (cellValue === null || cellValue === undefined || cellValue === 0) return -1;
    const rawDate = cellValue instanceof Date ? cellValue : new Date(Number(cellValue));
    if (Number.isNaN(rawDate.getTime())) return -1;
    const cellDay = new Date(
      rawDate.getFullYear(),
      rawDate.getMonth(),
      rawDate.getDate()
    ).getTime();
    const targetDay = filterLocalDateAtMidnight.getTime();
    if (cellDay === targetDay) return 0;
    return cellDay < targetDay ? -1 : 1;
  },
};

export interface AdminGridAction {
  label: string;
  tone?: 'default' | 'primary' | 'warn';
  flat?: boolean;
  disabled?: boolean;
  loading?: boolean;
  routerLink?: string | unknown[];
  href?: string;
  onClick?: () => void;
}

export interface AdminActionCellParams<T = any> extends ICellRendererParams<T> {
  getActions?: (row: T) => AdminGridAction[];
  wrap?: boolean;
}

export interface AdminSelectOption {
  value: string;
  label: string;
}

export interface AdminSelectCellParams<T = any> extends ICellRendererParams<T> {
  getOptions?: (row: T) => AdminSelectOption[];
  resolveValue?: (row: T) => string;
  onChange?: (row: T, value: string) => void;
}

export type AdminPillTone = 'neutral' | 'ok' | 'warn' | 'err' | 'yt';

const PILL_TONE_STYLES: Record<AdminPillTone, { bg: string; color: string; border?: string }> = {
  neutral: { bg: '#eef2ee', color: '#1e293b' },
  ok: { bg: '#dcfce7', color: '#14532d' },
  warn: { bg: '#fff3e0', color: '#a15500' },
  err: { bg: '#fee2e2', color: '#991b1b' },
  yt: { bg: '#fef2f2', color: '#b91c1c', border: '1px solid #fecaca' },
};

/** Builds a safely escaped inline pill badge element for AG Grid DOM cell renderers. */
export function createGridPill(label: string, tone: AdminPillTone = 'neutral'): HTMLSpanElement {
  const span = document.createElement('span');
  const style = PILL_TONE_STYLES[tone];
  span.textContent = label;
  span.style.display = 'inline-flex';
  span.style.alignItems = 'center';
  span.style.gap = '4px';
  span.style.padding = '4px 10px';
  span.style.borderRadius = '999px';
  span.style.fontSize = '13px';
  span.style.fontWeight = '600';
  span.style.lineHeight = '1.4';
  span.style.background = style.bg;
  span.style.color = style.color;
  if (style.border) span.style.border = style.border;
  return span;
}

/** Builds a compact inline YouTube SVG play logo for AG Grid DOM cell renderers. */
export function createYouTubeSvgIcon(width = 16): SVGSVGElement {
  const svgNs = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(svgNs, 'svg');
  const height = Math.max(9, Math.round(width * 0.75));
  svg.setAttribute('width', String(width));
  svg.setAttribute('height', String(height));
  svg.setAttribute('viewBox', '0 0 24 18');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('aria-hidden', 'true');
  svg.style.flexShrink = '0';

  const rect = document.createElementNS(svgNs, 'rect');
  rect.setAttribute('width', '24');
  rect.setAttribute('height', '18');
  rect.setAttribute('rx', '4.5');
  rect.setAttribute('fill', '#FF0000');

  const polygon = document.createElementNS(svgNs, 'polygon');
  polygon.setAttribute('points', '9.75,5.1 16.5,9 9.75,12.9');
  polygon.setAttribute('fill', '#FFFFFF');

  svg.appendChild(rect);
  svg.appendChild(polygon);
  return svg;
}

/** Builds a clean news headline + excerpt + thumbnail cell element for AG Grid tables. */
export function createNewsHeadlineCell(art: {
  title: string;
  description?: string | null;
  thumbnailUrl?: string | null;
  publisherName?: string | null;
  sourceBadgeLabel?: string | null;
  sourceBadgeTone?: AdminPillTone;
  onToggleExpand?: () => void;
}): HTMLDivElement {
  const wrap = document.createElement('div');
  wrap.style.display = 'flex';
  wrap.style.alignItems = 'center';
  wrap.style.gap = '14px';
  wrap.style.width = '100%';
  wrap.style.padding = '10px 0';

  if (art.thumbnailUrl && /^https?:\/\//i.test(art.thumbnailUrl)) {
    const img = document.createElement('img');
    img.src = art.thumbnailUrl;
    img.alt = '';
    img.style.width = '76px';
    img.style.height = '56px';
    img.style.borderRadius = '8px';
    img.style.objectFit = 'cover';
    img.style.flexShrink = '0';
    wrap.appendChild(img);
  }

  const textCol = document.createElement('div');
  textCol.style.minWidth = '0';
  textCol.style.flex = '1';
  textCol.style.display = 'flex';
  textCol.style.flexDirection = 'column';
  textCol.style.gap = '5px';

  const title = document.createElement('strong');
  title.textContent = art.title;
  title.style.display = 'block';
  title.style.whiteSpace = 'normal';
  title.style.wordBreak = 'break-word';
  title.style.fontSize = '16px';
  title.style.lineHeight = '1.38';
  title.style.color = '#0f172a';

  textCol.append(title);
  if (art.description) {
    const descText = art.description.trim();
    const isLong = descText.length > 140;
    const excerpt = document.createElement('span');
    excerpt.textContent = descText;
    excerpt.style.whiteSpace = 'normal';
    excerpt.style.wordBreak = 'break-word';
    excerpt.style.fontSize = '13.5px';
    excerpt.style.lineHeight = '1.4';
    excerpt.style.color = '#64748b';

    if (isLong) {
      excerpt.style.display = '-webkit-box';
      excerpt.style.webkitBoxOrient = 'vertical';
      excerpt.style.webkitLineClamp = '2';
      excerpt.style.overflow = 'hidden';

      const toggleBtn = document.createElement('button');
      toggleBtn.type = 'button';
      toggleBtn.textContent = 'Show more';
      toggleBtn.style.alignSelf = 'flex-start';
      toggleBtn.style.border = 'none';
      toggleBtn.style.background = 'transparent';
      toggleBtn.style.padding = '0';
      toggleBtn.style.marginTop = '-2px';
      toggleBtn.style.fontSize = '12px';
      toggleBtn.style.fontWeight = '600';
      toggleBtn.style.color = '#15803d';
      toggleBtn.style.cursor = 'pointer';

      let expanded = false;
      toggleBtn.addEventListener('click', (ev) => {
        ev.stopPropagation();
        expanded = !expanded;
        if (expanded) {
          excerpt.style.display = 'block';
          excerpt.style.webkitLineClamp = 'unset';
          excerpt.style.overflow = 'visible';
          toggleBtn.textContent = 'Show less';
        } else {
          excerpt.style.display = '-webkit-box';
          excerpt.style.webkitBoxOrient = 'vertical';
          excerpt.style.webkitLineClamp = '2';
          excerpt.style.overflow = 'hidden';
          toggleBtn.textContent = 'Show more';
        }
        art.onToggleExpand?.();
      });

      textCol.append(excerpt, toggleBtn);
    } else {
      excerpt.style.display = 'block';
      textCol.append(excerpt);
    }
  }
  if (art.publisherName) {
    const pubRow = document.createElement('div');
    pubRow.style.display = 'inline-flex';
    pubRow.style.alignItems = 'center';
    pubRow.style.alignSelf = 'flex-start';
    pubRow.style.gap = '6px';
    pubRow.style.marginTop = '4px';
    pubRow.style.padding = '3px 8px';
    pubRow.style.border = '1px solid #cbd5e1';
    pubRow.style.borderRadius = '6px';
    pubRow.style.background = '#f8fafc';
    const pub = document.createElement('span');
    pub.textContent = art.publisherName;
    pub.style.fontSize = '12px';
    pub.style.fontWeight = '600';
    pub.style.color = '#1e293b';
    pubRow.appendChild(pub);
    if (art.sourceBadgeLabel) {
      pubRow.appendChild(createGridPill(art.sourceBadgeLabel, art.sourceBadgeTone ?? 'neutral'));
    }
    textCol.appendChild(pubRow);
  }
  wrap.appendChild(textCol);
  return wrap;
}

@Component({
  selector: 'app-admin-action-buttons-cell',
  standalone: true,
  imports: [CommonModule, MatButtonModule, MatProgressSpinnerModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ag-actions-wrap" [class.ag-actions-wrapped]="wrap" (click)="$event.stopPropagation()">
      @for (act of actions; track $index) {
        @if (act.routerLink) {
          <a
            mat-stroked-button
            class="ag-compact-btn"
            [color]="act.tone === 'default' ? undefined : act.tone"
            [routerLink]="act.routerLink"
          >
            {{ act.label }}
          </a>
        } @else if (act.href) {
          <a
            mat-stroked-button
            class="ag-compact-btn"
            [color]="act.tone === 'default' ? undefined : act.tone"
            [href]="act.href"
            target="_blank"
            rel="noopener noreferrer"
          >
            {{ act.label }}
          </a>
        } @else if (act.flat) {
          <button
            mat-flat-button
            type="button"
            class="ag-compact-btn"
            [color]="act.tone === 'default' ? undefined : act.tone"
            [disabled]="act.disabled || act.loading"
            (click)="act.onClick?.()"
          >
            <span class="ag-btn-inner">
              @if (act.loading) {
                <mat-spinner diameter="15" class="ag-btn-spinner"></mat-spinner>
              }
              <span>{{ act.label }}</span>
            </span>
          </button>
        } @else {
          <button
            mat-stroked-button
            type="button"
            class="ag-compact-btn"
            [color]="act.tone === 'default' ? undefined : act.tone"
            [disabled]="act.disabled || act.loading"
            (click)="act.onClick?.()"
          >
            <span class="ag-btn-inner">
              @if (act.loading) {
                <mat-spinner diameter="15" class="ag-btn-spinner"></mat-spinner>
              }
              <span>{{ act.label }}</span>
            </span>
          </button>
        }
      }
    </div>
  `,
  styles: [
    `
      .ag-actions-wrap {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        flex-wrap: nowrap;
        height: 100%;
      }
      .ag-actions-wrap.ag-actions-wrapped {
        display: flex;
        flex-wrap: wrap;
        align-content: center;
        align-items: center;
        gap: 6px;
        padding: 8px 0;
        width: 100%;
      }
      .ag-compact-btn {
        height: 34px !important;
        min-height: 34px !important;
        min-width: unset !important;
        padding: 0 12px !important;
        font-size: 14px !important;
        line-height: 32px !important;
        white-space: nowrap;
      }
      .ag-btn-inner {
        display: inline-flex;
        align-items: center;
        gap: 6px;
      }
      .ag-btn-spinner {
        --mdc-circular-progress-active-indicator-color: currentColor;
      }
    `,
  ],
})
export class AdminActionButtonsCellComponent implements ICellRendererAngularComp {
  private readonly cdr = inject(ChangeDetectorRef);
  actions: AdminGridAction[] = [];
  wrap = false;

  agInit(params: AdminActionCellParams): void {
    this.syncActions(params);
  }

  refresh(params: AdminActionCellParams): boolean {
    this.syncActions(params);
    return true;
  }

  private syncActions(params: AdminActionCellParams): void {
    this.wrap = Boolean(params.wrap);
    this.actions =
      params.data && params.getActions ? params.getActions(params.data) : [];
    this.cdr.markForCheck();
  }
}

@Component({
  selector: 'app-admin-select-cell',
  standalone: true,
  imports: [CommonModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <select
      class="ag-inline-select"
      [value]="currentValue"
      (click)="$event.stopPropagation()"
      (change)="handleChange($event)"
    >
      @for (opt of options; track opt.value) {
        <option [value]="opt.value" [selected]="opt.value === currentValue">
          {{ opt.label }}
        </option>
      }
    </select>
  `,
  styles: [
    `
      .ag-inline-select {
        height: 32px;
        padding: 4px 8px;
        border: 1px solid #cbd5e1;
        border-radius: 6px;
        background: #ffffff;
        color: #0f172a;
        font-size: 12px;
        font-weight: 500;
        cursor: pointer;
      }
    `,
  ],
})
export class AdminSelectCellComponent implements ICellRendererAngularComp {
  options: AdminSelectOption[] = [];
  currentValue = '';
  private params?: AdminSelectCellParams;

  agInit(params: AdminSelectCellParams): void {
    this.sync(params);
  }

  refresh(params: AdminSelectCellParams): boolean {
    this.sync(params);
    return true;
  }

  handleChange(event: Event): void {
    const val = (event.target as HTMLSelectElement).value;
    this.currentValue = val;
    if (this.params?.data && this.params.onChange) {
      this.params.onChange(this.params.data, val);
    }
  }

  private sync(params: AdminSelectCellParams): void {
    this.params = params;
    if (params.data) {
      this.options = params.getOptions ? params.getOptions(params.data) : [];
      this.currentValue = params.resolveValue
        ? params.resolveValue(params.data)
        : String(params.value ?? '');
    } else {
      this.options = [];
      this.currentValue = '';
    }
  }
}

/**
 * Automatically sizes an `<ag-grid-angular>` host element to fill the remaining
 * viewport height cleanly on any screen size, updating whenever panels above it
 * expand/collapse, tabs become visible, or the browser window resizes.
 */
@Directive({
  selector: '[appAutoGridHeight]',
  standalone: true,
})
export class AdminAutoGridHeightDirective implements AfterViewInit, OnDestroy {
  @Input() minGridHeight = 360;
  @Input() bottomGap = 24;

  private readonly el = inject(ElementRef<HTMLElement>);
  private readonly zone = inject(NgZone);
  private resizeObserver: ResizeObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private rafId: number | null = null;
  private readonly onWindowResize = () => this.scheduleMeasure();

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      window.addEventListener('resize', this.onWindowResize);

      if (typeof ResizeObserver !== 'undefined') {
        this.resizeObserver = new ResizeObserver(() => this.scheduleMeasure());
        this.resizeObserver.observe(this.el.nativeElement);
        const mainBody = this.el.nativeElement.closest('.main-body');
        if (mainBody) {
          this.resizeObserver.observe(mainBody);
        }
      }

      if (typeof MutationObserver !== 'undefined') {
        const container =
          this.el.nativeElement.closest('.main-body') ?? this.el.nativeElement.parentElement;
        if (container) {
          this.mutationObserver = new MutationObserver(() => this.scheduleMeasure());
          this.mutationObserver.observe(container, { childList: true, subtree: true });
        }
      }

      this.scheduleMeasure();
    });
  }

  ngOnDestroy(): void {
    window.removeEventListener('resize', this.onWindowResize);
    this.resizeObserver?.disconnect();
    this.mutationObserver?.disconnect();
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
    }
  }

  private scheduleMeasure(): void {
    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
    }
    this.rafId = requestAnimationFrame(() => {
      this.rafId = null;
      const host = this.el.nativeElement;
      const rect = host.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;
      const available = Math.floor(window.innerHeight - Math.max(0, rect.top) - this.bottomGap);
      const nextHeight = `${Math.max(this.minGridHeight, available)}px`;
      if (host.style.height !== nextHeight) {
        host.style.height = nextHeight;
      }
    });
  }
}
