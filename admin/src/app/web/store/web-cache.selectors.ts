import { createFeatureSelector, createSelector } from '@ngrx/store';
import type { WebCacheState } from './web-cache.reducer';

export const selectWebCacheState = createFeatureSelector<WebCacheState>('webCache');

export const selectActiveLocalityId = createSelector(
  selectWebCacheState,
  (state) => state.activeLocalityId
);

export const selectAppSettings = createSelector(
  selectWebCacheState,
  (state) => state.appSettings
);

export const selectFollowedLocalityIds = createSelector(
  selectWebCacheState,
  (state) => state.followedLocalityIds
);

export const selectSavedListingIds = createSelector(
  selectWebCacheState,
  (state) => state.savedListingIds
);

export const selectSavedBusinessIds = createSelector(
  selectWebCacheState,
  (state) => state.savedBusinessIds
);

export const selectSavedSearches = createSelector(
  selectWebCacheState,
  (state) => state.savedSearches
);

export const selectMessagesWidgetOpen = createSelector(
  selectWebCacheState,
  (state) => state.messagesWidgetOpen
);

export const selectPostsCacheForScope = (scopeKey: string) =>
  createSelector(selectWebCacheState, (state) => state.postsByScope[scopeKey] ?? null);

export const selectNewsCacheForScope = (scopeKey: string) =>
  createSelector(selectWebCacheState, (state) => state.newsByScope[scopeKey] ?? null);

export const selectEventsCache = createSelector(
  selectWebCacheState,
  (state) => state.eventsCache
);

export const selectPostDetailById = (id: string) =>
  createSelector(selectWebCacheState, (state) => state.postDetailsById[id] ?? null);

export const selectNewsDetailById = (id: string) =>
  createSelector(selectWebCacheState, (state) => state.newsDetailsById[id] ?? null);
