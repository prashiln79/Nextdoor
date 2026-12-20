import { Injectable, computed, inject, signal } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import {
  addDoc,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  startAfter,
  updateDoc,
  where,
  type DocumentData,
  type QueryDocumentSnapshot,
} from 'firebase/firestore';
import {
  GOA_LOCALITIES_SEED,
  buildLocalitySnapshot,
  type LocalitySnapshot,
  type NewsCategory,
} from '../../shared';
import { FirebaseService } from '../../core/firebase/firebase.service';
import { adminCollection, adminDoc } from '../../core/firebase/firestore-paths';
import { WebAuthService } from './web-auth.service';

export const WEB_POST_CATEGORIES = [
  'local_updates',
  'community_announcements',
  'public_information',
  'lost_found',
  'events',
  'infrastructure_issues',
  'water_electricity',
  'traffic_transport',
  'public_safety',
  'general_community',
] as const;
export type WebPostCategory = (typeof WEB_POST_CATEGORIES)[number];

export interface WebPost {
  id: string;
  authorId: string;
  authorSnapshot?: { displayName?: string; avatarUrl?: string | null };
  type?: string;
  body: string;
  media?: Array<{ url?: string; thumbnailUrl?: string; type?: string }>;
  localityId: string;
  localityAncestors?: string[];
  localitySnapshot?: LocalitySnapshot;
  visibility?: string;
  categoryTag?: string | null;
  moderationStatus?: string;
  engagement?: { likeCount?: number; commentCount?: number; shareCount?: number };
  createdAt: number;
  updatedAt?: number;
}

export interface WebNewsItem {
  id: string;
  headline: string;
  excerpt: string;
  category: NewsCategory | string;
  label?: string;
  sourceName?: string;
  sourceUrl?: string;
  thumbnailUrl?: string | null;
  publisherSnapshot?: { name?: string; logoUrl?: string | null; isVerified?: boolean };
  localityId?: string;
  localityAncestors?: string[];
  localitySnapshot?: LocalitySnapshot;
  sourcePublishedAt: number;
  status?: string;
  isWithdrawn?: boolean;
  engagement?: { likeCount?: number; commentCount?: number; shareCount?: number };
}

export interface WebEventItem {
  id: string;
  title: string;
  description?: string;
  venue?: string;
  organizerName?: string;
  category?: string;
  localityIds?: string[];
  startAt?: number | string;
  endAt?: number | string;
  confirmationStatus?: string;
}

export interface WebComment {
  id: string;
  authorId: string;
  authorSnapshot?: { displayName?: string; avatarUrl?: string | null };
  body: string;
  createdAt: number;
}

const ACTIVE_LOCALITY_STORAGE_KEY = 'goa-connect-web-active-locality';
const FOLLOWED_LOCALITIES_STORAGE_KEY = 'goa-connect-web-followed-localities';
const RECENT_SEARCHES_STORAGE_KEY = 'goa-connect-web-recent-searches';
const DEFAULT_LOCALITY_ID = 'loc_in_ga_sg_ponda_ponda_town';

const seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

@Injectable({ providedIn: 'root' })
export class WebDataService {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(WebAuthService);
  private readonly titleService = inject(Title);
  private readonly metaService = inject(Meta);

  readonly allLocalities = GOA_LOCALITIES_SEED.filter((loc) => loc.isActive);
  readonly districts = this.allLocalities.filter((loc) => loc.level === 'district');
  readonly talukas = this.allLocalities.filter((loc) => loc.level === 'taluka');

  private readonly _activeLocalityId = signal<string>(this.readStoredLocalityId());
  private readonly _followedLocalityIds = signal<string[]>(this.readStoredFollowed());

  readonly activeLocalityId = this._activeLocalityId.asReadonly();
  readonly followedLocalityIds = this._followedLocalityIds.asReadonly();
  readonly activeLocality = computed<LocalitySnapshot>(() =>
    this.getLocalitySnapshot(this._activeLocalityId())
  );

  private readStoredLocalityId(): string {
    try {
      const saved = localStorage.getItem(ACTIVE_LOCALITY_STORAGE_KEY);
      if (saved && seedById.has(saved)) return saved;
    } catch {
      // Ignore storage errors
    }
    return seedById.has(DEFAULT_LOCALITY_ID) ? DEFAULT_LOCALITY_ID : 'loc_in_ga';
  }

