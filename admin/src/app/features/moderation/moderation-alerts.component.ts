import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatCheckboxModule } from '@angular/material/checkbox';
import { provideNativeDateAdapter } from '@angular/material/core';
import { MatDatepickerModule } from '@angular/material/datepicker';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSelectModule } from '@angular/material/select';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { ActivatedRoute } from '@angular/router';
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
import {
  ALERT_SEVERITIES,
  GOA_LOCALITIES_SEED,
  combineDateAndTimeLocal,
  extractDateFromLocalDateTime,
  extractTimeFromLocalDateTime,
  formatIndianDateTime,
  fromDatePickerValue,
  isExpiredTimestamp,
  resolveExpiryTimestampFromDate,
  toDatePickerValue,
  type AlertSeverity,
  type Comment,
  type ContentReport,
  type LocalityAlert,
  type ModerationLog,
  type ModerationStatus,
  type Post,
  type MediaAttachment,
} from '../../shared';
import { AdminDataService, type CommunityIdentityOption } from '../../core/firebase/admin-data.service';
import { CitizenReportsComponent } from '../reports/citizen-reports.component';
import { CommunityGroupsTabComponent } from './community-groups-tab.component';

@Component({
  selector: 'app-moderation-alerts',
  standalone: true,
  providers: [provideNativeDateAdapter()],
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatCheckboxModule,
    MatDatepickerModule,
    MatTabsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSelectModule,
    MatSnackBarModule,
    AgGridAngular,
    AdminAutoGridHeightDirective,
    CitizenReportsComponent,
    CommunityGroupsTabComponent,
  ],
  template: `
    <h1>Moderation, Citizen Reports, Alerts &amp; Audit Trail</h1>

    <mat-tab-group [(selectedIndex)]="activeTabIndex">
      <mat-tab label="Reported Content ({{ pendingReportsCount }} pending)">
        <div class="tab-body stack">
          <div class="kpi-chip-row">
            <button
              type="button"
              class="kpi-chip"
              [class.active]="reportStatusFilter === 'all'"
              (click)="setReportStatusFilter('all')"
            >
              All <strong>{{ contentReports.length }}</strong>
            </button>
            <button
              type="button"
              class="kpi-chip warn"
              [class.active]="reportStatusFilter === 'open'"
              (click)="setReportStatusFilter('open')"
            >
              Pending / Reviewing <strong>{{ pendingReportsCount }}</strong>
            </button>
            <button
              type="button"
              class="kpi-chip ok"
              [class.active]="reportStatusFilter === 'action_taken'"
              (click)="setReportStatusFilter('action_taken')"
            >
              Action Taken <strong>{{ actionTakenReportsCount }}</strong>
            </button>
            <button
              type="button"
              class="kpi-chip"
              [class.active]="reportStatusFilter === 'dismissed'"
              (click)="setReportStatusFilter('dismissed')"
            >
              Dismissed <strong>{{ dismissedReportsCount }}</strong>
            </button>
          </div>
          <div class="table-toolbar">
            <mat-form-field appearance="outline" class="quick-filter">
              <mat-label>Search reporter, status, reason, target path, or details</mat-label>
              <input matInput [(ngModel)]="quickFilters.reports" (ngModelChange)="applyQuickFilter('reports')" placeholder="Quick filter..." />
            </mat-form-field>
            <button mat-stroked-button type="button" (click)="resetFilter('reports'); setReportStatusFilter('all')">Reset Filters</button>
            <button mat-stroked-button color="primary" type="button" [disabled]="loadingQueue" (click)="refreshQueue()">
              {{ loadingQueue ? 'Refreshing…' : 'Refresh Queue' }}
            </button>
          </div>
          <ag-grid-angular
            class="mod-ag-grid"
            appAutoGridHeight
            [theme]="gridTheme"
            [rowData]="filteredContentReports"
            [columnDefs]="reportColDefs"
            [defaultColDef]="defaultColDef"
            [pagination]="true"
            [paginationPageSize]="pageSize"
            [paginationPageSizeSelector]="pageSizeSelector"
            [rowHeight]="56"
            [headerHeight]="44"
            (gridReady)="onGridReady('reports', $event)"
          />
        </div>
      </mat-tab>

      <mat-tab label="Questions ({{ questionPosts.length }})">
        <div class="tab-body stack">
          <div class="table-toolbar">
            <mat-form-field appearance="outline" class="quick-filter">
              <mat-label>Search question, author, or locality</mat-label>
              <input matInput [(ngModel)]="quickFilters.questions" (ngModelChange)="applyQuickFilter('questions')" placeholder="Quick filter..." />
            </mat-form-field>
            <button mat-stroked-button type="button" (click)="resetFilter('questions')">Reset Filters</button>
          </div>
          <ag-grid-angular
            class="mod-ag-grid"
            appAutoGridHeight
            [theme]="gridTheme"
            [rowData]="questionPosts"
            [columnDefs]="questionColDefs"
            [defaultColDef]="defaultColDef"
            [pagination]="true"
            [paginationPageSize]="pageSize"
            [paginationPageSizeSelector]="pageSizeSelector"
            [rowHeight]="64"
            [headerHeight]="44"
            (gridReady)="onGridReady('questions', $event)"
          />
        </div>
      </mat-tab>

      <mat-tab label="Community Posts ({{ posts.length }})">
        <div class="tab-body stack">
          <div class="row-between">
            <h2>Community Management</h2>
            <div class="action-row">
              <button mat-stroked-button type="button" (click)="openCommunityBulkComposer()">Bulk Create from JSON</button>
              <button mat-flat-button color="primary" type="button" (click)="openCommunityComposer()">Create Community Post</button>
            </div>
          </div>
          @if (communityBulkOpen) {
            <mat-card class="panel stack">
              <h3>Bulk Create Community Posts</h3>
              <p class="muted">Paste a JSON array of up to 10 text posts. Choose one publishing account and status for the batch. Each item needs a body; category and location can be set per post.</p>
              <div class="form-grid">
                <mat-form-field appearance="outline">
                  <mat-label>Publish as (required)</mat-label>
                  <mat-select [(ngModel)]="communityBulkIdentityId" (ngModelChange)="resetCommunityBulkPreview()">
                    @for (identity of communityIdentities; track identity.id) { <mat-option [value]="identity.id">{{ identity.label }}</mat-option> }
                    @empty { <mat-option disabled>{{ communityBulkLoadingIdentities ? 'Loading accounts…' : 'No authorized accounts available' }}</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Publishing status for batch</mat-label>
                  <mat-select [(ngModel)]="communityBulkWorkflowState" (ngModelChange)="resetCommunityBulkPreview()">
                    <mat-option value="draft">Draft</mat-option>
                    <mat-option value="pending_approval">Pending Approval</mat-option>
                    <mat-option value="published">Publish Now</mat-option>
                  </mat-select>
                </mat-form-field>
              </div>
              @if (communityBulkLoadingIdentities) { <p class="muted">Loading authorized publishing accounts…</p> }
              @if (communityBulkIdentityWarning) { <p class="muted">{{ communityBulkIdentityWarning }}</p> }
              @if (!communityBulkLoadingIdentities && !communityIdentities.length) { <p class="muted">No authorized publishing account is available for your admin account. Ask an administrator to grant publishing permission or authorize a publisher identity.</p> }
              <mat-form-field appearance="outline">
                <mat-label>Posts JSON</mat-label>
                <textarea matInput rows="12" [(ngModel)]="communityBulkJson" (ngModelChange)="resetCommunityBulkPreview()" placeholder='[{"body":"Welcome to Goa Connect!","categoryTag":"community_announcements","locationId":"loc_in_ga"}]'></textarea>
              </mat-form-field>
              <p class="muted">Allowed fields: <code>body</code> (required), <code>categoryTag</code>, <code>locationId</code>, <code>externalLinks</code> (array of up to 5 URLs). Missing category/location use the defaults below.</p>
              <div class="form-grid">
                <mat-form-field appearance="outline">
                  <mat-label>Default category</mat-label>
                  <mat-select [(ngModel)]="communityBulkDefaultCategory" (ngModelChange)="resetCommunityBulkPreview()">
                    @for (category of communityCategories; track category.id) { <mat-option [value]="category.id">{{ category.label }}</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Default location</mat-label>
                  <mat-select [(ngModel)]="communityBulkDefaultLocationId" (ngModelChange)="resetCommunityBulkPreview()">
                    @for (loc of communityLocations; track loc.id) { <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level.replace('_', ' ') }})</mat-option> }
                  </mat-select>
                </mat-form-field>
              </div>
              @if (communityBulkValidationMessage) { <p class="muted">{{ communityBulkValidationMessage }}</p> }
              @if (communityBulkResults.length) { <div class="stack"><strong>Import results</strong>@for (result of communityBulkResults; track $index) { <p class="muted">{{ result }}</p> }</div> }
              <div class="action-row">
                <button mat-stroked-button type="button" [disabled]="savingCommunityBulk" (click)="validateCommunityBulkJson()">Validate JSON</button>
                @if (communityBulkRows.length) {
                  <button mat-flat-button color="primary" type="button" [disabled]="savingCommunityBulk || !communityBulkIdentityId" (click)="createCommunityBulkPosts()">
                    {{ savingCommunityBulk ? 'Creating…' : 'Create ' + communityBulkRows.length + ' Posts' }}
                  </button>
                }
                <button mat-stroked-button type="button" [disabled]="savingCommunityBulk" (click)="closeCommunityBulkComposer()">Close</button>
              </div>
            </mat-card>
          }
          @if (communityComposerOpen) {
            <mat-card class="panel stack">
              <h3>{{ editingCommunityPost ? 'Edit Community Post' : 'Create Community Post' }}</h3>
              <p class="muted">Posts display the selected publishing account. Organization and government accounts require verified authorization.</p>
              <div class="form-grid">
                <mat-form-field appearance="outline">
                  <mat-label>Publish as</mat-label>
                  <mat-select [(ngModel)]="communityIdentityId">
                    @for (identity of communityIdentities; track identity.id) { <mat-option [value]="identity.id">{{ identity.label }}</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Category</mat-label>
                  <mat-select [(ngModel)]="communityCategory">
                    @for (category of communityCategories; track category.id) { <mat-option [value]="category.id">{{ category.label }}</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Location audience</mat-label>
                  <mat-select [(ngModel)]="communityLocationId" (ngModelChange)="communityVisibility = $event === 'loc_in_ga' ? 'public' : 'locality'">
                    @for (loc of communityLocations; track loc.id) { <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level.replace('_', ' ') }})</mat-option> }
                  </mat-select>
                </mat-form-field>
                <mat-form-field appearance="outline">
                  <mat-label>Publishing status</mat-label>
                  <mat-select [(ngModel)]="communityWorkflowState">
                    <mat-option value="draft">Draft</mat-option>
                    <mat-option value="pending_approval">Pending Approval</mat-option>
                    <mat-option value="published">Publish Now</mat-option>
                    @if (communityPostSchedulingEnabled) { <mat-option value="scheduled">Scheduled</mat-option> }
                  </mat-select>
                </mat-form-field>
                @if (communityPostSchedulingEnabled && communityWorkflowState === 'scheduled') {
                  <mat-form-field appearance="outline">
                    <mat-label>Publish Date</mat-label>
                    <input
                      matInput
                      [matDatepicker]="scheduleDatePicker"
                      [ngModel]="toDatePickerValue(extractDateFromLocalDateTime(communityScheduledAtInput))"
                      (ngModelChange)="onScheduleDateChange($event)"
                      (click)="scheduleDatePicker.open()"
                      placeholder="MM/DD/YYYY"
                    />
                    <mat-datepicker-toggle matIconSuffix [for]="scheduleDatePicker"></mat-datepicker-toggle>
                    <mat-datepicker #scheduleDatePicker></mat-datepicker>
                  </mat-form-field>
                  <mat-form-field appearance="outline">
                    <mat-label>Publish Time</mat-label>
                    <input
                      matInput
                      type="time"
                      [ngModel]="extractTimeFromLocalDateTime(communityScheduledAtInput, '09:00')"
                      (ngModelChange)="onScheduleTimeChange($event)"
                    />
                  </mat-form-field>
                  <p class="muted">Scheduled posts are checked once per day, so publication may be delayed by up to one day.</p>
                }
              </div>
              <mat-form-field appearance="outline">
                <mat-label>Post text</mat-label>
                <textarea matInput rows="5" maxlength="3000" [(ngModel)]="communityBody"></textarea>
                <mat-hint align="end">{{ communityBody.length }}/3000</mat-hint>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>External links (optional, one per line)</mat-label>
                <textarea matInput rows="2" [(ngModel)]="communityLinksText"></textarea>
              </mat-form-field>
              <label class="file-picker">Images (up to 10, max 10 MB each)
                <input type="file" accept="image/jpeg,image/png,image/webp" multiple (change)="onCommunityImageFiles($event)" />
              </label>
              @if (selectedCommunityImages.length || communityMedia.length) { <p class="muted">{{ communityMedia.length }} attached · {{ selectedCommunityImages.length }} new image(s) selected</p> }
              <div class="action-row">
                <button mat-flat-button color="primary" type="button" [disabled]="savingCommunityPost || !communityBody.trim() || !communityIdentityId" (click)="saveCommunityPost()">
                  {{ savingCommunityPost ? 'Saving…' : communityWorkflowState === 'published' ? 'Publish Post' : communityWorkflowState === 'scheduled' ? 'Schedule Post' : 'Save Post' }}
                </button>
                <button mat-stroked-button type="button" (click)="closeCommunityComposer()">Cancel</button>
              </div>
            </mat-card>
          }
          <div class="kpi-chip-row">
            <button
              type="button"
              class="kpi-chip"
              [class.active]="postsSourceFilter === 'all'"
              (click)="setPostsSourceFilter('all')"
            >
              All Posts <strong>{{ posts.length }}</strong>
            </button>
            <button
              type="button"
              class="kpi-chip ok"
              [class.active]="postsSourceFilter === 'users'"
              (click)="setPostsSourceFilter('users')"
            >
              Actual Users <strong>{{ userPostsCount }}</strong>
            </button>
            <button
              type="button"
              class="kpi-chip"
              [class.active]="postsSourceFilter === 'system'"
              (click)="setPostsSourceFilter('system')"
            >
              CMS / Publisher <strong>{{ systemPostsCount }}</strong>
            </button>
          </div>
          <div class="table-toolbar">
            <mat-form-field appearance="outline" class="quick-filter">
              <mat-label>Search post body, author, locality, type, or status</mat-label>
              <input matInput [(ngModel)]="quickFilters.posts" (ngModelChange)="applyQuickFilter('posts')" placeholder="Quick filter..." />
            </mat-form-field>
            <button mat-stroked-button type="button" (click)="resetFilter('posts'); setPostsSourceFilter('all')">Reset Filters</button>
          </div>
          <ag-grid-angular
            class="mod-ag-grid"
            appAutoGridHeight
            [theme]="gridTheme"
            [rowData]="filteredPosts"
            [columnDefs]="postColDefs"
            [defaultColDef]="defaultColDef"
            [pagination]="true"
            [paginationPageSize]="pageSize"
            [paginationPageSizeSelector]="pageSizeSelector"
            [rowHeight]="58"
            [headerHeight]="44"
            (gridReady)="onGridReady('posts', $event)"
          />
        </div>
      </mat-tab>

      <mat-tab label="Locality Emergency Alerts ({{ alerts.length }})">
        <div class="tab-body stack">
          <mat-card class="panel">
            <h2>Broadcast Official Locality Alert</h2>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Target Goa Locality</mat-label>
                <mat-select [(ngModel)]="alertLocalityId">
                  @for (loc of localityOptions; track loc.id) {
                    <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Severity</mat-label>
                <mat-select [(ngModel)]="alertSeverity">
                  @for (sev of severities; track sev) {
                    <mat-option [value]="sev">{{ sev }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Title</mat-label>
                <input matInput [(ngModel)]="alertTitle" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Hide after Date (optional)</mat-label>
                <input
                  matInput
                  [matDatepicker]="modAlertExpiresPicker"
                  [ngModel]="toDatePickerValue(alertExpiresDate)"
                  (ngModelChange)="alertExpiresDate = fromDatePickerValue($event)"
                  (click)="modAlertExpiresPicker.open()"
                  placeholder="MM/DD/YYYY"
                />
                <mat-datepicker-toggle matIconSuffix [for]="modAlertExpiresPicker"></mat-datepicker-toggle>
                <mat-datepicker #modAlertExpiresPicker></mat-datepicker>
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Hide at Time (optional, default 23:59)</mat-label>
                <input matInput type="time" [(ngModel)]="alertExpiresTime" />
              </mat-form-field>

              <mat-form-field appearance="outline">
                <mat-label>Or Expires in Hours (if no date set)</mat-label>
                <input matInput type="number" min="1" [(ngModel)]="alertHours" />
              </mat-form-field>

              <mat-form-field appearance="outline" class="span-2">
                <mat-label>Alert Details</mat-label>
                <textarea matInput rows="3" [(ngModel)]="alertBody"></textarea>
              </mat-form-field>
            </div>
            <div class="action-row" style="border-top: none; padding-top: 0;">
              <button mat-flat-button color="warn" type="button" (click)="broadcastAlert()">
                Publish Locality Alert
              </button>
              <mat-checkbox [(ngModel)]="hideExpiredAlerts">
                Hide expired / inactive alerts ({{ expiredOrInactiveAlertsCount }})
              </mat-checkbox>
              @if (expiredActiveAlertsCount > 0) {
                <button mat-stroked-button type="button" (click)="deactivateAllExpired()">
                  Deactivate Expired ({{ expiredActiveAlertsCount }})
                </button>
              }
            </div>
          </mat-card>

          <div class="table-toolbar">
            <mat-form-field appearance="outline" class="quick-filter">
              <mat-label>Search alert title, body, severity, or locality</mat-label>
              <input matInput [(ngModel)]="quickFilters.alerts" (ngModelChange)="applyQuickFilter('alerts')" placeholder="Quick filter..." />
            </mat-form-field>
            <button mat-stroked-button type="button" (click)="resetFilter('alerts')">Reset Filters</button>
          </div>
          <ag-grid-angular
            class="mod-ag-grid"
            appAutoGridHeight
            [theme]="gridTheme"
            [rowData]="visibleAlerts"
            [columnDefs]="alertColDefs"
            [defaultColDef]="defaultColDef"
            [pagination]="true"
            [paginationPageSize]="pageSize"
            [paginationPageSizeSelector]="pageSizeSelector"
            [rowHeight]="56"
            [headerHeight]="44"
            (gridReady)="onGridReady('alerts', $event)"
          />
        </div>
      </mat-tab>

      <mat-tab label="Citizen Reports">
        <div class="tab-body">
          <app-citizen-reports></app-citizen-reports>
        </div>
      </mat-tab>

      <mat-tab label="Neighbourhood Groups">
        <div class="tab-body">
          <app-community-groups-tab></app-community-groups-tab>
        </div>
      </mat-tab>

      <mat-tab label="Audit Logs ({{ logs.length }})">
        <div class="tab-body stack">
          <div class="table-toolbar">
            <mat-form-field appearance="outline" class="quick-filter">
              <mat-label>Search action, target, actor, or note</mat-label>
              <input matInput [(ngModel)]="quickFilters.logs" (ngModelChange)="applyQuickFilter('logs')" placeholder="Quick filter..." />
            </mat-form-field>
            <button mat-stroked-button type="button" (click)="resetFilter('logs')">Reset Filters</button>
          </div>
          <ag-grid-angular
            class="mod-ag-grid"
            appAutoGridHeight
            [theme]="gridTheme"
            [rowData]="logs"
            [columnDefs]="logColDefs"
            [defaultColDef]="defaultColDef"
            [pagination]="true"
            [paginationPageSize]="pageSize"
            [paginationPageSizeSelector]="pageSizeSelector"
            [rowHeight]="54"
            [headerHeight]="44"
            (gridReady)="onGridReady('logs', $event)"
          />
        </div>
      </mat-tab>
    </mat-tab-group>

    <!-- Centered Report Inspector / Resolution Modal -->
    @if (selectedReport; as rep) {
      <div class="drawer-backdrop" (click)="selectedReport = null">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <h2>Reported Content · {{ rep.reason }}</h2>
              <div class="muted">
                Status: <strong>{{ rep.status }}</strong> · Type: <strong>{{ rep.targetType }}</strong> ·
                <code>{{ rep.targetPath }}</code>
              </div>
            </div>
            <button mat-stroked-button type="button" (click)="selectedReport = null">Close</button>
          </div>
          <div class="drawer-body stack">
            <div class="meta-grid">
              <div class="meta-card">
                <div class="meta-label">Reported By</div>
                <div><strong>{{ formatReporter(rep.reporterId) }}</strong></div>
                <div class="muted"><code>{{ rep.reporterId }}</code></div>
              </div>
              <div class="meta-card">
                <div class="meta-label">Report Details</div>
                <div><span class="pill">{{ rep.status }}</span> <span class="pill">{{ rep.targetType }}</span></div>
                <div class="muted">Filed {{ formatTime(rep.createdAt) }}</div>
              </div>
              @if (rep.resolvedAt) {
                <div class="meta-card meta-full">
                  <div class="meta-label">Resolution History</div>
                  <div>Reviewed by <strong>{{ formatReporter(rep.reviewedBy || '') }}</strong> · {{ formatTime(rep.resolvedAt) }}</div>
                  @if (rep.resolutionNote) {
                    <div class="muted">{{ rep.resolutionNote }}</div>
                  }
                </div>
              }
            </div>
            @if (rep.details) {
              <div class="meta-card">
                <div class="meta-label">Reporter Note</div>
                <div>{{ rep.details }}</div>
              </div>
            }
            @if (loadingReportId === rep.id) {
              <div class="muted">Loading reported content…</div>
            } @else if (viewedContent[rep.id]; as content) {
              <mat-card class="reported-preview">
                <div class="preview-head">
                  <div class="meta-label" style="margin-bottom: 0;">Reported Content Preview</div>
                  @if (canEditReportedTarget(rep) && !editingReportedContent) {
                    <button
                      mat-stroked-button
                      type="button"
                      (click)="startEditReportedContent(rep, content)"
                    >
                      Edit Content
                    </button>
                  }
                </div>
                @if (!editingReportedContent) {
                  <strong>{{ previewTitle(rep, content) }}</strong>
                  <p>{{ previewBody(rep, content) || 'No text content is available for this record.' }}</p>
                } @else {
                  <div class="stack edit-target-form">
                    @if (rep.targetType === 'business') {
                      <mat-form-field appearance="outline">
                        <mat-label>Business Name</mat-label>
                        <input matInput [(ngModel)]="reportedEditForm.name" maxlength="140" />
                      </mat-form-field>
                      <mat-form-field appearance="outline">
                        <mat-label>Description</mat-label>
                        <textarea matInput rows="3" [(ngModel)]="reportedEditForm.description" maxlength="2000"></textarea>
                      </mat-form-field>
                      <div class="form-grid">
                        <mat-form-field appearance="outline">
                          <mat-label>Address (optional)</mat-label>
                          <input matInput [(ngModel)]="reportedEditForm.address" maxlength="300" />
                        </mat-form-field>
                        <mat-form-field appearance="outline">
                          <mat-label>Opening Hours (optional)</mat-label>
                          <input matInput [(ngModel)]="reportedEditForm.openingHours" maxlength="200" />
                        </mat-form-field>
                        <mat-form-field appearance="outline">
                          <mat-label>Contact Phone (optional)</mat-label>
                          <input matInput [(ngModel)]="reportedEditForm.contactPhone" maxlength="40" />
                        </mat-form-field>
                        <mat-form-field appearance="outline">
                          <mat-label>Website URL (optional)</mat-label>
                          <input matInput [(ngModel)]="reportedEditForm.websiteUrl" maxlength="400" />
                        </mat-form-field>
                      </div>
                    } @else if (rep.targetType === 'post') {
                      <mat-form-field appearance="outline">
                        <mat-label>Post Body</mat-label>
                        <textarea matInput rows="4" [(ngModel)]="reportedEditForm.body" maxlength="3000"></textarea>
                      </mat-form-field>
                    }
                    <div class="actions">
                      <button
                        mat-flat-button
                        color="primary"
                        type="button"
                        [disabled]="savingReportedEdit || !isReportedEditValid(rep)"
                        (click)="saveReportedContentEdit(rep, false)"
                      >
                        {{ savingReportedEdit ? 'Saving…' : 'Save Changes' }}
                      </button>
                      @if (rep.status === 'pending' || rep.status === 'reviewing') {
                        <button
                          mat-flat-button
                          color="primary"
                          type="button"
                          [disabled]="savingReportedEdit || !isReportedEditValid(rep)"
                          (click)="saveReportedContentEdit(rep, true)"
                        >
                          {{ savingReportedEdit ? 'Saving…' : 'Save & Close Report' }}
                        </button>
                      }
                      <button
                        mat-stroked-button
                        type="button"
                        [disabled]="savingReportedEdit"
                        (click)="cancelEditReportedContent()"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                }
              </mat-card>
            }
            @if (rep.status === 'pending' || rep.status === 'reviewing') {
              <mat-form-field appearance="outline" class="note-input">
                <mat-label>Moderation note</mat-label>
                <input matInput [(ngModel)]="resolutionNotes[rep.id]" placeholder="Optional note explaining your decision..." />
              </mat-form-field>
            }
          </div>
          <div class="drawer-foot">
            @if (rep.status === 'pending' || rep.status === 'reviewing') {
              <button
                mat-flat-button
                color="warn"
                type="button"
                [disabled]="resolvingReportId === rep.id"
                (click)="resolveFromModal(rep, 'action_taken', true)"
              >
                {{ resolvingReportId === rep.id ? 'Processing…' : 'Remove Content & Close' }}
              </button>
              <button
                mat-stroked-button
                type="button"
                [disabled]="resolvingReportId === rep.id"
                (click)="resolveFromModal(rep, 'dismissed', false)"
              >
                Dismiss Flag
              </button>
            }
            <button mat-stroked-button type="button" (click)="selectedReport = null">Close</button>
          </div>
        </div>
      </div>
    }

    <!-- Centered Edit Locality Alert Modal -->
    @if (editingAlert; as alert) {
      <div class="drawer-backdrop" (click)="editingAlert = null">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <h2>Edit Locality Alert</h2>
              <div class="muted"><code>{{ alert.id }}</code></div>
            </div>
            <button mat-stroked-button type="button" (click)="editingAlert = null">Close</button>
          </div>
          <div class="drawer-body stack">
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>Target Goa Locality</mat-label>
                <mat-select [(ngModel)]="editAlertForm.localityId">
                  @for (loc of localityOptions; track loc.id) {
                    <mat-option [value]="loc.id">{{ loc.name }} ({{ loc.level }})</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Severity</mat-label>
                <mat-select [(ngModel)]="editAlertForm.severity">
                  @for (sev of severities; track sev) {
                    <mat-option [value]="sev">{{ sev }}</mat-option>
                  }
                </mat-select>
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Expiry Date (optional)</mat-label>
                <input
                  matInput
                  [matDatepicker]="editAlertExpiryPicker"
                  [ngModel]="toDatePickerValue(editAlertForm.expiresDate)"
                  (ngModelChange)="editAlertForm.expiresDate = fromDatePickerValue($event)"
                  placeholder="Select date"
                />
                <mat-datepicker-toggle matIconSuffix [for]="editAlertExpiryPicker"></mat-datepicker-toggle>
                <mat-datepicker #editAlertExpiryPicker></mat-datepicker>
              </mat-form-field>
            </div>
            <mat-form-field appearance="outline">
              <mat-label>Title</mat-label>
              <input matInput [(ngModel)]="editAlertForm.title" maxlength="140" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Body</mat-label>
              <textarea matInput rows="4" [(ngModel)]="editAlertForm.body" maxlength="1500"></textarea>
            </mat-form-field>
            <mat-checkbox [(ngModel)]="editAlertForm.active">
              Active (visible to users when not expired)
            </mat-checkbox>
          </div>
          <div class="drawer-foot">
            <button
              mat-flat-button
              color="primary"
              type="button"
              [disabled]="savingAlertEdit || deletingAlertId === alert.id || !editAlertForm.title.trim() || !editAlertForm.body.trim()"
              (click)="saveEditedAlert()"
            >
              {{ savingAlertEdit ? 'Saving…' : 'Save Changes' }}
            </button>
            <button
              mat-stroked-button
              color="warn"
              type="button"
              [disabled]="savingAlertEdit || deletingAlertId === alert.id"
              (click)="deleteAlert(alert)"
            >
              {{ deletingAlertId === alert.id ? 'Deleting…' : 'Delete Alert' }}
            </button>
            <button mat-stroked-button type="button" (click)="editingAlert = null">Cancel</button>
          </div>
        </div>
      </div>
    }

    <!-- Centered Post Replies / Admin Reply Modal -->
    @if (selectedReplyPost; as post) {
      <div class="drawer-backdrop" (click)="selectedReplyPost = null">
        <div class="drawer-modal" (click)="$event.stopPropagation()">
          <div class="drawer-head">
            <div>
              <h2>Post Replies · {{ post.authorSnapshot.displayName }}</h2>
              <div class="muted">{{ post.localitySnapshot.name }} · {{ formatTime(post.createdAt) }}</div>
            </div>
            <button mat-stroked-button type="button" (click)="selectedReplyPost = null">Close</button>
          </div>
          <div class="drawer-body stack">
            <mat-card class="reported-preview">
              <p style="margin: 0;">{{ post.body }}</p>
            </mat-card>
            @if (loadingCommentsPostId === post.id) {
              <div class="muted">Loading comments…</div>
            } @else {
              @for (comment of (postCommentsByPostId[post.id] ?? []); track comment.id) {
                <div class="comment-row">
                  <strong>{{ comment.authorSnapshot.displayName }}</strong>
                  @if (comment.moderationStatus !== 'active') {
                    <span class="pill">{{ comment.moderationStatus }}</span>
                  }
                  <span class="muted"> · {{ formatTime(comment.createdAt) }}</span>
                  <div>{{ comment.body }}</div>
                </div>
              } @empty {
                <div class="muted">No comments on this post yet.</div>
              }
            }
            @if (isAdminUser && post.moderationStatus === 'active') {
              <mat-form-field appearance="outline" class="note-input">
                <mat-label>Reply as Admin (visible in feed)</mat-label>
                <textarea matInput rows="2" maxlength="1000" [(ngModel)]="adminReplyDrafts[post.id]" placeholder="Write an official admin reply..."></textarea>
              </mat-form-field>
            }
          </div>
          <div class="drawer-foot">
            @if (isAdminUser && post.moderationStatus === 'active') {
              <button
                mat-flat-button
                color="primary"
                type="button"
                [disabled]="replyingPostId === post.id || !(adminReplyDrafts[post.id] || '').trim()"
                (click)="replyAsAdmin(post)"
              >
                {{ replyingPostId === post.id ? 'Posting…' : 'Reply as Admin' }}
              </button>
            }
            <button mat-stroked-button type="button" (click)="selectedReplyPost = null">Close</button>
          </div>
        </div>
      </div>
    }
  `,
  styles: [
    `
      h1 {
        margin: 0 0 16px;
        font-size: 22px;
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
        background: #fff;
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
      .meta-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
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
      .preview-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        margin-bottom: 8px;
      }
      .edit-target-form {
        margin-top: 8px;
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
      .mod-ag-grid {
        width: 100%;
        min-height: 400px;
        display: block;
        border: 1px solid #dbe4de;
        border-radius: 10px;
        overflow: hidden;
      }
      :host ::ng-deep .mod-ag-grid .ag-header {
        background: #f1f7f3;
        border-bottom: 2px solid #cfe0d5;
      }
      :host ::ng-deep .mod-ag-grid .ag-header-cell {
        border-right: 1px solid #e2ece6;
        padding-left: 12px;
        padding-right: 12px;
      }
      :host ::ng-deep .mod-ag-grid .ag-header-cell-text {
        color: #14532d;
        font-size: 13px;
        font-weight: 700;
        letter-spacing: 0.02em;
      }
      :host ::ng-deep .mod-ag-grid .ag-floating-filter {
        background: #f8fbf9;
        border-right: 1px solid #e2ece6;
        padding-left: 10px;
        padding-right: 10px;
      }
      :host ::ng-deep .mod-ag-grid .ag-cell {
        display: flex;
        align-items: center;
      }
      .drawer-backdrop {
        position: fixed;
        inset: 0;
        background: rgba(15, 23, 42, 0.55);
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        z-index: 1200;
      }
      .drawer-modal {
        background: #fff;
        border-radius: 14px;
        width: min(760px, 100%);
        max-height: 86vh;
        display: flex;
        flex-direction: column;
        overflow: hidden;
        box-shadow: 0 24px 60px rgba(15, 23, 42, 0.25);
      }
      .drawer-head {
        display: flex;
        justify-content: space-between;
        align-items: flex-start;
        gap: 12px;
        padding: 16px 20px;
        border-bottom: 1px solid #e2e8f0;
      }
      .drawer-head h2 {
        margin: 0 0 4px;
        font-size: 18px;
      }
      .drawer-body {
        padding: 16px 20px;
        overflow-y: auto;
      }
      .drawer-foot {
        padding: 12px 20px;
        border-top: 1px solid #e2e8f0;
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        background: #f8fafc;
      }
      .comment-row {
        padding: 8px 12px;
        border: 1px solid #e2e8f0;
        border-radius: 8px;
        background: #f8fafc;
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
        gap: 12px;
        flex-wrap: wrap;
      }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 10px;
        margin-top: 10px;
      }
      .span-2 {
        grid-column: span 2;
      }
      .action-row {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        margin-top: 10px;
        padding-top: 10px;
        border-top: 1px solid var(--gc-border);
      }
      .note-input {
        flex: 1;
        min-width: 220px;
      }
      .file-picker { display: flex; flex-direction: column; gap: 6px; font-size: 13px; color: var(--gc-text-secondary); }
      .reported-preview {
        margin-top: 10px;
        padding: 12px;
        background: #f8faf8;
        overflow-wrap: anywhere;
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
      .muted {
        font-size: 12px;
        color: var(--gc-text-secondary);
        margin-top: 4px;
      }
    `,
  ],
})
export class ModerationAlertsComponent implements OnInit {
  private readonly adminData = inject(AdminDataService);
  private readonly route = inject(ActivatedRoute);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  activeTabIndex = 0;

