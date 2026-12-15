import { CommonModule } from '@angular/common';
import { ChangeDetectorRef, Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { MatButtonModule } from '@angular/material/button';
import { MatCardModule } from '@angular/material/card';
import { MatFormFieldModule } from '@angular/material/form-field';
import { MatInputModule } from '@angular/material/input';
import { MatSnackBar, MatSnackBarModule } from '@angular/material/snack-bar';
import { MatTabsModule } from '@angular/material/tabs';
import { CmsFoundationService } from '../../core/services/cms-foundation.service';

@Component({
  selector: 'app-cms-operations-page',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    MatCardModule,
    MatTabsModule,
    MatButtonModule,
    MatFormFieldModule,
    MatInputModule,
    MatSnackBarModule,
  ],
  template: `
    <h1>Editorial Intelligence, Story Clusters & Community Desk</h1>
    <p class="muted">
      Multi-source story clustering, contributor reputation, sensitive-incident escalation, pilot analytics, and advisory AI triage.
    </p>

    <mat-tab-group>
      <mat-tab label="Pilot Analytics">
        <div class="tab-body">
          <div class="kpi-grid">
            <mat-card class="kpi">
              <div class="kpi-num">{{ analytics['totalContent'] ?? 0 }}</div>
              <div class="muted">Total CMS Items</div>
            </mat-card>
            <mat-card class="kpi">
              <div class="kpi-num">{{ analytics['publishedCount'] ?? 0 }}</div>
              <div class="muted">Published Items</div>
            </mat-card>
            <mat-card class="kpi">
              <div class="kpi-num">{{ analytics['pondaPilotPublishedCount'] ?? 0 }}</div>
              <div class="muted">Ponda Pilot Published</div>
            </mat-card>
            <mat-card class="kpi">
              <div class="kpi-num">{{ analytics['pendingApprovalCount'] ?? 0 }}</div>
              <div class="muted">Pending Approval</div>
            </mat-card>
            <mat-card class="kpi">
              <div class="kpi-num">{{ analytics['moderationQueueCount'] ?? 0 }}</div>
              <div class="muted">Open Moderation Cases</div>
            </mat-card>
            <mat-card class="kpi">
              <div class="kpi-num">{{ analytics['activeSourcesCount'] ?? 0 }}</div>
              <div class="muted">Active Sources</div>
            </mat-card>
          </div>
        </div>
      </mat-tab>

      <mat-tab label="Story Clusters ({{ clusters.length }})">
        <div class="tab-body stack">
          <div>
            <button mat-flat-button color="primary" type="button" [disabled]="busy" (click)="rebuildClusters()">
              Rebuild Story Clusters
            </button>
          </div>
          @for (c of clusters; track c['id']) {
            <mat-card class="panel">
              <strong>{{ c['canonicalTitle'] }}</strong>
              <span class="pill">{{ c['sourceCount'] }} sources</span>
              <div class="muted">Localities: {{ $any(c['localityIds'])?.join(', ') }}</div>
            </mat-card>
          }
        </div>
      </mat-tab>

      <mat-tab label="Contributors & Moderation ({{ contributors.length }})">
        <div class="tab-body stack">
          <mat-card class="panel stack">
            <h2>Register Field Reporter / Contributor</h2>
            <div class="form-grid">
              <mat-form-field appearance="outline">
                <mat-label>User UID</mat-label>
                <input matInput [(ngModel)]="contribForm.uid" />
              </mat-form-field>
              <mat-form-field appearance="outline">
                <mat-label>Display Name</mat-label>
                <input matInput [(ngModel)]="contribForm.displayName" />
              </mat-form-field>
            </div>
            <div>
              <button mat-stroked-button color="primary" type="button" [disabled]="busy" (click)="addContributor()">
                Save Contributor
              </button>
            </div>
          </mat-card>

          @for (m of moderationCases; track m['id']) {
            <mat-card class="panel">
              <strong>{{ m['title'] }}</strong>
              <span class="pill">{{ m['status'] }}</span>
              <div class="muted">{{ m['summary'] }}</div>
            </mat-card>
          }
        </div>
      </mat-tab>

      <mat-tab label="AI Triage Assistant (Advisory)">
        <div class="tab-body stack">
          <mat-card class="panel stack">
            <h2>AI Editorial Suggestion Draft (Human Review Mandatory)</h2>
            <mat-form-field appearance="outline">
              <mat-label>Draft Title</mat-label>
              <input matInput [(ngModel)]="aiInput.title" />
            </mat-form-field>
            <mat-form-field appearance="outline">
              <mat-label>Draft Body / Source Notes</mat-label>
              <textarea matInput rows="3" [(ngModel)]="aiInput.body"></textarea>
            </mat-form-field>
            <div>
              <button mat-flat-button color="primary" type="button" [disabled]="busy" (click)="runAiSuggest()">
                Generate Advisory Suggestions
              </button>
            </div>
            @if (aiResult) {
              <div class="ai-box">
                <div><strong>Category:</strong> {{ aiResult['suggestedCategory'] }}</div>
                <div><strong>Locality:</strong> {{ aiResult['suggestedLocalityName'] }} ({{ aiResult['suggestedLocalityId'] }})</div>
                <div><strong>Summary Draft:</strong> {{ aiResult['suggestedSummary'] }}</div>
                @if ($any(aiResult['warnings'])?.length) {
                  <div class="warn">Warnings: {{ $any(aiResult['warnings']).join(' | ') }}</div>
                }
              </div>
            }
          </mat-card>
        </div>
      </mat-tab>

      <mat-tab label="Cloudflare Operations">
        <div class="tab-body stack">
          <mat-card class="panel stack">
            <h2>Workers Free Tier</h2>
            <span class="pill">USAGE: DASHBOARD REQUIRED</span>
            <p>Cloudflare does not expose reliable account-wide request or CPU totals to this application. Use Workers Analytics for authoritative usage.</p>
            <div>Daily requests: warning at 70,000 · critical at 85,000</div>
            <div>CPU per invocation: warning at 7 ms · critical at 9 ms</div>
            <div>Cron schedule: every 15 minutes · maximum 2 sources and 10 articles per execution by default</div>
            <a href="https://dash.cloudflare.com/?to=/:account/workers-and-pages/overview" target="_blank" rel="noopener noreferrer">Open Cloudflare Workers Analytics</a>
            <p class="muted">This panel does not infer account usage. Check Workers, Workers KV and R2 allowances in their respective Cloudflare analytics pages.</p>
          </mat-card>
        </div>
      </mat-tab>
      <mat-tab label="Free-Tier Cost & Quotas">
        <div class="tab-body stack">
          <mat-card class="panel stack">
            <div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:12px;">
              <div>
                <h2>{{ costStatus['plan'] || 'Cloudflare Workers Free ($0/month)' }}</h2>
                <div class="muted">{{ costStatus['note'] || 'Verify account-wide usage in Cloudflare Dashboard Analytics.' }}</div>
              </div>
              <span class="pill">{{ costStatus['status'] || 'NORMAL' }}</span>
            </div>
            <div class="kpi-grid">
              <mat-card class="kpi">
                <div class="kpi-num">70k / 85k / 100k</div>
                <div class="muted">Daily Requests (Warn / Crit / Ceiling)</div>
              </mat-card>
              <mat-card class="kpi">
                <div class="kpi-num">7ms / 9ms / 10ms</div>
                <div class="muted">CPU Time (Warn / Crit / Ceiling)</div>
              </mat-card>
              <mat-card class="kpi">
                <div class="kpi-num">{{ costStatus['cronTriggersConfigured'] ?? 1 }} / {{ costStatus['maxCronTriggersAllowed'] ?? 5 }}</div>
                <div class="muted">Cron Triggers Used</div>
              </mat-card>
            </div>
            <div>
              <a mat-stroked-button color="primary" href="https://dash.cloudflare.com/" target="_blank" rel="noopener">
                Open Cloudflare Dashboard Analytics
              </a>
            </div>
          </mat-card>
        </div>
      </mat-tab>
    </mat-tab-group>
  `,
  styles: [
    `
      h1 { margin: 0; font-size: 22px; }
      .tab-body { padding-top: 16px; }
      .stack { display: flex; flex-direction: column; gap: 12px; }
      .panel { padding: 16px; border-radius: 12px; }
      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(180px, 1fr));
        gap: 12px;
      }
      .kpi { padding: 16px; border-radius: 12px; }
      .kpi-num { font-size: 26px; font-weight: 700; color: #0d6538; }
      .form-grid {
        display: grid;
        grid-template-columns: repeat(auto-fit, minmax(220px, 1fr));
        gap: 12px;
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
      .ai-box {
        background: #f8fafc;
        border: 1px solid var(--gc-border);
        border-radius: 8px;
        padding: 12px;
      }
      .warn { color: #b45309; margin-top: 6px; font-size: 12px; }
      .muted { font-size: 12px; color: var(--gc-text-secondary); }
    `,
  ],
})
export class CmsOperationsPageComponent implements OnInit {
  private readonly cms = inject(CmsFoundationService);
  private readonly snack = inject(MatSnackBar);
  private readonly cdr = inject(ChangeDetectorRef);

