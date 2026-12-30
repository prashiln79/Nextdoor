import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AgGridAngular } from 'ag-grid-angular';
import type {
  ColDef,
  GetRowIdParams,
  GridApi,
  GridReadyEvent,
  RowSelectionOptions,
  SelectionChangedEvent,
} from 'ag-grid-community';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressBarModule } from '@angular/material/progress-bar';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  BUSINESS_CATEGORIES,
  MARKETPLACE_CATEGORIES,
  formatBusinessRatingText,
  getBusinessCategoryLabel,
  type BusinessCategory,
  type BusinessProfile,
  type MarketplaceCategory,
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
              @if (selectedBusinessIds.length > 0) {
                <button
                  mat-stroked-button
                  color="accent"
                  type="button"
                  [disabled]="busy"
                  (click)="bulkSuspendSelectedBusinesses()"
                >
                  {{ busy ? 'Working…' : 'Bulk Suspend (' + selectedBusinessIds.length + ')' }}
                </button>
                <button
                  mat-flat-button
                  color="warn"
                  type="button"
                  [disabled]="busy"
                  (click)="bulkDeleteSelectedBusinesses()"
                >
                  {{ busy ? 'Working…' : 'Bulk Delete (' + selectedBusinessIds.length + ')' }}
                </button>
                <button
                  mat-stroked-button
                  type="button"
                  [disabled]="busy"
                  (click)="clearBusinessSelection()"
                >
                  Clear
                </button>
              }
            </div>
            <ag-grid-angular
              class="cms-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="businesses"
              [columnDefs]="businessColDefs"
              [defaultColDef]="defaultColDef"
              [rowSelection]="bizRowSelectionConfig"
              [getRowId]="getBusinessRowId"
              [pagination]="true"
              [paginationPageSize]="pageSize"
              [paginationPageSizeSelector]="pageSizeSelector"
              [rowHeight]="56"
              [headerHeight]="44"
              (gridReady)="onGridReady('businesses', $event)"
              (selectionChanged)="onBusinessSelectionChanged($event)"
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

    <!-- Edit Local Fave Modal -->
    @if (editingBusiness; as biz) {
      <div class="drawer-backdrop" (click)="editingBusiness = null">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <h2>Edit Local Fave</h2>
              <div class="muted"><code>{{ biz.id }}</code></div>
            </div>
            <button mat-stroked-button type="button" (click)="editingBusiness = null">Close</button>
          </div>
          <div class="drawer-body stack">
            <div class="form-grid">
              <label class="field-lbl">
                <span>Business / Place Name</span>
                <input class="ctrl" [(ngModel)]="bizDraft.name" maxlength="140" />
              </label>
              <label class="field-lbl">
                <span>Category</span>
                <select class="ctrl" [(ngModel)]="bizDraft.category">
                  @for (cat of businessCategories; track cat) {
                    <option [value]="cat">{{ formatBizCategory(cat) }}</option>
                  }
                </select>
              </label>
              <label class="field-lbl">
                <span>Status</span>
                <select class="ctrl" [(ngModel)]="bizDraft.status">
                  <option value="active">active</option>
                  <option value="pending">pending</option>
                  <option value="suspended">suspended</option>
                </select>
              </label>
              <label class="field-lbl">
                <span>Service Area</span>
                <input class="ctrl" [(ngModel)]="bizDraft.serviceAreaText" maxlength="120" />
              </label>
              <label class="field-lbl">
                <span>Address</span>
                <input class="ctrl" [(ngModel)]="bizDraft.address" maxlength="300" />
              </label>
              <label class="field-lbl">
                <span>Opening Hours</span>
                <input class="ctrl" [(ngModel)]="bizDraft.openingHours" maxlength="200" />
              </label>
              <label class="field-lbl">
                <span>Contact Phone</span>
                <input class="ctrl" [(ngModel)]="bizDraft.contactPhone" maxlength="40" />
              </label>
              <label class="field-lbl">
                <span>Website URL</span>
                <input class="ctrl" [(ngModel)]="bizDraft.websiteUrl" maxlength="400" />
              </label>
            </div>
            <label class="field-lbl">
              <span>Description</span>
              <textarea class="ctrl" rows="3" [(ngModel)]="bizDraft.description" maxlength="2000"></textarea>
            </label>
            <label class="chk-row">
              <input type="checkbox" [(ngModel)]="bizDraft.isVerified" />
              <span>Verified badge enabled</span>
            </label>
          </div>
          <div class="drawer-foot">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="savingEdit || !bizDraft.name.trim()"
              (click)="saveBusinessEdit()"
            >
              {{ savingEdit ? 'Saving…' : 'Save Changes' }}
            </button>
            <button mat-stroked-button type="button" (click)="editingBusiness = null">Cancel</button>
          </div>
        </div>
      </div>
    }

    <!-- Edit Event Modal -->
    @if (editingEvent; as evt) {
      <div class="drawer-backdrop" (click)="editingEvent = null">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <h2>Edit Event / Festival</h2>
              <div class="muted"><code>{{ evt['id'] }}</code></div>
            </div>
            <button mat-stroked-button type="button" (click)="editingEvent = null">Close</button>
          </div>
          <div class="drawer-body stack">
            <div class="form-grid">
              <label class="field-lbl">
                <span>Event Name</span>
                <input class="ctrl" [(ngModel)]="eventDraft.name" maxlength="160" />
              </label>
              <label class="field-lbl">
                <span>Category</span>
                <input class="ctrl" [(ngModel)]="eventDraft.category" />
              </label>
              <label class="field-lbl">
                <span>Recurrence Pattern</span>
                <input class="ctrl" [(ngModel)]="eventDraft.recurrencePattern" placeholder="annual / one_time / monthly" />
              </label>
              <label class="field-lbl">
                <span>Typical Month (1–12)</span>
                <input class="ctrl" type="number" min="1" max="12" [(ngModel)]="eventDraft.typicalMonth" />
              </label>
            </div>
            <label class="field-lbl">
              <span>Description</span>
              <textarea class="ctrl" rows="4" [(ngModel)]="eventDraft.description" maxlength="2500"></textarea>
            </label>
          </div>
          <div class="drawer-foot">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="savingEdit || !eventDraft.name.trim()"
              (click)="saveEventEdit()"
            >
              {{ savingEdit ? 'Saving…' : 'Save Changes' }}
            </button>
            <button mat-stroked-button type="button" (click)="editingEvent = null">Cancel</button>
          </div>
        </div>
      </div>
    }

    <!-- Edit Marketplace Listing Modal -->
    @if (editingListing; as item) {
      <div class="drawer-backdrop" (click)="editingListing = null">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <h2>Edit Marketplace Listing</h2>
              <div class="muted"><code>{{ item.id }}</code></div>
            </div>
            <button mat-stroked-button type="button" (click)="editingListing = null">Close</button>
          </div>
          <div class="drawer-body stack">
            <div class="form-grid">
              <label class="field-lbl">
                <span>Listing Title</span>
                <input class="ctrl" [(ngModel)]="listingDraft.title" maxlength="140" />
              </label>
              <label class="field-lbl">
                <span>Category</span>
                <select class="ctrl" [(ngModel)]="listingDraft.category">
                  @for (cat of marketplaceCategories; track cat) {
                    <option [value]="cat">{{ cat }}</option>
                  }
                </select>
              </label>
              <label class="field-lbl">
                <span>Status</span>
                <select class="ctrl" [(ngModel)]="listingDraft.status">
                  <option value="active">active</option>
                  <option value="reserved">reserved</option>
                  <option value="sold">sold</option>
                  <option value="removed">removed</option>
                </select>
              </label>
              <label class="field-lbl">
                <span>Price (INR ₹)</span>
                <input class="ctrl" type="number" min="0" [disabled]="listingDraft.isFree" [(ngModel)]="listingDraft.priceInr" />
              </label>
            </div>
            <label class="chk-row">
              <input type="checkbox" [(ngModel)]="listingDraft.isFree" />
              <span>Free item (₹0)</span>
            </label>
            <label class="field-lbl">
              <span>Description</span>
              <textarea class="ctrl" rows="3" [(ngModel)]="listingDraft.description" maxlength="2000"></textarea>
            </label>
          </div>
          <div class="drawer-foot">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="savingEdit || !listingDraft.title.trim()"
              (click)="saveListingEdit()"
            >
              {{ savingEdit ? 'Saving…' : 'Save Changes' }}
            </button>
            <button mat-stroked-button type="button" (click)="editingListing = null">Cancel</button>
          </div>
        </div>
      </div>
    }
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
      .drawer-backdrop {
        position: fixed;
        inset: 0;
        z-index: 950;
        background: rgba(15, 23, 42, 0.48);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }
      .drawer-modal {
        width: min(680px, 100%);
        max-height: 90vh;
        background: #ffffff;
        border-radius: 14px;
        box-shadow: 0 24px 64px rgba(15, 23, 42, 0.28);
        display: flex;
        flex-direction: column;
        overflow: hidden;
      }
      .drawer-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        padding: 16px 22px;
        border-bottom: 1px solid #e2e8f0;
      }
      .drawer-head h2 {
        margin: 0;
        font-size: 18px;
      }
      .drawer-body {
        padding: 18px 22px;
        overflow-y: auto;
      }
      .drawer-foot {
        display: flex;
        justify-content: flex-end;
        gap: 10px;
        padding: 14px 22px;
        border-top: 1px solid #e2e8f0;
        background: #f8fafc;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 12px;
      }
      .field-lbl {
        display: flex;
        flex-direction: column;
        gap: 4px;
        font-size: 12px;
        font-weight: 600;
        color: #334155;
      }
      .ctrl {
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        padding: 8px 10px;
        font-size: 13.5px;
        color: #0f172a;
        background: #ffffff;
        font-family: inherit;
      }
      .ctrl:focus {
        outline: none;
        border-color: #16834a;
      }
      .chk-row {
        display: inline-flex;
        align-items: center;
        gap: 8px;
        font-size: 13px;
        color: #1e293b;
        cursor: pointer;
      }
      .muted {
        font-size: 12px;
        color: #64748b;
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
  busyActionKey: string | null = null;
  quickFilters = {
    content: '',
    businesses: '',
    events: '',
    marketplace: '',
  };

  contentItems: Record<string, unknown>[] = [];
  businesses: BusinessProfile[] = [];
  selectedBusinessIds: string[] = [];
  readonly bizRowSelectionConfig: RowSelectionOptions = {
    mode: 'multiRow',
    selectAll: 'filtered',
    checkboxes: true,
    headerCheckbox: true,
    enableClickSelection: false,
  };
  readonly getBusinessRowId = (params: GetRowIdParams<BusinessProfile>) => params.data.id;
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
      width: 560,
      minWidth: 500,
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
              label: this.busyActionKey === `${item['id']}:archived` ? 'Archiving…' : 'Archive',
              disabled: this.busy,
              loading: this.busyActionKey === `${item['id']}:archived`,
              onClick: () => void this.transition(item, 'archived', false),
            });
          }
          if (String(item['contentType'] ?? '') !== 'public_alert') {
            actions.push({
              label: 'To Alert',
              disabled: this.busy,
              onClick: () => void this.convertToAlert(item),
            });
          }
          actions.push({
            label: 'Delete',
            tone: 'warn',
            disabled: this.busy,
            onClick: () => void this.deleteContentItem(item),
          });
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
      width: 440,
      minWidth: 400,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (biz: BusinessProfile): AdminGridAction[] => [
          {
            label: 'Edit',
            tone: 'primary',
            disabled: this.busy,
            onClick: () => this.openBusinessEdit(biz),
          },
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
      width: 340,
      minWidth: 300,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (evt: Record<string, unknown>): AdminGridAction[] => [
          {
            label: 'Edit',
            tone: 'primary',
            onClick: () => this.openEventEdit(evt),
          },
          {
            label: 'Open Calendar',
            routerLink: ['/dashboard/cms/events'],
          },
          {
            label: 'Delete',
            tone: 'warn',
            disabled: this.busy,
            onClick: () => void this.deleteEventItem(evt),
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
      width: 360,
      minWidth: 330,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (item: MarketplaceListing): AdminGridAction[] => [
          {
            label: 'Edit',
            tone: 'primary',
            disabled: this.busy,
            onClick: () => this.openListingEdit(item),
          },
          {
            label: item.status === 'active' ? 'Mark Sold' : 'Activate',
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

  onBusinessSelectionChanged(event: SelectionChangedEvent<BusinessProfile>): void {
    this.selectedBusinessIds = event.api
      .getSelectedRows()
      .map((row) => row.id)
      .filter(Boolean);
    this.cdr.detectChanges();
  }

  clearBusinessSelection(): void {
    this.gridApis.businesses?.deselectAll();
    this.selectedBusinessIds = [];
    this.cdr.detectChanges();
  }

  async bulkSuspendSelectedBusinesses(): Promise<void> {
    const ids = [...this.selectedBusinessIds];
    if (ids.length === 0 || this.busy) return;
    const confirmed = window.confirm(
      `Suspend ${ids.length} selected Local Fave business${ids.length === 1 ? '' : 'es'}? They will be hidden from users.`
    );
    if (!confirmed) return;
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const count = await this.cms.bulkUpdateBusinessStatus(ids, 'suspended');
      const updatedSet = new Set(ids);
      const now = Date.now();
      this.businesses = this.businesses.map((b) =>
        updatedSet.has(b.id) ? { ...b, status: 'suspended', updatedAt: now } : b
      );
      this.selectedBusinessIds = [];
      this.gridApis.businesses?.deselectAll();
      this.snack.open(
        `Suspended ${count} Local Fave business${count === 1 ? '' : 'es'}.`,
        'Close',
        { duration: 3000 }
      );
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Bulk suspend failed.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async bulkDeleteSelectedBusinesses(): Promise<void> {
    const ids = [...this.selectedBusinessIds];
    if (ids.length === 0 || this.busy) return;
    const confirmed = window.confirm(
      `Permanently delete ${ids.length} selected Local Fave business${ids.length === 1 ? '' : 'es'}? This cannot be undone.`
    );
    if (!confirmed) return;
    this.busy = true;
    this.cdr.detectChanges();
    try {
      const deletedCount = await this.cms.bulkDeleteBusinesses(ids);
      const deletedSet = new Set(ids);
      this.businesses = this.businesses.filter((b) => !deletedSet.has(b.id));
      this.selectedBusinessIds = [];
      this.gridApis.businesses?.deselectAll();
      this.snack.open(
        `Deleted ${deletedCount} Local Fave business${deletedCount === 1 ? '' : 'es'}.`,
        'Close',
        { duration: 3000 }
      );
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Bulk delete failed.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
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
    this.busyActionKey = `${id}:${targetState}`;
    this.gridApis.content?.refreshCells({ columns: ['actions'], force: true });
    this.cdr.detectChanges();
    try {
      const res = await this.cms.transitionContent(id, { targetState, verifyNow });
      const warning = typeof res['syncWarning'] === 'string' ? ` (${res['syncWarning']})` : '';
      this.snack.open(`Updated to ${targetState}.${warning}`, 'OK', { duration: warning ? 5500 : 3000 });
      await this.loadAll(true);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Transition failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.busyActionKey = null;
      this.gridApis.content?.refreshCells({ columns: ['actions'], force: true });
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

  readonly businessCategories = BUSINESS_CATEGORIES;
  readonly marketplaceCategories = MARKETPLACE_CATEGORIES;
  savingEdit = false;

  editingBusiness: BusinessProfile | null = null;
  bizDraft = {
    name: '',
    category: 'restaurants' as BusinessCategory,
    description: '',
    address: '',
    serviceAreaText: '',
    openingHours: '',
    contactPhone: '',
    websiteUrl: '',
    status: 'active' as 'pending' | 'active' | 'suspended',
    isVerified: false,
  };

  editingEvent: Record<string, unknown> | null = null;
  eventDraft = {
    name: '',
    category: '',
    description: '',
    recurrencePattern: '',
    typicalMonth: null as number | null,
  };

  editingListing: MarketplaceListing | null = null;
  listingDraft = {
    title: '',
    category: 'furniture' as MarketplaceCategory,
    description: '',
    priceInr: 0,
    isFree: false,
    status: 'active' as 'active' | 'reserved' | 'sold' | 'removed',
  };

  formatBizCategory(cat: BusinessCategory): string {
    return getBusinessCategoryLabel(cat);
  }

  openBusinessEdit(biz: BusinessProfile): void {
    this.editingBusiness = biz;
    this.bizDraft = {
      name: biz.name || '',
      category: biz.category,
      description: biz.description || '',
      address: biz.address || '',
      serviceAreaText: biz.serviceAreaText || '',
      openingHours: biz.openingHours || '',
      contactPhone: biz.contactPhone || '',
      websiteUrl: biz.websiteUrl || '',
      status: biz.status,
      isVerified: Boolean(biz.isVerified),
    };
  }

  async saveBusinessEdit(): Promise<void> {
    const biz = this.editingBusiness;
    if (!biz || this.savingEdit || !this.bizDraft.name.trim()) return;
    this.savingEdit = true;
    try {
      await this.cms.updateBusinessDetails(biz.id, {
        ...this.bizDraft,
        address: this.bizDraft.address || null,
        openingHours: this.bizDraft.openingHours || null,
        contactPhone: this.bizDraft.contactPhone || null,
        websiteUrl: this.bizDraft.websiteUrl || null,
      });
      this.businesses = this.businesses.map((b) =>
        b.id === biz.id
          ? {
              ...b,
              name: this.bizDraft.name.trim(),
              category: this.bizDraft.category,
              description: this.bizDraft.description.trim(),
              address: this.bizDraft.address.trim() || null,
              serviceAreaText: this.bizDraft.serviceAreaText.trim(),
              openingHours: this.bizDraft.openingHours.trim() || null,
              contactPhone: this.bizDraft.contactPhone.trim() || null,
              websiteUrl: this.bizDraft.websiteUrl.trim() || null,
              status: this.bizDraft.status,
              isVerified: this.bizDraft.isVerified,
              updatedAt: Date.now(),
            }
          : b
      );
      this.editingBusiness = null;
      this.snack.open(`Updated ${this.bizDraft.name.trim()}.`, 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', { duration: 4000 });
    } finally {
      this.savingEdit = false;
      this.cdr.detectChanges();
    }
  }

  openEventEdit(evt: Record<string, unknown>): void {
    this.editingEvent = evt;
    this.eventDraft = {
      name: String(evt['name'] ?? evt['title'] ?? ''),
      category: String(evt['category'] ?? ''),
      description: String(evt['description'] ?? ''),
      recurrencePattern: String(evt['recurrencePattern'] ?? ''),
      typicalMonth: Number(evt['typicalMonth']) || null,
    };
  }

  async saveEventEdit(): Promise<void> {
    const evt = this.editingEvent;
    const id = String(evt?.['id'] ?? '');
    if (!evt || !id || this.savingEdit || !this.eventDraft.name.trim()) return;
    this.savingEdit = true;
    try {
      await this.cms.updateCmsEventDetails(id, this.eventDraft);
      this.eventSeries = this.eventSeries.map((item) =>
        String(item['id'] ?? '') === id
          ? {
              ...item,
              name: this.eventDraft.name.trim(),
              title: this.eventDraft.name.trim(),
              category: this.eventDraft.category.trim(),
              description: this.eventDraft.description.trim(),
              recurrencePattern: this.eventDraft.recurrencePattern.trim(),
              typicalMonth: this.eventDraft.typicalMonth,
              updatedAt: Date.now(),
            }
          : item
      );
      this.editingEvent = null;
      this.snack.open(`Updated ${this.eventDraft.name.trim()}.`, 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', { duration: 4000 });
    } finally {
      this.savingEdit = false;
      this.cdr.detectChanges();
    }
  }

  openListingEdit(item: MarketplaceListing): void {
    this.editingListing = item;
    this.listingDraft = {
      title: item.title || '',
      category: item.category,
      description: item.description || '',
      priceInr: item.priceInr ?? 0,
      isFree: Boolean(item.isFree),
      status: item.status as 'active' | 'reserved' | 'sold' | 'removed',
    };
  }

  async saveListingEdit(): Promise<void> {
    const item = this.editingListing;
    if (!item || this.savingEdit || !this.listingDraft.title.trim()) return;
    this.savingEdit = true;
    try {
      await this.cms.updateSeededMarketplaceDetails(item.id, this.listingDraft);
      this.marketplaceListings = this.marketplaceListings.map((l) =>
        l.id === item.id
          ? {
              ...l,
              title: this.listingDraft.title.trim(),
              category: this.listingDraft.category,
              description: this.listingDraft.description.trim(),
              priceInr: this.listingDraft.isFree ? 0 : Math.max(0, Math.round(this.listingDraft.priceInr)),
              isFree: this.listingDraft.isFree,
              status: this.listingDraft.status,
              updatedAt: Date.now(),
            }
          : l
      );
      this.editingListing = null;
      this.snack.open(`Updated ${this.listingDraft.title.trim()}.`, 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Update failed', 'Close', { duration: 4000 });
    } finally {
      this.savingEdit = false;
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

  async convertToAlert(item: Record<string, unknown>): Promise<void> {
    const id = String(item['id'] ?? '').trim();
    const title = String(item['title'] ?? id);
    if (!id) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Convert "${title}" into an active Local Alert (visible for 7 days)?`)
    ) {
      return;
    }
    this.busy = true;
    try {
      await this.cms.convertCmsContentToAlert(item);
      this.contentItems = this.contentItems.map((row) =>
        String(row['id'] ?? '') === id
          ? { ...row, contentType: 'public_alert', updatedAt: Date.now() }
          : row
      );
      this.snack.open(`Converted "${title}" to an active Local Alert.`, 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Convert to alert failed',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async deleteContentItem(item: Record<string, unknown>): Promise<void> {
    const id = String(item['id'] ?? '').trim();
    const title = String(item['title'] ?? id);
    if (!id) return;
    if (
      typeof window !== 'undefined' &&
      !window.confirm(`Delete "${title}" and its feed projection(s)? This cannot be undone.`)
    ) {
      return;
    }
    this.busy = true;
    try {
      await this.cms.deleteCmsContent(id);
      this.contentItems = this.contentItems.filter((row) => String(row['id'] ?? '') !== id);
      this.snack.open(`Deleted "${title}".`, 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Delete failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async deleteEventItem(evt: Record<string, unknown>): Promise<void> {
    const id = String(evt['id'] ?? '').trim();
    const name = String(evt['name'] ?? evt['title'] ?? id);
    if (!id) return;
    if (typeof window !== 'undefined' && !window.confirm(`Delete event "${name}"? This cannot be undone.`)) {
      return;
    }
    this.busy = true;
    try {
      await this.cms.deleteCmsEventSeries(id);
      this.eventSeries = this.eventSeries.filter((row) => String(row['id'] ?? '') !== id);
      this.snack.open(`Deleted "${name}".`, 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Delete failed', 'Close', { duration: 4000 });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
