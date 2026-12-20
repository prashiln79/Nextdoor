import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, effect, inject, signal, untracked } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import { formatIndianDateTime, isExpiredTimestamp, type LocalityAlert } from '../../shared';
import { WebAuthService } from '../services/web-auth.service';
import {
  WebCommunityService,
  type WebCitizenReportSummary,
} from '../services/web-community.service';
import { WebDataService, type WebPost } from '../services/web-data.service';

@Component({
  selector: 'app-web-ask',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule],
  template: `
    <div class="max-w-4xl flex flex-col gap-4">
      <div>
        <h1 class="m-0 text-2xl font-bold">Ask {{ data.activeLocality().name }}</h1>
        <p class="m-0 mt-1 text-sm text-[var(--gc-text-secondary)]">
          Ask neighbours for recommendations, local services, transport help, or civic info.
        </p>
      </div>

      <div class="p-4 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-3">
        @if (auth.isRegistered()) {
          <textarea
            class="ctrl"
            rows="3"
            [(ngModel)]="questionBody"
            placeholder="e.g. Can anyone recommend a reliable electrician in Ponda?"
          ></textarea>
          <div class="flex items-center justify-between gap-3 flex-wrap">
            <select class="ctrl max-w-[220px]" [(ngModel)]="questionCategory">
              <option value="general_community">General Questions</option>
              <option value="local_updates">Local Recommendations</option>
              <option value="water_electricity">Water &amp; Electricity</option>
              <option value="traffic_transport">Transport &amp; Roads</option>
              <option value="public_information">Public Services</option>
            </select>
            <button type="button" class="gc-pill-primary" [disabled]="posting()" (click)="submitQuestion()">
              {{ posting() ? 'Posting...' : 'Ask Neighbours' }}
            </button>
          </div>
          @if (feedback()) {
            <div class="text-xs text-[var(--gc-primary-dark)]">{{ feedback() }}</div>
          }
        } @else {
          <div class="flex items-center justify-between flex-wrap gap-3">
            <span class="text-sm">Sign in or create an account to ask questions and answer neighbours.</span>
            <div class="flex gap-2">
              <a routerLink="/register" class="gc-pill-primary">Create account</a>
              <a routerLink="/login" class="gc-pill-outline">Log in</a>
            </div>
          </div>
        }
      </div>

      @if (loading()) {
        <div class="h-32 rounded-2xl bg-[#eef2ee]"></div>
      } @else {
        @for (q of questions(); track q.id) {
          <article class="p-4 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-2">
            <div class="flex items-center justify-between gap-2">
              <span class="text-xs font-semibold text-[var(--gc-primary-dark)] bg-[var(--gc-primary-light)] px-2.5 py-0.5 rounded-full">
                Question · {{ q.localitySnapshot?.name || 'Goa' }}
              </span>
              <span class="text-xs text-[var(--gc-text-secondary)]">{{ data.formatRelativeTime(q.createdAt) }}</span>
            </div>
            <a [routerLink]="['/post', q.id]" class="text-base font-semibold text-[#111827] no-underline hover:underline">
              {{ q.body }}
            </a>
            <div class="flex items-center gap-3 text-xs text-[var(--gc-text-secondary)] pt-2 border-t border-[#f1f3f1]">
              <span>Asked by {{ q.authorSnapshot?.displayName || 'Neighbour' }}</span>
              <a [routerLink]="['/post', q.id]" class="font-semibold text-[var(--gc-primary)] no-underline ml-auto">
                {{ q.engagement?.commentCount || 0 }} Answers / Reply →
              </a>
            </div>
          </article>
        } @empty {
          <div class="p-8 text-center rounded-2xl border border-[var(--gc-border)]">
            <h3 class="m-0 text-base font-bold">No questions in {{ data.activeLocality().name }} yet</h3>
            <p class="text-sm text-[var(--gc-text-secondary)] mt-1">Be the first neighbour to ask for a recommendation.</p>
          </div>
        }
      }
    </div>
  `,
  styles: [
    `
      .ctrl { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 9px 11px; font-size: 13px; background: #fff; font-family: inherit; }
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer; text-decoration: none; }
      .gc-pill-outline { background: #fff; color: #111827; border: 1px solid var(--gc-border); border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; text-decoration: none; }
    `,
  ],
})
export class WebAskComponent implements OnInit {
  readonly auth = inject(WebAuthService);
  readonly data = inject(WebDataService);
  private readonly community = inject(WebCommunityService);

  readonly loading = signal(true);
  readonly posting = signal(false);
  readonly feedback = signal('');
  readonly questions = signal<WebPost[]>([]);

  questionBody = '';
  questionCategory = 'general_community';

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta(
      'Ask Neighbours',
      'Ask local questions and get community recommendations across Goa.'
    );
    await this.loadQuestions();
  }

  async loadQuestions(): Promise<void> {
    this.loading.set(true);
    try {
      this.questions.set(await this.community.fetchQuestions(this.data.activeLocalityId(), 50));
    } finally {
      this.loading.set(false);
    }
  }

  async submitQuestion(): Promise<void> {
    this.posting.set(true);
    this.feedback.set('');
    try {
      await this.community.askQuestion({
        body: this.questionBody,
        categoryTag: this.questionCategory,
        localityId: this.data.activeLocalityId(),
      });
      this.questionBody = '';
      this.feedback.set('Question posted!');
      await this.loadQuestions();
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Failed to post question.');
    } finally {
      this.posting.set(false);
    }
  }
}

