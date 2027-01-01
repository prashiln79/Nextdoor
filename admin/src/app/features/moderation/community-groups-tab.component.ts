import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { AgGridAngular } from 'ag-grid-angular';
import type { ColDef, GridApi, GridReadyEvent } from 'ag-grid-community';
import {
  AdminActionButtonsCellComponent,
  AdminAutoGridHeightDirective,
  GOA_AG_GRID_THEME,
  GOA_DATE_FILTER_PARAMS,
  GOA_DEFAULT_COL_DEF,
  GOA_PAGINATION_PAGE_SIZE,
  GOA_PAGINATION_SIZE_SELECTOR,
  createGridPill,
  type AdminGridAction,
} from '../../shared/components/admin-ag-grid';
import { formatIndianDateTime } from '../../shared';
import { AdminDataService } from '../../core/firebase/admin-data.service';

interface AdminGroupRow {
  id: string;
  name: string;
  description: string;
  category: string;
  visibility: 'public' | 'private';
  status: 'active' | 'archived' | 'suspended';
  localityId: string;
  localitySnapshot?: { id?: string; name?: string; level?: string };
  memberCount: number;
  createdBy: string;
  createdAt: number;
  updatedAt: number;
}

interface AdminGroupMemberRow {
  userId: string;
  role: string;
  status: string;
  joinedAt: number;
}