  private readStoredFollowed(): string[] {
    try {
      const raw = localStorage.getItem(FOLLOWED_LOCALITIES_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      return Array.isArray(parsed) ? parsed.filter((id) => seedById.has(id)) : [];
    } catch {
      return [];
    }
  }

  setActiveLocality(localityId: string): void {
    const resolved = seedById.has(localityId) ? localityId : 'loc_in_ga';
    this._activeLocalityId.set(resolved);
    try {
      localStorage.setItem(ACTIVE_LOCALITY_STORAGE_KEY, resolved);
    } catch {
      // Ignore
    }
  }

  toggleFollowLocality(localityId: string): void {
    const current = this._followedLocalityIds();
    const exists = current.includes(localityId);
    const next = exists ? current.filter((id) => id !== localityId) : [...current, localityId];
    this._followedLocalityIds.set(next);
    try {
      localStorage.setItem(FOLLOWED_LOCALITIES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }

  getLocalitySnapshot(localityId: string): LocalitySnapshot {
    const node = seedById.get(localityId) ?? seedById.get('loc_in_ga')!;
    return buildLocalitySnapshot(node, seedById);
  }

  findLocalityBySlugOrId(slug: string) {
    const normalized = slug.trim().toLowerCase();
    return (
      this.allLocalities.find((l) => l.id.toLowerCase() === normalized) ??
      this.allLocalities.find((l) => this.localitySlug(l.name) === normalized) ??
      null
    );
  }

  localitySlug(name: string): string {
    return name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
  }

  getChildren(parentId: string) {
    return this.allLocalities
      .filter((l) => l.parentId === parentId)
      .sort((a, b) => a.name.localeCompare(b.name));
  }

  updatePageMeta(title: string, description: string): void {
    this.titleService.setTitle(`${title} · Goa Connect`);
    this.metaService.updateTag({ name: 'description', content: description });
    this.metaService.updateTag({ property: 'og:title', content: `${title} · Goa Connect` });
    this.metaService.updateTag({ property: 'og:description', content: description });
  }

  getRecentSearches(): string[] {
    try {
      const raw = localStorage.getItem(RECENT_SEARCHES_STORAGE_KEY);
      const parsed = raw ? (JSON.parse(raw) as string[]) : [];
      return Array.isArray(parsed) ? parsed.slice(0, 6) : [];
    } catch {
      return [];
    }
  }

  saveRecentSearch(term: string): void {
    const clean = term.trim();
    if (!clean) return;
    const next = [clean, ...this.getRecentSearches().filter((t) => t !== clean)].slice(0, 6);
    try {
      localStorage.setItem(RECENT_SEARCHES_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // Ignore
    }
  }

  async fetchPostsPage(params: {
    localityId?: string;
    categoryTag?: string | null;
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<{
    items: WebPost[];
    cursor: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
  }> {
    await this.auth.ensureSignedInOrGuest();
    const pageSize = params.pageSize ?? 15;
    const ref = adminCollection(this.firebase.db, 'posts');
    const localityId = params.localityId ?? 'loc_in_ga';
    let docs: QueryDocumentSnapshot<DocumentData>[] = [];

    try {
      const constraints = [
        where('moderationStatus', '==', 'active'),
        orderBy('createdAt', 'desc'),
        ...(params.cursor ? [startAfter(params.cursor)] : []),
        limit(Math.max(pageSize * 2, 30)),
      ];
      const snap = await getDocs(query(ref, ...constraints));
      docs = snap.docs;
    } catch {
      const fallback = await getDocs(
        query(ref, orderBy('createdAt', 'desc'), limit(Math.max(pageSize * 3, 45)))
      );
      docs = fallback.docs;
    }

    const activeNode = seedById.get(localityId);
    const activeAncestors = new Set<string>(activeNode?.ancestors ?? []);

    const items = docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<WebPost, 'id'>) }))
      .filter((p) => {
        if (p.moderationStatus && p.moderationStatus !== 'active') return false;
        if (p.visibility && p.visibility !== 'public' && p.visibility !== 'locality') return false;
        if (localityId !== 'loc_in_ga') {
          const ancestors = p.localityAncestors ?? [];
          const matchesLoc =
            p.localityId === localityId ||
            ancestors.includes(localityId) ||
            activeAncestors.has(p.localityId) ||
            (p.localityId ?? '').startsWith(`${localityId}_`);
          if (!matchesLoc) return false;
        }
        if (params.categoryTag && p.categoryTag !== params.categoryTag) return false;
        return true;
      })
      .slice(0, pageSize);

    const lastDoc = docs.length > 0 ? docs[docs.length - 1] : null;
    return {
      items,
      cursor: lastDoc,
      hasMore: docs.length >= Math.max(pageSize * 2, 30),
    };
  }

  async fetchNewsPage(params: {
    category?: string;
    localityId?: string;
    pageSize?: number;
    cursor?: QueryDocumentSnapshot<DocumentData> | null;
  }): Promise<{
    items: WebNewsItem[];
    cursor: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
  }> {
    await this.auth.ensureSignedInOrGuest();
    const pageSize = params.pageSize ?? 15;
    const ref = adminCollection(this.firebase.db, 'news');
    let docs: QueryDocumentSnapshot<DocumentData>[] = [];

    try {
      const constraints = [
        where('status', 'in', ['published', 'corrected']),
        orderBy('sourcePublishedAt', 'desc'),
        ...(params.cursor ? [startAfter(params.cursor)] : []),
        limit(Math.max(pageSize * 3, 100)),
      ];
      const snap = await getDocs(query(ref, ...constraints));
      docs = snap.docs;
    } catch {
      const fallback = await getDocs(
        query(ref, orderBy('sourcePublishedAt', 'desc'), limit(120))
      );
      docs = fallback.docs;
    }

    const localityId = params.localityId ?? 'loc_in_ga';
    const activeNode = seedById.get(localityId);
    const activeAncestors = new Set<string>(activeNode?.ancestors ?? []);
    const localityNeedle = (activeNode?.name ?? '')
      .toLowerCase()
      .replace(/\btown\b|\btaluka\b/g, '')
      .trim();

    const baseItems = docs
      .map((d) => ({ id: d.id, ...(d.data() as Omit<WebNewsItem, 'id'>) }))
      .filter((item) => {
        if (item.isWithdrawn) return false;
        if (item.status && item.status !== 'published' && item.status !== 'corrected') return false;
        if (params.category && params.category !== 'all') {
          if (params.category === 'local_news') {
            return (
              item.category === 'local_news' ||
              (Boolean(item.localityId) && item.localityId !== 'loc_in_ga')
            );
          }
          if (item.category !== params.category) return false;
        }
        return true;
      });

    let items = baseItems;
    if (localityId !== 'loc_in_ga') {
      const localMatches = baseItems.filter((item) => {
        const ancestors = item.localityAncestors ?? [];
        const itemLocId = item.localityId ?? '';
        const matchesId =
          itemLocId === localityId ||
          itemLocId === 'loc_in_ga' ||
          ancestors.includes(localityId) ||
          activeAncestors.has(itemLocId) ||
          itemLocId.startsWith(`${localityId}_`);
        if (matchesId) return true;
        if (localityNeedle && localityNeedle.length >= 3) {
          const text = `${item.headline ?? ''} ${item.excerpt ?? ''} ${item.localitySnapshot?.name ?? ''}`.toLowerCase();
          return text.includes(localityNeedle);
        }
        return false;
      });
      if (localMatches.length > 0) {
        items = localMatches;
      }
    }
    items = items.slice(0, pageSize);

    return {
      items,
      cursor: docs.length > 0 ? docs[docs.length - 1] : null,
      hasMore: docs.length >= Math.max(pageSize * 2, 30),
    };
  }

  async fetchNewsById(newsId: string): Promise<WebNewsItem | null> {
    const snap = await getDoc(adminDoc(this.firebase.db, 'news', newsId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<WebNewsItem, 'id'>) };
  }

  async fetchPostById(postId: string): Promise<WebPost | null> {
    const snap = await getDoc(adminDoc(this.firebase.db, 'posts', postId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...(snap.data() as Omit<WebPost, 'id'>) };
  }

  async fetchPostComments(postId: string): Promise<WebComment[]> {
    const snap = await getDocs(
      query(
        adminCollection(this.firebase.db, 'posts', postId, 'comments'),
        orderBy('createdAt', 'asc'),
        limit(50)
      )
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WebComment, 'id'>) }));
  }

