import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AgGridAngular } from 'ag-grid-angular';
import type { ColDef } from 'ag-grid-community';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import {
  CMS_CONTENT_TYPES,
  CMS_WORKFLOW_STATES,
} from '../../shared';
import {
  AdminActionButtonsCellComponent,
  AdminAutoGridHeightDirective,
  GOA_AG_GRID_THEME,
  GOA_DEFAULT_COL_DEF,
  createGridPill,
  type AdminGridAction,
} from '../../shared/components/admin-ag-grid';
import { CmsFoundationService } from '../../core/services/cms-foundation.service';

@Component({
  selector: 'app-cms-content-list-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    RouterLink,
    MatCardModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatIconModule,
    MatSnackBarModule,
    AgGridAngular,
    AdminAutoGridHeightDirective,
  ],
  template: `
    <div class="header-row">
      <div>
        <h1>Content Management & Editorial Workflow</h1>
        <p class="muted">
          Unified editorial repository for Official Notices, Public Alerts, News, Community Updates, Events, Guides, and Sponsored Content.
        </p>
      </div>
      <a mat-flat-button color="primary" routerLink="/dashboard/cms/studio">
        <mat-icon>edit_square</mat-icon>
        New in Content Studio
      </a>
    </div>

    <mat-card class="panel filter-row">
      <mat-form-field appearance="outline">
        <mat-label>Content Type</mat-label>
        <mat-select [(ngModel)]="filterType" (selectionChange)="load()">
          <mat-option value="">All Types</mat-option>
          @for (t of contentTypes; track t) {
            <mat-option [value]="t">{{ t }}</mat-option>
          }
        </mat-select>
      </mat-form-field>

      <mat-form-field appearance="outline">
        <mat-label>Workflow State</mat-label>
        <mat-select [(ngModel)]="filterState" (selectionChange)="load()">
          <mat-option value="">All States</mat-option>
          @for (s of workflowStates; track s) {
            <mat-option [value]="s">{{ s }}</mat-option>
          }
        </mat-select>
      </mat-form-field>

      <mat-form-field appearance="outline" class="search-field">
        <mat-label>Search title or source</mat-label>
        <input matInput [(ngModel)]="search" (keyup.enter)="load()" />
      </mat-form-field>

      <button mat-stroked-button type="button" [disabled]="busy" (click)="load()">
        Refresh
      </button>
    </mat-card>

    @if (items.length === 0) {
      <mat-card class="panel">
        <p class="muted">No CMS content items match this filter yet. Open Content Studio to create one.</p>
      </mat-card>
    } @else {
      <mat-card class="panel table-card">
        <ag-grid-angular
          class="cms-ag-grid"
          appAutoGridHeight
          [theme]="gridTheme"
          [rowData]="items"
          [columnDefs]="colDefs"
          [defaultColDef]="defaultColDef"
          [pagination]="true"
          [paginationPageSize]="100"
          [paginationPageSizeSelector]="[25, 50, 100, 250]"
          [rowHeight]="60"
          [headerHeight]="44"
        ></ag-grid-angular>
      </mat-card>
    }
  `,
  styles: [
    `
      .header-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 16px;
        margin-bottom: 16px;
        flex-wrap: wrap;
      }
      h1 {
        margin: 0;
        font-size: 22px;
      }
      .panel {
        padding: 16px;
        border-radius: 12px;
        margin-bottom: 12px;
      }
      .filter-row {
        display: flex;
        flex-wrap: wrap;
        gap: 12px;
        align-items: center;
      }
      .search-field {
        flex: 1;
        min-width: 220px;
      }
      .table-card {
        padding: 0;
        overflow: hidden;
      }
      .cms-ag-grid {
        width: 100%;
        height: 520px;
        display: block;
      }
    `,
  ],
})
export class CmsContentListPageComponent implements OnInit {
  private readonly cms = inject(CmsFoundationService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly contentTypes = CMS_CONTENT_TYPES;
  readonly workflowStates = CMS_WORKFLOW_STATES;
  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;

  readonly colDefs: ColDef<Record<string, unknown>>[] = [
    {
      headerName: 'Title & Summary',
      minWidth: 280,
      flex: 1.5,
      valueGetter: (p) => String(p.data?.['title'] ?? ''),
      cellRenderer: (p: { data?: Record<string, unknown> }) => {
        const d = p.data;
        if (!d) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.justifyContent = 'center';
        wrap.style.lineHeight = '1.3';
        const title = document.createElement('strong');
        title.textContent = String(d['title'] ?? '');
        title.style.whiteSpace = 'nowrap';
        title.style.overflow = 'hidden';
        title.style.textOverflow = 'ellipsis';
        const summary = document.createElement('span');
        summary.textContent = String(d['summary'] ?? 'No summary');
        summary.style.fontSize = '11px';
        summary.style.color = '#64748b';
        summary.style.whiteSpace = 'nowrap';
        summary.style.overflow = 'hidden';
        summary.style.textOverflow = 'ellipsis';
        wrap.append(title, summary);
        return wrap;
      },
    },
    {
      headerName: 'Content Type',
      width: 165,
      valueGetter: (p) => String(p.data?.['contentType'] ?? ''),
      cellRenderer: (p: { value?: string }) => createGridPill(p.value ?? '', 'neutral'),
    },
    {
      headerName: 'Workflow State',
      width: 165,
      valueGetter: (p) => String(p.data?.['workflowState'] ?? ''),
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? '', p.value === 'published' ? 'ok' : 'warn'),
    },
    {
      headerName: 'Ver',
      width: 85,
      valueGetter: (p) => `v${p.data?.['currentVersion'] ?? 1}`,
    },
    {
      headerName: 'Localities',
      minWidth: 180,
      flex: 1,
      valueGetter: (p) => {
        const locs = p.data?.['localityIds'];
        if (Array.isArray(locs) && locs.length > 0) return locs.join(', ');
        return String(p.data?.['primaryLocalityId'] ?? '');
      },
    },
    {
      headerName: 'Actions',
      width: 460,
      minWidth: 460,
      sortable: false,
      filter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (item: Record<string, unknown>): AdminGridAction[] => {
          const state = String(item['workflowState'] ?? '');
          const actions: AdminGridAction[] = [
            {
              label: 'Open in Studio',
              routerLink: ['/dashboard/cms/studio', item['id']],
            },
          ];
          if (state === 'draft' || state === 'needs_verification') {
            actions.push({
              label: 'Submit for Approval',
              tone: 'primary',
              disabled: this.busy,
              onClick: () => void this.transition(item, 'pending_approval', false),
            });
          }
          if (state === 'pending_approval' || state === 'approved' || state === 'draft') {
            actions.push({
              label: 'Verify & Publish',
              tone: 'primary',
              flat: true,
              disabled: this.busy,
              onClick: () => void this.transition(item, 'published', true),
            });
          }
          if (state === 'published') {
            actions.push({
              label: 'Archive',
              disabled: this.busy,
              onClick: () => void this.transition(item, 'archived', false),
            });
          }
          return actions;
        },
      },
    },
  ];

  filterType = '';
  filterState = '';
  search = '';
  busy = false;
  items: Record<string, unknown>[] = [];

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    this.busy = true;
    try {
      this.items = await this.cms.fetchContentList({
        contentType: this.filterType || undefined,
        workflowState: this.filterState || undefined,
        search: this.search.trim() || undefined,
      });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed loading CMS content', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async transition(
    item: Record<string, unknown>,
    targetState: string,
    verifyNow: boolean
  ): Promise<void> {
    const id = String(item['id'] ?? '');
    if (!id) return;
    this.busy = true;
    try {
      await this.cms.transitionContent(id, { targetState, verifyNow });
      this.snack.open(`Updated to ${targetState}.`, 'OK', { duration: 3000 });
      await this.load();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Transition failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
