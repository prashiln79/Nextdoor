import { Injectable, signal } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class WebBadgesService {
  readonly unreadNotifications = signal(0);
  readonly unreadMessages = signal(0);

  private storageKey(uid: string): string {
    return `gc_msg_seen_${uid}`;
  }

  getSeenMap(uid: string): Record<string, number> {
    if (typeof localStorage === 'undefined' || !uid) return {};
    try {
      const raw = localStorage.getItem(this.storageKey(uid));
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      return parsed && typeof parsed === 'object' && !Array.isArray(parsed)
        ? (parsed as Record<string, number>)
        : {};
    } catch {
      return {};
    }
  }

  markInquirySeen(uid: string, inquiryId: string, lastMessageAt: number): void {
    if (typeof localStorage === 'undefined' || !uid || !inquiryId) return;
    const map = this.getSeenMap(uid);
    const ts = Math.max(map[inquiryId] ?? 0, lastMessageAt || Date.now());
    map[inquiryId] = ts;
    try {
      localStorage.setItem(this.storageKey(uid), JSON.stringify(map));
    } catch {
      // ignore storage quota errors
    }
  }

  countUnreadInquiries(
    uid: string,
    inquiries: Array<{ id: string; lastMessageAt?: number }>
  ): number {
    const seen = this.getSeenMap(uid);
    return inquiries.filter((inq) => (inq.lastMessageAt ?? 0) > (seen[inq.id] ?? 0)).length;
  }

  notifSeenKey(uid: string): string {
    return `gc_notif_seen_at_${uid}`;
  }

  getNotifSeenAt(uid: string): number {
    if (typeof localStorage === 'undefined' || !uid) return 0;
    const raw = Number(localStorage.getItem(this.notifSeenKey(uid)) ?? '0');
    return Number.isFinite(raw) ? raw : 0;
  }

  markNotificationsSeen(uid: string, seenAt = Date.now()): void {
    if (typeof localStorage === 'undefined' || !uid) return;
    try {
      localStorage.setItem(this.notifSeenKey(uid), String(seenAt));
    } catch {
      // ignore
    }
    this.unreadNotifications.set(0);
  }
}
