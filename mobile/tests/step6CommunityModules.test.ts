import assert from 'node:assert/strict';
import {
  NEWS_CATEGORIES,
  NEWS_LABELS,
  CITIZEN_REPORT_CATEGORIES,
  CITIZEN_REPORT_STATUSES,
  NOTIFICATION_TYPES,
  isExpiredTimestamp,
  resolveExpiryTimestampFromDate,
  sortEventsByClosestUpcoming,
  type NotificationItem,
  type NewsItem,
} from '../src/shared';
import {
  NEWS_CATEGORY_LABELS,
  NEWS_LABEL_META,
  formatNewsCategoryLabel,
  formatNewsShareText,
  isNewsRelevantToLocality,
  matchesLocalNewsFilter,
  selectLocalCarouselNews,
  shouldShowNewsInPublicFeed,
  sortNewsArticles,
} from '../src/features/news/services/newsHelpers';
import {
  CITIZEN_REPORT_CATEGORY_LABELS,
  CITIZEN_REPORT_DISCLAIMER,
  CITIZEN_REPORT_STATUS_META,
  canTransitionCitizenReportStatus,
  getAllowedNextCitizenReportStatuses,
  parseOptionalCoordinates,
} from '../src/features/reports/services/reportHelpers';
import {
  NOTIFICATION_PREF_OPTIONS,
  NOTIFICATION_TYPE_LABELS,
  countUnreadNotifications,
  parseDeepLinkDataToRoute,
  resolveNotificationRoute,
} from '../src/features/notifications/services/notificationHelpers';
import { mapCmsOccurrenceToEventItem } from '../src/features/explore/services/exploreHelpers';

console.log('--- RUNNING STEP 6 COMMUNITY MODULES TESTS ---');

// 1. News categories, editorial labels & locality matching
assert.equal(Object.keys(NEWS_CATEGORY_LABELS).length, NEWS_CATEGORIES.length);
assert.equal(Object.keys(NEWS_LABEL_META).length, NEWS_LABELS.length);
assert.equal(formatNewsCategoryLabel('government', 'government'), 'Politics & Govt');
assert.equal(formatNewsCategoryLabel('roads', 'Featured'), 'Roads & Transport');
assert.equal(formatNewsCategoryLabel('food'), 'Food & Dining');
assert.equal(NEWS_LABEL_META.citizen_report.requiresEditorialDisclaimer, true);
assert.equal(NEWS_LABEL_META.under_review.requiresEditorialDisclaimer, true);
assert.equal(NEWS_LABEL_META.verified_news.requiresEditorialDisclaimer, false);
assert.equal(shouldShowNewsInPublicFeed({ status: 'published' }), true);
assert.equal(shouldShowNewsInPublicFeed({ status: 'corrected' }), true);
assert.equal(shouldShowNewsInPublicFeed({ status: 'published', isWithdrawn: true }), false);
assert.equal(shouldShowNewsInPublicFeed({ status: 'corrected', isWithdrawn: true }), false);
assert.equal(shouldShowNewsInPublicFeed({ status: 'pending_review' }), false);
assert.equal(shouldShowNewsInPublicFeed({ status: 'removed' }), false);
{
  const now = new Date(2026, 11, 21, 0, 5, 0).getTime();
  const expiredDateTs = resolveExpiryTimestampFromDate('2026-12-20')!;
  const futureDateTs = resolveExpiryTimestampFromDate('2026-12-21')!;
  assert.equal(isExpiredTimestamp(expiredDateTs, now), true);
  assert.equal(isExpiredTimestamp(futureDateTs, now), false);
  assert.equal(shouldShowNewsInPublicFeed({ status: 'published', expiresAt: expiredDateTs }, now), false);
  assert.equal(shouldShowNewsInPublicFeed({ status: 'published', expiresAt: futureDateTs }, now), true);
}

const samplePanajiNews: NewsItem = {
  id: 'news_1',
  headline: 'Panaji waterfront walkway upgrades begin',
  excerpt: 'Short excerpt with source link.',
  category: 'infrastructure',
  label: 'verified_news',
  sourceType: 'publisher',
  publisherId: 'pub_herald',
  publisherSnapshot: { name: 'Herald Goa', logoUrl: null, isVerified: true },
  authorId: 'staff_1',
  sourceName: 'Herald Goa',
  sourceUrl: 'https://example.com/herald/panaji-walkway',
  thumbnailUrl: null,
  localityId: 'loc_in_ga_ng_tiswadi_panaji',
  localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_tiswadi', 'loc_in_ga_ng_tiswadi_panaji'],
  localitySnapshot: { id: 'loc_in_ga_ng_tiswadi_panaji', name: 'Panaji', level: 'city_village' },
  sourcePublishedAt: 2000,
  ingestedAt: 2100,
  status: 'published',
  engagement: { likeCount: 3, commentCount: 1, shareCount: 0, bookmarkCount: 0 },
  createdAt: 2100,
  updatedAt: 2100,
};

