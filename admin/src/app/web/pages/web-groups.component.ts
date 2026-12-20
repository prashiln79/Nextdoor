import { CommonModule } from '@angular/common';
import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { WebAppSettingsService } from '../services/web-app-settings.service';
import { WebAuthService } from '../services/web-auth.service';
import { WebCommunityService, type WebGroup } from '../services/web-community.service';
import { WebDataService } from '../services/web-data.service';

@Component({
  selector: 'app-web-groups',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink],
  template: `
    <div class="max-w-5xl flex flex-col gap-4">
      @if (!appSettings.featureFlags().groupsEnabled) {
        <div class="p-8 text-center rounded-2xl border border-[var(--gc-border)] bg-white">
          <h1 class="m-0 text-lg font-bold">Neighbourhood Groups are currently disabled</h1>
          <p class="text-sm text-[var(--gc-text-secondary)] mt-1">
            Enable <code>groupsEnabled</code> in Admin Application Settings &amp; Feature Flags to unlock Groups across Mobile and Web.
          </p>
        </div>
      } @else {
      <div class="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 class="m-0 text-2xl font-bold">Neighbourhood Groups</h1>
          <p class="m-0 mt-1 text-sm text-[var(--gc-text-secondary)]">
            Connect with local communities, civic volunteers, and interest groups across Goa.
          </p>
        </div>
        <button type="button" class="gc-pill-primary" (click)="showCreate.set(!showCreate())">
          {{ showCreate() ? 'Close' : 'Create Group' }}
        </button>
      </div>

      @if (showCreate()) {
        <div class="p-4 rounded-2xl border border-[var(--gc-border)] bg-[#fafbfa] flex flex-col gap-3">
          @if (!auth.isRegistered()) {
            <p class="m-0 text-sm">
              <a routerLink="/register" class="font-semibold text-[var(--gc-primary)]">Create an account</a> to start a neighbourhood group.
            </p>
          } @else {
            <div class="grid grid-cols-1 md:grid-cols-3 gap-3">
              <input class="ctrl" [(ngModel)]="groupName" placeholder="Group name (e.g. Ponda Residents)" />
              <input class="ctrl" [(ngModel)]="groupCategory" placeholder="Category (e.g. civic, gardening)" />
              <select class="ctrl" [(ngModel)]="groupVisibility">
                <option value="public">Public</option>
                <option value="private">Private</option>
              </select>
            </div>
            <textarea class="ctrl" rows="2" [(ngModel)]="groupDesc" placeholder="Group purpose and rules..."></textarea>
            <div class="flex justify-end">
              <button type="button" class="gc-pill-primary" [disabled]="creating()" (click)="createGroup()">
                {{ creating() ? 'Creating...' : 'Create Group' }}
              </button>
            </div>
          }
          @if (feedback()) {
            <div class="text-xs text-[var(--gc-primary-dark)]">{{ feedback() }}</div>
          }
        </div>
      }

      <input
        class="ctrl max-w-sm"
        [ngModel]="queryText()"
        (ngModelChange)="queryText.set($event)"
        placeholder="Search groups..."
      />

      @if (loading()) {
        <div class="h-32 rounded-2xl bg-[#eef2ee]"></div>
      } @else {
        <div class="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          @for (g of filteredGroups(); track g.id) {
            <article class="p-4 rounded-2xl border border-[var(--gc-border)] bg-white flex flex-col gap-2">
              <div class="flex items-center justify-between gap-2">
                <span class="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--gc-primary-light)] text-[var(--gc-primary-dark)]">
                  {{ g.visibility }} · {{ g.category }}
                </span>
                <span class="text-xs text-[var(--gc-text-secondary)]">{{ g.memberCount }} members</span>
              </div>
              <h2 class="m-0 text-base font-bold">{{ g.name }}</h2>
              <div class="text-xs text-[var(--gc-text-secondary)]">{{ g.localitySnapshot?.name || 'Goa' }}</div>
              <p class="m-0 text-sm text-[#374151]">{{ g.description }}</p>
              <div class="mt-auto pt-2 flex justify-between items-center">
                <button
                  type="button"
                  class="gc-pill-outline"
                  (click)="toggleJoin(g.id)"
                >
                  {{ joinedIds().has(g.id) ? 'Joined · Leave' : 'Join group' }}
                </button>
              </div>
            </article>
          } @empty {
            <div class="col-span-full p-8 text-center rounded-2xl border border-[var(--gc-border)]">
              <h3 class="m-0 text-base font-bold">No groups created yet</h3>
              <p class="text-sm text-[var(--gc-text-secondary)] mt-1">Create the first group for {{ data.activeLocality().name }}.</p>
            </div>
          }
        </div>
      }
      }
    </div>
  `,
  styles: [
    `
      .ctrl { width: 100%; box-sizing: border-box; border: 1px solid var(--gc-border); border-radius: 10px; padding: 8px 11px; font-size: 13px; background: #fff; font-family: inherit; }
      .gc-pill-primary { background: var(--gc-primary); color: #fff; border: none; border-radius: 999px; padding: 8px 16px; font-size: 13px; font-weight: 600; cursor: pointer; }
      .gc-pill-outline { background: #fff; color: #111827; border: 1px solid var(--gc-border); border-radius: 999px; padding: 6px 14px; font-size: 12px; font-weight: 600; cursor: pointer; }
    `,
  ],
})
export class WebGroupsComponent implements OnInit {
  readonly auth = inject(WebAuthService);
  readonly appSettings = inject(WebAppSettingsService);
  readonly data = inject(WebDataService);
  private readonly community = inject(WebCommunityService);