  async fetchUpcomingEvents(maxItems = 20): Promise<WebEventItem[]> {
    try {
      await this.auth.ensureSignedInOrGuest();
      const [eventsSnap, newsEvents] = await Promise.all([
        getDocs(query(adminCollection(this.firebase.db, 'cmsEvents'), limit(Math.max(maxItems, 30)))),
        this.fetchNewsPage({ category: 'events', localityId: 'loc_in_ga', pageSize: 15 }).catch(() => ({
          items: [] as WebNewsItem[],
        })),
      ]);
      const currentMonth = new Date().getMonth() + 1;
      const cmsList = eventsSnap.docs.map((d) => {
        const raw = d.data() as Record<string, unknown>;
        const localityIds = Array.isArray(raw['localityIds'])
          ? (raw['localityIds'] as string[])
          : [];
        const firstLoc = localityIds.length > 0 ? seedById.get(localityIds[0]) : undefined;
        const venue =
          (typeof raw['venue'] === 'string' && raw['venue'].trim()) ||
          (typeof raw['venueName'] === 'string' && raw['venueName'].trim()) ||
          firstLoc?.name ||
          'Goa';
        const typicalMonth =
          typeof raw['typicalMonth'] === 'number' ? raw['typicalMonth'] : undefined;
        return {
          id: d.id,
          title:
            (typeof raw['title'] === 'string' && raw['title'].trim()) ||
            (typeof raw['name'] === 'string' && raw['name'].trim()) ||
            (typeof raw['eventName'] === 'string' && raw['eventName'].trim()) ||
            'Goa Event',
          description:
            typeof raw['description'] === 'string' ? raw['description'] : undefined,
          venue,
          organizerName:
            typeof raw['organizerName'] === 'string' ? raw['organizerName'] : undefined,
          category:
            typeof raw['category'] === 'string' ? raw['category'] : 'Event',
          localityIds,
          confirmationStatus:
            (typeof raw['confirmationStatus'] === 'string' && raw['confirmationStatus']) ||
            (typeof raw['defaultConfirmationStatus'] === 'string' &&
              raw['defaultConfirmationStatus']) ||
            'listed',
          _monthSort:
            typicalMonth !== undefined
              ? (typicalMonth - currentMonth + 12) % 12
              : 99,
        };
      });
      cmsList.sort((a, b) => a._monthSort - b._monthSort);
      const fromNews: WebEventItem[] = newsEvents.items.map((n) => ({
        id: n.id,
        title: n.headline,
        description: n.excerpt,
        venue: n.localitySnapshot?.name || 'Goa',
        organizerName: n.publisherSnapshot?.name || n.sourceName || 'Goa Connect',
        category: 'Event',
        localityIds: n.localityId ? [n.localityId] : [],
        confirmationStatus: 'confirmed',
      }));
      const seen = new Set(cmsList.map((e) => e.id));
      return [
        ...cmsList.map(({ _monthSort: _, ...rest }) => rest),
        ...fromNews.filter((e) => !seen.has(e.id)),
      ].slice(0, maxItems);
    } catch {
      return [];
    }
  }

