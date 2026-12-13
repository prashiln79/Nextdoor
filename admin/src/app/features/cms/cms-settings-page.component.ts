import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatIconModule } from '@angular/material/icon';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  CMS_CONTENT_TYPES,
  CMS_ROLES,
  CMS_ROLE_DESCRIPTIONS,
  CMS_ROLE_LABELS,
  CMS_ROLE_PERMISSIONS,
  NEWS_CATEGORIES,
  VERIFIED_GOA_SOURCE_DIRECTORY,
  type CmsAdminUserRecord,
  type CmsAuditLogRecord,
  type CmsCategoryRecord,
  type CmsContentType,
  type CmsRole,
  type NewsCategory,
} from '../../shared';
import { CmsFoundationService } from '../../core/services/cms-foundation.service';
import { FirebaseService } from '../../core/firebase/firebase.service';

@Component({
  selector: 'app-cms-settings-page',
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
    MatSlideToggleModule,
    MatSnackBarModule,
    MatIconModule,
  ],
  template: `
    <div class="header-row">
      <div>
        <h1>CMS Foundation: Roles, Categories, Languages & Audit Logs</h1>
        <p class="muted">
          Phase 1 Foundation for Goa Connect CMS (Ponda pilot -> statewide Goa scale). Active staff role:
          <strong>{{ currentCmsRoleLabel }}</strong>
        </p>
      </div>
      <button mat-flat-button color="primary" type="button" [disabled]="busy" (click)="runBootstrap()">
        <mat-icon>auto_fix_high</mat-icon>
        Bootstrap CMS Collections
      </button>
    </div>

    <mat-tab-group>
      <mat-tab label="Roles & Permissions ({{ roleRows.length }})">
        <div class="tab-body stack">
          <mat-card class="panel stack">
            <h2>Assign CMS Staff Role</h2>
            <p class="muted">
              Grants scoped CMS roles synced to Firebase Custom Claims and <code>nextdoor/data/cmsAdminUsers</code>.
              Moderators cannot publish official government notices; Source Managers cannot approve sensitive news.
            </p>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Staff Firebase UID</mat-label>
                <input matInput [(ngModel)]="assignForm.uid" placeholder="Firebase Auth UID" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Display Name</mat-label>
                <input matInput [(ngModel)]="assignForm.displayName" placeholder="e.g. Ponda Correspondent" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Email (optional)</mat-label>
                <input matInput [(ngModel)]="assignForm.email" placeholder="staff&#64;example.com" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>CMS Role</mat-label>
                <mat-select [(ngModel)]="assignForm.cmsRole">
                  @for (role of cmsRoleOptions; track role.id) {
                    <mat-option [value]="role.id">{{ role.label }} ({{ role.id }})</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Assigned Territory ID</mat-label>
                <input matInput [(ngModel)]="assignForm.localityId" placeholder="loc_in_ga_sg_ponda" />
              </mat-form-field>
            </div>
            <div>
              <button mat-flat-button color="primary" type="button" [disabled]="busy" (click)="assignRole()">
                Save Staff Assignment
              </button>
            </div>
          </mat-card>

          <mat-card class="panel stack">
            <h2>Configured Staff Accounts ({{ staff.length }})</h2>
            @if (staff.length === 0) {
              <p class="muted">No additional staff accounts recorded in cmsAdminUsers yet.</p>
            } @else {
              @for (member of staff; track member.uid) {
                <div class="row-item">
                  <div>
                    <strong>{{ member.displayName }}</strong>
                    <span class="pill">{{ roleLabel(member.cmsRole) }}</span>
                    <div class="muted">
                      UID: <code>{{ member.uid }}</code>
                      @if (member.email) { · {{ member.email }} }
                      · Zones: {{ member.assignedLocalityIds.join(', ') }}
                    </div>
                  </div>
                  <span class="pill">{{ member.isActive ? 'ACTIVE' : 'INACTIVE' }}</span>
                </div>
              }
            }
          </mat-card>

          <mat-card class="panel stack">
            <h2>RBAC Role Permission Matrix</h2>
            @for (role of roleRows; track role.id) {
              <div class="row-item">
                <div>
                  <strong>{{ role.label }}</strong> <code>({{ role.id }})</code>
                  <div class="muted">{{ role.description }}</div>
                  <div class="chips">
                    @for (perm of role.permissions; track perm) {
                      <span class="perm-chip">{{ perm }}</span>
                    }
                  </div>
                </div>
              </div>
            }
          </mat-card>
        </div>
      </mat-tab>

      <mat-tab label="Categories & Languages ({{ categories.length }})">
        <div class="tab-body stack">
          <mat-card class="panel stack">
            <h2>Add / Update Content Category</h2>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Category Name (English)</mat-label>
                <input matInput [(ngModel)]="catForm.name" placeholder="e.g. Panchayat Circulars" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Konkani Label (कोंकणी)</mat-label>
                <input matInput [(ngModel)]="catForm.kok" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Marathi Label (मराठी)</mat-label>
                <input matInput [(ngModel)]="catForm.mr" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Mapped Mobile Feed Category</mat-label>
                <mat-select [(ngModel)]="catForm.mappedFeedCategory">
                  @for (c of newsCategories; track c) {
                    <mat-option [value]="c">{{ c }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Allowed Content Types</mat-label>
                <mat-select multiple [(ngModel)]="catForm.contentTypes">
                  @for (ct of contentTypes; track ct) {
                    <mat-option [value]="ct">{{ ct }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
            </div>
            <mat-slide-toggle [(ngModel)]="catForm.requiresHumanVerification">
              Requires Human Editorial Verification before publish (mandatory for safety/health/notices)
            </mat-slide-toggle>
            <div>
              <button mat-flat-button color="primary" type="button" [disabled]="busy" (click)="saveCategory()">
                Save Category
              </button>
            </div>
          </mat-card>

          <mat-card class="panel stack">
            <h2>Active Content Categories & Supported Languages</h2>
            <div class="chips" style="margin-bottom: 12px;">
              @for (lang of languages; track lang.code) {
                <span class="perm-chip">
                  {{ lang.label }} ({{ lang.code }}): {{ lang.nativeLabel }}
                  {{ lang.active ? '· Enabled' : '· Planned' }}
                </span>
              }
            </div>
            @for (cat of categories; track cat.id) {
              <div class="row-item">
                <div>
                  <strong>{{ cat.name }}</strong>
                  @if (cat.localizedNames?.kok || cat.localizedNames?.mr) {
                    <span class="muted">
                      ({{ cat.localizedNames?.kok ?? '' }}{{ cat.localizedNames?.mr ? ' · ' + cat.localizedNames?.mr : '' }})
                    </span>
                  }
                  <div class="muted">
                    Feed bucket: <code>{{ cat.mappedFeedCategory }}</code>
                    · Types: {{ cat.contentTypes.join(', ') }}
                  </div>
                </div>
                <span class="pill">
                  {{ cat.requiresHumanVerification ? 'HUMAN VERIFY' : 'STANDARD' }}
                </span>
              </div>
            }
          </mat-card>
        </div>
      </mat-tab>

      <mat-tab label="Verified Goa Sources Directory ({{ verifiedDirectory.length }})">
        <div class="tab-body stack">
          <mat-card class="panel stack">
            <h2>Authoritative Goa Source Directory (No Invented RSS URLs)</h2>
            <p class="muted">
              Verified government portals, district collectorates (North Goa, South Goa, Kushavati),
              utilities, police, and Goa news publishers. Use "Bootstrap CMS Collections" to seed these
              into <code>cmsSources</code>; run Source Discovery in News Sources to test feed URLs.
            </p>
            @for (src of verifiedDirectory; track src.id) {
              <div class="row-item">
                <div>
                  <strong>{{ src.name }}</strong>
                  <span class="pill">{{ src.sourceType }}</span>
                  <span class="pill">{{ src.ingestionMethod }}</span>
                  <div class="muted">
                    <a [href]="src.websiteUrl" target="_blank" rel="noopener">{{ src.websiteUrl }}</a>
                    · {{ src.copyrightPolicy }} · {{ src.notes }}
                  </div>
                </div>
                <span class="pill">{{ src.verifiedLive ? 'VERIFIED PORTAL' : 'UNVERIFIED' }}</span>
              </div>
            }
          </mat-card>
        </div>
      </mat-tab>

      <mat-tab label="CMS Audit Logs ({{ auditLogs.length }})">
        <div class="tab-body stack">
          <mat-card class="panel stack">
            <h2>System & Governance Audit Trail</h2>
            @if (auditLogs.length === 0) {
              <p class="muted">No CMS foundation audit entries recorded yet.</p>
            } @else {
              @for (entry of auditLogs; track entry.id) {
                <div class="row-item">
                  <div>
                    <strong>{{ entry.action }}</strong>
                    <span class="pill">{{ entry.actorCmsRole }}</span>
                    <div class="muted">
                      {{ entry.summary }} · Target: <code>{{ entry.targetCollection }}/{{ entry.targetId }}</code>
                    </div>
                  </div>
                  <span class="muted">{{ entry.createdAt | date: 'short' }}</span>
                </div>
              }
            }
          </mat-card>
        </div>
      </mat-tab>
    </mat-tab-group>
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
      .tab-body {
        padding-top: 16px;
      }
      .stack {
        display: flex;
        flex-direction: column;
        gap: 16px;
      }
      .panel {
        padding: 18px;
        border-radius: 12px;
      }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 12px;
      }
      .row-item {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        padding: 10px 0;
        border-bottom: 1px solid var(--gc-border);
      }
      .chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 6px;
      }
      .perm-chip {
        font-size: 11px;
        background: #f1f5f9;
        color: #334155;
        padding: 2px 8px;
        border-radius: 999px;
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: #e6f4eb;
        color: #0d6538;
        margin-left: 6px;
      }
      .muted {
        font-size: 12px;
        color: var(--gc-text-secondary);
        margin-top: 4px;
      }
    `,
  ],
})
export class CmsSettingsPageComponent implements OnInit {
  private readonly cms = inject(CmsFoundationService);
  private readonly fb = inject(FirebaseService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly verifiedDirectory = VERIFIED_GOA_SOURCE_DIRECTORY;
  readonly newsCategories = NEWS_CATEGORIES;
  readonly contentTypes = CMS_CONTENT_TYPES;
  readonly cmsRoleOptions = CMS_ROLES.map((id) => ({ id, label: CMS_ROLE_LABELS[id] }));
  readonly roleRows = CMS_ROLES.map((id) => ({
    id,
    label: CMS_ROLE_LABELS[id],
    description: CMS_ROLE_DESCRIPTIONS[id],
    permissions: CMS_ROLE_PERMISSIONS[id],
  }));

  currentCmsRoleLabel = 'Administrator';
  busy = false;
  staff: CmsAdminUserRecord[] = [];
  categories: CmsCategoryRecord[] = [];
  auditLogs: CmsAuditLogRecord[] = [];
  languages: Array<{ code: string; label: string; nativeLabel: string; active: boolean }> = [
    { code: 'en', label: 'English', nativeLabel: 'English', active: true },
    { code: 'kok', label: 'Konkani', nativeLabel: 'कोंकणी / Konkani', active: true },
    { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी', active: true },
    { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', active: false },
  ];

  assignForm: {
    uid: string;
    displayName: string;
    email: string;
    cmsRole: CmsRole;
    localityId: string;
  } = {
    uid: '',
    displayName: '',
    email: '',
    cmsRole: 'news_editor',
    localityId: 'loc_in_ga_sg_ponda',
  };

  catForm: {
    name: string;
    kok: string;
    mr: string;
    mappedFeedCategory: NewsCategory;
    contentTypes: CmsContentType[];
    requiresHumanVerification: boolean;
  } = {
    name: '',
    kok: '',
    mr: '',
    mappedFeedCategory: 'local_news',
    contentTypes: ['editorial_original', 'publisher_news'],
    requiresHumanVerification: false,
  };

  async ngOnInit(): Promise<void> {
    const role = await this.fb.getCurrentCmsRole(false);
    if (role) {
      this.currentCmsRoleLabel = CMS_ROLE_LABELS[role];
    }
    await this.loadAll();
  }

  roleLabel(role: CmsRole): string {
    return CMS_ROLE_LABELS[role] ?? role;
  }

  async loadAll(): Promise<void> {
    this.busy = true;
    try {
      const [staff, cats, logs, roleMeta] = await Promise.all([
        this.cms.fetchStaffMembers().catch(() => []),
        this.cms.fetchCategories().catch(() => []),
        this.cms.fetchCmsAuditLogs().catch(() => []),
        this.cms.fetchRolesAndLanguages().catch(() => null),
      ]);
      this.staff = staff;
      this.categories = cats;
      this.auditLogs = logs;
      if (roleMeta?.languages) {
        this.languages = roleMeta.languages;
      }
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async runBootstrap(): Promise<void> {
    this.busy = true;
    try {
      const res = await this.cms.bootstrapPhase1();
      this.snack.open(
        `Bootstrapped ${res.rolesCount} roles, ${res.categoriesCount} categories, ${res.sourcesSeeded} Goa sources.`,
        'OK',
        { duration: 4000 }
      );
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Bootstrap failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async assignRole(): Promise<void> {
    if (!this.assignForm.uid.trim()) {
      this.snack.open('Enter a Firebase Auth UID.', 'Close', { duration: 3000 });
      return;
    }
    this.busy = true;
    try {
      const res = await this.cms.assignStaffRole({
        uid: this.assignForm.uid.trim(),
        displayName: this.assignForm.displayName.trim() || 'Goa Connect Staff',
        email: this.assignForm.email.trim() || null,
        cmsRole: this.assignForm.cmsRole,
        assignedLocalityIds: [this.assignForm.localityId.trim() || 'loc_in_ga_sg_ponda'],
        isActive: true,
      });
      this.snack.open(
        res.claimsSynced
          ? 'Role saved and Firebase custom claims synced.'
          : 'Role saved to Firestore (configure SA secret on Worker for automatic claim sync).',
        'OK',
        { duration: 4000 }
      );
      this.assignForm.uid = '';
      this.assignForm.displayName = '';
      this.assignForm.email = '';
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Role assignment failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async saveCategory(): Promise<void> {
    if (this.catForm.name.trim().length < 2) {
      this.snack.open('Enter a category name.', 'Close', { duration: 3000 });
      return;
    }
    this.busy = true;
    try {
      await this.cms.saveCategory({
        name: this.catForm.name.trim(),
        localizedNames: {
          ...(this.catForm.kok.trim() ? { kok: this.catForm.kok.trim() } : {}),
          ...(this.catForm.mr.trim() ? { mr: this.catForm.mr.trim() } : {}),
        },
        mappedFeedCategory: this.catForm.mappedFeedCategory,
        contentTypes: this.catForm.contentTypes,
        requiresHumanVerification: this.catForm.requiresHumanVerification,
      });
      this.catForm.name = '';
      this.catForm.kok = '';
      this.catForm.mr = '';
      this.snack.open('Category saved.', 'OK', { duration: 3000 });
      await this.loadAll();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Category save failed', 'Close', {
        duration: 4000,
      });
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
