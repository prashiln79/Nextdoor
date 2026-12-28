import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { AgGridAngular } from 'ag-grid-angular';
import type { ColDef, GridApi, GridReadyEvent } from 'ag-grid-community';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatProgressSpinnerModule } from '@angular/material/progress-spinner';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  formatIndianDateTime,
  type BusinessClaimRequest,
  type BusinessProfile,
  type UserPublic,
  type UserRole,
  type VerificationRequest,
} from '../../shared';
import {
  AdminActionButtonsCellComponent,
  AdminAutoGridHeightDirective,
  AdminSelectCellComponent,
  GOA_AG_GRID_THEME,
  GOA_DATE_FILTER_PARAMS,
  GOA_DEFAULT_COL_DEF,
  GOA_PAGINATION_PAGE_SIZE,
  GOA_PAGINATION_SIZE_SELECTOR,
  createGridPill,
  type AdminGridAction,
  type AdminSelectOption,
} from '../../shared/components/admin-ag-grid';
import { AdminDataService } from '../../core/firebase/admin-data.service';
import { FirebaseService } from '../../core/firebase/firebase.service';

type UserFilterChip = 'all' | 'active' | 'suspended' | 'inactive_30d' | 'staff' | 'verified';

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

@Component({
  selector: 'app-users-verification',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatTabsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatIconModule,
    MatInputModule,
    MatProgressSpinnerModule,
    MatSelectModule,
    MatSnackBarModule,
    AgGridAngular,
    AdminAutoGridHeightDirective,
  ],
  template: `
    <div class="page-head">
      <div>
        <h1>Users, Verifications &amp; Role Access</h1>
        <p class="muted-sub">
          Review resident proofs, manage user roles &amp; suspensions, and verify business claims.
        </p>
      </div>
      <button mat-stroked-button type="button" (click)="loadAll()" [disabled]="loading">
        <mat-icon>{{ loading ? 'hourglass_top' : 'refresh' }}</mat-icon>
        {{ loading ? 'Refreshing…' : 'Refresh' }}
      </button>
    </div>

    @if (loading && users.length === 0) {
      <div class="center-pad"><mat-spinner diameter="32"></mat-spinner></div>
    } @else {
      <mat-tab-group>
        <mat-tab label="Verification Queue ({{ pendingVerificationsCount }})">
          <div class="tab-body">
            @if (verifications.length === 0) {
              <mat-card class="panel">No verification requests submitted yet.</mat-card>
            } @else {
              <div class="stack">
                @for (req of verifications; track req.id) {
                  <mat-card class="panel">
                    <div class="row-between">
                      <div>
                        <span class="pill">{{ req.type | uppercase }}</span>
                        <span class="pill status-{{ req.status }}">{{ req.status | uppercase }}</span>
                        <strong>User: {{ req.userId }}</strong>
                        <div class="muted">
                          Locality: <code>{{ req.localityId }}</code> · Submitted
                          {{ formatTime(req.createdAt) }}
                        </div>
                        @if (req.notes) {
                          <p class="notes">Notes: {{ req.notes }}</p>
                        }
                      </div>
                      <div class="proof-actions">
                        @for (key of req.proofObjectKeys; track key; let i = $index) {
                          <button
                            mat-stroked-button
                            type="button"
                            (click)="openSignedProof(key)"
                          >
                            View Proof #{{ i + 1 }} (Private R2)
                          </button>
                        }
                      </div>
                    </div>

                    @if (req.status === 'pending') {
                      <div class="decision-row">
                        <mat-form-field appearance="outline" class="note-input">
                          <mat-label>Review note / rejection reason</mat-label>
                          <input
                            matInput
                            [(ngModel)]="decisionNotes[req.id]"
                            placeholder="Verified electricity bill / address mismatch"
                          />
                        </mat-form-field>
                        <button
                          mat-flat-button
                          color="primary"
                          type="button"
                          (click)="decideVerification(req, true)"
                        >
                          Approve &amp; Grant Claims
                        </button>
                        <button
                          mat-stroked-button
                          color="warn"
                          type="button"
                          (click)="decideVerification(req, false)"
                        >
                          Reject
                        </button>
                      </div>
                    }
                  </mat-card>
                }
              </div>
            }
          </div>
        </mat-tab>

        <mat-tab label="Users &amp; Staff Claims ({{ users.length }})">
          <div class="tab-body stack">
            <!-- Quick Filter Chips -->
            <div class="kpi-chip-row">
              <button
                type="button"
                class="kpi-chip"
                [class.active]="userChip === 'all'"
                (click)="setUserChip('all')"
              >
                All Users <strong>{{ users.length }}</strong>
              </button>
              <button
                type="button"
                class="kpi-chip ok"
                [class.active]="userChip === 'active'"
                (click)="setUserChip('active')"
              >
                Active <strong>{{ activeUsersCount }}</strong>
              </button>
              <button
                type="button"
                class="kpi-chip warn"
                [class.active]="userChip === 'suspended'"
                (click)="setUserChip('suspended')"
              >
                Suspended <strong>{{ suspendedUsersCount }}</strong>
              </button>
              <button
                type="button"
                class="kpi-chip err"
                [class.active]="userChip === 'inactive_30d'"
                (click)="setUserChip('inactive_30d')"
              >
                Inactive 30d+ <strong>{{ inactive30dUsersCount }}</strong>
              </button>
              <button
                type="button"
                class="kpi-chip info"
                [class.active]="userChip === 'staff'"
                (click)="setUserChip('staff')"
              >
                Staff (Admin / Mod) <strong>{{ staffUsersCount }}</strong>
              </button>
              <button
                type="button"
                class="kpi-chip ok"
                [class.active]="userChip === 'verified'"
                (click)="setUserChip('verified')"
              >
                Verified <strong>{{ verifiedUsersCount }}</strong>
              </button>
            </div>

            <!-- AG Grid Toolbar -->
            <div class="table-toolbar">
              <input
                type="search"
                class="grid-quick-input"
                [(ngModel)]="userQuickFilter"
                (ngModelChange)="onQuickFilter('users', $event)"
                placeholder="Search display name, @handle, UID, locality, role, or badge..."
              />
              <span class="muted small-meta">
                Showing <strong>{{ filteredUsers.length }}</strong> of
                <strong>{{ users.length }}</strong> users
              </span>
              <button mat-stroked-button type="button" (click)="resetFilter('users')">
                Reset Filters
              </button>
            </div>

            <ag-grid-angular
              class="users-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="filteredUsers"
              [columnDefs]="userColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="pageSize"
              [paginationPageSizeSelector]="pageSizeSelector"
              [rowHeight]="60"
              [headerHeight]="44"
              (gridReady)="onGridReady('users', $event)"
            ></ag-grid-angular>
          </div>
        </mat-tab>

        <mat-tab label="Business Claims &amp; Verification ({{ pendingClaimsCount }})">
          <div class="tab-body stack">
            @for (claim of businessClaims; track claim.id) {
              <mat-card class="panel">
                <div class="row-between">
                  <div>
                    <span class="pill">{{ claim.relationship }}</span>
                    <span class="pill status-{{ claim.status }}">{{ claim.status | uppercase }}</span>
                    <strong>{{ claim.businessName }}</strong>
                    <div class="muted">
                      Claimant: <code>{{ claim.claimantUserId }}</code> ({{ claim.claimantSnapshot.displayName }}) ·
                      Submitted {{ formatTime(claim.createdAt) }}
                    </div>
                    @if (claim.businessEmail || claim.businessPhone) {
                      <div class="muted">
                        Private contact: {{ claim.businessPhone || '—' }} · {{ claim.businessEmail || '—' }}
                      </div>
                    }
                    @if (claim.notes) {
                      <p class="notes">{{ claim.notes }}</p>
                    }
                  </div>
                  <div class="proof-actions">
                    @for (key of claim.proofObjectKeys; track key; let i = $index) {
                      <button mat-stroked-button type="button" (click)="openSignedProof(key)">
                        View Claim Proof #{{ i + 1 }}
                      </button>
                    }
                  </div>
                </div>
                @if (claim.status === 'pending' || claim.status === 'under_review') {
                  <div class="decision-row">
                    <mat-form-field appearance="outline" class="note-input">
                      <mat-label>Audit note / rejection reason</mat-label>
                      <input matInput [(ngModel)]="claimNotes[claim.id]" placeholder="Verified GST/shop license" />
                    </mat-form-field>
                    <button mat-flat-button color="primary" type="button" (click)="decideClaim(claim, true, true)">
                      Approve &amp; Verify Business
                    </button>
                    <button mat-stroked-button color="primary" type="button" (click)="decideClaim(claim, true, false)">
                      Approve Ownership Only
                    </button>
                    <button mat-stroked-button color="warn" type="button" (click)="decideClaim(claim, false, false)">
                      Reject
                    </button>
                  </div>
                }
              </mat-card>
            } @empty {
              <mat-card class="panel">No business ownership claims submitted yet.</mat-card>
            }

            <div class="table-toolbar" style="margin-top: 8px;">
              <h3 style="margin: 0;">Business Directory Governance ({{ adminBusinesses.length }})</h3>
              <input
                type="search"
                class="grid-quick-input"
                [(ngModel)]="bizQuickFilter"
                (ngModelChange)="onQuickFilter('biz', $event)"
                placeholder="Search businesses by name, category, locality, or owner UID..."
              />
              <button mat-stroked-button type="button" (click)="resetFilter('biz')">
                Reset Filters
              </button>
            </div>
            <ag-grid-angular
              class="users-ag-grid"
              appAutoGridHeight
              [theme]="gridTheme"
              [rowData]="adminBusinesses"
              [columnDefs]="businessColDefs"
              [defaultColDef]="defaultColDef"
              [pagination]="true"
              [paginationPageSize]="pageSize"
              [paginationPageSizeSelector]="pageSizeSelector"
              [rowHeight]="54"
              [headerHeight]="44"
              (gridReady)="onGridReady('biz', $event)"
            ></ag-grid-angular>
          </div>
        </mat-tab>
      </mat-tab-group>
    }

    <!-- Centered User Inspector Modal -->
    @if (selectedUser; as u) {
      <div class="drawer-backdrop" (click)="selectedUser = null">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <h2>{{ u.displayName }} <span class="muted">&#64;{{ u.handle }}</span></h2>
              <div class="muted"><code>{{ u.id }}</code></div>
            </div>
            <button mat-stroked-button type="button" (click)="selectedUser = null">Close</button>
          </div>
          <div class="drawer-body stack">
            <div class="meta-grid">
              <div class="meta-card">
                <div class="meta-label">Account Status</div>
                <span class="pill" [class.ok]="u.accountStatus === 'active'">
                  {{ u.accountStatus | uppercase }}
                </span>
              </div>
              <div class="meta-card">
                <div class="meta-label">Current Role</div>
                <span class="pill">{{ u.role | uppercase }}</span>
              </div>
              <div class="meta-card">
                <div class="meta-label">Home Locality</div>
                <div>{{ u.homeLocalitySnapshot?.name || 'Unset' }}</div>
              </div>
              <div class="meta-card">
                <div class="meta-label">Joined</div>
                <div>{{ u.createdAt ? formatTime(u.createdAt) : '—' }}</div>
              </div>
              <div class="meta-card">
                <div class="meta-label">Last Active</div>
                <div>
                  {{ formatTime(getLastActiveTs(u)) }}
                  @if (isInactiveOver30Days(u)) {
                    <span class="pill err-pill">30d+</span>
                  }
                </div>
              </div>
              <div class="meta-card meta-full">
                <div class="meta-label">Verification Badges</div>
                <div class="badge-row">
                  @if (u.badges.verifiedResident) {
                    <span class="pill ok">Verified Resident</span>
                  }
                  @if (u.badges.verifiedPublisher) {
                    <span class="pill ok">Verified Publisher</span>
                  }
                  @if (!u.badges.verifiedResident && !u.badges.verifiedPublisher) {
                    <span class="pill">Standard Neighbour</span>
                  }
                </div>
              </div>
            </div>

            <mat-form-field appearance="outline">
              <mat-label>Staff / Access Role</mat-label>
              <mat-select [(ngModel)]="modalRoleDraft">
                <mat-option value="user">user — Standard Neighbour</mat-option>
                <mat-option value="moderator">moderator — Moderation Queue Access</mat-option>
                <mat-option value="admin">admin — Full Admin Access</mat-option>
              </mat-select>
            </mat-form-field>
          </div>
          <div class="drawer-foot">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="busyUserId === u.id || modalRoleDraft === u.role"
              (click)="saveModalRole(u)"
            >
              {{ busyUserId === u.id ? 'Updating…' : 'Update Role' }}
            </button>
            @if (u.accountStatus === 'active') {
              <button
                mat-stroked-button
                color="warn"
                type="button"
                [disabled]="busyUserId === u.id"
                (click)="toggleSuspend(u, 'suspended')"
              >
                Suspend Account
              </button>
            } @else {
              <button
                mat-stroked-button
                color="primary"
                type="button"
                [disabled]="busyUserId === u.id"
                (click)="toggleSuspend(u, 'active')"
              >
                Reinstate Account
              </button>
            }
            <button
              mat-stroked-button
              color="warn"
              type="button"
              [disabled]="busyUserId === u.id || u.role === 'admin'"
              (click)="deleteUser(u)"
            >
              Delete Profile
            </button>
            <button mat-stroked-button type="button" (click)="selectedUser = null">Close</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      .page-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        margin-bottom: 14px;
      }
      .page-head h1 {
        margin: 0;
        font-size: 22px;
      }
      .muted-sub {
        margin: 4px 0 0;
        color: var(--gc-text-secondary);
        font-size: 13px;
      }
      .center-pad {
        padding: 40px;
        display: flex;
        justify-content: center;
      }
      .tab-body {
        padding-top: 16px;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }
      .kpi-chip-row {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .kpi-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 14px;
        border-radius: 999px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        color: #1e293b;
        font-size: 13px;
        font-weight: 500;
        cursor: pointer;
      }
      .kpi-chip.active {
        border-color: #16834a;
        background: #dcfce7;
        color: #14532d;
      }
      .kpi-chip.warn:not(.active) {
        background: #fffbeb;
        border-color: #fde68a;
        color: #92400e;
      }
      .kpi-chip.ok:not(.active) {
        background: #f0fdf4;
        border-color: #bbf7d0;
        color: #166534;
      }
      .kpi-chip.info:not(.active) {
        background: #eff6ff;
        border-color: #bfdbfe;
        color: #1e40af;
      }
      .kpi-chip.err:not(.active) {
        background: #fef2f2;
        border-color: #fecaca;
        color: #991b1b;
      }
      .err-pill {
        background: #fee2e2;
        color: #991b1b;
        margin-left: 6px;
      }
      .table-toolbar {
        display: flex;
        flex-wrap: wrap;
        gap: 10px;
        align-items: center;
      }
      .grid-quick-input {
        flex: 1 1 300px;
        height: 40px;
        padding: 0 14px;
        border: 1px solid #cbd5e1;
        border-radius: 8px;
        font-size: 14px;
        background: #ffffff;
        color: #0f172a;
        outline: none;
      }
      .grid-quick-input:focus {
        border-color: #16834a;
      }
      .small-meta {
        white-space: nowrap;
      }
      .panel {
        padding: 16px;
        border-radius: 12px;
        border: 1px solid var(--gc-border);
      }
      .row-between {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        flex-wrap: wrap;
        gap: 12px;
      }
      .muted {
        font-size: 12px;
        color: var(--gc-text-secondary);
        margin-top: 4px;
      }
      .notes {
        margin: 8px 0 0;
        font-size: 13px;
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: #eef2ee;
        margin-right: 6px;
      }
      .pill.ok {
        background: var(--gc-primary-light);
        color: var(--gc-primary-dark);
      }
      .badge-row {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }
      .proof-actions {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .decision-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-top: 12px;
        padding-top: 12px;
        border-top: 1px solid var(--gc-border);
      }
      .note-input {
        flex: 1;
        min-width: 240px;
      }
      .users-ag-grid {
        width: 100%;
        min-height: 400px;
        display: block;
        border: 1px solid #dbe4de;
        border-radius: 10px;
        overflow: hidden;
      }
      :host ::ng-deep .users-ag-grid .ag-header {
        background: #f1f7f3;
        border-bottom: 2px solid #cfe0d5;
      }
      :host ::ng-deep .users-ag-grid .ag-header-cell {
        border-right: 1px solid #e2ece6;
        padding-left: 12px;
        padding-right: 12px;
      }
      :host ::ng-deep .users-ag-grid .ag-header-cell-text {
        color: #14532d;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      :host ::ng-deep .users-ag-grid .ag-floating-filter {
        background: #f8fbf9;
        border-right: 1px solid #e2ece6;
        padding-left: 10px;
        padding-right: 10px;
      }
      :host ::ng-deep .users-ag-grid .ag-cell {
        display: flex;
        align-items: center;
      }
      .drawer-backdrop {
        position: fixed;
        inset: 0;
        z-index: 900;
        background: rgba(15, 23, 42, 0.45);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
      }
      .drawer-modal {
        width: min(580px, 100%);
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
        padding: 18px 22px;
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
        flex-wrap: wrap;
        gap: 10px;
        justify-content: flex-end;
        padding: 14px 22px;
        border-top: 1px solid #e2e8f0;
        background: #f8fafc;
      }
      .meta-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(200px, 1fr));
        gap: 10px;
      }
      .meta-card {
        background: #f8fafc;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        padding: 10px 12px;
      }
      .meta-full {
        grid-column: 1 / -1;
      }
      .meta-label {
        font-size: 11px;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: #64748b;
        margin-bottom: 4px;
      }
    `,
  ],
})
export class UsersVerificationComponent implements OnInit {
  private readonly adminData = inject(AdminDataService);
  private readonly fb = inject(FirebaseService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly pageSize = GOA_PAGINATION_PAGE_SIZE;
  readonly pageSizeSelector = GOA_PAGINATION_SIZE_SELECTOR;

  private gridApis: Partial<Record<'users' | 'biz', GridApi>> = {};

  private readonly roleOptions: AdminSelectOption[] = [
    { value: 'user', label: 'user' },
    { value: 'moderator', label: 'moderator' },
    { value: 'admin', label: 'admin' },
  ];

  readonly userColDefs: ColDef<UserPublic>[] = [
    {
      headerName: 'User',
      width: 280,
      minWidth: 230,
      valueGetter: (p) =>
        p.data
          ? `${p.data.displayName} @${p.data.handle} ${this.userEmails.get(p.data.id) || ''} ${p.data.id}`
          : '',
      cellRenderer: (p: { data?: UserPublic }) => {
        const u = p.data;
        if (!u) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.lineHeight = '1.25';
        wrap.style.padding = '4px 0';
        wrap.style.minWidth = '0';

        const top = document.createElement('div');
        top.style.display = 'flex';
        top.style.alignItems = 'center';
        top.style.gap = '6px';
        const name = document.createElement('strong');
        name.textContent = u.displayName || 'Unnamed';
        name.style.color = '#0f172a';
        const handle = document.createElement('span');
        handle.textContent = `@${u.handle}`;
        handle.style.fontSize = '12px';
        handle.style.color = '#64748b';
        top.append(name, handle);

        const uid = document.createElement('span');
        uid.textContent = u.id;
        uid.style.fontSize = '11px';
        uid.style.fontFamily = 'ui-monospace, monospace';
        uid.style.color = '#64748b';
        uid.style.overflow = 'hidden';
        uid.style.textOverflow = 'ellipsis';
        uid.style.whiteSpace = 'nowrap';

        wrap.append(top, uid);
        return wrap;
      },
    },
    {
      headerName: 'Email',
      width: 265,
      minWidth: 205,
      valueGetter: (p) => (p.data ? this.userEmails.get(p.data.id) || '' : ''),
      cellRenderer: (p: { data?: UserPublic; value?: string }) => {
        const u = p.data;
        const email = (p.value || '').trim();
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.alignItems = 'center';
        wrap.style.gap = '8px';
        wrap.style.minWidth = '0';

        const makeInitials = () => {
          const fallback = document.createElement('span');
          const label = (u?.displayName || email || '?').trim();
          const initials = label
            .split(/\s+/)
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase() || '')
            .join('') || '?';
          fallback.textContent = initials;
          fallback.style.width = '28px';
          fallback.style.height = '28px';
          fallback.style.borderRadius = '999px';
          fallback.style.flexShrink = '0';
          fallback.style.display = 'inline-flex';
          fallback.style.alignItems = 'center';
          fallback.style.justifyContent = 'center';
          fallback.style.fontSize = '11px';
          fallback.style.fontWeight = '700';
          fallback.style.background = '#e2e8f0';
          fallback.style.color = '#475569';
          return fallback;
        };

        const avatarUrl = u?.avatarUrl?.trim();
        if (avatarUrl) {
          const img = document.createElement('img');
          img.src = avatarUrl;
          img.alt = u?.displayName || 'User avatar';
          img.loading = 'lazy';
          img.referrerPolicy = 'no-referrer';
          img.style.width = '28px';
          img.style.height = '28px';
          img.style.borderRadius = '999px';
          img.style.objectFit = 'cover';
          img.style.flexShrink = '0';
          img.style.border = '1px solid #e2e8f0';
          img.onerror = () => {
            img.replaceWith(makeInitials());
          };
          wrap.append(img);
        } else {
          wrap.append(makeInitials());
        }

        const el = document.createElement('span');
        el.textContent = email || '—';
        el.title = email || 'No email on file';
        el.style.color = email ? '#0f172a' : '#94a3b8';
        el.style.fontSize = '12px';
        el.style.overflow = 'hidden';
        el.style.textOverflow = 'ellipsis';
        el.style.whiteSpace = 'nowrap';
        el.style.minWidth = '0';
        wrap.append(el);
        return wrap;
      },
    },
    {
      headerName: 'Locality',
      width: 175,
      minWidth: 140,
      valueGetter: (p) => p.data?.homeLocalitySnapshot?.name || 'Unset',
    },
    {
      headerName: 'Badges',
      width: 210,
      minWidth: 170,
      valueGetter: (p) => {
        const b = p.data?.badges;
        if (!b) return 'Standard';
        const list: string[] = [];
        if (b.verifiedResident) list.push('Verified Resident');
        if (b.verifiedPublisher) list.push('Verified Publisher');
        return list.join(', ') || 'Standard';
      },
      cellRenderer: (p: { data?: UserPublic }) => {
        const b = p.data?.badges;
        const wrap = document.createElement('div');
        wrap.style.display = 'inline-flex';
        wrap.style.gap = '4px';
        wrap.style.flexWrap = 'wrap';
        if (b?.verifiedResident) wrap.appendChild(createGridPill('Verified Resident', 'ok'));
        if (b?.verifiedPublisher) wrap.appendChild(createGridPill('Verified Publisher', 'ok'));
        if (!b?.verifiedResident && !b?.verifiedPublisher) {
          wrap.appendChild(createGridPill('Standard', 'neutral'));
        }
        return wrap;
      },
    },
    {
      headerName: 'Status',
      field: 'accountStatus',
      width: 130,
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? 'active', p.value === 'active' ? 'ok' : 'warn'),
    },
    {
      headerName: 'Role',
      field: 'role',
      width: 155,
      filter: true,
      cellRenderer: AdminSelectCellComponent,
      cellRendererParams: {
        getOptions: () => this.roleOptions,
        resolveValue: (u: UserPublic) => u.role,
        onChange: (u: UserPublic, value: string) => void this.changeRole(u, value as UserRole),
      },
    },
    {
      headerName: 'Last Active',
      width: 205,
      minWidth: 185,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueGetter: (p) => (p.data ? this.getLastActiveTs(p.data) : 0),
      cellRenderer: (p: { data?: UserPublic }) => {
        const u = p.data;
        if (!u) return '';
        const ts = this.getLastActiveTs(u);
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.alignItems = 'flex-start';
        wrap.style.lineHeight = '1.25';
        wrap.style.gap = '3px';
        wrap.style.padding = '4px 0';

        const dt = document.createElement('span');
        dt.textContent = ts ? this.formatTime(ts) : '—';
        dt.style.fontSize = '12.5px';
        dt.style.color = '#0f172a';
        wrap.appendChild(dt);

        if (this.isInactiveOver30Days(u)) {
          const days = Math.floor((Date.now() - ts) / (24 * 60 * 60 * 1000));
          wrap.appendChild(createGridPill(`${days}d inactive`, 'err'));
        }
        return wrap;
      },
    },
    {
      headerName: 'Joined',
      field: 'createdAt',
      width: 175,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => (p.value ? this.formatTime(Number(p.value)) : '—'),
    },
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 300,
      minWidth: 270,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (u: UserPublic): AdminGridAction[] => {
          const actions: AdminGridAction[] = [
            {
              label: 'Details',
              tone: 'primary',
              onClick: () => this.openUserModal(u),
            },
            u.accountStatus === 'active'
              ? {
                  label: this.busyUserId === u.id ? 'Saving…' : 'Suspend',
                  tone: 'warn',
                  disabled: this.busyUserId === u.id,
                  onClick: () => void this.toggleSuspend(u, 'suspended'),
                }
              : {
                  label: this.busyUserId === u.id ? 'Saving…' : 'Reinstate',
                  tone: 'primary',
                  flat: true,
                  disabled: this.busyUserId === u.id,
                  onClick: () => void this.toggleSuspend(u, 'active'),
                },
          ];
          if (u.role !== 'admin') {
            actions.push({
              label: 'Delete',
              tone: 'warn',
              disabled: this.busyUserId === u.id,
              onClick: () => void this.deleteUser(u),
            });
          }
          return actions;
        },
      },
    },
  ];

  readonly businessColDefs: ColDef<BusinessProfile>[] = [
    { headerName: 'Business', field: 'name', width: 250, minWidth: 210 },
    { headerName: 'Category', field: 'category', width: 165 },
    {
      headerName: 'Locality',
      width: 165,
      valueGetter: (p) => p.data?.localitySnapshot?.name || 'Goa',
    },
    { headerName: 'Faves', field: 'recommendationCount', width: 95 },
    {
      headerName: 'Claimed',
      width: 125,
      valueGetter: (p) => p.data?.claimedStatus || 'unclaimed',
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? 'unclaimed', p.value === 'claimed' ? 'ok' : 'neutral'),
    },
    {
      headerName: 'Verification',
      width: 140,
      valueGetter: (p) => (p.data?.isVerified ? 'VERIFIED' : 'UNVERIFIED'),
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? 'UNVERIFIED', p.value === 'VERIFIED' ? 'ok' : 'neutral'),
    },
    {
      headerName: 'Status',
      field: 'status',
      width: 120,
      cellRenderer: (p: { value?: string }) =>
        createGridPill(
          (p.value ?? 'active').toUpperCase(),
          p.value === 'active' ? 'ok' : p.value === 'suspended' ? 'warn' : 'neutral'
        ),
    },
    { headerName: 'Owner UID', field: 'ownerId', width: 200, minWidth: 185 },
    {
      headerName: 'Actions',
      width: 345,
      minWidth: 345,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (biz: BusinessProfile): AdminGridAction[] => [
          !biz.isVerified
            ? {
                label: 'Verify & Activate',
                tone: 'primary',
                flat: true,
                onClick: () => void this.moderateBusiness(biz, 'verified', 'active'),
              }
            : {
                label: 'Revoke Verification',
                onClick: () => void this.moderateBusiness(biz, 'unverified', biz.status),
              },
          biz.status !== 'suspended'
            ? {
                label: 'Suspend',
                tone: 'warn',
                onClick: () =>
                  void this.moderateBusiness(
                    biz,
                    biz.verificationStatus === 'verified' ? 'verified' : 'unverified',
                    'suspended'
                  ),
              }
            : {
                label: 'Restore Active',
                tone: 'primary',
                onClick: () =>
                  void this.moderateBusiness(
                    biz,
                    biz.verificationStatus === 'verified' ? 'verified' : 'unverified',
                    'active'
                  ),
              },
        ],
      },
    },
  ];

  loading = false;
  busyUserId: string | null = null;
  users: UserPublic[] = [];
  userEmails = new Map<string, string>();
  verifications: VerificationRequest[] = [];
  businessClaims: BusinessClaimRequest[] = [];
  adminBusinesses: BusinessProfile[] = [];
  userChip: UserFilterChip = 'all';
  userQuickFilter = '';
  bizQuickFilter = '';
  selectedUser: UserPublic | null = null;
  modalRoleDraft: UserRole = 'user';
  decisionNotes: Record<string, string> = {};
  claimNotes: Record<string, string> = {};

  get pendingVerificationsCount(): number {
    return this.verifications.filter((v) => v.status === 'pending').length;
  }

  get pendingClaimsCount(): number {
    return this.businessClaims.filter((c) => c.status === 'pending' || c.status === 'under_review').length;
  }

  get activeUsersCount(): number {
    return this.users.filter((u) => u.accountStatus === 'active').length;
  }

  get suspendedUsersCount(): number {
    return this.users.filter((u) => u.accountStatus !== 'active').length;
  }

  get inactive30dUsersCount(): number {
    return this.users.filter((u) => this.isInactiveOver30Days(u)).length;
  }

  get staffUsersCount(): number {
    return this.users.filter((u) => u.role === 'admin' || u.role === 'moderator').length;
  }

  get verifiedUsersCount(): number {
    return this.users.filter((u) => u.badges?.verifiedResident || u.badges?.verifiedPublisher).length;
  }

  getLastActiveTs(u: UserPublic): number {
    return u.lastActiveAt || u.updatedAt || u.createdAt || 0;
  }

  isInactiveOver30Days(u: UserPublic): boolean {
    const ts = this.getLastActiveTs(u);
    if (!ts) return false;
    return Date.now() - ts > THIRTY_DAYS_MS;
  }

  get filteredUsers(): UserPublic[] {
    switch (this.userChip) {
      case 'active':
        return this.users.filter((u) => u.accountStatus === 'active');
      case 'suspended':
        return this.users.filter((u) => u.accountStatus !== 'active');
      case 'inactive_30d':
        return this.users.filter((u) => this.isInactiveOver30Days(u));
      case 'staff':
        return this.users.filter((u) => u.role === 'admin' || u.role === 'moderator');
      case 'verified':
        return this.users.filter((u) => u.badges?.verifiedResident || u.badges?.verifiedPublisher);
      default:
        return this.users;
    }
  }

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  onGridReady(key: 'users' | 'biz', event: GridReadyEvent): void {
    this.gridApis[key] = event.api;
  }

  onQuickFilter(key: 'users' | 'biz', value: string): void {
    this.gridApis[key]?.setGridOption('quickFilterText', value);
  }

  resetFilter(key: 'users' | 'biz'): void {
    if (key === 'users') {
      this.userChip = 'all';
      this.userQuickFilter = '';
    } else {
      this.bizQuickFilter = '';
    }
    this.gridApis[key]?.setGridOption('quickFilterText', '');
    this.gridApis[key]?.setFilterModel(null);
  }

  setUserChip(chip: UserFilterChip): void {
    this.userChip = chip;
  }

  openUserModal(u: UserPublic): void {
    this.selectedUser = u;
    this.modalRoleDraft = u.role;
  }

  async saveModalRole(u: UserPublic): Promise<void> {
    await this.changeRole(u, this.modalRoleDraft);
  }

  async loadAll(opts?: { silent?: boolean }): Promise<void> {
    if (!opts?.silent) {
      this.loading = true;
      this.cdr.detectChanges();
    }
    try {
      const [u, v, claims, biz] = await Promise.all([
        this.adminData.fetchUsers(),
        this.adminData.fetchVerificationRequests(),
        this.adminData.fetchBusinessClaims(),
        this.adminData.fetchBusinessesAdmin(),
      ]);
      this.users = u;
      this.verifications = v;
      this.businessClaims = claims;
      this.adminBusinesses = biz;
      // Load private email addresses silently so the table renders immediately
      void this.adminData
        .fetchUserEmails(u.map((user) => user.id))
        .then((emailMap) => {
          this.userEmails = emailMap;
          this.gridApis.users?.refreshCells({ force: true });
          this.cdr.detectChanges();
        });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Failed to load users/verifications',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.loading = false;
      this.cdr.detectChanges();
    }
  }

  async decideClaim(claim: BusinessClaimRequest, approve: boolean, verifyBusiness: boolean): Promise<void> {
    const note = (this.claimNotes[claim.id] || '').trim();
    if (!approve && note.length < 3) {
      this.snack.open('Provide a short rejection reason.', 'Close', { duration: 3000 });
      return;
    }
    try {
      await this.adminData.decideBusinessClaimAdmin({
        claim,
        approve,
        verifyBusiness,
        note: note || (approve ? 'Approved via Admin Governance Console' : 'Rejected'),
      });
      this.snack.open(approve ? 'Business claim approved' : 'Business claim rejected', 'OK', { duration: 3000 });
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Claim update failed', 'Close', { duration: 4000 });
    }
  }

  async moderateBusiness(
    biz: BusinessProfile,
    verificationStatus: 'verified' | 'unverified' | 'rejected',
    status: 'pending' | 'active' | 'suspended'
  ): Promise<void> {
    try {
      await this.adminData.verifyOrSuspendBusinessAdmin({
        business: biz,
        verificationStatus,
        status,
        note: `Updated ${biz.name} -> status=${status}, verification=${verificationStatus}`,
      });
      this.snack.open(`Updated ${biz.name}`, 'OK', { duration: 3000 });
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Business governance failed', 'Close', { duration: 4000 });
    }
  }

  async openSignedProof(objectKey: string): Promise<void> {
    try {
      const url = await this.fb.getPrivateMediaSignedUrl(objectKey);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Unable to generate private R2 URL',
        'Close',
        { duration: 4000 }
      );
    }
  }

  async decideVerification(req: VerificationRequest, approve: boolean): Promise<void> {
    const note = (this.decisionNotes[req.id] || '').trim();
    if (!approve && note.length < 3) {
      this.snack.open('Provide a short rejection reason.', 'Close', { duration: 3000 });
      return;
    }
    try {
      await this.adminData.resolveVerificationRequest({
        request: req,
        approve,
        reasonOrNote: note || (approve ? 'Approved via Admin Console' : 'Rejected'),
      });
      this.snack.open(
        approve ? 'Verification approved & custom claims updated' : 'Verification rejected',
        'OK',
        { duration: 3000 }
      );
      await this.loadAll({ silent: true });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Failed updating verification',
        'Close',
        { duration: 4000 }
      );
    }
  }

  async changeRole(user: UserPublic, role: UserRole): Promise<void> {
    if (role === user.role || this.busyUserId) return;
    if (
      role === 'admin' &&
      !window.confirm(`Grant full ADMIN access to ${user.displayName} (@${user.handle})?`)
    ) {
      this.modalRoleDraft = user.role;
      this.gridApis['users']?.refreshCells({ force: true });
      return;
    }
    this.busyUserId = user.id;
    this.cdr.detectChanges();
    try {
      await this.adminData.updateUserAccountStatusAndRole({
        user,
        role,
        note: `Changed role to ${role}`,
      });
      this.users = this.users.map((u) => (u.id === user.id ? { ...u, role } : u));
      if (this.selectedUser?.id === user.id) {
        this.selectedUser = { ...this.selectedUser, role };
        this.modalRoleDraft = role;
      }
      this.snack.open(`Updated ${user.displayName} role to ${role}`, 'OK', { duration: 3000 });
    } catch (err) {
      this.modalRoleDraft = user.role;
      this.gridApis['users']?.refreshCells({ force: true });
      this.snack.open(
        err instanceof Error ? err.message : 'Role update failed (requires admin claim)',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.busyUserId = null;
      this.cdr.detectChanges();
    }
  }

  async toggleSuspend(user: UserPublic, accountStatus: 'active' | 'suspended'): Promise<void> {
    if (this.busyUserId) return;
    if (
      accountStatus === 'suspended' &&
      !window.confirm(`Suspend ${user.displayName} (@${user.handle})?`)
    ) {
      return;
    }
    this.busyUserId = user.id;
    this.cdr.detectChanges();
    try {
      await this.adminData.updateUserAccountStatusAndRole({
        user,
        accountStatus,
        note: `Changed accountStatus to ${accountStatus}`,
      });
      this.users = this.users.map((u) => (u.id === user.id ? { ...u, accountStatus } : u));
      if (this.selectedUser?.id === user.id) {
        this.selectedUser = { ...this.selectedUser, accountStatus };
      }
      this.snack.open(`${user.displayName} marked ${accountStatus}`, 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Account status update failed',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.busyUserId = null;
      this.cdr.detectChanges();
    }
  }

  async deleteUser(user: UserPublic): Promise<void> {
    if (this.busyUserId || user.role === 'admin') return;
    if (
      !window.confirm(
        `Permanently delete Firestore profile for "${user.displayName}" (@${user.handle})?\n\nNote: This removes the profile document from Firestore only (Firebase Auth login is not deleted).`
      )
    ) {
      return;
    }
    this.busyUserId = user.id;
    this.cdr.detectChanges();
    try {
      await this.adminData.deleteUserProfile(user);
      this.users = this.users.filter((u) => u.id !== user.id);
      if (this.selectedUser?.id === user.id) {
        this.selectedUser = null;
      }
      this.snack.open(`Deleted profile for ${user.displayName}`, 'OK', { duration: 3000 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not delete user profile',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.busyUserId = null;
      this.cdr.detectChanges();
    }
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }
}
