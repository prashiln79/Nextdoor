import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import type { ICellRendererAngularComp } from 'ag-grid-angular';
import {
  AllCommunityModule,
  ModuleRegistry,
  themeQuartz,
  type ColDef,
  type ICellRendererParams,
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
  fontSize: 14,
  cellHorizontalPaddingScale: 1.15,
});

export const GOA_DEFAULT_COL_DEF: ColDef = {
  sortable: true,
  filter: true,
  floatingFilter: true,
  resizable: true,
  minWidth: 100,
};

export interface AdminGridAction {
  label: string;
  tone?: 'default' | 'primary' | 'warn';
  flat?: boolean;
  disabled?: boolean;
  routerLink?: string | unknown[];
  href?: string;
  onClick?: () => void;
}

export interface AdminActionCellParams<T = any> extends ICellRendererParams<T> {
  getActions?: (row: T) => AdminGridAction[];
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
  span.style.padding = '2px 8px';
  span.style.borderRadius = '999px';
  span.style.fontSize = '11px';
  span.style.fontWeight = '600';
  span.style.lineHeight = '1.4';
  span.style.background = style.bg;
  span.style.color = style.color;
  if (style.border) span.style.border = style.border;
  return span;
}

@Component({
  selector: 'app-admin-action-buttons-cell',
  standalone: true,
  imports: [CommonModule, MatButtonModule, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <div class="ag-actions-wrap" (click)="$event.stopPropagation()">
      @for (act of actions; track act.label) {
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
            [disabled]="act.disabled"
            (click)="act.onClick?.()"
          >
            {{ act.label }}
          </button>
        } @else {
          <button
            mat-stroked-button
            type="button"
            class="ag-compact-btn"
            [color]="act.tone === 'default' ? undefined : act.tone"
            [disabled]="act.disabled"
            (click)="act.onClick?.()"
          >
            {{ act.label }}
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
      .ag-compact-btn {
        height: 30px !important;
        min-height: 30px !important;
        min-width: unset !important;
        padding: 0 10px !important;
        font-size: 12px !important;
        line-height: 28px !important;
        white-space: nowrap;
      }
    `,
  ],
})
export class AdminActionButtonsCellComponent implements ICellRendererAngularComp {
  actions: AdminGridAction[] = [];

  agInit(params: AdminActionCellParams): void {
    this.syncActions(params);
  }

  refresh(params: AdminActionCellParams): boolean {
    this.syncActions(params);
    return true;
  }

  private syncActions(params: AdminActionCellParams): void {
    this.actions =
      params.data && params.getActions ? params.getActions(params.data) : [];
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
