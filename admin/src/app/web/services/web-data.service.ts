import { Injectable, computed, inject, untracked } from '@angular/core';
import { Title, Meta } from '@angular/platform-browser';
import { Store } from '@ngrx/store';
import { WebCacheActions } from '../store/web-cache.actions';
import { CACHE_STALE_MS } from '../store/web-cache.reducer';
import {
  selectActiveLocalityId,
  selectFollowedLocalityIds,
  selectWebCacheState,
} from '../store/web-cache.selectors';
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
  isExpiredTimestamp,
  resolveCanonicalLocalityId,
  sanitizeNewsDisplayText,
  sortEventsByClosestUpcoming,
  type LocalitySnapshot,
  type NewsCategory,
} from '../../shared';
import { environment } from '../../../environments/environment';
import { FirebaseService } from '../../core/firebase/firebase.service';
import { adminCollection, adminDoc } from '../../core/firebase/firestore-paths';
import { WebAuthService } from './web-auth.service';
import { WebAppSettingsService } from './web-app-settings.service';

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
  externalUrl?: string | null;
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
  categoryLabel?: string;
  label?: string;
  publisherId?: string;
  sourceName?: string;
  sourceUrl?: string;
  thumbnailUrl?: string | null;
  publisherSnapshot?: { name?: string; logoUrl?: string | null; isVerified?: boolean };
  localityId?: string;
  localityAncestors?: string[];
  localitySnapshot?: LocalitySnapshot;
  sourcePublishedAt: number;
  expiresAt?: number | null;
  status?: string;
  isWithdrawn?: boolean;
  engagement?: { likeCount?: number; commentCount?: number; shareCount?: number };
}

export interface WebNewsCursor {
  firestoreCursor: QueryDocumentSnapshot<DocumentData> | null;
  queuedItems: WebNewsItem[];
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
  typicalMonth?: number;
  publishedAt?: number;
  status?: string;
  confirmationStatus?: string;
  coverUrl?: string | null;
}

export interface WebComment {
  id: string;
  authorId: string;
  authorSnapshot?: { displayName?: string; avatarUrl?: string | null };
  body: string;
  createdAt: number;
}

const RECENT_SEARCHES_STORAGE_KEY = 'goa-connect-web-recent-searches';

const seedById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

/**
 * Interleaves web news items round-robin across publishers (newest-first within each publisher)
 * so one high-volume feed never fills the entire page by itself.
 */
export function interleaveWebNewsByPublisher(items: readonly WebNewsItem[]): WebNewsItem[] {
  if (items.length <= 1) return [...items];

  const sorted = [...items].sort((a, b) => {
    const timeDiff = (b.sourcePublishedAt || 0) - (a.sourcePublishedAt || 0);
    if (timeDiff !== 0) return timeDiff;
    return a.id.localeCompare(b.id);
  });

  const byPublisher = new Map<string, WebNewsItem[]>();
  for (const item of sorted) {
    const key =
      item.publisherId?.trim() ||
      item.publisherSnapshot?.name?.trim().toLowerCase() ||
      item.sourceName?.trim().toLowerCase() ||
      `single:${item.id}`;
    const bucket = byPublisher.get(key);
    if (bucket) bucket.push(item);
    else byPublisher.set(key, [item]);
  }

  const queues = Array.from(byPublisher.values());
  const out: WebNewsItem[] = [];
  let index = 0;
  let remaining = true;
  while (remaining) {
    remaining = false;
    for (const queue of queues) {
      if (index < queue.length) {
        out.push(queue[index]!);
        if (index + 1 < queue.length) remaining = true;
      }
    }
    index += 1;
  }
  return out;
}

@Injectable({ providedIn: 'root' })
export class WebDataService {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(WebAuthService);
  private readonly appSettings = inject(WebAppSettingsService);
  private readonly store = inject(Store);
  private readonly titleService = inject(Title);
  private readonly metaService = inject(Meta);