const sampleOlderGoaNews: NewsItem = {
  ...samplePanajiNews,
  id: 'news_2',
  category: 'goa_news',
  localityId: 'loc_in_ga',
  localityAncestors: ['loc_in', 'loc_in_ga'],
  sourcePublishedAt: 1000,
};

const sortedNews = sortNewsArticles([sampleOlderGoaNews, samplePanajiNews]);
assert.deepEqual(
  sortedNews.map((n) => n.id),
  ['news_1', 'news_2']
);
assert.equal(
  isNewsRelevantToLocality(
    sampleOlderGoaNews,
    'loc_in_ga_sg_salcete_margao',
    ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_salcete', 'loc_in_ga_sg_salcete_margao']
  ),
  true
);
assert.equal(
  matchesLocalNewsFilter(
    { ...samplePanajiNews, category: 'goa_news' },
    'loc_in_ga_ng_bardez_mapusa',
    ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_bardez', 'loc_in_ga_ng_bardez_mapusa']
  ),
  true
);
assert.equal(
  matchesLocalNewsFilter(
    sampleOlderGoaNews,
    'loc_in_ga_ng_bardez_mapusa',
    ['loc_in', 'loc_in_ga', 'loc_in_ga_ng', 'loc_in_ga_ng_bardez', 'loc_in_ga_ng_bardez_mapusa']
  ),
  false
);

const pondaTownNews: NewsItem = {
  ...samplePanajiNews,
  id: 'news_ponda',
  localityId: 'loc_in_ga_sg_ponda_ponda_town',
  localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_ponda', 'loc_in_ga_sg_ponda_ponda_town'],
  sourcePublishedAt: 1500,
};
const mardolNews: NewsItem = {
  ...samplePanajiNews,
  id: 'news_mardol',
  localityId: 'loc_in_ga_sg_ponda_mardol',
  localityAncestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_ponda', 'loc_in_ga_sg_ponda_mardol'],
  sourcePublishedAt: 1800,
};
const carouselForPonda = selectLocalCarouselNews(
  [samplePanajiNews, sampleOlderGoaNews, pondaTownNews, mardolNews],
  'loc_in_ga_sg_ponda_ponda_town',
  ['loc_in', 'loc_in_ga', 'loc_in_ga_sg', 'loc_in_ga_sg_ponda', 'loc_in_ga_sg_ponda_ponda_town'],
  6
);
assert.deepEqual(
  carouselForPonda.map((n) => n.id),
  ['news_ponda', 'news_mardol']
);
assert.ok(formatNewsShareText(samplePanajiNews).includes('https://example.com/herald/panaji-walkway'));
console.log('PASS 1: News labels, attribution, locality matching & sort verified');

// 2. Citizen Report categories, 7-stage lifecycle & coordinates validation
assert.equal(Object.keys(CITIZEN_REPORT_CATEGORY_LABELS).length, CITIZEN_REPORT_CATEGORIES.length);
assert.equal(Object.keys(CITIZEN_REPORT_STATUS_META).length, CITIZEN_REPORT_STATUSES.length);
assert.equal(canTransitionCitizenReportStatus('submitted', 'under_review'), true);
assert.equal(canTransitionCitizenReportStatus('submitted', 'resolved'), false);
assert.equal(canTransitionCitizenReportStatus('forwarded_to_authority', 'action_taken'), true);
assert.equal(canTransitionCitizenReportStatus('rejected', 'under_review'), true);
assert.equal(getAllowedNextCitizenReportStatuses('resolved').length, 0);
assert.ok(CITIZEN_REPORT_DISCLAIMER.toLowerCase().includes('does not confirm official government receipt'));

assert.deepEqual(parseOptionalCoordinates(false, 'invalid', 'invalid'), null);
assert.deepEqual(parseOptionalCoordinates(true, '15.4909123', '73.8278456'), {
  lat: 15.49091,
  lng: 73.82785,
});
assert.throws(() => parseOptionalCoordinates(true, '95', '73.8'));
console.log('PASS 2: Citizen report 7-stage lifecycle, disclaimer & coordinate parser verified');

// 3. Notifications preferences, unread count & FCM deep-link mapping
assert.equal(NOTIFICATION_PREF_OPTIONS.length, 12);
assert.equal(Object.keys(NOTIFICATION_TYPE_LABELS).length, NOTIFICATION_TYPES.length);

const sampleNotifs: Pick<NotificationItem, 'readAt'>[] = [
  { readAt: null },
  { readAt: 1700000000000 },
  { readAt: null },
];
assert.equal(countUnreadNotifications(sampleNotifs), 2);

