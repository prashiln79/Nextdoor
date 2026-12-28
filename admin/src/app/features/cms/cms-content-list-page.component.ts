import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AgGridAngular } from 'ag-grid-angular';
import type { ColDef, GridApi, GridReadyEvent } from 'ag-grid-community';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  formatBusinessRatingText,
  type BusinessProfile,
  type MarketplaceListing,
} from '../../shared';
import {
  AdminActionButtonsCellComponent,
  AdminAutoGridHeightDirective,
  GOA_AG_GRID_THEME,
  GOA_DEFAULT_COL_DEF,
  GOA_PAGINATION_PAGE_SIZE,
  GOA_PAGINATION_SIZE_SELECTOR,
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
    MatIconModule,
    MatProgressBarModule,
    MatSnackBarModule,
    MatTabsModule,
    AgGridAngular,
    AdminAutoGridHeightDirective,
  ],
  template: `
    <div class="header-row">
      <div>
        <h1>Content Management</h1>
        <p class="muted">
          Unified management tables for Editorial &amp; Public Info, Local Faves &amp; Businesses,
          Events &amp; Festivals, and Marketplace listings.
        </p>
      </div>
      <div class="header-actions">
        <button mat-stroked-button type="button" [disabled]="busy" (click)="loadAll()">
          <mat-icon>refresh</mat-icon>
          Refresh All
        </button>
        <a mat-stroked-button routerLink="/dashboard/cms/discovery">
          <mat-icon>hub</mat-icon>
          Data Discovery &amp; Import
        </a>
        <a mat-flat-button color="primary" routerLink="/dashboard/cms/studio">
          <mat-icon>edit_square</mat-icon>
          New in Studio
        </a>
      </div>
    </div>

    @if (busy) {
      <mat-progress-bar mode="indeterminate" class="mb-bar" />
    }

    <mat-card class="panel tabs-card">
      <mat-tab-group [(selectedIndex)]="activeTab" (selectedIndexChange)="onTabChanged()">
        <!-- Tab 1: Editorial & Public Info -->
        <mat-tab label="Editorial & Public Info ({{ contentItems.length }})">
          <div class="tab-content">
            <div class="table-toolbar">
              <mat-form-field appearance="outline" class="quick-filter">
                <mat-label>Search title, summary, type, workflow state, or locality</mat-label>
                <input
                  matInput
                  [(ngModel)]="quickFilters.content"
                  (ngModelChange)="applyQuickFilter('content')"
                  placeholder="Quick filter..."
                />
              </mat-form-field>
              <button mat-stroked-button type="button" (click)="resetFilter('content')">
                Reset Filters
              </button>
            </div>
            <ag-grid-angular
              class="cms-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="contentItems"
              [columnDefs]="contentColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="pageSize"
              [paginationPageSizeSelector]="pageSizeSelector"
              [rowHeight]="58"
              [headerHeight]="44"
              (gridReady)="onGridReady('content', $event)"
            />
          </div>
        </mat-tab>

        <!-- Tab 2: Local Faves & Businesses -->
        <mat-tab label="Local Faves ({{ businesses.length }})">
          <div class="tab-content">
            <div class="table-toolbar">
              <mat-form-field appearance="outline" class="quick-filter">
                <mat-label>Search business, category, locality, status, or rating</mat-label>
                <input
                  matInput
                  [(ngModel)]="quickFilters.businesses"
                  (ngModelChange)="applyQuickFilter('businesses')"
                  placeholder="Quick filter..."
                />
              </mat-form-field>
              <button mat-stroked-button type="button" (click)="resetFilter('businesses')">
                Reset Filters
              </button>
            </div>
            <ag-grid-angular
              class="cms-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="businesses"
              [columnDefs]="businessColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="pageSize"
              [paginationPageSizeSelector]="pageSizeSelector"
              [rowHeight]="56"
              [headerHeight]="44"
              (gridReady)="onGridReady('businesses', $event)"
            />
          </div>
        </mat-tab>

        <!-- Tab 3: Events & Festivals -->
        <mat-tab label="Events & Festivals ({{ eventSeries.length }})">
          <div class="tab-content">
            <div class="table-toolbar">
              <mat-form-field appearance="outline" class="quick-filter">
                <mat-label>Search event name, category, recurrence, or locality</mat-label>
                <input
                  matInput
                  [(ngModel)]="quickFilters.events"
                  (ngModelChange)="applyQuickFilter('events')"
                  placeholder="Quick filter..."
                />
              </mat-form-field>
              <button mat-stroked-button type="button" (click)="resetFilter('events')">
                Reset Filters
              </button>
              <button mat-stroked-button color="primary" type="button" [disabled]="busy" (click)="seedFestivals()">
                <mat-icon>celebration</mat-icon>
                Seed Goa Festivals
              </button>
              <a mat-flat-button color="primary" routerLink="/dashboard/cms/events">
                <mat-icon>event</mat-icon>
                Calendar Editor
              </a>
            </div>
            <ag-grid-angular
              class="cms-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="eventSeries"
              [columnDefs]="eventColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="pageSize"
              [paginationPageSizeSelector]="pageSizeSelector"
              [rowHeight]="56"
              [headerHeight]="44"
              (gridReady)="onGridReady('events', $event)"
            />
          </div>
        </mat-tab>

        <!-- Tab 4: Marketplace -->
        <mat-tab label="Marketplace ({{ marketplaceListings.length }})">
          <div class="tab-content">
            <div class="table-toolbar">
              <mat-form-field appearance="outline" class="quick-filter">
                <mat-label>Search listing title, category, locality, or status</mat-label>
                <input
                  matInput
                  [(ngModel)]="quickFilters.marketplace"
                  (ngModelChange)="applyQuickFilter('marketplace')"
                  placeholder="Quick filter..."
                />
              </mat-form-field>
              <button mat-stroked-button type="button" (click)="resetFilter('marketplace')">
                Reset Filters
              </button>
            </div>
            <ag-grid-angular
              class="cms-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="marketplaceListings"
              [columnDefs]="marketplaceColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="pageSize"
              [paginationPageSizeSelector]="pageSizeSelector"
              [rowHeight]="56"
              [headerHeight]="44"
              (gridReady)="onGridReady('marketplace', $event)"
            />
          </div>
        </mat-tab>
      </mat-tab-group>
    </mat-card>
  `,
  styles: [
    `
      .header-row {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 16px;
        margin-bottom: 12px;
        flex-wrap: wrap;
      }
      .header-actions {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
      }
      h1 {
        margin: 0;
        font-size: 23px;
        font-weight: 700;
      }
      .muted {
        color: #64748b;
        margin: 4px 0 0;
        font-size: 13px;
      }
      .mb-bar {
        margin-bottom: 10px;
      }
      .tabs-card {
        padding: 0;
        overflow: hidden;
        border-radius: 12px;
        border: 1px solid #dbe4de;
      }
      .tab-content {
        padding: 14px 16px 16px;
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .table-toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: center;
      }
      .quick-filter {
        flex: 1 1 320px;
      }
      .cms-ag-grid {
        width: 100%;
        min-height: 420px;
        display: block;
        border: 1px solid #dbe4de;
        border-radius: 10px;
        overflow: hidden;
      }
      :host ::ng-deep .tabs-card .mat-mdc-tab-header {
        background: #f8fbf9;
        border-bottom: 1px solid #dbe4de;
      }
      :host ::ng-deep .tabs-card .mdc-tab__text-label {
        font-weight: 600;
        font-size: 13.5px;
      }
      :host ::ng-deep .cms-ag-grid .ag-header {
        background: #f1f7f3;
        border-bottom: 2px solid #cfe0d5;
      }
      :host ::ng-deep .cms-ag-grid .ag-header-cell {
        border-right: 1px solid #e2ece6;
        padding-left: 12px;
        padding-right: 12px;
      }
      :host ::ng-deep .cms-ag-grid .ag-header-cell-text {
        color: #14532d;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      :host ::ng-deep .cms-ag-grid .ag-floating-filter {
        background: #f8fbf9;
        border-right: 1px solid #e2ece6;
        padding-left: 10px;
        padding-right: 10px;
      }
      :host ::ng-deep .cms-ag-grid .ag-header-row-floating-filter {
        border-bottom: 1px solid #dbe4de;
      }
      :host ::ng-deep .cms-ag-grid .ag-row-even {
        background: #ffffff;
      }
      :host ::ng-deep .cms-ag-grid .ag-row-odd {
        background: #fbfdfb;
      }
      :host ::ng-deep .cms-ag-grid .ag-row:hover {
        background: #f0fdf4 !important;
      }
      :host ::ng-deep .cms-ag-grid .ag-cell {
        display: flex;
        align-items: center;
      }
    `,
  ],
})
export class CmsContentListPageComponent implements OnInit {
  private readonly cms = inject(CmsFoundationService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly pageSize = GOA_PAGINATION_PAGE_SIZE;
  readonly pageSizeSelector = GOA_PAGINATION_SIZE_SELECTOR;

  private readonly gridApis: Partial<Record<'content' | 'businesses' | 'events' | 'marketplace', GridApi>> = {};

  activeTab = 0;
  busy = false;
  quickFilters = {
    content: '',
    businesses: '',
    events: '',
    marketplace: '',
  };

  contentItems: Record<string, unknown>[] = [];
  businesses: BusinessProfile[] = [];
  eventSeries: Record<string, unknown>[] = [];
  marketplaceListings: MarketplaceListing[] = [];

  readonly contentColDefs: ColDef<Record<string, unknown>>[] = [
    {
      headerName: 'Title & Summary',
      width: 380,
      minWidth: 280,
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
        summary.style.fontSize = '12px';
        summary.style.color = '#64748b';
        summary.style.whiteSpace = 'nowrap';
        summary.style.overflow = 'hidden';
        summary.style.textOverflow = 'ellipsis';
        wrap.append(title, summary);
        return wrap;
      },
    },
    {
      headerName: 'Type',
      width: 205,
      minWidth: 185,
      valueGetter: (p) => String(p.data?.['contentType'] ?? ''),
      cellRenderer: (p: { value?: string }) => createGridPill(p.value ?? '', 'neutral'),
    },
    {
      headerName: 'State',
      width: 170,
      minWidth: 150,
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
      width: 250,
      minWidth: 190,
      valueGetter: (p) => {
        const locs = p.data?.['localityIds'];
        if (Array.isArray(locs) && locs.length > 0) return locs.join(', ');
        return String(p.data?.['primaryLocalityId'] ?? '');
      },
    },
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 440,
      minWidth: 410,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (item: Record<string, unknown>): AdminGridAction[] => {
          const state = String(item['workflowState'] ?? '');
          const actions: AdminGridAction[] = [
            {
              label: 'Edit',
              routerLink: ['/dashboard/cms/studio', item['id']],
            },
          ];
          if (state === 'draft' || state === 'needs_verification') {
            actions.push({
              label: 'Submit',
              tone: 'primary',
              disabled: this.busy,
              onClick: () => void this.transition(item, 'pending_approval', false),
            });
          }
          if (state === 'pending_approval' || state === 'approved' || state === 'draft') {
            actions.push({
              label: 'Publish',
              tone: 'primary',
              flat: true,
              disabled: this.busy,
              onClick: () => void this.transition(item, 'published', true),
            });
          }
          if (state === 'published') {
            actions.push({
              label: 'Push to Feed',
              tone: 'primary',
              flat: true,
              disabled: this.busy,
              onClick: () => void this.republish(item),
            });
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

  readonly businessColDefs: ColDef<BusinessProfile>[] = [
    {
      headerName: 'Business / Place',
      field: 'name',
      width: 340,
      minWidth: 260,
    },
    {
      headerName: 'Category',
      field: 'category',
      width: 215,
      minWidth: 190,
      cellRenderer: (p: { value?: string }) => createGridPill(p.value ?? '', 'neutral'),
    },
    {
      headerName: 'Locality',
      width: 220,
      minWidth: 180,
      valueGetter: (p) => p.data?.localitySnapshot?.name || p.data?.localityId || '',
    },
    {
      headerName: 'Rating',
      width: 130,
      valueGetter: (p) => (p.data ? formatBusinessRatingText(p.data) ?? '—' : '—'),
    },
    {
      headerName: 'Faves',
      field: 'recommendationCount',
      width: 105,
    },
    {
      headerName: 'Verified',
      field: 'isVerified',
      width: 140,
      cellRenderer: (p: { value?: boolean }) =>
        createGridPill(p.value ? 'Verified' : 'Unverified', p.value ? 'ok' : 'neutral'),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 140,
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? '', p.value === 'active' ? 'ok' : p.value === 'suspended' ? 'err' : 'warn'),
    },
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 370,
      minWidth: 340,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (biz: BusinessProfile): AdminGridAction[] => [
          {
            label: biz.status === 'active' ? 'Suspend' : 'Activate',
            tone: biz.status === 'active' ? 'default' : 'primary',
            flat: biz.status !== 'active',
            disabled: this.busy,
            onClick: () =>
              void this.updateBusiness(biz, biz.status === 'active' ? 'suspended' : 'active', biz.isVerified),
          },
          {
            label: biz.isVerified ? 'Unverify' : 'Verify',
            disabled: this.busy,
            onClick: () => void this.updateBusiness(biz, biz.status, !biz.isVerified),
          },
          {
            label: 'Delete',
            tone: 'warn',
            disabled: this.busy,
            onClick: () => void this.removeBusiness(biz),
          },
        ],
      },
    },
  ];