  async fetchPublicProfile(userId: string): Promise<Record<string, unknown> | null> {
    const snap = await getDoc(adminDoc(this.firebase.db, 'users', userId));
    if (!snap.exists()) return null;
    return { id: snap.id, ...snap.data() };
  }

  async fetchNotifications(uid: string): Promise<Record<string, unknown>[]> {
    try {
      const snap = await getDocs(
        query(
          adminCollection(this.firebase.db, 'users', uid, 'notifications'),
          orderBy('createdAt', 'desc'),
          limit(30)
        )
      );
      return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
    } catch {
      return [];
    }
  }

  async createCommunityPost(input: {
    body: string;
    categoryTag: WebPostCategory;
    localityId: string;
  }): Promise<string> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Please sign in with a registered account to post.');
    }
    const cleanBody = input.body.trim();
    if (!cleanBody) {
      throw new Error('Post content cannot be empty.');
    }
    const locNode = seedById.get(input.localityId) ?? seedById.get('loc_in_ga')!;
    const snapshot = buildLocalitySnapshot(locNode, seedById);
    const now = Date.now();
    const docRef = await addDoc(adminCollection(this.firebase.db, 'posts'), {
      authorId: user.uid,
      authorSnapshot: {
        displayName: user.displayName || user.email?.split('@')[0] || 'Neighbour',
        avatarUrl: user.photoURL ?? null,
        badges: { verifiedResident: false, verifiedPublisher: false, verifiedBusiness: false },
      },
      type: input.categoryTag === 'public_information' ? 'announcement' : 'text',
      body: cleanBody,
      media: [],
      localityId: locNode.id,
      localityAncestors: Array.from(new Set([...(locNode.ancestors ?? []), locNode.id])),
      localitySnapshot: snapshot,
      visibility: 'public',
      groupId: null,
      groupVisibility: null,
      categoryTag: input.categoryTag,
      moderationStatus: 'active',
      engagement: { likeCount: 0, commentCount: 0, shareCount: 0 },
      isEdited: false,
      editedAt: null,
      createdAt: now,
      updatedAt: now,
    });
    return docRef.id;
  }

  async togglePostLike(post: WebPost): Promise<boolean> {
    if (post.type === 'cms_feed') {
      return this.toggleNewsLike(post.id);
    }
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Please sign in to like posts.');
    }
    const likeRef = doc(this.firebase.db, 'nextdoor', 'data', 'posts', post.id, 'likes', user.uid);
    const existing = await getDoc(likeRef);
    if (existing.exists()) {
      await deleteDoc(likeRef);
      return false;
    }
    await setDoc(likeRef, { userId: user.uid, type: 'like', createdAt: Date.now() });
    return true;
  }

  async toggleNewsLike(newsId: string): Promise<boolean> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Please sign in to like.');
    }
    const likeRef = doc(this.firebase.db, 'nextdoor', 'data', 'news', newsId, 'likes', user.uid);
    const existing = await getDoc(likeRef);
    if (existing.exists()) {
      await deleteDoc(likeRef);
      return false;
    }
    await setDoc(likeRef, { userId: user.uid, type: 'like', createdAt: Date.now() });
    return true;
  }

  async fetchNewsComments(newsId: string): Promise<WebComment[]> {
    const snap = await getDocs(
      query(
        adminCollection(this.firebase.db, 'news', newsId, 'comments'),
        orderBy('createdAt', 'asc'),
        limit(50)
      )
    );
    return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<WebComment, 'id'>) }));
  }

  async addPostComment(postId: string, body: string): Promise<void> {
    return this.createCommentInCollection('posts', postId, body);
  }

  async addNewsComment(newsId: string, body: string): Promise<void> {
    return this.createCommentInCollection('news', newsId, body);
  }

  private async createCommentInCollection(
    parentCollection: 'posts' | 'news',
    parentId: string,
    body: string
  ): Promise<void> {
    const user = this.auth.user();
    if (!user || user.isAnonymous) {
      throw new Error('Please sign in to comment.');
    }
    const clean = body.trim();
    if (!clean) return;
    const commentRef = doc(adminCollection(this.firebase.db, parentCollection, parentId, 'comments'));
    const now = Date.now();
    await setDoc(commentRef, {
      id: commentRef.id,
      authorId: user.uid,
      authorSnapshot: {
        displayName: user.displayName || user.email?.split('@')[0] || 'Neighbour',
        avatarUrl: user.photoURL ?? null,
        badges: {
          verifiedResident: false,
          verifiedPublisher: false,
          verifiedBusiness: false,
        },
      },
      parentCommentId: null,
      body: clean.slice(0, 1000),
      replyCount: 0,
      moderationStatus: 'active',
      createdAt: now,
      updatedAt: now,
    });
  }

  async reportContent(targetType: 'post' | 'news', targetId: string, reason: string): Promise<void> {
    const user = this.auth.user();
    if (!user) throw new Error('Please sign in or continue as guest to report content.');
    await addDoc(adminCollection(this.firebase.db, 'moderationReports'), {
      targetType,
      targetId,
      reporterId: user.uid,
      reason: reason.trim() || 'Inappropriate content',
      status: 'open',
      createdAt: Date.now(),
    });
  }

  formatRelativeTime(ms?: number): string {
    if (!ms) return '';
    const diff = Date.now() - ms;
    const min = Math.floor(diff / 60000);
    if (min < 1) return 'Just now';
    if (min < 60) return `${min}m ago`;
    const hr = Math.floor(min / 60);
    if (hr < 24) return `${hr}h ago`;
    const days = Math.floor(hr / 24);
    if (days < 7) return `${days}d ago`;
    return new Date(ms).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });
  }
}
