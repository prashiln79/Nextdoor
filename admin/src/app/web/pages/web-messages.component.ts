import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { MatIconModule } from '@angular/material/icon';
import {
  formatRelativeTime,
  type MarketplaceInquiry,
  type MarketplaceInquiryMessage,
} from '../../shared';
import { WebAuthService } from '../services/web-auth.service';
import { WebBadgesService } from '../services/web-badges.service';
import { WebCommunityService, type WebMarketplaceListing } from '../services/web-community.service';

@Component({
  selector: 'app-web-messages',
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [CommonModule, FormsModule, RouterLink, MatIconModule],
  template: `
    <div class="msg-page">
      <div class="msg-head">
        <div>
          <h1 class="m-0 text-xl font-bold">Messages Center</h1>
          <p class="m-0 text-xs text-[var(--gc-text-secondary)]">
            Your Goa Connect Marketplace buyer &amp; seller conversations.
          </p>
        </div>
        <button type="button" class="refresh-btn" [disabled]="loading()" (click)="loadThreads()">
          <mat-icon style="font-size: 16px; width: 16px; height: 16px;">refresh</mat-icon>
          <span>{{ loading() ? 'Refreshing…' : 'Refresh' }}</span>
        </button>
      </div>

      @if (auth.isGuest() || !auth.user()) {
        <div class="empty-card">
          <mat-icon class="empty-icon">chat_bubble_outline</mat-icon>
          <strong>Sign in to view Marketplace messages</strong>
          <p>Buyer and seller inquiries are private to registered neighbours.</p>
        </div>
      } @else if (loading() && inquiries().length === 0) {
        <div class="empty-card">Loading conversations…</div>
      } @else {
        <div class="msg-shell">
          <!-- Left: Conversations List -->
          <aside class="thread-pane">
            <div class="pane-toolbar">
              <input
                type="search"
                class="thread-search"
                [ngModel]="searchText()"
                (ngModelChange)="searchText.set($event)"
                placeholder="Search listing or neighbour..."
              />
              <div class="filter-row">
                <button
                  type="button"
                  class="chip"
                  [class.active]="roleFilter() === 'all'"
                  (click)="roleFilter.set('all')"
                >
                  All ({{ inquiries().length }})
                </button>
                <button
                  type="button"
                  class="chip"
                  [class.active]="roleFilter() === 'selling'"
                  (click)="roleFilter.set('selling')"
                >
                  Selling ({{ sellingCount() }})
                </button>
                <button
                  type="button"
                  class="chip"
                  [class.active]="roleFilter() === 'buying'"
                  (click)="roleFilter.set('buying')"
                >
                  Buying ({{ buyingCount() }})
                </button>
              </div>
            </div>

            <div class="thread-list">
              @for (inq of filteredInquiries(); track inq.id) {
                <button
                  type="button"
                  class="thread-item"
                  [class.selected]="selectedInquiryId() === inq.id"
                  (click)="selectInquiry(inq)"
                >
                  <div class="thread-top">
                    <strong class="thread-title">{{ inq.listingTitle }}</strong>
                    <span class="thread-time">{{ formatRel(inq.lastMessageAt) }}</span>
                  </div>
                  <div class="thread-meta">
                    <span class="role-pill" [class.selling]="isSeller(inq)">
                      {{ isSeller(inq) ? 'Selling' : 'Buying' }}
                    </span>
                    <span class="thread-peer">{{ peerName(inq) }}</span>
                  </div>
                  <p class="thread-preview">{{ inq.lastMessage || 'No messages yet' }}</p>
                </button>
              } @empty {
                <div class="pane-empty">
                  <mat-icon>forum</mat-icon>
                  <span>No conversations found.</span>
                  <a routerLink="/marketplace" class="browse-link">Browse Marketplace →</a>
                </div>
              }
            </div>
          </aside>

          <!-- Right: Active Chat Thread -->
          <section class="chat-pane">
            @if (selectedInquiry(); as inq) {
              <header class="chat-head">
                <div style="min-width: 0;">
                  <div class="chat-title-row">
                    <strong>{{ inq.listingTitle }}</strong>
                    <span class="role-pill" [class.selling]="isSeller(inq)">
                      {{ isSeller(inq) ? 'Buyer inquiry' : 'Your inquiry' }}
                    </span>
                  </div>
                  <div class="text-xs text-[var(--gc-text-secondary)]">
                    Chat with {{ peerName(inq) }}
                  </div>
                </div>
                <a [routerLink]="['/marketplace/listing', inq.listingId]" class="view-listing-link">
                  View Listing →
                </a>
              </header>

              <div class="chat-messages">
                @if (loadingMessages()) {
                  <div class="pane-empty">Loading messages…</div>
                } @else {
                  @for (m of messages(); track m.id) {
                    <div class="bubble-row" [class.mine]="m.senderId === currentUid()">
                      <div class="bubble" [class.mine]="m.senderId === currentUid()">
                        <div class="bubble-sender">{{ m.senderName }}</div>
                        <div class="bubble-body">{{ m.body }}</div>
                        <div class="bubble-time">{{ formatRel(m.createdAt) }}</div>
                      </div>
                    </div>
                  } @empty {
                    <div class="pane-empty">Start the conversation below.</div>
                  }
                }
              </div>

              @if (errorMsg()) {
                <div class="chat-err">{{ errorMsg() }}</div>
              }

              <form class="chat-composer" (ngSubmit)="sendReply()">
                <input
                  type="text"
                  class="reply-input"
                  [(ngModel)]="replyDraft"
                  name="replyDraft"
                  maxlength="1000"
                  placeholder="Write a reply..."
                  [disabled]="sending()"
                />
                <button
                  type="submit"
                  class="gc-pill-primary"
                  [disabled]="sending() || !replyDraft.trim()"
                >
                  {{ sending() ? 'Sending…' : 'Send' }}
                </button>
              </form>
            } @else if (pendingListing(); as pl) {
              <header class="chat-head">
                <div style="min-width: 0;">
                  <div class="chat-title-row">
                    <strong>{{ pl.title }}</strong>
                    <span class="role-pill">New inquiry</span>
                  </div>
                  <div class="text-xs text-[var(--gc-text-secondary)]">
                    Start a conversation with {{ pl.sellerSnapshot.displayName || 'Seller' }}
                  </div>
                </div>
                <a [routerLink]="['/marketplace/listing', pl.id]" class="view-listing-link">
                  View Listing →
                </a>
              </header>

              <div class="chat-messages">
                <div class="pane-empty" style="height: 100%;">
                  <mat-icon style="font-size: 34px; width: 34px; height: 34px;">chat_bubble_outline</mat-icon>
                  <strong>Ask the seller about {{ pl.title }}</strong>
                  <span class="text-xs text-[var(--gc-text-secondary)]">
                    Send your first message below to start this thread in Messages Center.
                  </span>
                </div>
              </div>

              @if (errorMsg()) {
                <div class="chat-err">{{ errorMsg() }}</div>
              }

              <form class="chat-composer" (ngSubmit)="sendReply()">
                <input
                  type="text"
                  class="reply-input"
                  [(ngModel)]="replyDraft"
                  name="replyDraft"
                  maxlength="1000"
                  placeholder="Hi! Is this item still available?"
                  [disabled]="sending()"
                />
                <button
                  type="submit"
                  class="gc-pill-primary"
                  [disabled]="sending() || !replyDraft.trim()"
                >
                  {{ sending() ? 'Sending…' : 'Send' }}
                </button>
              </form>
            } @else {
              <div class="pane-empty" style="height: 100%;">
                <mat-icon style="font-size: 36px; width: 36px; height: 36px;">chat_bubble_outline</mat-icon>
                <strong>Select a conversation</strong>
                <span class="text-xs text-[var(--gc-text-secondary)]">
                  Pick a Marketplace buyer or seller thread from the left.
                </span>
              </div>
            }
          </section>
        </div>
      }
    </div>
  `,
  styles: [
    `
      .msg-page {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }
      .msg-head {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }
      .refresh-btn {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        height: 36px;
        padding: 0 14px;
        border-radius: 999px;
        border: 1px solid var(--gc-border);
        background: #ffffff;
        font-size: 13px;
        font-weight: 600;
        cursor: pointer;
      }
      .empty-card {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 8px;
        padding: 48px 20px;
        border: 1px solid var(--gc-border);
        border-radius: 16px;
        background: #ffffff;
        text-align: center;
      }
      .empty-icon {
        font-size: 34px;
        width: 34px;
        height: 34px;
        color: #64748b;
      }
      .msg-shell {
        display: grid;
        grid-template-columns: 330px minmax(0, 1fr);
        min-height: calc(100vh - 190px);
        max-height: calc(100vh - 160px);
        border: 1px solid var(--gc-border);
        border-radius: 16px;
        overflow: hidden;
        background: #ffffff;
      }
      .thread-pane {
        display: flex;
        flex-direction: column;
        border-right: 1px solid var(--gc-border);
        min-height: 0;
        background: #fafcfb;
      }
      .pane-toolbar {
        padding: 12px;
        border-bottom: 1px solid var(--gc-border);
        display: flex;
        flex-direction: column;
        gap: 8px;
        background: #ffffff;
      }
      .thread-search {
        height: 36px;
        border: 1px solid var(--gc-border);
        border-radius: 10px;
        padding: 0 12px;
        font-size: 13px;
        outline: none;
      }
      .thread-search:focus {
        border-color: var(--gc-primary);
      }
      .filter-row {
        display: flex;
        gap: 6px;
        flex-wrap: wrap;
      }
      .chip {
        padding: 4px 10px;
        border-radius: 999px;
        border: 1px solid #cbd5e1;
        background: #ffffff;
        font-size: 12px;
        font-weight: 600;
        color: #334155;
        cursor: pointer;
      }
      .chip.active {
        background: #dcfce7;
        border-color: #16834a;
        color: #14532d;
      }
      .thread-list {
        flex: 1;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
      }
      .thread-item {
        border: none;
        border-bottom: 1px solid #e5ece8;
        background: transparent;
        padding: 12px 14px;
        text-align: left;
        cursor: pointer;
        display: flex;
        flex-direction: column;
        gap: 4px;
      }
      .thread-item:hover {
        background: #f1f7f3;
      }
      .thread-item.selected {
        background: #e6f4ec;
      }
      .thread-top {
        display: flex;
        align-items: baseline;
        justify-content: space-between;
        gap: 8px;
      }
      .thread-title {
        font-size: 13.5px;
        color: #0f172a;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .thread-time {
        font-size: 11px;
        color: #64748b;
        white-space: nowrap;
      }
      .thread-meta {
        display: flex;
        align-items: center;
        gap: 6px;
        font-size: 11.5px;
        color: #475569;
      }
      .role-pill {
        padding: 1px 7px;
        border-radius: 999px;
        font-size: 10.5px;
        font-weight: 700;
        background: #dbeafe;
        color: #1e40af;
      }
      .role-pill.selling {
        background: #fef3c7;
        color: #92400e;
      }
      .thread-preview {
        margin: 0;
        font-size: 12.5px;
        color: #64748b;
        overflow: hidden;
        text-overflow: ellipsis;
        white-space: nowrap;
      }
      .chat-pane {
        display: flex;
        flex-direction: column;
        min-height: 0;
        min-width: 0;
      }
      .chat-head {
        padding: 14px 18px;
        border-bottom: 1px solid var(--gc-border);
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
      }
      .chat-title-row {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }
      .view-listing-link {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--gc-primary);
        text-decoration: none;
        white-space: nowrap;
      }
      .chat-messages {
        flex: 1;
        overflow-y: auto;
        padding: 16px 18px;
        display: flex;
        flex-direction: column;
        gap: 10px;
        background: #f8faf9;
      }
      .bubble-row {
        display: flex;
        justify-content: flex-start;
      }
      .bubble-row.mine {
        justify-content: flex-end;
      }
      .bubble {
        max-width: min(74%, 520px);
        background: #ffffff;
        border: 1px solid #e2e8f0;
        border-radius: 14px;
        padding: 8px 12px;
        display: flex;
        flex-direction: column;
        gap: 2px;
      }
      .bubble.mine {
        background: #dcfce7;
        border-color: #bbf7d0;
      }
      .bubble-sender {
        font-size: 11px;
        font-weight: 700;
        color: #475569;
      }
      .bubble-body {
        font-size: 13.5px;
        color: #0f172a;
        white-space: pre-wrap;
        word-break: break-word;
      }
      .bubble-time {
        font-size: 10.5px;
        color: #64748b;
        align-self: flex-end;
      }
      .chat-err {
        padding: 6px 18px;
        font-size: 12px;
        color: #991b1b;
        background: #fef2f2;
      }
      .chat-composer {
        display: flex;
        gap: 10px;
        padding: 12px 16px;
        border-top: 1px solid var(--gc-border);
        background: #ffffff;
      }
      .reply-input {
        flex: 1;
        height: 40px;
        border: 1px solid #cbd5e1;
        border-radius: 999px;
        padding: 0 16px;
        font-size: 13.5px;
        outline: none;
      }
      .reply-input:focus {
        border-color: var(--gc-primary);
      }
      .pane-empty {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 6px;
        padding: 28px 16px;
        color: #64748b;
        font-size: 13px;
        text-align: center;
      }
      .browse-link {
        font-size: 12.5px;
        font-weight: 600;
        color: var(--gc-primary);
        text-decoration: none;
      }
      @media (max-width: 820px) {
        .msg-shell {
          grid-template-columns: 1fr;
          max-height: none;
        }
        .thread-pane {
          border-right: none;
          border-bottom: 1px solid var(--gc-border);
          max-height: 300px;
        }
        .chat-pane {
          min-height: 380px;
        }
      }
    `,
  ],
})
export class WebMessagesComponent implements OnInit {
  readonly auth = inject(WebAuthService);
  private readonly badges = inject(WebBadgesService);
  private readonly community = inject(WebCommunityService);
  private readonly route = inject(ActivatedRoute);