  busy = false;
  analytics: Record<string, number> = {};
  clusters: Record<string, unknown>[] = [];
  contributors: Record<string, unknown>[] = [];
  moderationCases: Record<string, unknown>[] = [];
  aiResult: Record<string, unknown> | null = null;
  costStatus: Record<string, unknown> = {};

  contribForm = { uid: '', displayName: '' };
  aiInput = { title: '', body: '' };

  async ngOnInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    this.busy = true;
    try {
      const [an, cl, co, mc, cs] = await Promise.all([
        this.cms.fetchAnalytics().catch(() => ({})),
        this.cms.fetchClusters().catch(() => []),
        this.cms.fetchContributors().catch(() => []),
        this.cms.fetchModerationCases().catch(() => []),
        this.cms.fetchCostStatus().catch(() => ({})),
      ]);
      this.analytics = an;
      this.clusters = cl;
      this.contributors = co;
      this.moderationCases = mc;
      this.costStatus = cs;
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async rebuildClusters(): Promise<void> {
    this.busy = true;
    try {
      const res = await this.cms.rebuildClusters();
      this.snack.open(`Built ${res.count} story clusters.`, 'OK', { duration: 3000 });
      await this.load();
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async addContributor(): Promise<void> {
    if (!this.contribForm.uid.trim()) return;
    this.busy = true;
    try {
      await this.cms.saveContributor(this.contribForm);
      this.contribForm = { uid: '', displayName: '' };
      this.snack.open('Contributor saved.', 'OK', { duration: 3000 });
      await this.load();
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }

  async runAiSuggest(): Promise<void> {
    this.busy = true;
    try {
      this.aiResult = await this.cms.suggestAiDraft(this.aiInput);
    } finally {
      this.busy = false;
      this.cdr.detectChanges();
    }
  }
}
