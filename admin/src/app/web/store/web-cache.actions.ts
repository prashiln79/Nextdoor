import { createActionGroup, emptyProps, props } from '@ngrx/store';
import type { AppSettings } from '../../shared';
import type { WebEventItem, WebNewsItem, WebPost } from '../services/web-data.service';

export interface SavedSearchEntry {
  id: string;
  label: string;
  query: string;
  category: string;
  freeOnly: boolean;
  discountedOnly: boolean;
  distanceKm: number | 'all';
  sortBy: string;
  minPriceInr: number | null;
  maxPriceInr: number | null;
  localityId: string;
  createdAt: number;
}

export const WebCacheActions = createActionGroup({
  source: 'WebCache',
  events: {
    'Set Active Locality': props<{ localityId: string }>(),
    'Set App Settings': props<{ appSettings: AppSettings }>(),
    'Toggle Follow Locality': props<{ localityId: string }>(),
    'Toggle Saved Listing': props<{ listingId: string }>(),
    'Toggle Saved Business': props<{ businessId: string }>(),
    'Save Marketplace Search': props<{ entry: SavedSearchEntry }>(),
    'Delete Marketplace Search': props<{ id: string }>(),
    'Set Messages Widget Open': props<{ open: boolean }>(),
    'Cache Posts Feed': props<{ scopeKey: string; items: WebPost[]; fetchedAt: number }>(),
    'Cache News Feed': props<{ scopeKey: string; items: WebNewsItem[]; fetchedAt: number }>(),
    'Cache Events': props<{ items: WebEventItem[]; fetchedAt: number }>(),
    'Cache Post Detail': props<{ post: WebPost; fetchedAt: number }>(),
    'Cache News Detail': props<{ item: WebNewsItem; fetchedAt: number }>(),
    'Invalidate Feed Caches': emptyProps(),
    'Clear User Cache': emptyProps(),
  },
});