  readonly loading = signal(false);
  readonly loadingMessages = signal(false);
  readonly sending = signal(false);
  readonly errorMsg = signal('');
  readonly searchText = signal('');
  readonly roleFilter = signal<'all' | 'selling' | 'buying'>('all');
  readonly inquiries = signal<MarketplaceInquiry[]>([]);
  readonly selectedInquiryId = signal<string | null>(null);
  readonly pendingListing = signal<WebMarketplaceListing | null>(null);
  readonly messages = signal<MarketplaceInquiryMessage[]>([]);
  replyDraft = 'Hi! Is this item still available?';

  readonly currentUid = computed(() => this.auth.user()?.uid ?? '');
  private loadedForUid: string | null = null;

  constructor() {
    effect(() => {
      const uid = this.currentUid();
      const guest = this.auth.isGuest();
      if (uid && !guest && this.loadedForUid !== uid) {
        this.loadedForUid = uid;
        void this.loadThreads();
      }
    });
  }

  readonly sellingCount = computed(() =>
    this.inquiries().filter((i) => i.sellerId === this.currentUid()).length
  );

  readonly buyingCount = computed(() =>
    this.inquiries().filter((i) => i.buyerId === this.currentUid()).length
  );

  readonly filteredInquiries = computed(() => {
    const q = this.searchText().trim().toLowerCase();
    const role = this.roleFilter();
    const uid = this.currentUid();
    return this.inquiries().filter((inq) => {
      if (role === 'selling' && inq.sellerId !== uid) return false;
      if (role === 'buying' && inq.buyerId !== uid) return false;
      if (!q) return true;
      const hay = `${inq.listingTitle} ${this.peerName(inq)} ${inq.lastMessage}`.toLowerCase();
      return hay.includes(q);
    });
  });