  readonly loading = signal(true);
  readonly showCreate = signal(false);
  readonly creating = signal(false);
  readonly feedback = signal('');
  readonly groups = signal<WebGroup[]>([]);
  readonly joinedIds = signal<Set<string>>(new Set());
  readonly queryText = signal('');

  groupName = '';
  groupCategory = 'community';
  groupVisibility: 'public' | 'private' = 'public';
  groupDesc = '';

  readonly filteredGroups = computed(() => {
    const q = this.queryText().trim().toLowerCase();
    return this.groups().filter((g) => {
      if (!q) return true;
      return `${g.name} ${g.description} ${g.category} ${g.localitySnapshot?.name ?? ''}`.toLowerCase().includes(q);
    });
  });

  async ngOnInit(): Promise<void> {
    this.data.updatePageMeta(
      'Groups',
      'Browse and join neighbourhood groups across Goa.'
    );
    await this.load();
  }

  async load(): Promise<void> {
    this.loading.set(true);
    try {
      await this.appSettings.refresh();
      if (!this.appSettings.featureFlags().groupsEnabled) {
        this.groups.set([]);
        return;
      }
      const list = await this.community.fetchGroups(50);
      this.groups.set(list);
      const uid = this.auth.user()?.uid;
      if (uid && !this.auth.isGuest()) {
        const checks = await Promise.all(
          list.map(async (g) => ((await this.community.isGroupMember(g.id, uid)) ? g.id : null))
        );
        this.joinedIds.set(new Set(checks.filter((id): id is string => Boolean(id))));
      }
    } finally {
      this.loading.set(false);
    }
  }

  async toggleJoin(groupId: string): Promise<void> {
    try {
      if (this.joinedIds().has(groupId)) {
        await this.community.leaveGroup(groupId);
        this.joinedIds.update((s) => {
          const n = new Set(s);
          n.delete(groupId);
          return n;
        });
      } else {
        await this.community.joinGroup(groupId);
        this.joinedIds.update((s) => new Set(s).add(groupId));
      }
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Sign in to join groups.');
    }
  }

  async createGroup(): Promise<void> {
    if (!this.groupName.trim()) {
      this.feedback.set('Group name is required.');
      return;
    }
    this.creating.set(true);
    this.feedback.set('');
    try {
      await this.community.createGroup({
        name: this.groupName,
        description: this.groupDesc,
        category: this.groupCategory,
        visibility: this.groupVisibility,
        localityId: this.data.activeLocalityId(),
      });
      this.groupName = '';
      this.groupDesc = '';
      this.showCreate.set(false);
      await this.load();
    } catch (err) {
      this.feedback.set(err instanceof Error ? err.message : 'Failed to create group.');
    } finally {
      this.creating.set(false);
    }
  }
}
