import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSlideToggleModule } from '@angular/material/slide-toggle';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import {
  DEFAULT_GUEST_ACCESS_CONFIG,
  GOA_LOCALITIES_SEED,
  LOCATION_ENTITY_TYPES,
  normalizeGuestAccessConfig,
  type AppSettings,
  type Locality,
  type LocalityLevel,
  type LocationAliasRecord,
  type LocationEntityType,
  type SupportedLanguage,
} from '../../shared';
import { AdminDataService } from '../../core/firebase/admin-data.service';
import { CmsFoundationService } from '../../core/services/cms-foundation.service';

@Component({
  selector: 'app-localities-settings',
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
  ],
  template: `
    <h1>Goa Localities Hierarchy & Feature Flags</h1>

    <mat-tab-group>
      <mat-tab label="Localities ({{ localities.length }} in Firestore)">
        <div class="tab-body stack">
          <mat-card class="panel">
            <div class="row-between">
              <div>
                <h2>Goa 3-District Geography & Panchayat / Ward Registry</h2>
                <p class="muted">
                  Official hierarchy: India → Goa → Districts (<strong>North Goa</strong>,
                  <strong>South Goa [Ponda Pilot]</strong>, <strong>Kushavati</strong>) → 12 Talukas →
                  Revenue Villages, Panchayats, Municipalities, Wards & Landmarks ({{ seedCount }} seeded nodes).
                </p>
              </div>
              <button mat-flat-button color="primary" type="button" [disabled]="seedBusy" (click)="syncSeed()">
                {{ seedBusy ? 'Syncing Goa Seed…' : 'Sync 3-District Goa Seed' }}
              </button>
            </div>

            <div class="district-chips">
              <span class="pill">North Goa (5 talukas · Panaji)</span>
              <span class="pill pilot-pill">South Goa (3 talukas · Ponda Pilot + Margao + Mormugao)</span>
              <span class="pill">Kushavati (4 talukas · Quepem, Sanguem, Canacona, Dharbandora)</span>
            </div>

            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>New Location Name (English)</mat-label>
                <input matInput [(ngModel)]="newName" placeholder="e.g. Tonca Ward 4 or Borim Panchayat" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Entity Type (Panchayat vs Revenue Village)</mat-label>
                <mat-select [(ngModel)]="newEntityType">
                  @for (et of entityTypeOptions; track et) {
                    <mat-option [value]="et">{{ et }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Feed Level</mat-label>
                <mat-select [(ngModel)]="newLevel">
                  <mat-option value="city_village">Village / Panchayat / Town</mat-option>
                  <mat-option value="ward">Ward / Neighbourhood / Landmark</mat-option>
                  <mat-option value="taluka">Taluka</mat-option>
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Parent Locality</mat-label>
                <mat-select [(ngModel)]="newParentId">
                  @for (p of parentOptions; track p.id) {
                    <mat-option [value]="p.id">{{ p.name }} ({{ p.level }})</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Konkani Name (optional)</mat-label>
                <input matInput [(ngModel)]="newKokName" placeholder="कोंकणी नांव" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Marathi Name (optional)</mat-label>
                <input matInput [(ngModel)]="newMrName" placeholder="मराठी नाव" />
              </mat-form-field>
            </div>

            <button mat-stroked-button color="primary" type="button" (click)="addLocality()">
              Add Location Node
            </button>
          </mat-card>

          <mat-card class="panel stack">
            <h2>Location Aliases & Konkani/Marathi Search Variants ({{ aliases.length }})</h2>
            <p class="muted">
              Map traditional village names, colony names, panchayat spans, or legacy boundary IDs without breaking historical content.
            </p>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Target Location</mat-label>
                <mat-select [(ngModel)]="aliasForm.locationId">
                  @for (p of parentOptions; track p.id) {
                    <mat-option [value]="p.id">{{ p.name }} ({{ p.id }})</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Alias Name</mat-label>
                <input matInput [(ngModel)]="aliasForm.alias" placeholder="e.g. Phonda / Madgaon" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Language</mat-label>
                <mat-select [(ngModel)]="aliasForm.language">
                  <mat-option value="en">English</mat-option>
                  <mat-option value="kok">Konkani</mat-option>
                  <mat-option value="mr">Marathi</mat-option>
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Alias Type</mat-label>
                <mat-select [(ngModel)]="aliasForm.aliasType">
                  <mat-option value="traditional_name">Traditional Name</mat-option>
                  <mat-option value="panchayat">Panchayat Span</mat-option>
                  <mat-option value="colony">Colony / Neighbourhood</mat-option>
                  <mat-option value="spelling_variant">Spelling Variant</mat-option>
                  <mat-option value="legacy_id">Legacy Boundary ID</mat-option>
                </mat-select>
              </mat-form-field>
            </div>
            <div>
              <button mat-stroked-button color="primary" type="button" (click)="addAlias()">
                Save Location Alias
              </button>
            </div>
          </mat-card>

          <mat-form-field appearance="outline" class="search-field">
            <mat-label>Filter localities by name or ID</mat-label>
            <input matInput [(ngModel)]="localityQuery" />
          </mat-form-field>

          <div class="loc-grid">
            @for (loc of filteredLocalities(); track loc.id) {
              <mat-card class="panel loc-card">
                <div class="row-between">
                  <div>
                    <strong>{{ loc.name }}</strong>
                    <span class="pill">{{ loc.level }}</span>
                    <div class="muted"><code>{{ loc.id }}</code></div>
                  </div>
                  <button mat-stroked-button type="button" (click)="toggleActive(loc)">
                    {{ loc.isActive ? 'Disable' : 'Enable' }}
                  </button>
                </div>
              </mat-card>
            }
          </div>
        </div>
      </mat-tab>

      <mat-tab label="Feature Flags & Phase 2 Controls">
        <div class="tab-body">
          @if (settings) {
            <mat-card class="panel stack">
              <h2>Application Settings &amp; Feature Flags (App &amp; Web)</h2>
              <p class="muted">
                Syncs live with both the <strong>Goa Connect Mobile App</strong> and <strong>Web App</strong> via
                <code>nextdoor/data/appSettings/global</code>. Remember to keep Firebase Remote Config defaults aligned for mobile cold start.
              </p>

              <mat-form-field appearance="outline" class="search-field">
                <mat-label>Configurable App Display Name</mat-label>
                <input matInput [(ngModel)]="settings.appDisplayName" />
              </mat-form-field>

              <div class="toggle-list">
                <mat-slide-toggle [(ngModel)]="settings.featureFlags.marketplaceEnabled">
                  Marketplace Enabled (Phase 2 — Tab 4)
                </mat-slide-toggle>
                <mat-slide-toggle [(ngModel)]="settings.featureFlags.groupsEnabled">
                  Neighbourhood Groups Enabled (Phase 2)
                </mat-slide-toggle>
                <mat-slide-toggle [(ngModel)]="settings.featureFlags.eventsEnabled">
                  Local Events & RSVPs Enabled (Phase 2)
                </mat-slide-toggle>
                <mat-slide-toggle [(ngModel)]="settings.featureFlags.businessesEnabled">
                  Local Business Directory Enabled (Phase 2)
                </mat-slide-toggle>
              </div>

              @if (settings.guestAccess; as guestCfg) {
                <hr style="border:none;border-top:1px solid var(--gc-border);margin:12px 0;" />
                <h3>Guest Access &amp; Rate-Limit Controls</h3>
                <p class="muted">
                  Configure capabilities for Firebase Anonymous Guest users live without releasing a mobile app update.
                  Note: Residency verification and privileged roles remain strictly locked for guests.
                </p>
                <div class="toggle-list">
                  <mat-slide-toggle [(ngModel)]="guestCfg.guestAccessEnabled">
                    Allow "Continue as Guest" Anonymous Sign-In
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestLocalitySelection">
                    Guests can switch &amp; browse public Goa localities
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestFollowLocalities">
                    Guests can save followed locality preferences
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestContentReports">
                    Guests can report harmful content (rate-limited)
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestPostCreate">
                    Guests can create neighbourhood posts
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestComment">
                    Guests can post comments &amp; replies
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestLike">
                    Guests can like posts &amp; news
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestBookmark">
                    Guests can bookmark items
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestMediaUpload">
                    Guests can upload media (note: Worker enforces media lock unless registered)
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestFollowUsers">
                    Guests can follow neighbours &amp; publishers
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestJoinNeighbourhood">
                    Guests can verify / join neighbourhoods
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestCreateCitizenReport">
                    Guests can submit civic citizen reports
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestEventsAndGroups">
                    Guests can RSVP to events &amp; join groups
                  </mat-slide-toggle>
                  <mat-slide-toggle [(ngModel)]="guestCfg.allowGuestMarketplace">
                    Guests can create or enquire on Marketplace listings
                  </mat-slide-toggle>
                </div>
                <div class="form-grid">
                  <mat-form-field appearance="outline">
                    <mat-label>Max Guest Content Reports / Hour</mat-label>
                    <input
                      matInput
                      type="number"
                      min="1"
                      max="100"
                      [(ngModel)]="guestCfg.maxGuestReportsPerHour"
                    />
                  </mat-form-field>
                  <mat-form-field appearance="outline">
                    <mat-label>Max Guest Followed Localities</mat-label>
                    <input
                      matInput
                      type="number"
                      min="1"
                      max="15"
                      [(ngModel)]="guestCfg.maxGuestFollowedLocalities"
                    />
                  </mat-form-field>
                </div>
              }

              <div>
                <button mat-flat-button color="primary" type="button" (click)="saveFlags()">
                  Save App Settings
                </button>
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
        gap: 14px;
      }
      .panel {
        padding: 18px;
        border-radius: 12px;
        border: 1px solid var(--gc-border);
      }
      .row-between {
        display: flex;
        justify-content: space-between;
        align-items: center;
        gap: 12px;
        flex-wrap: wrap;
      }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 10px;
        margin-top: 12px;
      }
      .search-field {
        width: 100%;
        max-width: 420px;
      }
      .loc-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(300px, 1fr));
        gap: 10px;
      }
      .pill {
        display: inline-block;
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 11px;
        font-weight: 600;
        background: #eef2ee;
        margin-left: 6px;
      }
      .pilot-pill {
        background: #e6f4eb;
        color: #0d6538;
      }
      .district-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin: 10px 0 4px;
      }
      .muted {
        font-size: 12px;
        color: var(--gc-text-secondary);
        margin-top: 4px;
      }
      .toggle-list {
        display: flex;
        flex-direction: column;
        gap: 14px;
        padding: 8px 0;
      }
    `,
  ],
})
export class LocalitiesSettingsComponent implements OnInit {
  private readonly adminData = inject(AdminDataService);
  private readonly cmsFoundation = inject(CmsFoundationService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  readonly seedCount = GOA_LOCALITIES_SEED.length;
  readonly entityTypeOptions = LOCATION_ENTITY_TYPES;
  readonly parentOptions = GOA_LOCALITIES_SEED.filter(
    (l) => l.level === 'taluka' || l.level === 'city_village' || l.level === 'district'
  );

  localities: Locality[] = [];
  aliases: LocationAliasRecord[] = [];
  settings: AppSettings | null = null;
  localityQuery = '';
  seedBusy = false;

  newName = '';
  newLevel: LocalityLevel = 'ward';
  newEntityType: LocationEntityType = 'panchayat';
  newParentId = 'loc_in_ga_sg_ponda';
  newKokName = '';
  newMrName = '';

  aliasForm: {
    locationId: string;
    alias: string;
    language: SupportedLanguage;
    aliasType: LocationAliasRecord['aliasType'];
  } = {
    locationId: 'loc_in_ga_sg_ponda',
    alias: '',
    language: 'kok',
    aliasType: 'traditional_name',
  };

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    try {
      const [locs, appSettings, locAliases] = await Promise.all([
        this.adminData.fetchLocalities(),
        this.adminData.fetchAppSettings(),
        this.cmsFoundation.fetchLocationAliases().catch(() => []),
      ]);
      this.localities = locs;
      this.aliases = locAliases;
      this.settings = {
        ...appSettings,
        guestAccess: normalizeGuestAccessConfig(
          appSettings.guestAccess ?? DEFAULT_GUEST_ACCESS_CONFIG
        ),
      };
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed loading localities/settings', 'Close', {
        duration: 4000,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  filteredLocalities(): Locality[] {
    const q = this.localityQuery.trim().toLowerCase();
    const source = this.localities;
    if (!q) return source.slice(0, 60);
    return source
      .filter((l) => l.name.toLowerCase().includes(q) || l.id.toLowerCase().includes(q))
      .slice(0, 60);
  }

  async syncSeed(): Promise<void> {
    if (this.seedBusy) return;
    this.seedBusy = true;
    try {
      const synced = await this.adminData.syncSeedLocalitiesToFirestore();
      this.snack.open(`Synced ${synced} Goa localities into Firestore.`, 'OK', { duration: 3500 });
      await this.load();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed syncing Goa localities.';
      this.snack.open(message, 'Dismiss', { duration: 8000 });
    } finally {
      this.seedBusy = false;
      this.cdr.detectChanges();
    }
  }

  async addLocality(): Promise<void> {
    if (this.newName.trim().length < 2) {
      this.snack.open('Enter a valid locality name.', 'Close', { duration: 3000 });
      return;
    }
    const created = await this.adminData.createLocalityNode({
      name: this.newName,
      level: this.newLevel,
      parentId: this.newParentId,
    });
    await this.cmsFoundation
      .upsertLocationNode({
        id: created.id,
        name: created.name,
        level: created.level,
        parentId: created.parentId,
        ancestors: created.ancestors,
        entityType: this.newEntityType,
        localizedNames: {
          ...(this.newKokName.trim() ? { kok: this.newKokName.trim() } : {}),
          ...(this.newMrName.trim() ? { mr: this.newMrName.trim() } : {}),
        },
        boundaryVersion: 1,
      })
      .catch(() => undefined);
    this.newName = '';
    this.newKokName = '';
    this.newMrName = '';
    this.snack.open('Location node created.', 'OK', { duration: 3000 });
    await this.load();
  }

  async addAlias(): Promise<void> {
    if (this.aliasForm.alias.trim().length < 2) {
      this.snack.open('Enter an alias name.', 'Close', { duration: 3000 });
      return;
    }
    await this.cmsFoundation.addLocationAlias(this.aliasForm.locationId, {
      alias: this.aliasForm.alias.trim(),
      language: this.aliasForm.language,
      aliasType: this.aliasForm.aliasType,
    });
    this.aliasForm.alias = '';
    this.snack.open('Location alias saved.', 'OK', { duration: 3000 });
    await this.load();
  }

  async toggleActive(loc: Locality): Promise<void> {
    await this.adminData.toggleLocalityActive(loc);
    this.snack.open(`${loc.name} updated.`, 'OK', { duration: 2500 });
    await this.load();
  }

  async saveFlags(): Promise<void> {
    if (!this.settings) return;
    this.settings = {
      ...this.settings,
      guestAccess: normalizeGuestAccessConfig(this.settings.guestAccess),
    };
    await this.adminData.saveAppSettings(this.settings);
    this.snack.open('Feature flag & guest capability settings saved to Firestore.', 'OK', { duration: 3000 });
  }
}