@Component({
  selector: 'app-community-groups-tab',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSnackBarModule,
    AgGridAngular,
    AdminAutoGridHeightDirective,
  ],
  template: `
    <div class="groups-stack">
      <div class="table-toolbar">
        <mat-form-field appearance="outline" class="quick-filter">
          <mat-label>Search group name, locality, category, status, or creator</mat-label>
          <input
            matInput
            [(ngModel)]="quickFilter"
            (ngModelChange)="applyQuickFilter()"
            placeholder="Quick filter..."
          />
        </mat-form-field>
        <button mat-stroked-button type="button" (click)="resetFilters()">Reset Filters</button>
        <button
          mat-stroked-button
          color="primary"
          type="button"
          [disabled]="loading"
          (click)="loadGroups()"
        >
          {{ loading ? 'Refreshing…' : 'Refresh Groups' }}
        </button>
      </div>

      <ag-grid-angular
        class="groups-ag-grid"
        appAutoGridHeight
        [theme]="gridTheme"
        [rowData]="groups"
        [columnDefs]="colDefs"
        [defaultColDef]="defaultColDef"
        [pagination]="true"
        [paginationPageSize]="pageSize"
        [paginationPageSizeSelector]="pageSizeSelector"
        [rowHeight]="56"
        [headerHeight]="44"
        (gridReady)="onGridReady($event)"
        (rowDoubleClicked)="openInspector($event.data)"
      />
    </div>

    @if (selectedGroup; as grp) {
      <div class="drawer-backdrop" (click)="closeInspector()">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <h2>Manage Group · {{ grp.name }}</h2>
              <div class="muted">
                ID: <code>{{ grp.id }}</code> · Locality:
                <strong>{{ grp.localitySnapshot?.name || grp.localityId }}</strong> · Creator:
                <code>{{ grp.createdBy }}</code>
              </div>
            </div>
            <button mat-stroked-button type="button" (click)="closeInspector()">Close</button>
          </div>

          <div class="drawer-body groups-stack">
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Group Name</mat-label>
                <input matInput [(ngModel)]="editDraft.name" maxlength="100" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Category</mat-label>
                <mat-select [(ngModel)]="editDraft.category">
                  @for (cat of categories; track cat) {
                    <mat-option [value]="cat">{{ cat }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Visibility</mat-label>
                <mat-select [(ngModel)]="editDraft.visibility">
                  <mat-option value="public">public</mat-option>
                  <mat-option value="private">private</mat-option>
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Status</mat-label>
                <mat-select [(ngModel)]="editDraft.status">
                  <mat-option value="active">active</mat-option>
                  <mat-option value="suspended">suspended</mat-option>
                  <mat-option value="archived">archived</mat-option>
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Description / Guidelines</mat-label>
                <textarea matInput rows="3" [(ngModel)]="editDraft.description" maxlength="1000"></textarea>
              </mat-form-field>
            </div>

            <div class="members-box">
              <div class="members-head">
                <strong>Members ({{ members.length }})</strong>
                @if (loadingMembers) {
                  <span class="muted">Loading…</span>
                }
              </div>
              @if (!loadingMembers && members.length === 0) {
                <div class="muted">No member records found.</div>
              } @else {
                <div class="member-list">
                  @for (m of members; track m.userId) {
                    <div class="member-row">
                      <code>{{ m.userId }}</code>
                      <span class="pill">{{ m.role }}</span>
                      <span class="muted">{{ formatTime(m.joinedAt) }}</span>
                    </div>
                  }
                </div>
              }
            </div>

            <div class="action-row">
              <button
                mat-flat-button
                color="primary"
                type="button"
                [disabled]="saving || deleting"
                (click)="saveGroup()"
              >
                {{ saving ? 'Saving…' : 'Save Changes' }}
              </button>
              <button
                mat-stroked-button
                color="warn"
                type="button"
                [disabled]="saving || deleting"
                (click)="deleteGroup(grp)"
              >
                {{ deleting ? 'Deleting…' : 'Delete Group' }}
              </button>
            </div>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .groups-stack {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .table-toolbar {
        display: flex;
        flex-wrap: wrap;
        align-items: center;
        gap: 10px;
      }
      .quick-filter {
        flex: 1 1 320px;
        max-width: 520px;
      }
      .groups-ag-grid {
        width: 100%;
        min-height: 400px;
        display: block;
        border: 1px solid #dbe4de;
        border-radius: 10px;
        overflow: hidden;
      }
      :host ::ng-deep .groups-ag-grid .ag-header {
        background: #f1f7f3;
        border-bottom: 2px solid #cfe0d5;
      }
      :host ::ng-deep .groups-ag-grid .ag-header-cell {
        border-right: 1px solid #e2ece6;
        padding-left: 12px;
        padding-right: 12px;
      }
      :host ::ng-deep .groups-ag-grid .ag-header-cell-text {
        color: #14532d;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      :host ::ng-deep .groups-ag-grid .ag-floating-filter {
        background: #f8fbf9;
        border-right: 1px solid #e2ece6;
        padding-left: 10px;
        padding-right: 10px;
      }
      :host ::ng-deep .groups-ag-grid .ag-cell {
        display: flex;
        align-items: center;
      }
      .drawer-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.45);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1200;
        padding: 20px;
      }
      .drawer-modal {
        width: min(760px, 100%);
        max-height: 90vh;
        overflow: auto;
        background: #fff;
        border-radius: 16px;
        box-shadow: 0 24px 64px rgba(15, 23, 42, 0.24);
      }
      .drawer-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 16px;
        padding: 20px 24px 14px;
        border-bottom: 1px solid #e2e8f0;
      }
      .drawer-head h2 {
        margin: 0 0 4px;
        font-size: 20px;
      }
      .drawer-body {
        padding: 18px 24px 24px;
      }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 12px;
      }
      .span-2 {
        grid-column: 1 / -1;
      }
      .members-box {
        border: 1px solid #e2e8f0;
        border-radius: 12px;
        padding: 12px 14px;
        background: #f8fafc;
      }
      .members-head {
        display: flex;
        justify-content: space-between;
        align-items: center;
        margin-bottom: 8px;
      }
      .member-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
        max-height: 180px;
        overflow: auto;
      }
      .member-row {
        display: flex;
        align-items: center;
        gap: 10px;
        font-size: 13px;
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: #e2e8f0;
        color: #1e293b;
      }
      .action-row {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        padding-top: 12px;
        border-top: 1px solid #e2e8f0;
      }
      .muted {
        color: #64748b;
        font-size: 12px;
      }
    `,
  ],
})
export class CommunityGroupsTabComponent implements OnInit {
  private readonly adminData = inject(AdminDataService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly pageSize = GOA_PAGINATION_PAGE_SIZE;
  readonly pageSizeSelector = GOA_PAGINATION_SIZE_SELECTOR;
  readonly categories = [
    'community',
    'civic',
    'safety',
    'gardening',
    'sports',
    'parents',
    'culture',
  ];

  groups: AdminGroupRow[] = [];
  loading = false;
  quickFilter = '';
  private gridApi?: GridApi<AdminGroupRow>;

  selectedGroup: AdminGroupRow | null = null;
  editDraft = {
    name: '',
    description: '',
    category: 'community',
    visibility: 'public' as 'public' | 'private',
    status: 'active' as 'active' | 'archived' | 'suspended',
  };
  members: AdminGroupMemberRow[] = [];
  loadingMembers = false;
  saving = false;
  deleting = false;

  readonly colDefs: ColDef<AdminGroupRow>[] = [
    {
      field: 'name',
      headerName: 'Group Name',
      minWidth: 180,
      flex: 1.2,
      filter: 'agTextColumnFilter',
    },
    {
      field: 'description',
      headerName: 'Description',
      minWidth: 200,
      flex: 1.6,
      filter: 'agTextColumnFilter',
      valueFormatter: (p) => (p.value ? String(p.value) : '—'),
    },
    {
      headerName: 'Locality',
      width: 150,
      minWidth: 120,
      valueGetter: (p) => p.data?.localitySnapshot?.name || p.data?.localityId || 'Goa',
      filter: 'agTextColumnFilter',
    },
    {
      field: 'category',
      headerName: 'Category',
      width: 130,
      filter: 'agTextColumnFilter',
    },
    {
      field: 'visibility',
      headerName: 'Visibility',
      width: 115,
      filter: 'agTextColumnFilter',
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value || 'public', p.value === 'private' ? 'warn' : 'ok'),
    },
    {
      field: 'memberCount',
      headerName: 'Members',
      width: 105,
      filter: 'agNumberColumnFilter',
    },
    {
      field: 'status',
      headerName: 'Status',
      width: 115,
      filter: 'agTextColumnFilter',
      cellRenderer: (p: { value?: string }) => {
        const tone = p.value === 'active' ? 'ok' : p.value === 'suspended' ? 'err' : 'neutral';
        return createGridPill(p.value || 'active', tone);
      },
    },
    {
      field: 'updatedAt',
      headerName: 'Updated',
      width: 215,
      minWidth: 200,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => (p.value ? formatIndianDateTime(Number(p.value)) : '—'),
    },
    {
      headerName: 'Actions',
      width: 250,
      minWidth: 230,
      sortable: false,
      filter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (row: AdminGroupRow): AdminGridAction[] => [
          {
            label: 'Edit',
            tone: 'primary',
            onClick: () => void this.openInspector(row),
          },
          {
            label: row.status === 'suspended' ? 'Activate' : 'Suspend',
            onClick: () => void this.toggleSuspend(row),
          },
          {
            label: 'Delete',
            tone: 'warn',
            onClick: () => void this.deleteGroup(row),
          },
        ],
      },
    },
  ];

  ngOnInit(): void {
    void this.loadGroups();
  }

  onGridReady(event: GridReadyEvent<AdminGroupRow>): void {
    this.gridApi = event.api;
    if (this.quickFilter) {
      this.gridApi.setGridOption('quickFilterText', this.quickFilter);
    }
  }

  applyQuickFilter(): void {
    this.gridApi?.setGridOption('quickFilterText', this.quickFilter);
  }

  resetFilters(): void {
    this.quickFilter = '';
    this.gridApi?.setGridOption('quickFilterText', '');
    this.gridApi?.setFilterModel(null);
  }

  formatTime(ts: number): string {
    return ts ? formatIndianDateTime(ts) : '—';
  }

  async loadGroups(opts?: { silent?: boolean }): Promise<void> {
    if (!opts?.silent) this.loading = true;
    try {
      this.groups = await this.adminData.fetchGroupsForAdmin(250);
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Failed to load groups.',
        'Dismiss',
        { duration: 4000 }
      );
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async openInspector(row: AdminGroupRow | undefined): Promise<void> {
    if (!row) return;
    this.selectedGroup = row;
    this.editDraft = {
      name: row.name,
      description: row.description,
      category: row.category,
      visibility: row.visibility,
      status: row.status,
    };
    this.members = [];
    this.loadingMembers = true;
    try {
      this.members = await this.adminData.fetchGroupMembersForAdmin(row.id);
    } catch {
      this.members = [];
    } finally {
      this.loadingMembers = false;
      this.cdr.detectChanges();
    }
  }

  closeInspector(): void {
    if (this.saving || this.deleting) return;
    this.selectedGroup = null;
  }

  async toggleSuspend(row: AdminGroupRow): Promise<void> {
    const nextStatus = row.status === 'suspended' ? 'active' : 'suspended';
    try {
      await this.adminData.updateGroupForAdmin(row.id, {
        name: row.name,
        description: row.description,
        category: row.category,
        visibility: row.visibility,
        status: nextStatus,
      });
      this.snack.open(`Group "${row.name}" set to ${nextStatus}.`, 'OK', { duration: 2500 });
      await this.loadGroups({ silent: true });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not update group status.',
        'Dismiss',
        { duration: 4000 }
      );
    }
  }

  async saveGroup(): Promise<void> {
    if (!this.selectedGroup) return;
    if (this.editDraft.name.trim().length < 2) {
      this.snack.open('Group name must be at least 2 characters.', 'Dismiss', { duration: 3000 });
      return;
    }
    this.saving = true;
    try {
      await this.adminData.updateGroupForAdmin(this.selectedGroup.id, this.editDraft);
      this.snack.open('Group updated.', 'OK', { duration: 2500 });
      this.selectedGroup = null;
      await this.loadGroups({ silent: true });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not save group.',
        'Dismiss',
        { duration: 4000 }
      );
    } finally {
      this.saving = false;
    }
  }

  async deleteGroup(row: AdminGroupRow): Promise<void> {
    const ok = window.confirm(`Delete group "${row.name}" permanently?`);
    if (!ok) return;
    this.deleting = true;
    try {
      await this.adminData.deleteGroupForAdmin(row.id, row.name);
      this.snack.open(`Deleted group "${row.name}".`, 'OK', { duration: 2500 });
      this.selectedGroup = null;
      await this.loadGroups({ silent: true });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not delete group.',
        'Dismiss',
        { duration: 4000 }
      );
    } finally {
      this.deleting = false;
    }
  }
}