  readonly severities = ALERT_SEVERITIES;
  readonly gridTheme = GOA_AG_GRID_THEME;
  readonly defaultColDef = GOA_DEFAULT_COL_DEF;
  readonly pageSize = GOA_PAGINATION_PAGE_SIZE;
  readonly pageSizeSelector = GOA_PAGINATION_SIZE_SELECTOR;
  private readonly gridApis: Partial<Record<'reports' | 'questions' | 'posts' | 'alerts' | 'logs', GridApi>> = {};
  quickFilters = { reports: '', questions: '', posts: '', alerts: '', logs: '' };
  reportStatusFilter: 'all' | 'open' | 'action_taken' | 'dismissed' = 'all';
  postsSourceFilter: 'all' | 'users' | 'system' = 'all';
  filteredContentReports: ContentReport[] = [];
  filteredPosts: Post[] = [];
  loadingQueue = false;
  resolvingReportId: string | null = null;
  deletingPostId: string | null = null;
  selectedReport: ContentReport | null = null;
  selectedReplyPost: Post | null = null;
  reporterNameById: Record<string, string> = {};

  setReportStatusFilter(filter: 'all' | 'open' | 'action_taken' | 'dismissed'): void {
    this.reportStatusFilter = filter;
    this.rebuildFilteredReports();
  }