  readonly eventColDefs: ColDef<Record<string, unknown>>[] = [
    {
      headerName: 'Event / Festival',
      width: 360,
      minWidth: 260,
      valueGetter: (p) => String(p.data?.['name'] ?? p.data?.['title'] ?? ''),
    },
    {
      headerName: 'Category',
      width: 210,
      minWidth: 185,
      valueGetter: (p) => String(p.data?.['category'] ?? ''),
      cellRenderer: (p: { value?: string }) => createGridPill(p.value ?? '', 'neutral'),
    },
    {
      headerName: 'Recurrence',
      width: 175,
      valueGetter: (p) => String(p.data?.['recurrencePattern'] ?? ''),
    },
    {
      headerName: 'Month',
      width: 105,
      valueGetter: (p) => Number(p.data?.['typicalMonth'] ?? 0) || '—',
    },
    {
      headerName: 'Localities',
      width: 280,
      minWidth: 200,
      valueGetter: (p) => {
        const locs = p.data?.['localityIds'];
        return Array.isArray(locs) ? locs.join(', ') : '';
      },
    },
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 200,
      minWidth: 180,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (): AdminGridAction[] => [
          {
            label: 'Open Calendar',
            tone: 'primary',
            routerLink: ['/dashboard/cms/events'],
          },
        ],
      },
    },
  ];

  readonly marketplaceColDefs: ColDef<MarketplaceListing>[] = [
    {
      headerName: 'Listing Title',
      field: 'title',
      width: 320,
      minWidth: 240,
    },
    {
      headerName: 'Category',
      field: 'category',
      width: 160,
      cellRenderer: (p: { value?: string }) => createGridPill(p.value ?? '', 'neutral'),
    },
    {
      headerName: 'Price',
      width: 120,
      valueGetter: (p) => (p.data?.isFree ? 'FREE' : `₹${p.data?.priceInr ?? 0}`),
    },
    {
      headerName: 'Locality',
      width: 200,
      valueGetter: (p) => p.data?.localitySnapshot?.name || p.data?.localityId || '',
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 125,
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? '', p.value === 'active' ? 'ok' : p.value === 'sold' ? 'neutral' : 'warn'),
    },
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 290,
      minWidth: 260,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (item: MarketplaceListing): AdminGridAction[] => [
          {
            label: item.status === 'active' ? 'Mark Sold' : 'Activate',
            tone: 'primary',
            disabled: this.busy,
            onClick: () =>
              void this.updateListing(item, item.status === 'active' ? 'sold' : 'active'),
          },
          {
            label: 'Delete',
            tone: 'warn',
            disabled: this.busy,
            onClick: () => void this.removeListing(item),
          },
        ],
      },
    },
  ];

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  onGridReady(key: 'content' | 'businesses' | 'events' | 'marketplace', event: GridReadyEvent): void {
    this.gridApis[key] = event.api;
    if (this.quickFilters[key]) {
      event.api.setGridOption('quickFilterText', this.quickFilters[key]);
    }
  }

  onTabChanged(): void {
    this.cdr.detectChanges();
  }

  applyQuickFilter(key: 'content' | 'businesses' | 'events' | 'marketplace'): void {
    this.gridApis[key]?.setGridOption('quickFilterText', this.quickFilters[key]);
  }

  resetFilter(key: 'content' | 'businesses' | 'events' | 'marketplace'): void {
    this.quickFilters[key] = '';
    this.gridApis[key]?.setGridOption('quickFilterText', '');
    this.gridApis[key]?.setFilterModel(null);
  }

  async loadAll(silent = false): Promise<void> {
    if (!silent) this.busy = true;
    this.cdr.detectChanges();
    try {
      const [content, businesses, eventsRes, listings] = await Promise.all([
        this.cms.fetchContentList().catch(() => [] as Record<string, unknown>[]),
        this.cms.fetchBusinessesForCms(500).catch(() => [] as BusinessProfile[]),
        this.cms.fetchEvents().catch(() => ({ series: [] as Record<string, unknown>[], occurrences: [] })),
        this.cms.fetchMarketplaceListingsForCms(500).catch(() => [] as MarketplaceListing[]),
      ]);
      this.contentItems = content;
      this.businesses = businesses;
      this.eventSeries = eventsRes.series;
      this.marketplaceListings = listings;
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed loading content', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async transition(item: Record<string, unknown>, targetState: string, verifyNow: boolean): Promise<void> {
    const id = String(item['id'] ?? '');
    if (!id) return;
    this.busy = true;
    try {
      const res = await this.cms.transitionContent(id, { targetState, verifyNow });
      const warning = typeof res['syncWarning'] === 'string' ? ` (${res['syncWarning']})` : '';
      this.snack.open(`Updated to ${targetState}.${warning}`, 'OK', { duration: warning ? 5500 : 3000 });
      await this.loadAll(true);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Transition failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async republish(item: Record<string, unknown>): Promise<void> {
    const id = String(item['id'] ?? '');
    if (!id) return;
    this.busy = true;
    try {
      const res = await this.cms.republishContentToFeed(id);
      const warning = res.syncWarning ? ` (${res.syncWarning})` : '';
      this.snack.open(`Pushed to live feeds.${warning}`, 'OK', { duration: warning ? 5500 : 3000 });
      await this.loadAll(true);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Republish failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async updateBusiness(
    biz: BusinessProfile,
    status: 'pending' | 'active' | 'suspended',
    isVerified: boolean
  ): Promise<void> {
    this.busy = true;
    try {
      await this.cms.updateBusinessStatus(biz.id, { status, isVerified });
      this.snack.open(`Updated ${biz.name}.`, 'OK', { duration: 2500 });
      await this.loadAll(true);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async removeBusiness(biz: BusinessProfile): Promise<void> {
    if (typeof window !== 'undefined' && !window.confirm(`Delete "${biz.name}"?`)) return;
    this.busy = true;
    try {
      await this.cms.deleteBusiness(biz.id);
      this.snack.open(`Deleted ${biz.name}.`, 'OK', { duration: 2500 });
      await this.loadAll(true);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Delete failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async seedFestivals(): Promise<void> {
    this.busy = true;
    try {
      const res = await this.cms.seedGoaFestivals();
      this.snack.open(`Seeded ${res.seeded} Goa festivals.`, 'OK', { duration: 3000 });
      await this.loadAll(true);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Festival seed failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async updateListing(item: MarketplaceListing, status: 'active' | 'sold'): Promise<void> {
    this.busy = true;
    try {
      await this.cms.updateSeededMarketplaceStatus(item.id, status);
      this.snack.open(`Updated ${item.title} → ${status}.`, 'OK', { duration: 2500 });
      await this.loadAll(true);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async removeListing(item: MarketplaceListing): Promise<void> {
    if (typeof window !== 'undefined' && !window.confirm(`Delete "${item.title}"?`)) return;
    this.busy = true;
    try {
      await this.cms.deleteSeededMarketplaceListing(item.id);
      this.snack.open(`Deleted ${item.title}.`, 'OK', { duration: 2500 });
      await this.loadAll(true);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Delete failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