  readonly selectedInquiry = computed(() => {
    const id = this.selectedInquiryId();
    return this.inquiries().find((i) => i.id === id) ?? null;
  });

  async ngOnInit(): Promise<void> {
    this.route.queryParamMap.subscribe(() => {
      if (this.currentUid() && !this.auth.isGuest() && this.inquiries().length > 0) {
        void this.loadThreads();
      }
    });
    if (this.currentUid() && !this.auth.isGuest() && this.loadedForUid !== this.currentUid()) {
      this.loadedForUid = this.currentUid();
      await this.loadThreads();
    }
  }

  async loadThreads(): Promise<void> {
    this.loading.set(true);
    this.errorMsg.set('');
    try {
      const list = await this.community.fetchMarketplaceInquiriesForUser();
      this.inquiries.set(list);
      const paramId = this.route.snapshot.queryParamMap.get('inquiryId');
      const paramListingId = this.route.snapshot.queryParamMap.get('listingId');
      const matchedThread =
        (paramId && list.find((i) => i.id === paramId)) ||
        (paramListingId && list.find((i) => i.listingId === paramListingId));

      if (matchedThread) {
        this.pendingListing.set(null);
        await this.selectInquiry(matchedThread);
      } else if (paramListingId) {
        const listing = await this.community.fetchListingById(paramListingId).catch(() => null);
        if (listing && listing.sellerId !== this.currentUid()) {
          this.selectedInquiryId.set(null);
          this.messages.set([]);
          this.pendingListing.set(listing);
        } else if (list[0]) {
          await this.selectInquiry(list[0]);
        }
      } else {
        const next = list.find((i) => i.id === this.selectedInquiryId()) || list[0] || null;
        if (next) {
          await this.selectInquiry(next);
        } else {
          this.selectedInquiryId.set(null);
          this.messages.set([]);
        }
      }
    } finally {
      this.loading.set(false);
    }
  }