assert.deepEqual(
  resolveNotificationRoute({ type: 'local_news', targetType: 'news', targetId: 'news_42' }),
  { screen: 'NewsDetail', params: { newsId: 'news_42' } }
);
assert.deepEqual(
  resolveNotificationRoute({
    type: 'citizen_report_update',
    targetType: 'citizenReport',
    targetId: 'rpt_99',
  }),
  { screen: 'CitizenReportDetail', params: { reportId: 'rpt_99' } }
);
assert.deepEqual(
  resolveNotificationRoute({
    type: 'emergency_alert',
    targetType: 'alert',
    targetId: 'alert_1',
  }),
  { screen: 'MainTabs', params: { screen: 'ExploreTab' } }
);

assert.deepEqual(
  parseDeepLinkDataToRoute({ targetType: 'post', targetId: 'post_7' }),
  { screen: 'PostDetail', params: { postId: 'post_7' } }
);
assert.deepEqual(
  parseDeepLinkDataToRoute({ url: 'goaconnect://reports/rpt_123' }),
  { screen: 'CitizenReportDetail', params: { reportId: 'rpt_123' } }
);
assert.deepEqual(
  parseDeepLinkDataToRoute({ url: 'goaconnect://posts/post_7?commentId=cmt_9' }),
  { screen: 'PostDetail', params: { postId: 'post_7', commentId: 'cmt_9' } }
);
assert.deepEqual(
  resolveNotificationRoute({
    type: 'marketplace_inquiry',
    targetType: 'marketplace',
    targetId: 'lst_55',
  }),
  { screen: 'MarketplaceListingDetail', params: { listingId: 'lst_55' } }
);
assert.deepEqual(
  parseDeepLinkDataToRoute({ url: 'goaconnect://marketplace/listing/lst_88' }),
  { screen: 'MarketplaceListingDetail', params: { listingId: 'lst_88' } }
);
assert.deepEqual(
  resolveNotificationRoute({
    type: 'event_reminder',
    targetType: 'event',
    targetId: 'evt_1',
  }),
  { screen: 'Events' }
);
assert.deepEqual(
  parseDeepLinkDataToRoute({ url: 'goaconnect://events/evt_1' }),
  { screen: 'Events' }
);
assert.deepEqual(parseDeepLinkDataToRoute(undefined), { screen: 'Notifications' });
console.log('PASS 3: Notification preferences, unread counter & deep-link routing verified');

// 4. CMS event occurrence mapping preserves coverUrl from occurrence or series
{
  const fromOcc = mapCmsOccurrenceToEventItem(
    'evt_shigmo_2026',
    {
      eventId: 'evt_goa_shigmo',
      eventName: 'Ponda Shigmo Parade',
      startDateIso: '2026-03-14',
      localityIds: ['loc_in_ga_sg_ponda'],
      coverUrl: 'https://pub.example.r2.dev/events/shigmo.jpg',
    },
    {
      name: 'Shigmo',
      category: 'festivals',
      description: 'Annual spring festival parade.',
      coverUrl: 'https://pub.example.r2.dev/events/fallback.jpg',
    }
  );
  assert.equal(fromOcc.coverUrl, 'https://pub.example.r2.dev/events/shigmo.jpg');
  assert.equal(fromOcc.title, 'Ponda Shigmo Parade');

  const fromSeries = mapCmsOccurrenceToEventItem(
    'evt_carnival_2026',
    {
      eventId: 'evt_goa_carnival',
      eventName: 'Goa Carnival Float',
      startDateIso: '2026-02-15',
    },
    {
      name: 'Goa Carnival',
      category: 'cultural',
      localityIds: ['loc_in_ga'],
      coverUrl: 'https://pub.example.r2.dev/events/carnival.jpg',
    }
  );
  assert.equal(fromSeries.coverUrl, 'https://pub.example.r2.dev/events/carnival.jpg');

  const withoutCover = mapCmsOccurrenceToEventItem('evt_plain', {}, {});
  assert.equal(withoutCover.coverUrl, null);
  console.log('PASS 4: CMS event coverUrl preservation verified');
}

// 5. Local events sort closest upcoming/occurring event to the top
{
  const refMs = Date.parse('2026-12-27T15:00:00Z');
  const sortedEvents = sortEventsByClosestUpcoming(
    [
      { id: 'past_evt', startAt: Date.parse('2026-12-20T18:00:00Z'), status: 'upcoming' },
      { id: 'later_evt', startAt: Date.parse('2027-01-15T18:00:00Z'), status: 'upcoming' },
      { id: 'cancelled_evt', startAt: Date.parse('2026-12-28T18:00:00Z'), status: 'cancelled' },
      { id: 'soonest_evt', startAt: Date.parse('2026-12-28T18:00:00Z'), status: 'upcoming' },
      { id: 'happening_today', startAt: '2026-12-27', status: 'upcoming' },
    ],
    refMs
  );
  assert.deepEqual(
    sortedEvents.map((e) => e.id),
    ['happening_today', 'soonest_evt', 'later_evt', 'past_evt']
  );
  console.log('PASS 5: Closest occurring local event sorting verified');
}