  private rebuildFilteredReports(): void {
    if (this.reportStatusFilter === 'all') {
      this.filteredContentReports = this.contentReports;
    } else if (this.reportStatusFilter === 'open') {
      this.filteredContentReports = this.contentReports.filter(
        (r) => r.status === 'pending' || r.status === 'reviewing'
      );
    } else {
      this.filteredContentReports = this.contentReports.filter(
        (r) => r.status === this.reportStatusFilter
      );
    }
  }

  get actionTakenReportsCount(): number {
    return this.contentReports.filter((r) => r.status === 'action_taken').length;
  }

  get dismissedReportsCount(): number {
    return this.contentReports.filter((r) => r.status === 'dismissed').length;
  }

  isActualUserPost(post: Post): boolean {
    if (!post) return false;
    if (post.id?.startsWith('cms_')) return false;
    if (post.publisherIdentity) return false;
    if (post.authorId?.startsWith('pub_') || post.authorId?.startsWith('system:') || post.authorId?.startsWith('cms_')) {
      return false;
    }
    if (post.authorSnapshot?.badges?.verifiedPublisher) return false;
    return true;
  }

  setPostsSourceFilter(filter: 'all' | 'users' | 'system'): void {
    this.postsSourceFilter = filter;
    this.rebuildFilteredPosts();
  }