  readonly allLocalities = GOA_LOCALITIES_SEED.filter((loc) => loc.isActive);
  readonly districts = this.allLocalities.filter((loc) => loc.level === 'district');
  readonly talukas = this.allLocalities.filter((loc) => loc.level === 'taluka');

  private readonly cacheState = this.store.selectSignal(selectWebCacheState);
  readonly activeLocalityId = this.store.selectSignal(selectActiveLocalityId);
  readonly followedLocalityIds = this.store.selectSignal(selectFollowedLocalityIds);
  readonly activeLocality = computed<LocalitySnapshot>(() =>
    this.getLocalitySnapshot(this.activeLocalityId())
  );

  setActiveLocality(localityId: string): void {
    this.appSettings.assertPermission('select_locality');
    const resolved = seedById.has(localityId) ? localityId : 'loc_in_ga';
    this.store.dispatch(WebCacheActions.setActiveLocality({ localityId: resolved }));
  }

  toggleFollowLocality(localityId: string): void {
    this.appSettings.assertPermission('follow_locality');
    const current = this.followedLocalityIds();
    const exists = current.includes(localityId);
    if (
      !exists &&
      this.auth.isGuest() &&
      current.length >= this.appSettings.guestAccess().maxGuestFollowedLocalities
    ) {
      throw new Error(
        `Guests can follow up to ${this.appSettings.guestAccess().maxGuestFollowedLocalities} localities. Sign up for more.`
      );
    }
    this.store.dispatch(WebCacheActions.toggleFollowLocality({ localityId }));
  }

  getCachedPosts(localityId: string, categoryTag?: string | null): WebPost[] {
    const scopeKey = `${localityId}:${categoryTag ?? 'all'}`;
    return untracked(() => this.cacheState().postsByScope[scopeKey]?.items ?? []);
  }

  getCachedNews(localityId: string, category?: string): WebNewsItem[] {
    const scopeKey = `${localityId}:${category ?? 'all'}`;
    const items = untracked(() => this.cacheState().newsByScope[scopeKey]?.items ?? []);
    const now = Date.now();
    return items.filter(
      (item) =>
        !item.isWithdrawn &&
        (item.status === 'published' || item.status === 'corrected') &&
        !isExpiredTimestamp(item.expiresAt, now)
    );
  }

