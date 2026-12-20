import { createReducer, on } from '@ngrx/store';
import type { WebEventItem, WebNewsItem, WebPost } from '../services/web-data.service';
import { WebCacheActions } from './web-cache.actions';

export interface CachedSlice<T> {
  items: T[];
  fetchedAt: number;
}

export interface CachedDetail<T> {
  item: T;
  fetchedAt: number;
}

export interface WebCacheState {
  activeLocalityId: string;
  followedLocalityIds: string[];
  postsByScope: Record<string, CachedSlice<WebPost>>;
  newsByScope: Record<string, CachedSlice<WebNewsItem>>;
  eventsCache: CachedSlice<WebEventItem> | null;
  postDetailsById: Record<string, CachedDetail<WebPost>>;
  newsDetailsById: Record<string, CachedDetail<WebNewsItem>>;
}

export const CACHE_STALE_MS = {
  feed: 2 * 60_000,
  news: 5 * 60_000,
  events: 10 * 60_000,
  detail: 5 * 60_000,
} as const;

const NGRX_CACHE_STORAGE_KEY = 'goa-connect-ngrx-cache-v1';
const DEFAULT_LOCALITY_ID = 'loc_in_ga_sg_ponda_ponda_town';

function loadPersistedState(): WebCacheState {
  const fallback: WebCacheState = {
    activeLocalityId: DEFAULT_LOCALITY_ID,
    followedLocalityIds: [],
    postsByScope: {},
    newsByScope: {},
    eventsCache: null,
    postDetailsById: {},
    newsDetailsById: {},
  };
  try {
    const raw = localStorage.getItem(NGRX_CACHE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<WebCacheState>;
    return {
      activeLocalityId:
        typeof parsed.activeLocalityId === 'string' && parsed.activeLocalityId
          ? parsed.activeLocalityId
          : DEFAULT_LOCALITY_ID,
      followedLocalityIds: Array.isArray(parsed.followedLocalityIds)
        ? parsed.followedLocalityIds
        : [],
      postsByScope: parsed.postsByScope && typeof parsed.postsByScope === 'object'
        ? parsed.postsByScope
        : {},
      newsByScope: parsed.newsByScope && typeof parsed.newsByScope === 'object'
        ? parsed.newsByScope
        : {},
      eventsCache: parsed.eventsCache ?? null,
      postDetailsById: parsed.postDetailsById && typeof parsed.postDetailsById === 'object'
        ? parsed.postDetailsById
        : {},
      newsDetailsById: parsed.newsDetailsById && typeof parsed.newsDetailsById === 'object'
        ? parsed.newsDetailsById
        : {},
    };
  } catch {
    return fallback;
  }
}

function pruneMap<T extends { fetchedAt: number }>(
  map: Record<string, T>,
  maxEntries = 10
): Record<string, T> {
  const entries = Object.entries(map);
  if (entries.length <= maxEntries) return map;
  entries.sort((a, b) => b[1].fetchedAt - a[1].fetchedAt);
  return Object.fromEntries(entries.slice(0, maxEntries));
}

function persistState(state: WebCacheState): WebCacheState {
  try {
    const trimmed: WebCacheState = {
      ...state,
      postsByScope: pruneMap(state.postsByScope, 8),
      newsByScope: pruneMap(state.newsByScope, 8),
      postDetailsById: pruneMap(state.postDetailsById, 20),
      newsDetailsById: pruneMap(state.newsDetailsById, 20),
    };
    localStorage.setItem(NGRX_CACHE_STORAGE_KEY, JSON.stringify(trimmed));
  } catch {
    // Ignore storage quota errors
  }
  return state;
}

export const initialWebCacheState: WebCacheState = loadPersistedState();

export const webCacheReducer = createReducer(
  initialWebCacheState,
  on(WebCacheActions.setActiveLocality, (state, { localityId }) =>
    persistState({ ...state, activeLocalityId: localityId })
  ),
  on(WebCacheActions.toggleFollowLocality, (state, { localityId }) => {
    const exists = state.followedLocalityIds.includes(localityId);
    const next = exists
      ? state.followedLocalityIds.filter((id) => id !== localityId)
      : [...state.followedLocalityIds, localityId];
    return persistState({ ...state, followedLocalityIds: next });
  }),
  on(WebCacheActions.cachePostsFeed, (state, { scopeKey, items, fetchedAt }) =>
    persistState({
      ...state,
      postsByScope: pruneMap(
        { ...state.postsByScope, [scopeKey]: { items, fetchedAt } },
        8
      ),
    })
  ),
  on(WebCacheActions.cacheNewsFeed, (state, { scopeKey, items, fetchedAt }) =>
    persistState({
      ...state,
      newsByScope: pruneMap(
        { ...state.newsByScope, [scopeKey]: { items, fetchedAt } },
        8
      ),
    })
  ),
  on(WebCacheActions.cacheEvents, (state, { items, fetchedAt }) =>
    persistState({
      ...state,
      eventsCache: { items, fetchedAt },
    })
  ),
  on(WebCacheActions.cachePostDetail, (state, { post, fetchedAt }) =>
    persistState({
      ...state,
      postDetailsById: pruneMap(
        { ...state.postDetailsById, [post.id]: { item: post, fetchedAt } },
        20
      ),
    })
  ),
  on(WebCacheActions.cacheNewsDetail, (state, { item, fetchedAt }) =>
    persistState({
      ...state,
      newsDetailsById: pruneMap(
        { ...state.newsDetailsById, [item.id]: { item, fetchedAt } },
        20
      ),
    })
  ),
  on(WebCacheActions.invalidateFeedCaches, (state) =>
    persistState({
      ...state,
      postsByScope: {},
      newsByScope: {},
    })
  ),
  on(WebCacheActions.clearUserCache, (state) =>
    persistState({
      ...state,
      followedLocalityIds: [],
      postsByScope: {},
      postDetailsById: {},
    })
  )
);