  private rebuildFilteredPosts(): void {
    if (this.postsSourceFilter === 'users') {
      this.filteredPosts = this.posts.filter((p) => this.isActualUserPost(p));
    } else if (this.postsSourceFilter === 'system') {
      this.filteredPosts = this.posts.filter((p) => !this.isActualUserPost(p));
    } else {
      this.filteredPosts = this.posts;
    }
  }

  get userPostsCount(): number {
    return this.posts.filter((p) => this.isActualUserPost(p)).length;
  }

  get systemPostsCount(): number {
    return this.posts.length - this.userPostsCount;
  }

  editingAlert: LocalityAlert | null = null;
  savingAlertEdit = false;
  editAlertForm: {
    localityId: string;
    title: string;
    body: string;
    severity: AlertSeverity;
    active: boolean;
    expiresDate: string;
  } = {
    localityId: 'loc_in_ga',
    title: '',
    body: '',
    severity: 'advisory',
    active: true,
    expiresDate: '',
  };

  openEditAlertModal(alert: LocalityAlert): void {
    this.editingAlert = alert;
    let expiresDate = '';
    if (alert.expiresAt) {
      const dt = new Date(alert.expiresAt);
      if (!Number.isNaN(dt.getTime())) {
        expiresDate = fromDatePickerValue(dt);
      }
    }
    this.editAlertForm = {
      localityId: alert.localityId || 'loc_in_ga',
      title: alert.title,
      body: alert.body,
      severity: alert.severity,
      active: Boolean(alert.active),
      expiresDate,
    };
    this.cdr.detectChanges();
  }