  async selectInquiry(inq: MarketplaceInquiry): Promise<void> {
    this.pendingListing.set(null);
    this.selectedInquiryId.set(inq.id);
    const uid = this.currentUid();
    if (uid) {
      this.badges.markInquirySeen(uid, inq.id, inq.lastMessageAt);
      this.badges.unreadMessages.set(this.badges.countUnreadInquiries(uid, this.inquiries()));
    }
    this.errorMsg.set('');
    this.loadingMessages.set(true);
    try {
      const msgs = await this.community.fetchMarketplaceInquiryMessages(inq.id);
      this.messages.set(msgs);
    } finally {
      this.loadingMessages.set(false);
    }
  }

  async sendReply(): Promise<void> {
    const body = this.replyDraft.trim();
    if (!body || this.sending()) return;

    const pl = this.pendingListing();
    if (pl && !this.selectedInquiry()) {
      this.sending.set(true);
      this.errorMsg.set('');
      try {
        const createdInq = await this.community.sendMarketplaceInquiry(pl, body);
        this.pendingListing.set(null);
        this.inquiries.set([createdInq, ...this.inquiries().filter((i) => i.id !== createdInq.id)]);
        await this.selectInquiry(createdInq);
        this.replyDraft = '';
      } catch (err) {
        this.errorMsg.set(err instanceof Error ? err.message : 'Could not send message.');
      } finally {
        this.sending.set(false);
      }
      return;
    }

    const inq = this.selectedInquiry();
    if (!inq) return;
    this.sending.set(true);
    this.errorMsg.set('');
    try {
      const created = await this.community.replyToMarketplaceInquiry(inq.id, body);
      this.messages.set([...this.messages(), created]);
      this.inquiries.set(
        this.inquiries()
          .map((item) =>
            item.id === inq.id
              ? {
                  ...item,
                  lastMessageAt: created.createdAt,
                  lastMessage: created.body.slice(0, 120),
                }
              : item
          )
          .sort((a, b) => b.lastMessageAt - a.lastMessageAt)
      );
      const uid = this.currentUid();
      if (uid) {
        this.badges.markInquirySeen(uid, inq.id, created.createdAt);
        this.badges.unreadMessages.set(this.badges.countUnreadInquiries(uid, this.inquiries()));
      }
      this.replyDraft = '';
    } catch (err) {
      this.errorMsg.set(err instanceof Error ? err.message : 'Could not send reply.');
    } finally {
      this.sending.set(false);
    }
  }

  isSeller(inq: MarketplaceInquiry): boolean {
    return inq.sellerId === this.currentUid();
  }

  peerName(inq: MarketplaceInquiry): string {
    return this.isSeller(inq)
      ? inq.buyerSnapshot.displayName
      : inq.sellerSnapshot.displayName || 'Seller';
  }

  formatRel(ts: number): string {
    return ts ? formatRelativeTime(ts) : '';
  }
}