  getCachedEvents(): WebEventItem[] {
    return untracked(() => this.cacheState().eventsCache?.items ?? []);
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
    const brand = this.appSettings.appDisplayName();
    this.titleService.setTitle(`${title} · ${brand}`);
    this.metaService.updateTag({ name: 'description', content: description });
    this.metaService.updateTag({ property: 'og:title', content: `${title} · ${brand}` });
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
    forceRefresh?: boolean;
  }): Promise<{
    items: WebPost[];
    cursor: QueryDocumentSnapshot<DocumentData> | null;
    hasMore: boolean;
  }> {
    const localityId = params.localityId ?? 'loc_in_ga';
    const scopeKey = `${localityId}:${params.categoryTag ?? 'all'}`;
    if (!params.cursor && !params.forceRefresh) {
      const cached = untracked(() => this.cacheState().postsByScope[scopeKey]);
      if (cached && Date.now() - cached.fetchedAt < CACHE_STALE_MS.feed) {
        return { items: cached.items, cursor: null, hasMore: false };
      }
    }

    await this.auth.ensureSignedInOrGuest();
    const pageSize = params.pageSize ?? 15;
    const ref = adminCollection(this.firebase.db, 'posts');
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
    if (!params.cursor) {
      this.store.dispatch(
        WebCacheActions.cachePostsFeed({ scopeKey, items, fetchedAt: Date.now() })
      );
    }
    return {
      items,
      cursor: lastDoc,
      hasMore: docs.length >= Math.max(pageSize * 2, 30),
    };
  }

  private publishedSnapshotCache: { items: WebNewsItem[]; fetchedAt: number } | null = null;

  private async tryFetchPublishedNewsSnapshot(forceRefresh = false): Promise<WebNewsItem[] | null> {
    if (
      !forceRefresh &&
      this.publishedSnapshotCache &&
      Date.now() - this.publishedSnapshotCache.fetchedAt < 120_000
    ) {
      return this.publishedSnapshotCache.items;
    }
    const baseUrl = (environment.r2WorkerUrl || '').replace(/\/+$/, '');
    if (!baseUrl) return null;
    try {
      const res = await fetch(`${baseUrl}/v1/news/published-snapshot`, {
        headers: { Accept: 'application/json' },
      });
      if (!res.ok) return null;
      const body = (await res.json()) as { items?: WebNewsItem[] };
      if (!Array.isArray(body?.items)) return null;
      const sanitized = body.items.map((raw) => ({
        ...raw,
        headline: sanitizeNewsDisplayText(raw.headline),
        excerpt: sanitizeNewsDisplayText(raw.excerpt),
      }));
      this.publishedSnapshotCache = { items: sanitized, fetchedAt: Date.now() };
      return sanitized;
    } catch {
      return null;
    }
  }

  async fetchNewsPage(params: {
    category?: string;
    localityId?: string;
    pageSize?: number;
    cursor?: WebNewsCursor | QueryDocumentSnapshot<DocumentData> | null;
    forceRefresh?: boolean;
  }): Promise<{
    items: WebNewsItem[];
    cursor: WebNewsCursor | null;
    hasMore: boolean;
  }> {
    const localityId = params.localityId ?? 'loc_in_ga';
    const scopeKey = `${localityId}:${params.category ?? 'all'}`;
    const cursorObj: WebNewsCursor | null =
      params.cursor && 'queuedItems' in params.cursor
        ? params.cursor
        : params.cursor
          ? { firestoreCursor: params.cursor, queuedItems: [] }
          : null;

    if (!cursorObj && !params.forceRefresh) {
      const cached = untracked(() => this.cacheState().newsByScope[scopeKey]);
      if (cached && Date.now() - cached.fetchedAt < CACHE_STALE_MS.news) {
        const now = Date.now();
        return {
          items: cached.items.filter(
            (item) =>
              !item.isWithdrawn &&
              (item.status === 'published' || item.status === 'corrected') &&
              !isExpiredTimestamp(item.expiresAt, now)
          ),
          cursor: null,
          hasMore: false,
        };
      }
    }

    const pageSize = params.pageSize ?? 15;
    if (!cursorObj) {
      const snapItems = await this.tryFetchPublishedNewsSnapshot(Boolean(params.forceRefresh));
      if (snapItems && snapItems.length > 0) {
        const now = Date.now();
        const cat = params.category ?? 'all';
        const filtered = snapItems.filter((item) => {
          if (item.isWithdrawn || isExpiredTimestamp(item.expiresAt, now)) return false;
          if (cat === 'all') return true;
          if (cat === 'local_news') {
            return (
              item.category === 'local_news' ||
              (Boolean(item.localityId) && item.localityId !== 'loc_in_ga')
            );
          }
          return item.category === cat;
        });
        const items = filtered.slice(0, pageSize);
        const remaining = filtered.slice(pageSize);
        this.store.dispatch(
          WebCacheActions.cacheNewsFeed({ scopeKey, items, fetchedAt: Date.now() })
        );
        return {
          items,
          cursor: remaining.length > 0 ? { firestoreCursor: null, queuedItems: remaining } : null,
          hasMore: remaining.length > 0,
        };
      }
    }

    await this.auth.ensureSignedInOrGuest();
    if (cursorObj && cursorObj.queuedItems.length >= pageSize) {
      const items = cursorObj.queuedItems.slice(0, pageSize);
      const remaining = cursorObj.queuedItems.slice(pageSize);
      const hasMore = remaining.length > 0 || cursorObj.firestoreCursor !== null;
      return {
        items,
        cursor: hasMore
          ? { firestoreCursor: cursorObj.firestoreCursor, queuedItems: remaining }
          : null,
        hasMore,
      };
    }

    const ref = adminCollection(this.firebase.db, 'news');
    const fetchLimit = Math.max(pageSize * 3, 150);
    const activeNode = seedById.get(localityId);
    const activeAncestors = new Set<string>(activeNode?.ancestors ?? []);
    const localityNeedle = (activeNode?.name ?? '')
      .toLowerCase()
      .replace(/\btown\b|\btaluka\b/g, '')
      .trim();

    let combinedPool = [...(cursorObj?.queuedItems ?? [])];
    const seenIds = new Set(combinedPool.map((item) => item.id));
    let nextFirestoreCursor = cursorObj?.firestoreCursor ?? null;

    for (let attempt = 0; attempt < 3; attempt += 1) {
      let docs: QueryDocumentSnapshot<DocumentData>[] = [];
      let hasMoreRemote = false;

      try {
        const constraints = [
          where('status', 'in', ['published', 'corrected']),
          orderBy('sourcePublishedAt', 'desc'),
          ...(nextFirestoreCursor ? [startAfter(nextFirestoreCursor)] : []),
          limit(fetchLimit),
        ];
        const snap = await getDocs(query(ref, ...constraints));
        docs = snap.docs;
        hasMoreRemote = docs.length >= fetchLimit;
      } catch {
        const fallback = await getDocs(
          query(ref, orderBy('sourcePublishedAt', 'desc'), limit(200))
        );
        docs = fallback.docs;
        hasMoreRemote = false;
      }

      if (!cursorObj && attempt === 0) {
        try {
          const recentlyPublishedSnap = await getDocs(
            query(ref, orderBy('createdAt', 'desc'), limit(40))
          );
          if (recentlyPublishedSnap.docs.length > 0) {
            const existingDocIds = new Set(docs.map((d) => d.id));
            docs = [
              ...docs,
              ...recentlyPublishedSnap.docs.filter((d) => !existingDocIds.has(d.id)),
            ];
          }
        } catch {
          // Ignore optional supplementary recency fetch errors
        }
      }

      const now = Date.now();
      const baseItems = docs
        .map((d) => {
          const raw = d.data() as Omit<WebNewsItem, 'id'>;
          return {
            id: d.id,
            ...raw,
            headline: sanitizeNewsDisplayText(raw.headline),
            excerpt: sanitizeNewsDisplayText(raw.excerpt),
          };
        })
        .filter((item) => {
          if (seenIds.has(item.id)) return false;
          if (item.isWithdrawn) return false;
          if (isExpiredTimestamp(item.expiresAt, now)) return false;
          if (item.status !== 'published' && item.status !== 'corrected') return false;
          const lbl = String(item.categoryLabel ?? '').trim().toLowerCase().replace(/_/g, ' ');
          if (
            lbl === 'local guide' ||
            lbl === 'guide' ||
            lbl === 'editorial original' ||
            lbl === 'community update' ||
            lbl === 'event'
          ) {
            return false;
          }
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

      let batchItems = baseItems;
      let interleavedBatch: WebNewsItem[];
      if (localityId !== 'loc_in_ga') {
        const canonicalLocId = resolveCanonicalLocalityId(localityId);
        const canonicalAncs = Array.from(activeAncestors).map((id) =>
          resolveCanonicalLocalityId(id)
        );
        const districtId =
          canonicalAncs.find(
            (id) => id.includes('_ng') || id.includes('_sg') || id.includes('_kv')
          ) ?? null;
        const talukaId =
          canonicalAncs[3] && canonicalAncs[3] !== canonicalLocId
            ? canonicalAncs[3]
            : null;

        const exactAndChild: WebNewsItem[] = [];
        const sameTaluka: WebNewsItem[] = [];
        const sameDistrict: WebNewsItem[] = [];
        const statewideInterest: WebNewsItem[] = [];

        for (const item of baseItems) {
          const itemLocId = resolveCanonicalLocalityId(item.localityId ?? '');
          const itemAncs = (item.localityAncestors ?? []).map((id) =>
            resolveCanonicalLocalityId(id)
          );
          const isExact =
            itemLocId === canonicalLocId ||
            item.localityId === localityId ||
            itemLocId.startsWith(`${canonicalLocId}_`) ||
            itemAncs.includes(canonicalLocId);
          let matchesText = false;
          if (!isExact && localityNeedle && localityNeedle.length >= 3) {
            const text = `${item.headline ?? ''} ${item.excerpt ?? ''} ${item.localitySnapshot?.name ?? ''}`.toLowerCase();
            matchesText = text.includes(localityNeedle);
          }

          if (isExact || matchesText) {
            exactAndChild.push(item);
          } else if (
            talukaId &&
            (itemLocId === talukaId || itemAncs.includes(talukaId))
          ) {
            sameTaluka.push(item);
          } else if (
            districtId &&
            (itemLocId === districtId || itemAncs.includes(districtId))
          ) {
            sameDistrict.push(item);
          } else if (
            itemLocId === 'loc_in_ga' ||
            params.category === 'local_news' ||
            item.category === 'tourism' ||
            item.category === 'goa_news'
          ) {
            statewideInterest.push(item);
          }
        }

        const hasLocal =
          exactAndChild.length > 0 || sameTaluka.length > 0 || sameDistrict.length > 0;
        if (hasLocal) {
          interleavedBatch = [
            ...interleaveWebNewsByPublisher(exactAndChild),
            ...interleaveWebNewsByPublisher(sameTaluka),
            ...interleaveWebNewsByPublisher(sameDistrict),
            ...interleaveWebNewsByPublisher(statewideInterest),
          ];
        } else {
          interleavedBatch = interleaveWebNewsByPublisher(batchItems);
        }
      } else {
        interleavedBatch = interleaveWebNewsByPublisher(batchItems);
      }

      for (const item of interleavedBatch) {
        if (!seenIds.has(item.id)) {
          seenIds.add(item.id);
          combinedPool.push(item);
        }
      }

      nextFirestoreCursor = hasMoreRemote && docs.length > 0 ? docs[docs.length - 1] : null;
      if (combinedPool.length >= pageSize || !nextFirestoreCursor) {
        break;
      }
    }

    const items = combinedPool.slice(0, pageSize);
    const remaining = combinedPool.slice(pageSize);
    const hasMore = remaining.length > 0 || nextFirestoreCursor !== null;

    if (!cursorObj) {
      this.store.dispatch(
        WebCacheActions.cacheNewsFeed({ scopeKey, items, fetchedAt: Date.now() })
      );
    }

    return {
      items,
      cursor: hasMore
        ? { firestoreCursor: nextFirestoreCursor, queuedItems: remaining }
        : null,
      hasMore,
    };
  }

  async fetchNewsById(newsId: string): Promise<WebNewsItem | null> {
    const isVisibleNews = (n: WebNewsItem) =>
      !n.isWithdrawn &&
      (n.status === 'published' || n.status === 'corrected') &&
      !isExpiredTimestamp(n.expiresAt);

    await this.auth.ensureSignedInOrGuest();
    const snap = await getDoc(adminDoc(this.firebase.db, 'news', newsId)).catch(() => null);
    if (snap) {
      if (!snap.exists()) return null;
      const raw = snap.data() as Omit<WebNewsItem, 'id'>;
      const item: WebNewsItem = {
        id: snap.id,
        ...raw,
        headline: sanitizeNewsDisplayText(raw.headline),
        excerpt: sanitizeNewsDisplayText(raw.excerpt),
      };
      if (!isVisibleNews(item)) return null;
      this.store.dispatch(WebCacheActions.cacheNewsDetail({ item, fetchedAt: Date.now() }));
      return item;
    }
    const cached = untracked(() => this.cacheState().newsDetailsById[newsId]);
    if (cached && isVisibleNews(cached.item)) {
      return cached.item;
    }
    return null;
  }

  async fetchPostById(postId: string): Promise<WebPost | null> {
    const isVisiblePost = (p: WebPost) =>
      !p.moderationStatus || p.moderationStatus === 'active';

    await this.auth.ensureSignedInOrGuest();
    const snap = await getDoc(adminDoc(this.firebase.db, 'posts', postId)).catch(() => null);
    if (snap) {
      if (!snap.exists()) return null;
      const post = { id: snap.id, ...(snap.data() as Omit<WebPost, 'id'>) };
      if (!isVisiblePost(post)) return null;
      this.store.dispatch(WebCacheActions.cachePostDetail({ post, fetchedAt: Date.now() }));
      return post;
    }
    const cached = untracked(() => this.cacheState().postDetailsById[postId]);
    if (cached && isVisiblePost(cached.item)) {
      return cached.item;
    }
    return null;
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

  async fetchUpcomingEvents(maxItems = 20, forceRefresh = false): Promise<WebEventItem[]> {
    try {
      if (!forceRefresh) {
        const cached = untracked(() => this.cacheState().eventsCache);
        if (cached && Date.now() - cached.fetchedAt < CACHE_STALE_MS.events) {
          return sortEventsByClosestUpcoming(cached.items).slice(0, maxItems);
        }
      }
      await this.auth.ensureSignedInOrGuest();
      const [eventsSnap, occSnap, newsEvents] = await Promise.all([
        getDocs(query(adminCollection(this.firebase.db, 'cmsEvents'), limit(80))),
        getDocs(query(adminCollection(this.firebase.db, 'cmsEventOccurrences'), limit(100))).catch(
          () => null
        ),
        this.fetchNewsPage({ category: 'events', localityId: 'loc_in_ga', pageSize: 15 }).catch(() => ({
          items: [] as WebNewsItem[],
        })),
      ]);
      const seriesById = new Map<string, Record<string, unknown>>();
      for (const d of eventsSnap.docs) {
        seriesById.set(d.id, d.data() as Record<string, unknown>);
      }

      const pickTitle = (raw: Record<string, unknown>, fallback = 'Goa Event'): string =>
        (typeof raw['title'] === 'string' && raw['title'].trim()) ||
        (typeof raw['name'] === 'string' && raw['name'].trim()) ||
        (typeof raw['eventName'] === 'string' && raw['eventName'].trim()) ||
        fallback;

      const pickCover = (
        primary: Record<string, unknown>,
        secondary?: Record<string, unknown>
      ): string | null =>
        (typeof primary['coverUrl'] === 'string' && primary['coverUrl'].trim()) ||
        (typeof primary['imageUrl'] === 'string' && primary['imageUrl'].trim()) ||
        (typeof primary['featuredImageUrl'] === 'string' && primary['featuredImageUrl'].trim()) ||
        (secondary && typeof secondary['coverUrl'] === 'string' && secondary['coverUrl'].trim()) ||
        null;

      const seriesIdsWithOccurrence = new Set<string>();
      const datedCmsItems: WebEventItem[] = [];
      for (const d of occSnap?.docs ?? []) {
        const occ = d.data() as Record<string, unknown>;
        const parentId = typeof occ['eventId'] === 'string' ? occ['eventId'] : '';
        if (parentId) seriesIdsWithOccurrence.add(parentId);
        const series = parentId ? seriesById.get(parentId) ?? {} : {};
        const localityIds = Array.isArray(occ['localityIds'])
          ? (occ['localityIds'] as string[])
          : Array.isArray(series['localityIds'])
            ? (series['localityIds'] as string[])
            : [];
        const firstLoc = localityIds.length > 0 ? seedById.get(localityIds[0]) : undefined;
        const venue =
          (typeof occ['venue'] === 'string' && occ['venue'].trim()) ||
          (typeof series['venue'] === 'string' && series['venue'].trim()) ||
          (typeof series['venueName'] === 'string' && series['venueName'].trim()) ||
          firstLoc?.name ||
          'Goa';
        const iso = typeof occ['startDateIso'] === 'string' ? occ['startDateIso'].trim() : '';
        const parsedStart = iso ? Date.parse(iso) : NaN;
        const startAt = Number.isFinite(parsedStart) ? parsedStart : undefined;
        datedCmsItems.push({
          id: d.id,
          title: pickTitle(occ, pickTitle(series)),
          description:
            typeof series['description'] === 'string' ? series['description'] : undefined,
          venue,
          organizerName:
            typeof series['organizerName'] === 'string'
              ? series['organizerName']
              : 'Goa Connect Events',
          category:
            typeof series['category'] === 'string' ? series['category'] : 'festivals',
          localityIds,
          startAt,
          typicalMonth:
            typeof series['typicalMonth'] === 'number' ? series['typicalMonth'] : undefined,
          confirmationStatus:
            (typeof occ['confirmationStatus'] === 'string' && occ['confirmationStatus']) ||
            (typeof series['defaultConfirmationStatus'] === 'string' &&
              series['defaultConfirmationStatus']) ||
            'listed',
          coverUrl: pickCover(occ, series),
        });
      }

      const bareSeriesItems: WebEventItem[] = eventsSnap.docs
        .filter((d) => !seriesIdsWithOccurrence.has(d.id))
        .map((d) => {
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
            title: pickTitle(raw),
            description:
              typeof raw['description'] === 'string' ? raw['description'] : undefined,
            venue,
            organizerName:
              typeof raw['organizerName'] === 'string' ? raw['organizerName'] : undefined,
            category:
              typeof raw['category'] === 'string' ? raw['category'] : 'Event',
            localityIds,
            typicalMonth,
            confirmationStatus:
              (typeof raw['confirmationStatus'] === 'string' && raw['confirmationStatus']) ||
              (typeof raw['defaultConfirmationStatus'] === 'string' &&
                raw['defaultConfirmationStatus']) ||
              'listed',
            coverUrl: pickCover(raw),
          };
        });

      const fromNews: WebEventItem[] = newsEvents.items.map((n) => ({
        id: n.id,
        title: n.headline,
        description: n.excerpt,
        venue: n.localitySnapshot?.name || 'Goa',
        organizerName: n.publisherSnapshot?.name || n.sourceName || 'Goa Connect',
        category: 'Event',
        localityIds: n.localityId ? [n.localityId] : [],
        publishedAt: n.sourcePublishedAt,
        confirmationStatus: 'confirmed',
        coverUrl: n.thumbnailUrl ?? null,
      }));

      const seen = new Set<string>();
      const combined: WebEventItem[] = [];
      for (const item of [...datedCmsItems, ...bareSeriesItems, ...fromNews]) {
        if (seen.has(item.id)) continue;
        seen.add(item.id);
        combined.push(item);
      }
      const sorted = sortEventsByClosestUpcoming(combined);
      this.store.dispatch(
        WebCacheActions.cacheEvents({ items: sorted, fetchedAt: Date.now() })
      );
      return sorted.slice(0, maxItems);
    } catch {
      return [];
    }
  }

  async fetchPublicProfile(
    userId: string,
    opts?: { publisherName?: string | null }
  ): Promise<Record<string, unknown> | null> {
    await this.auth.ensureSignedInOrGuest();
    const cleanId = userId.trim();
    if (!cleanId) return null;

    if (cleanId === 'goa_connect_editorial' || cleanId.startsWith('publisher:')) {
      const pubId = cleanId.startsWith('publisher:') ? cleanId.slice('publisher:'.length) : '';
      let publisherData: Record<string, unknown> | null = null;
      if (pubId && pubId !== 'editorial') {
        const pubSnap = await getDoc(adminDoc(this.firebase.db, 'publishers', pubId)).catch(() => null);
        if (pubSnap?.exists()) {
          publisherData = { id: pubSnap.id, ...pubSnap.data() };
        }
      }

      const recentPage = await this.fetchNewsPage({ localityId: 'loc_in_ga', pageSize: 30 }).catch(
        () => ({ items: [] as WebNewsItem[], cursor: null, hasMore: false })
      );
      const requestedName = opts?.publisherName?.trim().toLowerCase() ?? '';
      const filteredItems = recentPage.items.filter((item) => {
        if (pubId && pubId !== 'editorial' && item.publisherId === pubId) return true;
        if (requestedName) {
          const itemPub = String(item.publisherSnapshot?.name || item.sourceName || '').trim().toLowerCase();
          return itemPub === requestedName;
        }
        return !pubId || pubId === 'editorial';
      });

      const firstMatch = filteredItems[0];
      const verified = publisherData
        ? Boolean(
            publisherData['isVerified'] ?? publisherData['verificationStatus'] === 'verified'
          )
        : Boolean(firstMatch?.publisherSnapshot?.isVerified ?? true);
      return {
        id: cleanId,
        isPublisherProfile: true,
        displayName:
          String(publisherData?.['name'] ?? '').trim() ||
          opts?.publisherName?.trim() ||
          firstMatch?.publisherSnapshot?.name ||
          firstMatch?.sourceName ||
          'Goa Connect Editorial',
        bio:
          String(publisherData?.['description'] ?? '').trim() ||
          'Verified local news, YouTube video updates, and civic notices published on Goa Connect.',
        websiteUrl: publisherData?.['websiteUrl'] ?? null,
        logoUrl: publisherData?.['logoUrl'] ?? firstMatch?.publisherSnapshot?.logoUrl ?? null,
        isVerified: verified,
        recentNews: filteredItems.slice(0, 12),
      };
    }

    const snap = await getDoc(adminDoc(this.firebase.db, 'users', cleanId)).catch(() => null);
    if (snap?.exists()) {
      return { id: snap.id, ...snap.data() };
    }

    const fallbackPub = await getDoc(adminDoc(this.firebase.db, 'publishers', cleanId)).catch(() => null);
    if (fallbackPub?.exists()) {
      return {
        id: fallbackPub.id,
        isPublisherProfile: true,
        displayName: fallbackPub.data()['name'] || 'Goa Connect Publisher',
        bio: fallbackPub.data()['description'] || 'Verified news publisher on Goa Connect.',
        websiteUrl: fallbackPub.data()['websiteUrl'] ?? null,
        logoUrl: fallbackPub.data()['logoUrl'] ?? null,
        isVerified: Boolean(
          fallbackPub.data()['isVerified'] ?? fallbackPub.data()['verificationStatus'] === 'verified'
        ),
        recentNews: [],
      };
    }

    return null;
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
    this.appSettings.assertPermission('create_post');
    const user = this.auth.user();
    if (!user) {
      throw new Error('Please sign in to create a post.');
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
    this.store.dispatch(WebCacheActions.invalidateFeedCaches());
    return docRef.id;
  }

  async togglePostLike(post: WebPost): Promise<boolean> {
    if (post.type === 'cms_feed') {
      return this.toggleNewsLike(post.id);
    }
    this.appSettings.assertPermission('like');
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
    this.appSettings.assertPermission('like');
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
    this.appSettings.assertPermission('comment');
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
    this.appSettings.assertPermission('report_content');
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

  invalidateFeedCaches(): void {
    this.store.dispatch(WebCacheActions.invalidateFeedCaches());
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