  async saveEditedAlert(): Promise<void> {
    if (!this.editingAlert || this.savingAlertEdit) return;
    this.savingAlertEdit = true;
    this.cdr.detectChanges();
    try {
      const expiresAt = this.editAlertForm.expiresDate
        ? resolveExpiryTimestampFromDate(this.editAlertForm.expiresDate)
        : null;
      await this.adminData.updateLocalityAlert({
        alertId: this.editingAlert.id,
        localityId: this.editAlertForm.localityId,
        title: this.editAlertForm.title,
        body: this.editAlertForm.body,
        severity: this.editAlertForm.severity,
        active: this.editAlertForm.active,
        expiresAt,
      });
      this.snack.open('Alert updated.', 'OK', { duration: 3000 });
      this.editingAlert = null;
      await this.load();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed to update alert', 'Close', {
        duration: 4500,
      });
    } finally {
      this.savingAlertEdit = false;
      this.cdr.detectChanges();
    }
  }

  async refreshQueue(): Promise<void> {
    this.loadingQueue = true;
    this.cdr.detectChanges();
    try {
      await this.load();
    } finally {
      this.loadingQueue = false;
      this.cdr.detectChanges();
    }
  }

  formatReporter(reporterId: string): string {
    if (!reporterId) return 'Unknown user';
    return this.reporterNameById[reporterId] || reporterId;
  }

  onGridReady(key: 'reports' | 'questions' | 'posts' | 'alerts' | 'logs', event: GridReadyEvent): void {
    this.gridApis[key] = event.api;
    if (this.quickFilters[key]) {
      event.api.setGridOption('quickFilterText', this.quickFilters[key]);
    }
  }

  applyQuickFilter(key: 'reports' | 'questions' | 'posts' | 'alerts' | 'logs'): void {
    this.gridApis[key]?.setGridOption('quickFilterText', this.quickFilters[key]);
  }

  resetFilter(key: 'reports' | 'questions' | 'posts' | 'alerts' | 'logs'): void {
    this.quickFilters[key] = '';
    this.gridApis[key]?.setGridOption('quickFilterText', '');
    this.gridApis[key]?.setFilterModel(null);
  }

  openReportModal(rep: ContentReport): void {
    this.selectedReport = rep;
    this.editingReportedContent = false;
    void this.viewReportedContent(rep);
  }

  canEditReportedTarget(rep: ContentReport): boolean {
    return rep.targetType === 'business' || rep.targetType === 'post';
  }

  startEditReportedContent(rep: ContentReport, content: Record<string, unknown>): void {
    const str = (key: string) => (typeof content[key] === 'string' ? (content[key] as string) : '');
    this.reportedEditForm = {
      name: str('name'),
      description: str('description'),
      address: str('address'),
      openingHours: str('openingHours'),
      contactPhone: str('contactPhone'),
      websiteUrl: str('websiteUrl'),
      body: str('body'),
    };
    this.editingReportedContent = true;
  }

  cancelEditReportedContent(): void {
    this.editingReportedContent = false;
  }

  isReportedEditValid(rep: ContentReport): boolean {
    if (rep.targetType === 'business') {
      return (
        this.reportedEditForm.name.trim().length >= 2 &&
        this.reportedEditForm.description.trim().length >= 5
      );
    }
    if (rep.targetType === 'post') {
      return this.reportedEditForm.body.trim().length >= 2;
    }
    return false;
  }

  async saveReportedContentEdit(rep: ContentReport, resolveReport: boolean): Promise<void> {
    if (this.savingReportedEdit || !this.isReportedEditValid(rep)) return;
    this.savingReportedEdit = true;
    this.cdr.detectChanges();
    try {
      await this.adminData.updateReportedTargetContent({
        report: rep,
        ...(rep.targetType === 'business'
          ? {
              businessPatch: {
                name: this.reportedEditForm.name,
                description: this.reportedEditForm.description,
                address: this.reportedEditForm.address,
                openingHours: this.reportedEditForm.openingHours,
                contactPhone: this.reportedEditForm.contactPhone,
                websiteUrl: this.reportedEditForm.websiteUrl,
              },
            }
          : { postBody: this.reportedEditForm.body }),
        resolveReport,
        resolutionNote: this.resolutionNotes[rep.id] || '',
      });

      const current = this.viewedContent[rep.id];
      if (current) {
        const updated: Record<string, unknown> =
          rep.targetType === 'business'
            ? {
                ...current,
                name: this.reportedEditForm.name.trim(),
                description: this.reportedEditForm.description.trim(),
                address: this.reportedEditForm.address.trim() || null,
                openingHours: this.reportedEditForm.openingHours.trim() || null,
                contactPhone: this.reportedEditForm.contactPhone.trim() || null,
                websiteUrl: this.reportedEditForm.websiteUrl.trim() || null,
                updatedAt: Date.now(),
              }
            : {
                ...current,
                body: this.reportedEditForm.body.trim(),
                updatedAt: Date.now(),
              };
        this.viewedContent = { ...this.viewedContent, [rep.id]: updated };
      }

      this.editingReportedContent = false;
      this.snack.open(
        resolveReport ? 'Content updated and report closed.' : 'Reported content updated.',
        'OK',
        { duration: 3000 }
      );
      if (resolveReport) {
        this.selectedReport = null;
        await this.load();
      }
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not update reported content.',
        'Close',
        { duration: 4500 }
      );
    } finally {
      this.savingReportedEdit = false;
      this.cdr.detectChanges();
    }
  }

  async resolveFromModal(rep: ContentReport, outcome: 'action_taken' | 'dismissed', removeTarget: boolean): Promise<void> {
    if (this.resolvingReportId) return;
    this.resolvingReportId = rep.id;
    this.cdr.detectChanges();
    try {
      await this.resolve(rep, outcome, removeTarget);
      this.selectedReport = null;
    } finally {
      this.resolvingReportId = null;
      this.cdr.detectChanges();
    }
  }

  openRepliesModal(post: Post): void {
    this.selectedReplyPost = post;
    void this.togglePostComments(post);
  }

  readonly reportColDefs: ColDef<ContentReport>[] = [
    {
      headerName: 'Status',
      field: 'status',
      width: 130,
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? '', p.value === 'pending' ? 'warn' : p.value === 'action_taken' ? 'ok' : 'neutral'),
    },
    { headerName: 'Type', field: 'targetType', width: 135 },
    { headerName: 'Reason', field: 'reason', width: 165 },
    {
      headerName: 'Reported By',
      colId: 'reporter',
      width: 220,
      minWidth: 180,
      valueGetter: (p) => {
        const id = p.data?.reporterId ?? '';
        const name = this.reporterNameById[id];
        return name ? `${name} (${id.slice(0, 6)}…)` : id;
      },
    },
    { headerName: 'Target Path', field: 'targetPath', width: 260, minWidth: 200 },
    { headerName: 'Details', field: 'details', width: 250, minWidth: 180 },
    {
      headerName: 'Reported',
      field: 'createdAt',
      width: 175,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(Number(p.value ?? 0)),
    },
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 210,
      minWidth: 190,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (rep: ContentReport): AdminGridAction[] => [
          {
            label: rep.status === 'pending' || rep.status === 'reviewing' ? 'Review' : 'View',
            tone: 'primary',
            flat: rep.status === 'pending',
            onClick: () => this.openReportModal(rep),
          },
        ],
      },
    },
  ];

  private rebuildQuestionPosts(): void {
    const byId = new Map<string, Post>();
    for (const p of [...this.dedicatedQuestions, ...this.posts]) {
      if (!p?.id || p.moderationStatus !== 'active') continue;
      const isQuestion =
        p.type === 'question' ||
        (p.body ?? '').trim().endsWith('?') ||
        String(p.categoryTag ?? '').toLowerCase().includes('question');
      if (isQuestion) {
        byId.set(p.id, p);
      }
    }
    this.questionPosts = [...byId.values()].sort((a, b) => {
      const aUnanswered = (a.engagement?.commentCount ?? 0) === 0 ? 0 : 1;
      const bUnanswered = (b.engagement?.commentCount ?? 0) === 0 ? 0 : 1;
      if (aUnanswered !== bUnanswered) return aUnanswered - bUnanswered;
      return (b.createdAt ?? 0) - (a.createdAt ?? 0);
    });
  }

  get unansweredQuestionsCount(): number {
    return this.questionPosts.filter((p) => (p.engagement?.commentCount ?? 0) === 0).length;
  }

  readonly questionColDefs: ColDef<Post>[] = [
    {
      headerName: 'Status',
      width: 145,
      minWidth: 125,
      valueGetter: (p) => {
        const c = p.data?.engagement?.commentCount ?? 0;
        return c === 0 ? 'UNANSWERED' : `${c} ${c === 1 ? 'REPLY' : 'REPLIES'}`;
      },
      cellRenderer: (p: { value?: string }) => {
        const v = p.value ?? 'UNANSWERED';
        return createGridPill(v, v === 'UNANSWERED' ? 'warn' : 'ok');
      },
    },
    {
      headerName: 'Question',
      width: 460,
      minWidth: 300,
      valueGetter: (p) => (p.data ? `${p.data.body} ${p.data.authorSnapshot?.displayName ?? ''}` : ''),
      cellRenderer: (p: { data?: Post }) => {
        const post = p.data;
        if (!post) return '';
        const wrap = document.createElement('div');
        wrap.style.display = 'flex';
        wrap.style.flexDirection = 'column';
        wrap.style.gap = '2px';
        wrap.style.padding = '6px 0';
        const body = document.createElement('strong');
        body.textContent = post.body || '';
        body.style.fontSize = '13.5px';
        body.style.color = '#0f172a';
        body.style.whiteSpace = 'nowrap';
        body.style.overflow = 'hidden';
        body.style.textOverflow = 'ellipsis';
        const meta = document.createElement('span');
        meta.textContent = `Asked by ${post.authorSnapshot?.displayName || 'Neighbour'}`;
        meta.style.fontSize = '12px';
        meta.style.color = '#64748b';
        wrap.append(body, meta);
        return wrap;
      },
    },
    {
      headerName: 'Locality',
      width: 165,
      minWidth: 135,
      valueGetter: (p) => p.data?.localitySnapshot?.name || 'Goa',
    },
    {
      headerName: 'Asked',
      width: 165,
      minWidth: 145,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueGetter: (p) => p.data?.createdAt ?? 0,
      valueFormatter: (p) => (p.value ? formatIndianDateTime(Number(p.value)) : '—'),
    },
    {
      headerName: 'Actions',
      width: 210,
      minWidth: 195,
      sortable: false,
      filter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (post: Post): AdminGridAction[] => [
          {
            label: (post.engagement?.commentCount ?? 0) === 0 ? 'Reply' : 'View / Reply',
            tone: 'primary',
            flat: (post.engagement?.commentCount ?? 0) === 0,
            onClick: () => this.openRepliesModal(post),
          },
          {
            label: 'Open',
            href: `#/post/${post.id}`,
          },
        ],
      },
    },
  ];

  readonly postColDefs: ColDef<Post>[] = [
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 345,
      minWidth: 320,
      pinned: 'left',
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (post: Post): AdminGridAction[] => {
          const isDeleting = this.deletingPostId === post.id;
          const actions: AdminGridAction[] = [
            {
              label: `Replies (${post.engagement?.commentCount ?? 0})`,
              disabled: isDeleting,
              onClick: () => this.openRepliesModal(post),
            },
          ];
          if (post.publisherIdentity && post.workflowState !== 'archived') {
            actions.push({
              label: 'Edit',
              disabled: isDeleting,
              onClick: () => this.editCommunityPost(post),
            });
          }
          if (post.moderationStatus === 'active') {
            actions.push({
              label: 'Hide',
              tone: 'warn',
              disabled: isDeleting,
              onClick: () => void this.setPostStatus(post, 'hidden'),
            });
          } else {
            actions.push({
              label: 'Restore',
              tone: 'primary',
              disabled: isDeleting,
              onClick: () => void this.setPostStatus(post, 'active'),
            });
          }
          actions.push({
            label: isDeleting ? 'Deleting…' : 'Delete',
            tone: 'warn',
            loading: isDeleting,
            disabled: isDeleting,
            onClick: () => void this.deletePost(post),
          });
          return actions;
        },
      },
    },
    { headerName: 'Post Body', field: 'body', width: 320, minWidth: 220 },
    { headerName: 'Author', width: 155, minWidth: 130, valueGetter: (p) => p.data?.authorSnapshot?.displayName || '' },
    { headerName: 'Type', field: 'type', width: 105 },
    {
      headerName: 'Status',
      field: 'moderationStatus',
      width: 105,
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? '', p.value === 'active' ? 'ok' : 'warn'),
    },
    { headerName: 'Locality', width: 135, valueGetter: (p) => p.data?.localitySnapshot?.name || p.data?.localityId || '' },
    {
      headerName: 'Engagement',
      width: 140,
      valueGetter: (p) => `${p.data?.engagement?.likeCount ?? 0} likes · ${p.data?.engagement?.commentCount ?? 0} cmt`,
    },
    {
      headerName: 'Created',
      field: 'createdAt',
      width: 175,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(Number(p.value ?? 0)),
    },
  ];

  readonly alertColDefs: ColDef<LocalityAlert>[] = [
    { headerName: 'Title', field: 'title', width: 280, minWidth: 220 },
    {
      headerName: 'Severity',
      field: 'severity',
      width: 130,
      cellRenderer: (p: { value?: string }) =>
        createGridPill(String(p.value ?? '').toUpperCase(), p.value === 'emergency' ? 'err' : p.value === 'warning' ? 'warn' : 'neutral'),
    },
    {
      headerName: 'Status',
      width: 165,
      valueGetter: (p) => {
        const a = p.data;
        if (!a) return '';
        if (!a.active) return 'INACTIVE';
        return this.isAlertExpired(a) ? 'EXPIRED' : 'ACTIVE';
      },
      cellRenderer: (p: { value?: string }) =>
        createGridPill(p.value ?? '', p.value === 'ACTIVE' ? 'ok' : p.value === 'EXPIRED' ? 'err' : 'neutral'),
    },
    { headerName: 'Locality', width: 175, valueGetter: (p) => p.data?.localitySnapshot?.name || '' },
    { headerName: 'Body', field: 'body', width: 280, minWidth: 200 },
    {
      headerName: 'Expires',
      field: 'expiresAt',
      width: 175,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => (p.value ? this.formatTime(Number(p.value)) : 'No expiry'),
    },
    {
      headerName: 'Actions',
      colId: 'actions',
      width: 320,
      minWidth: 280,
      sortable: false,
      filter: false,
      floatingFilter: false,
      cellRenderer: AdminActionButtonsCellComponent,
      cellRendererParams: {
        getActions: (alert: LocalityAlert): AdminGridAction[] => {
          const actions: AdminGridAction[] = [
            {
              label: 'Edit',
              tone: 'primary',
              onClick: () => this.openEditAlertModal(alert),
            },
          ];
          if (alert.active) {
            actions.push({ label: 'Deactivate', tone: 'warn', onClick: () => void this.deactivate(alert) });
          }
          actions.push({
            label: this.deletingAlertId === alert.id ? 'Deleting…' : 'Delete',
            tone: 'warn',
            disabled: this.deletingAlertId === alert.id,
            onClick: () => void this.deleteAlert(alert),
          });
          return actions;
        },
      },
    },
  ];

  readonly logColDefs: ColDef<ModerationLog>[] = [
    {
      headerName: 'Action',
      field: 'action',
      width: 210,
      cellRenderer: (p: { value?: string }) => createGridPill(p.value ?? '', 'neutral'),
    },
    { headerName: 'Target Type', field: 'targetType', width: 170 },
    { headerName: 'Target ID', field: 'targetId', width: 240, minWidth: 180 },
    { headerName: 'Note', field: 'note', width: 320, minWidth: 220 },
    { headerName: 'Actor', width: 210, valueGetter: (p) => `${p.data?.actorRole ?? ''} (${p.data?.actorId ?? ''})` },
    {
      headerName: 'Timestamp',
      field: 'createdAt',
      width: 185,
      filter: 'agDateColumnFilter',
      filterParams: GOA_DATE_FILTER_PARAMS,
      valueFormatter: (p) => this.formatTime(Number(p.value ?? 0)),
    },
  ];
  readonly toDatePickerValue = toDatePickerValue;
  readonly fromDatePickerValue = fromDatePickerValue;
  readonly extractDateFromLocalDateTime = extractDateFromLocalDateTime;
  readonly extractTimeFromLocalDateTime = extractTimeFromLocalDateTime;

  onScheduleDateChange(val: Date | string | null): void {
    const ymd = fromDatePickerValue(val);
    const time = extractTimeFromLocalDateTime(this.communityScheduledAtInput, '09:00');
    this.communityScheduledAtInput = combineDateAndTimeLocal(ymd, time, '09:00');
  }

  onScheduleTimeChange(time: string): void {
    const ymd =
      extractDateFromLocalDateTime(this.communityScheduledAtInput) ||
      fromDatePickerValue(new Date());
    this.communityScheduledAtInput = combineDateAndTimeLocal(ymd, time, '09:00');
  }
  readonly localityOptions = GOA_LOCALITIES_SEED.filter(
    (l) => l.isActive && ['state', 'district', 'taluka', 'city_village', 'ward'].includes(l.level)
  );
  readonly communityLocations = this.localityOptions;
  readonly communityCategories = [
    { id: 'local_updates', label: 'Local Updates' },
    { id: 'community_announcements', label: 'Community Announcements' },
    { id: 'public_information', label: 'Public Information' },
    { id: 'lost_found', label: 'Lost & Found' },
    { id: 'events', label: 'Events' },
    { id: 'infrastructure_issues', label: 'Infrastructure Issues' },
    { id: 'water_electricity', label: 'Water & Electricity' },
    { id: 'traffic_transport', label: 'Traffic & Transport' },
    { id: 'public_safety', label: 'Public Safety' },
    { id: 'general_community', label: 'General Community' },
  ];

  communityComposerOpen = false;
  savingCommunityPost = false;
  communityIdentities: CommunityIdentityOption[] = [];
  communityIdentityId = '';
  communityCategory = 'general_community';
  communityLocationId = 'loc_in_ga';
  communityVisibility: 'public' | 'locality' = 'public';
  communityWorkflowState: NonNullable<Post['workflowState']> = 'draft';
  communityPostSchedulingEnabled = false;
  communityScheduledAtInput = '';
  communityBody = '';
  communityLinksText = '';
  selectedCommunityImages: File[] = [];
  communityMedia: MediaAttachment[] = [];
  editingCommunityPost: Post | null = null;
  communityDraftPostId = '';
  communityBulkOpen = false;
  communityBulkLoadingIdentities = false;
  communityBulkIdentityWarning = '';
  savingCommunityBulk = false;
  communityBulkJson = '';
  communityBulkIdentityId = '';
  communityBulkDefaultCategory = 'community_announcements';
  communityBulkDefaultLocationId = 'loc_in_ga';
  communityBulkWorkflowState: 'draft' | 'pending_approval' | 'published' = 'draft';
  communityBulkRows: Array<{ body: string; categoryTag: string; locationId: string; externalLinks: string[]; postId: string }> = [];
  communityBulkValidationMessage = '';
  communityBulkResults: string[] = [];

  contentReports: ContentReport[] = [];
  posts: Post[] = [];
  dedicatedQuestions: Post[] = [];
  questionPosts: Post[] = [];
  alerts: LocalityAlert[] = [];
  logs: ModerationLog[] = [];
  resolutionNotes: Record<string, string> = {};
  viewedContent: Record<string, Record<string, unknown> | null> = {};
  loadingReportId: string | null = null;
  editingReportedContent = false;
  savingReportedEdit = false;
  reportedEditForm = {
    name: '',
    description: '',
    address: '',
    openingHours: '',
    contactPhone: '',
    websiteUrl: '',
    body: '',
  };
  isAdminUser = false;
  expandedCommentPostIds: Record<string, boolean> = {};
  loadingCommentsPostId: string | null = null;
  replyingPostId: string | null = null;
  postCommentsByPostId: Record<string, Comment[] | undefined> = {};
  adminReplyDrafts: Record<string, string> = {};

  alertLocalityId = 'loc_in_ga';
  alertSeverity: AlertSeverity = 'warning';
  alertTitle = '';
  alertBody = '';
  alertExpiresDate = '';
  alertExpiresTime = '';
  alertHours: number | null = 24;
  hideExpiredAlerts = false;

  get visibleAlerts(): LocalityAlert[] {
    if (!this.hideExpiredAlerts) return this.alerts;
    const now = Date.now();
    return this.alerts.filter((a) => a.active && !isExpiredTimestamp(a.expiresAt, now));
  }

  get expiredActiveAlertsCount(): number {
    const now = Date.now();
    return this.alerts.filter((a) => a.active && isExpiredTimestamp(a.expiresAt, now)).length;
  }

  get expiredOrInactiveAlertsCount(): number {
    const now = Date.now();
    return this.alerts.filter((a) => !a.active || isExpiredTimestamp(a.expiresAt, now)).length;
  }

  isAlertExpired(alert: LocalityAlert): boolean {
    return isExpiredTimestamp(alert.expiresAt);
  }

  get pendingReportsCount(): number {
    return this.contentReports.filter(
      (r) => r.status === 'pending' || r.status === 'reviewing'
    ).length;
  }

  async ngOnInit(): Promise<void> {
    const tabParam = this.route.snapshot.queryParamMap.get('tab');
    if (tabParam === 'reports' || tabParam === 'citizen_reports') {
      this.activeTabIndex = 4;
    } else if (tabParam === 'alerts') {
      this.activeTabIndex = 3;
    } else if (tabParam === 'posts') {
      this.activeTabIndex = 2;
    } else if (tabParam === 'questions') {
      this.activeTabIndex = 1;
    } else if (tabParam === 'logs') {
      this.activeTabIndex = 5;
    }
    await this.load();
  }

  async load(): Promise<void> {
    try {
      const [cr, rp, qs, al, overview, staff, users] = await Promise.all([
        this.adminData.fetchContentReports(),
        this.adminData.fetchRecentPosts(),
        this.adminData.fetchQuestionPosts().catch(() => [] as Post[]),
        this.adminData.fetchLocalityAlerts(),
        this.adminData.fetchOverviewStats(),
        this.adminData.fetchCurrentStaffContext(),
        this.adminData.fetchUsers(200).catch(() => []),
      ]);
      this.dedicatedQuestions = qs;
      const nameMap: Record<string, string> = {};
      for (const u of users) {
        if (u.id && u.displayName) {
          nameMap[u.id] = u.displayName;
        }
      }
      this.reporterNameById = nameMap;
      this.contentReports = cr;
      this.rebuildFilteredReports();
      this.posts = rp;
      this.rebuildFilteredPosts();
      this.rebuildQuestionPosts();
      this.alerts = al;
      this.logs = overview.recentLogs;
      this.isAdminUser = Boolean(staff?.isAdmin);
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Failed loading moderation queue', 'Close', {
        duration: 4000,
      });
    } finally {
      this.cdr.detectChanges();
    }
  }

  openCommunityComposer(): void {
    this.editingCommunityPost = null;
    this.communityBody = '';
    this.communityLinksText = '';
    this.communityCategory = 'general_community';
    this.communityLocationId = 'loc_in_ga';
    this.communityVisibility = 'public';
    this.communityWorkflowState = 'draft';
    this.communityScheduledAtInput = '';
    this.selectedCommunityImages = [];
    this.communityMedia = [];
    this.communityDraftPostId = `post_admin_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`;
    this.communityComposerOpen = true;
    this.communityIdentityId = this.communityIdentities[0]?.id ?? '';
    void Promise.all([
      this.adminData.fetchCommunityPostIdentities(),
      this.adminData.fetchAdminCommunityPosts(),
    ]).then(([identityResult, managedPosts]) => {
        this.communityIdentities = identityResult.identities;
        this.communityPostSchedulingEnabled = identityResult.communityPostSchedulingEnabled;
        if (!identityResult.identities.some((identity) => identity.id === this.communityIdentityId)) {
          this.communityIdentityId = identityResult.identities[0]?.id ?? '';
        }
        const managedById = new Map(managedPosts.map((post) => [post.id, post]));
        this.posts = [...managedById.values(), ...this.posts.filter((post) => !managedById.has(post.id))];
        this.rebuildFilteredPosts();
        this.cdr.detectChanges();
      }).catch((err) => this.snack.open(err instanceof Error ? err.message : 'Could not load authorized publishing accounts.', 'Close', { duration: 4500 }));
  }

  openCommunityBulkComposer(): void {
    this.communityBulkOpen = true;
    this.communityBulkLoadingIdentities = true;
    this.communityBulkIdentityWarning = '';
    this.communityBulkRows = [];
    this.communityBulkValidationMessage = '';
    this.communityBulkResults = [];
    void this.adminData.fetchCommunityPostIdentities().then((result) => {
      this.communityIdentities = result.identities;
      this.communityPostSchedulingEnabled = result.communityPostSchedulingEnabled;
      this.communityBulkIdentityWarning = result.warnings?.join(' ') ?? '';
      if (!result.identities.some((identity) => identity.id === this.communityBulkIdentityId)) {
        this.communityBulkIdentityId = result.identities[0]?.id ?? '';
      }
      this.cdr.detectChanges();
    }).catch((err) => {
      this.communityBulkIdentityWarning = err instanceof Error ? err.message : 'Could not load authorized publishing accounts.';
      this.snack.open(this.communityBulkIdentityWarning, 'Close', { duration: 4500 });
    })
      .finally(() => {
        this.communityBulkLoadingIdentities = false;
        this.cdr.detectChanges();
      });
  }

  resetCommunityBulkPreview(): void {
    this.communityBulkRows = [];
    this.communityBulkValidationMessage = '';
  }

  closeCommunityBulkComposer(): void {
    this.communityBulkOpen = false;
    this.communityBulkRows = [];
  }

  async validateCommunityBulkJson(): Promise<void> {
    this.resetCommunityBulkPreview();
    try {
      if (!this.communityBulkIdentityId || !this.communityIdentities.some((identity) => identity.id === this.communityBulkIdentityId)) {
        throw new Error(this.communityIdentities.length ? 'Select an authorized publishing account before validating.' : 'No authorized publishing account is available for your admin account.');
      }
      if (this.communityBulkJson.length > 100_000) throw new Error('JSON must be 100 KB or smaller.');
      const parsed: unknown = JSON.parse(this.communityBulkJson);
      if (!Array.isArray(parsed) || parsed.length < 1 || parsed.length > 10) {
        throw new Error('Paste a JSON array containing between 1 and 10 posts.');
      }
      const allowedKeys = new Set(['body', 'categoryTag', 'locationId', 'externalLinks']);
      const categoryIds = new Set(this.communityCategories.map((item) => item.id));
      const locationIds = new Set(this.communityLocations.map((item) => item.id));
      const rows = await Promise.all(parsed.map(async (value, index) => {
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Post ${index + 1} must be a JSON object.`);
        const item = value as Record<string, unknown>;
        const unexpected = Object.keys(item).find((key) => !allowedKeys.has(key));
        if (unexpected) throw new Error(`Post ${index + 1} has unsupported field: ${unexpected}.`);
        const body = typeof item['body'] === 'string' ? item['body'].trim() : '';
        if (!body || body.length > 3000) throw new Error(`Post ${index + 1} needs body text up to 3,000 characters.`);
        const categoryTag = typeof item['categoryTag'] === 'string' ? item['categoryTag'] : this.communityBulkDefaultCategory;
        if (!categoryIds.has(categoryTag)) throw new Error(`Post ${index + 1} has an unknown category.`);
        const locationId = typeof item['locationId'] === 'string' ? item['locationId'] : this.communityBulkDefaultLocationId;
        if (!locationIds.has(locationId)) throw new Error(`Post ${index + 1} has an unknown Goa location.`);
        const linksValue = item['externalLinks'] ?? [];
        if (!Array.isArray(linksValue) || linksValue.length > 5 || linksValue.some((link) => typeof link !== 'string')) {
          throw new Error(`Post ${index + 1} externalLinks must be an array of up to 5 URLs.`);
        }
        const externalLinks = linksValue.map((link) => (link as string).trim()).filter(Boolean);
        const stableData = JSON.stringify({ body, categoryTag, locationId, externalLinks, identity: this.communityBulkIdentityId });
        const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(stableData));
        const hash = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 24);
        return { body, categoryTag, locationId, externalLinks, postId: `post_admin_bulk_${hash}` };
      }));
      if (new Set(rows.map((row) => row.postId)).size !== rows.length) throw new Error('Two posts have identical content and metadata; remove or change the duplicate before importing.');
      this.communityBulkRows = rows;
      this.communityBulkValidationMessage = `${rows.length} posts validated. Create will use the selected publisher and status. Repeating this same import is idempotent.`;
    } catch (err) {
      this.communityBulkValidationMessage = err instanceof Error ? err.message : 'Invalid JSON input.';
    }
  }

  async createCommunityBulkPosts(): Promise<void> {
    if (this.savingCommunityBulk || !this.communityBulkRows.length || !this.communityBulkIdentityId) return;
    this.savingCommunityBulk = true;
    this.communityBulkResults = [];
    let succeeded = 0;
    try {
      for (let index = 0; index < this.communityBulkRows.length; index += 1) {
        const row = this.communityBulkRows[index]!;
        try {
          await this.adminData.saveAdminCommunityPost({
            postId: row.postId,
            body: row.body,
            locationId: row.locationId,
            categoryTag: row.categoryTag,
            externalLinks: row.externalLinks,
            media: [],
            visibility: row.locationId === 'loc_in_ga' ? 'public' : 'locality',
            workflowState: this.communityBulkWorkflowState,
            scheduledAt: null,
            publisherIdentityId: this.communityBulkIdentityId,
          });
          succeeded += 1;
          this.communityBulkResults.push(`Post ${index + 1}: created or already imported.`);
        } catch (err) {
          this.communityBulkResults.push(`Post ${index + 1}: ${err instanceof Error ? err.message : 'failed to create.'}`);
        }
        this.cdr.detectChanges();
      }
      this.communityBulkValidationMessage = `${succeeded} of ${this.communityBulkRows.length} posts created or already existed. You can retry safely; previously completed posts use stable IDs.`;
      if (succeeded) await this.load();
    } finally {
      this.savingCommunityBulk = false;
      this.cdr.detectChanges();
    }
  }

  editCommunityPost(post: Post): void {
    if (!post.publisherIdentity) return;
    this.editingCommunityPost = post;
    this.communityDraftPostId = post.id;
    this.communityIdentityId = post.publisherIdentity.id;
    this.communityBody = post.body;
    this.communityCategory = post.categoryTag ?? 'general_community';
    this.communityLocationId = post.localityId;
    this.communityVisibility = post.visibility === 'public' ? 'public' : 'locality';
    this.communityWorkflowState = post.workflowState === 'scheduled' && !this.communityPostSchedulingEnabled
      ? 'draft'
      : post.workflowState ?? (post.moderationStatus === 'active' ? 'published' : 'draft');
    this.communityScheduledAtInput = post.scheduledAt
      ? new Date(post.scheduledAt - new Date(post.scheduledAt).getTimezoneOffset() * 60_000).toISOString().slice(0, 16)
      : '';
    this.communityLinksText = (post.externalLinks ?? []).join('\n');
    this.communityMedia = post.media;
    this.selectedCommunityImages = [];
    this.communityComposerOpen = true;
  }

  onCommunityImageFiles(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.selectedCommunityImages = Array.from(input.files ?? []).slice(0, Math.max(0, 10 - this.communityMedia.length));
    if ((input.files?.length ?? 0) > this.selectedCommunityImages.length) {
      this.snack.open('A post can include up to 10 images.', 'OK', { duration: 3000 });
    }
  }

  closeCommunityComposer(): void {
    this.communityComposerOpen = false;
    this.editingCommunityPost = null;
    this.selectedCommunityImages = [];
    this.communityDraftPostId = '';
  }

  async saveCommunityPost(): Promise<void> {
    if (this.savingCommunityPost) return;
    const editing = this.editingCommunityPost;
    const postId = editing?.id ?? (this.communityDraftPostId || `post_admin_${crypto.randomUUID().replace(/-/g, '').slice(0, 24)}`);
    const scheduleAt = this.communityWorkflowState === 'scheduled' && this.communityScheduledAtInput
      ? new Date(this.communityScheduledAtInput).getTime()
      : null;
    if (this.communityWorkflowState === 'scheduled' && (!scheduleAt || !Number.isFinite(scheduleAt))) {
      this.snack.open('Choose a valid scheduled date and time.', 'Close', { duration: 3500 });
      return;
    }
    if (this.communityMedia.length + this.selectedCommunityImages.length > 10) {
      this.snack.open('A post can include up to 10 images.', 'Close', { duration: 3500 });
      return;
    }
    this.savingCommunityPost = true;
    try {
      while (this.selectedCommunityImages.length) {
        const file = this.selectedCommunityImages[0]!;
        this.communityMedia.push(await this.adminData.uploadAdminPostImage(postId, file));
        this.selectedCommunityImages = this.selectedCommunityImages.slice(1);
      }
      const post = await this.adminData.saveAdminCommunityPost({
        postId,
        body: this.communityBody,
        locationId: this.communityLocationId,
        categoryTag: this.communityCategory,
        externalLinks: this.communityLinksText.split('\n').map((link) => link.trim()).filter(Boolean),
        media: this.communityMedia,
        visibility: this.communityVisibility,
        workflowState: this.communityWorkflowState,
        scheduledAt: scheduleAt,
        publisherIdentityId: this.communityIdentityId,
      }, editing?.id);
      this.snack.open(this.communityWorkflowState === 'published' ? 'Community post published.' : this.communityWorkflowState === 'scheduled' ? 'Community post scheduled.' : 'Community post saved.', 'OK', { duration: 3000 });
      this.closeCommunityComposer();
      await this.load();
      if (!this.posts.some((item) => item.id === post.id)) {
        this.posts = [post, ...this.posts];
        this.rebuildFilteredPosts();
      }
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not save community post.', 'Close', { duration: 5000 });
    } finally {
      this.savingCommunityPost = false;
      this.cdr.detectChanges();
    }
  }

  async transitionCommunityPost(post: Post, state: NonNullable<Post['workflowState']>): Promise<void> {
    try {
      await this.adminData.transitionAdminCommunityPost(post.id, state);
      this.snack.open(state === 'published' ? 'Community post published.' : 'Community post archived.', 'OK', { duration: 2500 });
      await this.load();
    } catch (err) {
      this.snack.open(err instanceof Error ? err.message : 'Could not update community post.', 'Close', { duration: 4000 });
    }
  }

  async setPostStatus(post: Post, moderationStatus: ModerationStatus): Promise<void> {
    await this.adminData.updatePostModerationStatus({
      post,
      moderationStatus,
      note: `Admin set post status to ${moderationStatus}`,
    });
    this.snack.open(`Post marked ${moderationStatus}`, 'OK', { duration: 2500 });
    await this.load();
  }

  async deletePost(post: Post): Promise<void> {
    if (this.deletingPostId) return;
    const preview = (post.body ?? '').trim().slice(0, 60);
    const label = preview ? `"${preview}${(post.body ?? '').trim().length > 60 ? '…' : ''}"` : 'this post';
    if (!window.confirm(`Permanently delete ${label}? This cannot be undone.`)) {
      return;
    }
    this.deletingPostId = post.id;
    this.cdr.detectChanges();
    try {
      await this.adminData.deleteCommunityPost(post);
      this.posts = this.posts.filter((item) => item.id !== post.id);
      this.dedicatedQuestions = this.dedicatedQuestions.filter((item) => item.id !== post.id);
      this.rebuildFilteredPosts();
      this.rebuildQuestionPosts();
      if (this.selectedReplyPost?.id === post.id) {
        this.selectedReplyPost = null;
      }
      this.snack.open('Post deleted.', 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not delete post.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.deletingPostId = null;
      this.cdr.detectChanges();
    }
  }

  async togglePostComments(post: Post): Promise<void> {
    const nextOpen = !this.expandedCommentPostIds[post.id];
    this.expandedCommentPostIds = {
      ...this.expandedCommentPostIds,
      [post.id]: nextOpen,
    };
    if (!nextOpen) {
      return;
    }
    this.loadingCommentsPostId = post.id;
    try {
      const comments = await this.adminData.fetchPostCommentsForModeration(post.id);
      this.postCommentsByPostId = {
        ...this.postCommentsByPostId,
        [post.id]: comments,
      };
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not load post comments.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.loadingCommentsPostId = null;
      this.cdr.detectChanges();
    }
  }

  async replyAsAdmin(post: Post): Promise<void> {
    if (!this.isAdminUser || this.replyingPostId) return;
    const draft = (this.adminReplyDrafts[post.id] ?? '').trim();
    if (!draft) {
      this.snack.open('Enter a reply before posting.', 'Close', { duration: 3000 });
      return;
    }
    this.replyingPostId = post.id;
    try {
      const created = await this.adminData.replyToCommunityPostAsAdmin({
        post,
        body: draft,
      });
      const existing = this.postCommentsByPostId[post.id] ?? [];
      this.postCommentsByPostId = {
        ...this.postCommentsByPostId,
        [post.id]: [...existing, created],
      };
      this.posts = this.posts.map((item) =>
        item.id === post.id
          ? {
              ...item,
              engagement: {
                ...item.engagement,
                commentCount: (item.engagement?.commentCount ?? 0) + 1,
              },
            }
          : item
      );
      this.rebuildFilteredPosts();
      this.dedicatedQuestions = this.dedicatedQuestions.map((item) =>
        item.id === post.id
          ? {
              ...item,
              engagement: {
                ...item.engagement,
                commentCount: (item.engagement?.commentCount ?? 0) + 1,
              },
            }
          : item
      );
      this.rebuildQuestionPosts();
      this.adminReplyDrafts = { ...this.adminReplyDrafts, [post.id]: '' };
      this.snack.open('Admin reply posted.', 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not post admin reply.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.replyingPostId = null;
      this.cdr.detectChanges();
    }
  }

  async resolve(
    rep: ContentReport,
    status: 'action_taken' | 'dismissed',
    hideTargetContent: boolean
  ): Promise<void> {
    await this.adminData.resolveContentReport({
      report: rep,
      status,
      hideTargetContent,
      note: this.resolutionNotes[rep.id] || `Resolved as ${status}`,
    });
    this.snack.open(`Report marked ${status}`, 'OK', { duration: 2500 });
    await this.load();
  }

  async viewReportedContent(report: ContentReport): Promise<void> {
    if (Object.prototype.hasOwnProperty.call(this.viewedContent, report.id)) {
      if (!this.viewedContent[report.id]) {
        this.snack.open('The reported content no longer exists.', 'Dismiss', { duration: 4000 });
      }
      return;
    }
    this.loadingReportId = report.id;
    try {
      const content = await this.adminData.fetchReportedContent(report);
      this.viewedContent = { ...this.viewedContent, [report.id]: content };
      if (!content) {
        this.snack.open('The reported content no longer exists.', 'Dismiss', { duration: 4000 });
      }
    } catch (error) {
      this.snack.open(error instanceof Error ? error.message : 'Could not load reported content.', 'Dismiss', {
        duration: 6000,
      });
    } finally {
      this.loadingReportId = null;
      this.cdr.detectChanges();
    }
  }

  previewTitle(report: ContentReport, content: Record<string, unknown>): string {
    const value = content['headline'] ?? content['title'] ?? content['name'] ?? content['displayName'];
    return typeof value === 'string' && value.trim() ? value : `${report.targetType} · ${report.targetId}`;
  }

  previewBody(report: ContentReport, content: Record<string, unknown>): string {
    const value = content['body'] ?? content['excerpt'] ?? content['description'] ?? content['text'];
    if (typeof value === 'string') return value;
    return report.targetType === 'user' ? 'User profile reported.' : '';
  }

  asTimestamp(value: unknown): number {
    if (typeof value === 'number') return value;
    if (value && typeof value === 'object' && 'toMillis' in value && typeof value.toMillis === 'function') {
      return value.toMillis();
    }
    return Date.now();
  }

  async broadcastAlert(): Promise<void> {
    if (this.alertTitle.trim().length < 5 || this.alertBody.trim().length < 10) {
      this.snack.open('Enter title (5+ chars) and alert body (10+ chars).', 'Close', {
        duration: 3000,
      });
      return;
    }
    const explicitExpiresAt = resolveExpiryTimestampFromDate(
      this.alertExpiresDate,
      this.alertExpiresTime
    );
    await this.adminData.publishLocalityAlert({
      localityId: this.alertLocalityId,
      title: this.alertTitle,
      body: this.alertBody,
      severity: this.alertSeverity,
      ...(explicitExpiresAt !== null
        ? { expiresAt: explicitExpiresAt }
        : { expiresInHours: this.alertHours }),
    });
    this.alertTitle = '';
    this.alertBody = '';
    this.alertExpiresDate = '';
    this.alertExpiresTime = '';
    this.snack.open('Locality alert published!', 'OK', { duration: 3000 });
    await this.load();
  }

  deletingAlertId: string | null = null;

  async deactivate(alert: LocalityAlert): Promise<void> {
    await this.adminData.deactivateLocalityAlert(alert);
    this.snack.open('Alert deactivated.', 'OK', { duration: 2500 });
    await this.load();
  }

  async deleteAlert(alert: LocalityAlert): Promise<void> {
    if (this.deletingAlertId) return;
    if (!window.confirm(`Permanently delete alert "${alert.title}"? This cannot be undone.`)) {
      return;
    }
    this.deletingAlertId = alert.id;
    this.cdr.detectChanges();
    try {
      await this.adminData.deleteLocalityAlert(alert);
      this.alerts = this.alerts.filter((a) => a.id !== alert.id);
      if (this.editingAlert?.id === alert.id) {
        this.editingAlert = null;
      }
      this.snack.open('Alert deleted.', 'OK', { duration: 2500 });
    } catch (err) {
      this.snack.open(
        err instanceof Error ? err.message : 'Could not delete alert.',
        'Close',
        { duration: 4000 }
      );
    } finally {
      this.deletingAlertId = null;
      this.cdr.detectChanges();
    }
  }

  async deactivateAllExpired(): Promise<void> {
    const count = await this.adminData.deactivateExpiredLocalityAlerts();
    this.snack.open(
      count > 0 ? `Deactivated ${count} expired alert(s).` : 'No active expired alerts found.',
      'OK',
      { duration: 3000 }
    );
    await this.load();
  }

  formatTime(ts: number): string {
    return formatIndianDateTime(ts);
  }
}