@Component({
  selector: 'app-web-alerts',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, MatIconModule],
  template: `
    <div class="max-w-4xl flex flex-col gap-5">
      <div>
        <h1 class="m-0 text-2xl font-bold">Alerts &amp; Civic Advisories</h1>
        <p class="m-0 mt-1 text-sm text-[var(--gc-text-secondary)]">
          Verified official alerts are kept visibly separate from resident-submitted community reports. Expired alerts are automatically excluded.
        </p>
      </div>

      <section class="flex flex-col gap-3">
        <h2 class="m-0 text-lg font-bold">Verified Official Alerts ({{ alerts().length }})</h2>
        @for (a of alerts(); track a.id) {
          <article class="p-4 rounded-2xl border bg-white flex flex-col gap-2" [class.border-red-300]="a.severity === 'emergency'" [class.border-amber-300]="a.severity === 'warning'" [class.border-[var(--gc-border)]]="a.severity === 'advisory'">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-0.5 rounded-full text-xs font-bold uppercase" [class.bg-red-100]="a.severity === 'emergency'" [class.text-red-800]="a.severity === 'emergency'" [class.bg-amber-100]="a.severity === 'warning'" [class.text-amber-900]="a.severity === 'warning'" [class.bg-blue-50]="a.severity === 'advisory'" [class.text-blue-800]="a.severity === 'advisory'">
                {{ a.severity }} · Verified Official Alert
              </span>
              <span class="text-xs text-[var(--gc-text-secondary)]">
                {{ a.localitySnapshot.name || 'Goa' }} · {{ data.formatRelativeTime(a.createdAt) }}
              </span>
            </div>
            <h3 class="m-0 text-base font-bold">{{ a.title }}</h3>
            <p class="m-0 text-sm text-[#374151]">{{ a.body }}</p>
            @if (a.expiresAt) {
              <div class="text-xs text-[var(--gc-text-secondary)]">
                Active until {{ formatDateTime(a.expiresAt) }}
              </div>
            }
          </article>
        } @empty {
          <div class="p-6 rounded-2xl border border-[var(--gc-border)] text-sm text-[var(--gc-text-secondary)]">
            No active official alerts right now.
          </div>
        }
      </section>

      <section class="flex flex-col gap-3">
        <h2 class="m-0 text-lg font-bold">Community Citizen Reports ({{ reports().length }})</h2>
        @for (r of reports(); track r.id) {
          <article class="p-4 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-1.5">
            <div class="flex items-center justify-between gap-2">
              <span class="px-2.5 py-0.5 rounded-full text-xs font-semibold bg-gray-100 text-gray-800">
                Community Report · {{ r.status }}
              </span>
              <span class="text-xs text-[var(--gc-text-secondary)]">
                {{ r.localityName }} · {{ data.formatRelativeTime(r.createdAt) }}
              </span>
            </div>
            <h3 class="m-0 text-base font-bold">{{ r.title }}</h3>
            <p class="m-0 text-sm text-[#374151]">{{ r.description }}</p>
          </article>
        } @empty {
          <div class="p-6 rounded-2xl border border-[var(--gc-border)] text-sm text-[var(--gc-text-secondary)]">
            No recent community reports.
          </div>
        }
      </section>
    </div>
  `,
})
export class WebAlertsComponent implements OnInit {
  readonly data = inject(WebDataService);
  private readonly community = inject(WebCommunityService);

  readonly alerts = signal<LocalityAlert[]>([]);
  readonly reports = signal<WebCitizenReportSummary[]>([]);
  private initialized = false;
  private loadedLocalityId: string | null = null;

  constructor() {
    effect(() => {
      const locId = this.data.activeLocalityId();
      if (!this.initialized || locId === this.loadedLocalityId) return;
      this.loadedLocalityId = locId;
      untracked(() => {
        void this.loadAlerts(locId);
      });
    });
  }

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta(
      'Alerts',
      'Official civic alerts, road/power/water advisories, and community reports for Goa.'
    );
    const locId = this.data.activeLocalityId();
    this.loadedLocalityId = locId;
    this.initialized = true;
    const [a, r] = await Promise.all([
      this.community.fetchActiveAlerts(40, locId),
      this.community.fetchRecentCitizenReports(25),
    ]);
    this.alerts.set(a.filter((item) => item.active && !isExpiredTimestamp(item.expiresAt)));
    this.reports.set(r);
  }

  private async loadAlerts(localityId: string): Promise<void> {
    const a = await this.community.fetchActiveAlerts(40, localityId);
    this.alerts.set(a.filter((item) => item.active && !isExpiredTimestamp(item.expiresAt)));
  }

  formatDateTime(ms: number): string {
    return formatIndianDateTime(ms);
  }
}
