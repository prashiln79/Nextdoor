import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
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
import { AdminDataService } from '../../core/firebase/admin-data.service';
import { FirebaseService } from '../../core/firebase/firebase.service';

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
    MatInputModule,
    MatSelectModule,
    MatSnackBarModule,
  ],
  template: `
    <h1>Users, Verifications & Role Access</h1>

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
                        Approve & Grant Claims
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

      <mat-tab label="Users & Staff Claims ({{ users.length }})">
        <div class="tab-body">
          <mat-form-field appearance="outline" class="search-field">
            <mat-label>Filter by display name, handle, or UID</mat-label>
            <input matInput [(ngModel)]="userSearch" placeholder="e.g. mapusa or prashil" />
          </mat-form-field>

          <div class="stack">
            @for (u of filteredUsers(); track u.id) {
              <mat-card class="panel">
                <div class="row-between">
                  <div>
                    <strong>{{ u.displayName }}</strong> (&#64;{{ u.handle }})
                    <div class="muted">
                      UID: <code>{{ u.id }}</code> · Locality:
                      {{ u.homeLocalitySnapshot?.name || 'Unset' }}
                    </div>
                    <div class="badge-row">
                      <span class="pill">Role: {{ u.role }}</span>
                      <span class="pill">Status: {{ u.accountStatus }}</span>
                      @if (u.badges.verifiedResident) {
                        <span class="pill ok">Verified Resident</span>
                      }
                      @if (u.badges.verifiedPublisher) {
                        <span class="pill ok">Verified Publisher</span>
                      }
                    </div>
                  </div>

                  <div class="role-controls">
                    <mat-form-field appearance="outline" class="role-select">
                      <mat-label>Role</mat-label>
                      <mat-select
                        [value]="u.role"
                        (selectionChange)="changeRole(u, $event.value)"
                      >
                        <mat-option value="user">user</mat-option>
                        <mat-option value="moderator">moderator</mat-option>
                        <mat-option value="admin">admin</mat-option>
                      </mat-select>
                    </mat-form-field>

                    @if (u.accountStatus === 'active') {
                      <button
                        mat-stroked-button
                        color="warn"
                        type="button"
                        (click)="toggleSuspend(u, 'suspended')"
                      >
                        Suspend
                      </button>
                    } @else {
                      <button
                        mat-flat-button
                        color="primary"
                        type="button"
                        (click)="toggleSuspend(u, 'active')"
                      >
                        Reinstate
                      </button>
                    }
                  </div>
                </div>
              </mat-card>
            }
          </div>
        </div>
      </mat-tab>

      <mat-tab label="Business Claims & Verification ({{ pendingClaimsCount }})">
        <div class="tab-body stack">
          @for (claim of businessClaims; track claim.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div>
                  <span class="pill">{{ claim.relationship }}</span>
                  <span class="pill status-{{ claim.status }}">{{ claim.status | uppercase }}</span>
                  <strong>{{ claim.businessName }}</strong>
                  <div class="muted">
                    Claimant: <code>{{ claim.claimantUserId }}</code> ({{ claim.claimantSnapshot?.displayName }}) ·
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

          <h3>Business Directory Governance ({{ adminBusinesses.length }})</h3>
          @for (biz of adminBusinesses; track biz.id) {
            <mat-card class="panel">
              <div class="row-between">
                <div>
                  <span class="pill">{{ biz.status | uppercase }}</span>
                  <span class="pill">{{ biz.isVerified ? 'VERIFIED' : 'UNVERIFIED' }}</span>
                  <span class="pill">{{ biz.claimedStatus || 'unclaimed' }}</span>
                  <strong>{{ biz.name }}</strong> ({{ biz.category }})
                  <div class="muted">
                    {{ biz.localitySnapshot?.name }} · {{ biz.recommendationCount }} Faves · Owner: <code>{{ biz.ownerId }}</code>
                  </div>
                </div>
                <div class="proof-actions">
                  @if (!biz.isVerified) {
                    <button mat-flat-button color="primary" type="button" (click)="moderateBusiness(biz, 'verified', 'active')">
                      Verify &amp; Activate
                    </button>
                  } @else {
                    <button mat-stroked-button type="button" (click)="moderateBusiness(biz, 'unverified', biz.status)">
                      Revoke Verification
                    </button>
                  }
                  @if (biz.status !== 'suspended') {
                    <button mat-stroked-button color="warn" type="button" (click)="moderateBusiness(biz, biz.verificationStatus === 'verified' ? 'verified' : 'unverified', 'suspended')">
                      Suspend
                    </button>
                  } @else {
                    <button mat-stroked-button color="primary" type="button" (click)="moderateBusiness(biz, biz.verificationStatus === 'verified' ? 'verified' : 'unverified', 'active')">
                      Restore Active
                    </button>
                  }
                </div>
              </div>
            </mat-card>
          }
        </div>
      </mat-tab>
    </mat-tab-group>
  `,
  styles: [
    `
      h1 {
        margin: 0 0 16px;
        font-size: 22px;
      }
      .tab-body {
        padding-top: 16px;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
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
        margin-top: 8px;
      }
      .proof-actions,
      .role-controls {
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
      .search-field {
        width: 100%;
        max-width: 420px;
      }
      .role-select {
        width: 150px;
      }
    `,
  ],
})
export class UsersVerificationComponent implements OnInit {
  private readonly adminData = inject(AdminDataService);
  private readonly fb = inject(FirebaseService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  users: UserPublic[] = [];
  verifications: VerificationRequest[] = [];
  businessClaims: BusinessClaimRequest[] = [];
  adminBusinesses: BusinessProfile[] = [];
  userSearch = '';
  decisionNotes: Record<string, string> = {};
  claimNotes: Record<string, string> = {};

  get pendingVerificationsCount(): number {
    return this.verifications.filter((v) => v.status === 'pending').length;
  }

  get pendingClaimsCount(): number {
    return this.businessClaims.filter((c) => c.status === 'pending' || c.status === 'under_review').length;
  }

  async ngOnInit(): Promise<void> {
    await this.loadAll();
  }

  async loadAll(): Promise<void> {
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
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Failed to load users/verifications',
        'Close',
        { duration: 4000 }
      );
    } finally {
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
      await this.loadAll();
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
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Business governance failed', 'Close', { duration: 4000 });
    }
  }

  filteredUsers(): UserPublic[] {
    const q = this.userSearch.trim().toLowerCase();
    if (!q) return this.users;
    return this.users.filter(
      (u) =>
        u.displayName.toLowerCase().includes(q) ||
        u.handle.toLowerCase().includes(q) ||
        u.id.toLowerCase().includes(q)
    );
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
      await this.loadAll();
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Failed updating verification',
        'Close',
        { duration: 4000 }
      );
    }
  }

  async changeRole(user: UserPublic, role: UserRole): Promise<void> {
    if (role === user.role) return;
    try {
      await this.adminData.updateUserAccountStatusAndRole({
        user,
        role,
        note: `Changed role to ${role}`,
      });
      this.snack.open(`Updated ${user.displayName} role to ${role}`, 'OK', { duration: 3000 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Role update failed (requires admin claim)',
        'Close',
        { duration: 4000 }
      );
    }
  }

  async toggleSuspend(user: UserPublic, accountStatus: 'active' | 'suspended'): Promise<void> {
    try {
      await this.adminData.updateUserAccountStatusAndRole({
        user,
        accountStatus,
        note: `Changed accountStatus to ${accountStatus}`,
      });
      this.snack.open(
        `${user.displayName} marked ${accountStatus}`,
        'OK',
        { duration: 3000 }
      );
      await this.loadAll();
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Account status update failed',
        'Close',
        { duration: 4000 }
      );
    }
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }
}
