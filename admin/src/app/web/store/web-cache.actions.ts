import { createActionGroup, emptyProps, props } from '@ngrx/store';
import type { WebEventItem, WebNewsItem, WebPost } from '../services/web-data.service';

export const WebCacheActions = createActionGroup({
  source: 'WebCache',
  events: {
    'Set Active Locality': props<{ localityId: string }>(),
    'Toggle Follow Locality': props<{ localityId: string }>(),
    'Cache Posts Feed': props<{ scopeKey: string; items: WebPost[]; fetchedAt: number }>(),
    'Cache News Feed': props<{ scopeKey: string; items: WebNewsItem[]; fetchedAt: number }>(),
    'Cache Events': props<{ items: WebEventItem[]; fetchedAt: number }>(),
    'Cache Post Detail': props<{ post: WebPost; fetchedAt: number }>(),
    'Cache News Detail': props<{ item: WebNewsItem; fetchedAt: number }>(),
    'Invalidate Feed Caches': emptyProps(),
    'Clear User Cache': emptyProps(),
  },
});
