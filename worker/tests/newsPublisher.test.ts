import assert from 'node:assert/strict';
import { buildUserTokenFirestoreAuth } from '../src/lib/firebaseRestAdmin';
import { handleWorkerRequest } from '../src/index';
import type { WorkerEnv } from '../src/types/env';
import type { VerifiedFirebaseUser } from '../src/lib/firebaseAuth';
import {
  DEFAULT_FEED_USER_AGENT,
  assertSafeExternalUrl,
  calculateBackoffDelayMs,
  canonicalizeArticleUrl,
  evaluateRobotsTxt,
  fetchBoundedExternalText,
  isTemporaryHttpStatus,
  sanitizeUrlForLog,
  sha256Hex,
} from '../src/lib/urlSecurity';
import {
  classifyFeedSource,
  extractHtmlAlternateFeeds,
  extractHtmlArticleMetadata,
  extractYouTubeChannelIdFromInput,
  parseJsonApiFeed,
  parseRssOrAtomFeed,
  parseSitemapXml,
  resolveYouTubeChannelFeed,
  testExternalNewsSource,
} from '../src/lib/feedDiscoveryAndParser';
import {
  DEFAULT_PUBLISHING_SETTINGS,
  buildLocalityAlertFromNewsArticle,
  buildNewsLocalityFields,
  buildPublicNewsItemFromArticle,
  computeArticleContentFingerprint,
  detectDuplicateArticle,
  detectGoaLocalitiesForNews,
  detectNewsCategoryForNews,
  evaluateArticleValidationAndDecision,
  evaluatePublisherReliability,
  clampCronWork,
  isNewsOnlyPublisherSource,
  isPublicAlertPublisherSource,
  isSyncableNewsOrAlertSource,
  matchConservativeGoaLocality,
  type NewsArticleRecord,
  type PublisherRecord,
  type PublisherSourceRecord,
} from '../src/lib/newsEngine';

const TEST_ENV: WorkerEnv = {
  FIREBASE_PROJECT_ID: 'money-manager-b394e',
  R2_PUBLIC_BUCKET_NAME: 'goa-connect-media-public',
  R2_PRIVATE_BUCKET_NAME: 'goa-connect-media-private',
  R2_PUBLIC_BASE_URL: 'https://media.goaconnect.app',
  R2_ACCOUNT_ID: 'testaccount123',
  R2_ACCESS_KEY_ID: 'testaccesskey',
  R2_SECRET_ACCESS_KEY: 'testsecretkey',
};

const NORMAL_USER: VerifiedFirebaseUser = {
  uid: 'user_123',
  email: 'resident@example.com',
  phoneNumber: '+919800000001',
  role: 'user',
  accountStatus: 'active',
  verifiedResident: true,
  verifiedLocalityId: 'loc_in_ga_ng_tiswadi_panaji',
  verifiedPublisher: false,
  verifiedBusiness: false,
};

const MODERATOR_USER: VerifiedFirebaseUser = {
  ...NORMAL_USER,
  uid: 'mod_123',
  role: 'moderator',
};

const ADMIN_USER: VerifiedFirebaseUser = {
  ...NORMAL_USER,
  uid: 'admin_123',
  role: 'admin',
};

function makePublisher(overrides: Partial<PublisherRecord> = {}): PublisherRecord {
  const now = Date.now();
  return {
    id: 'pub_test_goa',
    name: 'Test Goa News Desk',
    type: 'news_agency',
    logoUrl: 'https://news.example.com/logo.png',
    bio: 'Local journalism in Goa',
    description: 'Regional news publisher',
    websiteUrl: 'https://news.example.com',
    country: 'India',
    stateId: 'loc_in_ga',
    districtIds: ['loc_in_ga_ng'],
    contactEmail: 'desk@news.example.com',
    contactPhone: null,
    approvedLocalityIds: ['loc_in_ga'],
    ownerUserIds: [],
    rssFeedUrl: null,
    rssApproved: true,
    isVerified: true,
    status: 'active',
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    trustScore: 85,
    publishingMode: 'REVIEW_REQUIRED',
    autoPublishEnabled: false,
    maxArticlesPerSync: 20,
    allowedCategories: ['goa_news', 'local_news', 'roads', 'infrastructure'],
    allowedLocalities: ['loc_in_ga'],
    connectedSourcesCount: 1,
    importedArticleCount: 0,
    publishedArticleCount: 0,
    lastSuccessfulSyncAt: null,
    lastAttemptedSyncAt: null,
    qualityMetrics: {
      feedAvailabilityPct: 100,
      invalidArticlePct: 0,
      duplicateArticlePct: 0,
      brokenUrlPct: 0,
      malformedArticlePct: 0,
      correctionWithdrawalCount: 0,
      moderationIncidentsCount: 0,
    },
    approvedBy: 'admin_123',
    approvedAt: now,
    lastReviewedAt: now,
    isActive: true,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

function makeSource(overrides: Partial<PublisherSourceRecord> = {}): PublisherSourceRecord {
  const now = Date.now();
  return {
    id: 'src_1',
    publisherId: 'pub_test_goa',
    publisherName: 'Test Goa News Desk',
    sourceUrl: 'https://news.example.com',
    feedUrl: 'https://news.example.com/rss.xml',
    sourceType: 'rss',
    contentClassification: 'news_article',
    title: 'Goa News Feed',
    description: 'Daily headlines',
    discoveryStatus: 'confirmed',
    isActive: true,
    autoSyncEnabled: true,
    syncFrequencyMinutes: 30,
    robotsAllowed: true,
    lastTestedAt: now,
    lastAttemptedSyncAt: null,
    lastSuccessfulSyncAt: null,
    nextSyncAt: null,
    consecutiveFailures: 0,
    backoffUntil: null,
    lastError: null,
    articleSampleCount: 10,
    createdAt: now,
    updatedAt: now,
    ...overrides,
  };
}

async function runTests(): Promise<void> {
  console.log('--- RUNNING @goa-connect/worker NEWS PUBLISHER TESTS ---');

  {
    assert.deepEqual(clampCronWork(2, 10), { maxSources: 2, maxArticlesPerSource: 10 });
    assert.deepEqual(clampCronWork(100, 500), { maxSources: 10, maxArticlesPerSource: 25 });
    assert.deepEqual(clampCronWork(0, -1), { maxSources: 1, maxArticlesPerSource: 1 });
    assert.equal(isNewsOnlyPublisherSource({ contentClassification: 'news_article', contentTypes: ['news'] }), true);
    assert.equal(isNewsOnlyPublisherSource({ contentClassification: 'news_article' }), true);
    assert.equal(isNewsOnlyPublisherSource({ contentClassification: 'news_article', contentTypes: ['news', 'event'] }), false);
    assert.equal(isNewsOnlyPublisherSource({ contentClassification: 'video', contentTypes: ['video'] }), false);
    assert.equal(isNewsOnlyPublisherSource({ contentClassification: 'podcast_audio', contentTypes: ['podcast'] }), false);
    assert.equal(
      isSyncableNewsOrAlertSource({ contentClassification: 'news_article', contentTypes: ['public_alert'] }),
      true
    );
    assert.equal(
      isSyncableNewsOrAlertSource({ contentClassification: 'news_article', contentTypes: ['government_notice'] }),
      true
    );
    assert.equal(
      isPublicAlertPublisherSource({ contentTypes: ['public_alert'] }),
      true
    );
    console.log('PASS: Cron source and article work limits are clamped');
  }

  // 1. SSRF blocking & URL canonicalization
  {
    const blockedUrls = [
      'http://localhost/rss.xml',
      'http://127.0.0.1:8787/rss.xml',
      'http://169.254.169.254/latest/meta-data/',
      'http://10.0.1.5/internal-feed',
      'http://172.16.0.12/admin',
      'http://192.168.1.10/feed',
      'http://[::1]/feed.xml',
      'http://[::ffff:127.0.0.1]/feed.xml',
      'http://metadata.google.internal/computeMetadata/v1/',
      'http://intranet/news.xml',
      'ftp://news.example.com/feed.xml',
      'https://user:secret@news.example.com/feed.xml',
      'https://news.example.com:8443/feed.xml',
    ];
    for (const bad of blockedUrls) {
      assert.throws(() => assertSafeExternalUrl(bad), `Expected SSRF block for ${bad}`);
    }

    const canonical = canonicalizeArticleUrl(
      'HTTPS://News.Example.com:443/goa/Panaji-bridge-repair/?utm_source=fb&b=2&fbclid=xyz123&a=1#comments'
    );
    assert.equal(canonical, 'https://news.example.com/goa/Panaji-bridge-repair?a=1&b=2');
    console.log('PASS 1: SSRF private IP/scheme blocks & tracking URL canonicalization verified');
  }

  // 2. robots.txt evaluation
  {
    const robots = `
User-agent: *
Disallow: /private/
Disallow: /wp-admin
Allow: /private/press-release

Sitemap: https://news.example.com/sitemap.xml
`;
    assert.equal(evaluateRobotsTxt(robots, '/private/secret.html').allowed, false);
    assert.equal(evaluateRobotsTxt(robots, '/private/press-release/goa-budget.html').allowed, true);
    assert.equal(evaluateRobotsTxt(robots, '/news/mapusa-market').allowed, true);
    assert.deepEqual(evaluateRobotsTxt(robots, '/news/mapusa-market').sitemaps, [
      'https://news.example.com/sitemap.xml',
    ]);

    // Adjacent User-Agent blocks without blank lines (Medium-style robots.txt) + * / $ patterns
    const adjacentRobots = [
      'User-Agent: *',
      'Disallow: /m/',
      'Disallow: /*/edit$',
      'Disallow: /search?q=',
      'User-Agent: GPTBot',
      'User-Agent: ClaudeBot',
      'Disallow: /',
      'Sitemap: https://medium.com/sitemap/sitemap.xml',
    ].join('\n');
    assert.equal(evaluateRobotsTxt(adjacentRobots, '/feed/tag/goa').allowed, true);
    assert.equal(evaluateRobotsTxt(adjacentRobots, '/m/signin').allowed, false);
    assert.equal(evaluateRobotsTxt(adjacentRobots, '/author/story/edit').allowed, false);
    assert.equal(evaluateRobotsTxt(adjacentRobots, '/search?q=goa').allowed, false);

    // Per-source robots.txt override (`respectRobotsTxt: false`) bypasses app-level disallow block
    const blockedFetcher: typeof fetch = async (input) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nDisallow: /\n', { status: 200 });
      }
      return new Response(
        '<?xml version="1.0"?><rss version="2.0"><channel><title>Goa Tag Feed</title><item><title>Goa Coastal Update</title><link>https://example.com/goa-post</link></item></channel></rss>',
        { status: 200, headers: { 'Content-Type': 'application/rss+xml' } }
      );
    };
    const blockedResult = await testExternalNewsSource({
      feedUrl: 'https://example.com/feed/tag/goa',
      sourceType: 'rss',
      respectRobotsTxt: true,
      fetcher: blockedFetcher,
    });
    assert.equal(blockedResult.robotsAllowed, false);
    assert.equal(blockedResult.validStructure, false);
    const overriddenResult = await testExternalNewsSource({
      feedUrl: 'https://example.com/feed/tag/goa',
      sourceType: 'rss',
      respectRobotsTxt: false,
      fetcher: blockedFetcher,
    });
    assert.equal(overriddenResult.robotsAllowed, true);
    assert.equal(overriddenResult.validStructure, true);
    assert.equal(overriddenResult.samples[0]?.title, 'Goa Coastal Update');

    console.log('PASS 2: robots.txt Allow/Disallow precedence, RFC 9309 groups, override & Sitemap discovery verified');
  }

  // 2b. Oversized XML RSS/Podcast feeds truncate cleanly at prefix limit instead of failing with 413
  {
    const hugePadding = 'A'.repeat(3_500_000);
    const hugeRss = `<?xml version="1.0"?><rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd"><channel><title>Prudent Podcast</title><item><title>Goa Tonight News Bulletin</title><link>https://anchor.fm/s/test/episodes/ep1</link><pubDate>Mon, 22 Dec 2026 10:00:00 GMT</pubDate><enclosure url="https://cdn.example.com/ep1.mp3" type="audio/mpeg"/></item><item><title>Older Archive</title><description>${hugePadding}</description><link>https://anchor.fm/s/test/episodes/ep2</link></item></channel></rss>`;
    const mockFetcher: typeof fetch = async (input) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nAllow: /\n', { status: 200 });
      }
      return new Response(hugeRss, {
        status: 200,
        headers: { 'Content-Type': 'application/rss+xml; charset=utf-8' },
      });
    };
    const tested = await testExternalNewsSource({
      feedUrl: 'https://anchor.fm/s/bcb13b74/podcast/rss',
      sourceType: 'podcast_rss',
      fetcher: mockFetcher,
    });
    assert.equal(tested.validStructure, true);
    assert.equal(tested.contentClassification, 'podcast_audio');
    assert.equal(tested.samples.length, 1);
    assert.equal(tested.samples[0]?.title, 'Goa Tonight News Bulletin');
    assert.ok(tested.warnings.some((w) => w.includes('parsed the latest entries')));

    const truncatedRaw = await fetchBoundedExternalText({
      url: 'https://news.example.com/huge.xml',
      maxBytes: 1024,
      truncateOnLimit: true,
      fetcher: async () => new Response(`<rss>${'x'.repeat(5000)}</rss>`, { status: 200 }),
    });
    assert.equal(truncatedRaw.truncated, true);
    assert.equal(truncatedRaw.text.length, 1024);
  }

  // 3. Discovery & Podcast vs Regular News separation
  {
    const html = `
      <html><head>
        <link rel="alternate" type="application/rss+xml" title="Goa News RSS" href="/feed/news.xml" />
        <link rel="alternate" type="application/atom+xml" title="Goa Atom Feed" href="https://news.example.com/atom.xml" />
        <link rel="alternate" type="application/rss+xml" title="Bad Internal" href="http://127.0.0.1/secret.xml" />
      </head></html>
    `;
    const discovered = extractHtmlAlternateFeeds(html, 'https://news.example.com');
    assert.equal(discovered.length, 2);
    assert.equal(discovered[0]?.url, 'https://news.example.com/feed/news.xml');
    assert.equal(discovered[0]?.sourceType, 'rss');
    assert.equal(discovered[1]?.sourceType, 'atom');

    const podcastXml = `<?xml version="1.0"?>
      <rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd">
        <channel>
          <title>Goa Morning Show Podcast</title>
          <description>Audio bulletin episodes</description>
          <item>
            <title>Episode 42 - Monsoon Panel</title>
            <link>https://news.example.com/podcast/ep42</link>
            <enclosure url="https://cdn.example.com/ep42.mp3" type="audio/mpeg" length="123456" />
          </item>
        </channel>
      </rss>`;
    const parsedPodcast = parseRssOrAtomFeed({
      xml: podcastXml,
      feedUrl: 'https://news.example.com/podcast/rss.xml',
    });
    const podcastClass = classifyFeedSource({
      feedUrl: 'https://news.example.com/podcast/rss.xml',
      title: parsedPodcast.feedTitle,
      description: parsedPodcast.feedDescription,
      rawXml: podcastXml,
      detectedType: parsedPodcast.detectedType,
      samples: parsedPodcast.samples,
    });
    assert.equal(podcastClass.sourceType, 'podcast_rss');
    assert.equal(podcastClass.contentClassification, 'podcast_audio');

    const regularNewsClass = classifyFeedSource({
      feedUrl: 'https://news.example.com/goa/rss.xml',
      title: 'Goa Civic Headlines',
      description: 'Written local news articles',
      detectedType: 'rss',
      samples: [],
    });
    assert.equal(regularNewsClass.sourceType, 'rss');
    assert.equal(regularNewsClass.contentClassification, 'news_article');
    console.log('PASS 3: HTML feed discovery & Podcast vs Regular News classification verified');
  }

  // 4. RSS 2.0, Atom 1.0, Sitemap/Index, JSON API, and HTML article extraction
  {
    const rssXml = `<?xml version="1.0" encoding="UTF-8"?>
      <rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/">
        <channel>
          <title>Goa Regional Desk</title>
          <description>Top Goa news</description>
          <item>
            <guid>art-panaji-101</guid>
            <title>Panaji Mandovi Promenade Upgrade Completed</title>
            <link>https://news.example.com/panaji-promenade?utm_source=rss</link>
            <description><![CDATA[<p>Work on the waterfront pedestrian stretch in Panaji concluded this week &amp; opened to walkers.</p>]]></description>
            <pubDate>Thu, 10 Dec 2026 09:30:00 +0530</pubDate>
            <category>Infrastructure</category>
            <media:content url="https://cdn.example.com/thumb.jpg" />
          </item>
        </channel>
      </rss>`;
    const rssParsed = parseRssOrAtomFeed({ xml: rssXml, feedUrl: 'https://news.example.com/rss.xml' });
    assert.equal(rssParsed.errors.length, 0);
    assert.equal(rssParsed.samples.length, 1);
    assert.equal(rssParsed.samples[0]?.canonicalUrl, 'https://news.example.com/panaji-promenade');
    assert.equal(rssParsed.samples[0]?.thumbnailUrl, 'https://cdn.example.com/thumb.jpg');
    assert.ok(rssParsed.samples[0]?.description.includes('& opened to walkers.'));

    const atomXml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns="http://www.w3.org/2005/Atom">
        <title>Margao Bulletin Atom</title>
        <entry>
          <id>tag:margao,2026:99</id>
          <title>Margao Railway Station Parking Expansion Begins</title>
          <link rel="alternate" href="https://news.example.com/margao-parking" />
          <summary>Multi-level two-wheeler parking approved near Margao junction.</summary>
          <updated>2026-12-10T06:00:00Z</updated>
        </entry>
      </feed>`;
    const atomParsed = parseRssOrAtomFeed({ xml: atomXml, feedUrl: 'https://news.example.com/atom.xml' });
    assert.equal(atomParsed.detectedType, 'atom');
    assert.equal(atomParsed.samples.length, 1);
    assert.equal(atomParsed.samples[0]?.canonicalUrl, 'https://news.example.com/margao-parking');

    const sitemapIndexXml = `<?xml version="1.0"?>
      <sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
        <sitemap><loc>https://news.example.com/news-sitemap-2026.xml</loc></sitemap>
        <sitemap><loc>http://127.0.0.1/blocked-sitemap.xml</loc></sitemap>
      </sitemapindex>`;
    const idxParsed = parseSitemapXml({
      xml: sitemapIndexXml,
      sitemapUrl: 'https://news.example.com/sitemap.xml',
    });
    assert.equal(idxParsed.isIndex, true);
    assert.deepEqual(idxParsed.childSitemaps, ['https://news.example.com/news-sitemap-2026.xml']);

    const urlsetXml = `<?xml version="1.0"?>
      <urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:news="http://www.google.com/schemas/sitemap-news/0.9">
        <url>
          <loc>https://news.example.com/mapusa-friday-market-traffic</loc>
          <news:news>
            <news:publication_date>2026-12-10T07:15:00Z</news:publication_date>
            <news:title>Mapusa Friday Market Traffic Advisory Issued</news:title>
            <news:keywords>Roads</news:keywords>
          </news:news>
        </url>
      </urlset>`;
    const sitemapParsed = parseSitemapXml({
      xml: urlsetXml,
      sitemapUrl: 'https://news.example.com/news-sitemap-2026.xml',
    });
    assert.equal(sitemapParsed.isIndex, false);
    assert.equal(sitemapParsed.samples.length, 1);
    assert.equal(sitemapParsed.samples[0]?.title, 'Mapusa Friday Market Traffic Advisory Issued');

    const jsonApi = JSON.stringify({
      data: {
        records: [
          {
            id: 'api_1',
            meta: {
              url: 'https://news.example.com/ponda-water-supply',
              headline: 'Ponda Regional Pipeline Repair Restores Morning Supply',
            },
            summary: 'PWD engineers completed repair work ahead of schedule.',
            published: '2026-12-10T08:00:00Z',
            category: 'Infrastructure',
          },
        ],
      },
    });
    const jsonParsed = parseJsonApiFeed({
      jsonText: jsonApi,
      apiUrl: 'https://news.example.com/api/v1/stories',
      adapter: {
        kind: 'json_api',
        itemsPath: 'data.records',
        urlField: 'meta.url',
        titleField: 'meta.headline',
        summaryField: 'summary',
        publishedAtField: 'published',
        categoryField: 'category',
      },
    });
    assert.equal(jsonParsed.errors.length, 0);
    assert.equal(jsonParsed.samples.length, 1);
    assert.equal(jsonParsed.samples[0]?.canonicalUrl, 'https://news.example.com/ponda-water-supply');

    const wpJsonParsed = parseJsonApiFeed({
      apiUrl: 'https://digitalgoa.com/wp-json/wp/v2/posts?per_page=10&_embed=1',
      jsonText: JSON.stringify([
        {
          id: 901,
          date_gmt: '2026-12-24T10:15:00',
          link: 'https://digitalgoa.com/eight-councillors-quit/',
          title: { rendered: 'Eight councillors aligned with Milind Naik quit BJP' },
          excerpt: { rendered: '<p>Political development reported in Mormugao municipal council.</p>' },
          author: 4,
          _embedded: {
            author: [{ name: 'Digital Goa Desk' }],
            'wp:featuredmedia': [{ source_url: 'https://digitalgoa.com/wp-content/uploads/council.jpg' }],
            'wp:term': [[{ name: 'Politics' }, { name: 'Vasco' }]],
          },
        },
      ]),
    });
    assert.equal(wpJsonParsed.errors.length, 0);
    assert.equal(wpJsonParsed.samples.length, 1);
    assert.equal(wpJsonParsed.samples[0]?.title, 'Eight councillors aligned with Milind Naik quit BJP');
    assert.equal(
      wpJsonParsed.samples[0]?.description,
      'Political development reported in Mormugao municipal council.'
    );
    assert.ok(!wpJsonParsed.samples[0]!.description.includes('[object Object]'));
    assert.equal(
      wpJsonParsed.samples[0]?.thumbnailUrl,
      'https://digitalgoa.com/wp-content/uploads/council.jpg'
    );
    assert.equal(wpJsonParsed.samples[0]?.author, 'Digital Goa Desk');

    const articleHtml = `
      <html><head>
        <meta property="og:title" content="Goa Coastal Trail Signage Installed in Calangute" />
        <meta property="og:description" content="Short excerpt for trail visitors." />
        <meta property="article:published_time" content="2026-12-10T05:00:00Z" />
        <link rel="canonical" href="https://news.example.com/calangute-trail?utm_medium=social" />
      </head></html>`;
    const metaSample = extractHtmlArticleMetadata(articleHtml, 'https://news.example.com/calangute-trail');
    assert.equal(metaSample.canonicalUrl, 'https://news.example.com/calangute-trail');
    assert.equal(metaSample.title, 'Goa Coastal Trail Signage Installed in Calangute');
    console.log('PASS 4: RSS, Atom, Sitemap, JSON API & HTML metadata extractors verified');
  }

  // 5. Duplicate detection, Locality assignment, Validation & Publishing policy
  {
    const url = 'https://news.example.com/panaji-promenade';
    const hash = await sha256Hex(url);
    const fp = await computeArticleContentFingerprint({
      publisherId: 'pub_test_goa',
      title: 'Panaji Mandovi Promenade Upgrade Completed',
    });
    const existing: NewsArticleRecord = {
      id: 'nart_1',
      publisherId: 'pub_test_goa',
      publisherName: 'Test Goa News Desk',
      publisherLogoUrl: null,
      publisherVerified: true,
      sourceId: 'src_1',
      sourceType: 'rss',
      externalArticleId: 'ext_1',
      canonicalUrl: url,
      canonicalUrlHash: hash,
      originalUrl: url,
      title: 'Panaji Mandovi Promenade Upgrade Completed',
      description: 'Short excerpt.',
      thumbnailUrl: null,
      imageRightsStatus: 'source_link_only',
      author: null,
      categoryId: 'infrastructure',
      categoryLabel: 'Infrastructure',
      localityIds: ['loc_in_ga_ng_tiswadi_panaji'],
      originalPublishedAt: 1796900000000,
      importedAt: 1796900100000,
      publishedAt: 1796900100000,
      updatedAt: 1796900100000,
      contentFingerprint: fp,
      validationStatus: 'valid',
      validationErrors: [],
      publishingStatus: 'published',
      reviewRequired: false,
      rejectionReason: null,
      isWithdrawn: false,
    };

    const dupByExternal = detectDuplicateArticle({
      canonicalUrlHash: 'other_hash',
      canonicalUrl: 'https://news.example.com/different-slug',
      publisherId: 'pub_test_goa',
      externalArticleId: 'ext_1',
      contentFingerprint: 'other_fp',
      existingArticles: [existing],
    });
    assert.equal(dupByExternal?.id, 'nart_1');

    const dupByFp = detectDuplicateArticle({
      canonicalUrlHash: 'other_hash',
      canonicalUrl: 'https://news.example.com/different-slug',
      publisherId: 'pub_test_goa',
      externalArticleId: 'ext_2',
      contentFingerprint: fp,
      existingArticles: [existing],
    });
    assert.equal(dupByFp?.id, 'nart_1');

    const matchedPanaji = matchConservativeGoaLocality({
      title: 'Panaji ferry terminal upgrades start next week',
      description: 'Regular ferry commute continues.',
      allowedLocalities: ['loc_in_ga'],
    });
    assert.equal(matchedPanaji.id, 'loc_in_ga_ng_tiswadi_panaji');

    const uncertainGoa = matchConservativeGoaLocality({
      title: 'State fisheries department announces monsoon Advisory',
      description: 'Applicable across coastal belt.',
      allowedLocalities: ['loc_in_ga'],
    });
    assert.equal(uncertainGoa.id, 'loc_in_ga');

    // Keyword-based multi-locality, URL slug, RSS/HTML tag, ancestor pruning, alias & false-positive checks
    const multiTown = detectGoaLocalitiesForNews({
      title: 'Road widening work from Panaji to Mapusa via Porvorim',
      description: 'North Goa PWD executive engineer inspected the highway.',
      allowedLocalities: ['loc_in_ga'],
    });
    assert.deepEqual(multiTown.localityIds, [
      'loc_in_ga_ng_tiswadi_panaji',
      'loc_in_ga_ng_bardez_mapusa',
      'loc_in_ga_ng_bardez_porvorim',
    ]);

    const prunedDistrict = detectGoaLocalitiesForNews({
      title: 'Fatorda stadium maintenance in North Goa and South Goa news',
      description: 'Dabolim and Verna feeder lines inspected.',
    });
    assert.ok(prunedDistrict.localityIds.includes('loc_in_ga_sg_salcete_margao_fatorda'));
    assert.ok(prunedDistrict.localityIds.includes('loc_in_ga_sg_mormugao_dabolim'));
    assert.ok(prunedDistrict.localityIds.includes('loc_in_ga_sg_salcete_verna'));
    assert.equal(prunedDistrict.localityIds.includes('loc_in_ga_sg'), false);

    const slugAndTags = detectGoaLocalitiesForNews({
      title: 'Water pipeline repair completed ahead of schedule',
      description: 'Residents alerted about morning pressure.',
      url: 'https://news.example.com/goa/farmagudi-mardol-water-line-repaired',
      keywordsRaw: 'Goa, Ponda',
    });
    assert.ok(slugAndTags.localityIds.includes('loc_in_ga_sg_ponda_ponda_town'));
    assert.ok(slugAndTags.localityIds.includes('loc_in_ga_sg_ponda_farmagudi'));
    assert.ok(slugAndTags.localityIds.includes('loc_in_ga_sg_ponda_mardol'));

    const aliasDetected = detectGoaLocalitiesForNews({
      title: 'Santacruz panchayat cleans stormwater drains',
      description: 'Pre-monsoon work completed.',
      customAliases: [{ locationId: 'loc_in_ga_ng_tiswadi_calapor', alias: 'Santacruz' }],
    });
    assert.deepEqual(aliasDetected.localityIds, ['loc_in_ga_ng_tiswadi_calapor']);

    const falsePositives = detectGoaLocalitiesForNews({
      title: 'Honda launches new commuter bike; tourists fly to Bali and Thane',
      description: 'Global automotive and travel roundup.',
    });
    assert.deepEqual(falsePositives.localityIds, ['loc_in_ga']);

    const multiTagRss = parseRssOrAtomFeed({
      xml: `<?xml version="1.0"?><rss version="2.0"><channel><title>Goa</title><item><title>Power feeder work</title><link>https://news.example.com/p1</link><category>Goa</category><category>Valpoi</category><category>Sanquelim</category></item></channel></rss>`,
      feedUrl: 'https://news.example.com/rss.xml',
    });
    assert.ok(multiTagRss.samples[0]?.keywordsRaw?.includes('Valpoi'));
    assert.ok(multiTagRss.samples[0]?.keywordsRaw?.includes('Sanquelim'));
    const rssTagDetected = detectGoaLocalitiesForNews({
      title: multiTagRss.samples[0]!.title,
      description: multiTagRss.samples[0]!.description,
      categoryRaw: multiTagRss.samples[0]!.categoryRaw,
      keywordsRaw: multiTagRss.samples[0]!.keywordsRaw,
    });
    assert.ok(rssTagDetected.localityIds.includes('loc_in_ga_ng_sattari_valpoi'));
    assert.ok(rssTagDetected.localityIds.includes('loc_in_ga_ng_bicholim_sanquelim'));

    // Keyword-based category detection (Politics/Govt, Roads, Infra, Education, Tourism, URL slug)
    assert.equal(
      detectNewsCategoryForNews({
        title: 'CM Sawant chairs cabinet meeting on panchayat funds',
        description: 'Ministers reviewed municipal proposals.',
      }).categoryId,
      'government'
    );
    assert.equal(
      detectNewsCategoryForNews({
        title: 'NH-66 flyover traffic diversion announced near Porvorim',
        description: 'Commuters advised to use alternate highway.',
      }).categoryId,
      'roads'
    );
    assert.equal(
      detectNewsCategoryForNews({
        title: '11kV feeder maintenance causes power outage in Ponda',
        description: 'Water supply pipeline repairs also scheduled.',
      }).categoryId,
      'infrastructure'
    );
    assert.equal(
      detectNewsCategoryForNews({
        title: 'GBSHSE announces HSSC exam timetable for Goa schools',
        description: 'Students can check college admission dates.',
      }).categoryId,
      'education'
    );
    assert.equal(
      detectNewsCategoryForNews({
        title: 'Charter flights boost beach shack tourism in North Goa',
        description: 'Hotel occupancy rises ahead of holiday season.',
      }).categoryId,
      'tourism'
    );
    assert.equal(
      detectNewsCategoryForNews({
        title: 'Goa hotels and resorts see record visitor footfall over holiday weekend',
        description: 'GTDC lifeguards and coastal cruises reported busy bookings.',
      }).categoryId,
      'tourism'
    );
    assert.equal(
      detectNewsCategoryForNews({
        title: 'Major weekend rush along coastal belt',
        description: 'Travellers heading to Candolim and Calangute.',
        categoryRaw: 'Travel & Hospitality',
      }).categoryId,
      'tourism'
    );
    assert.equal(
      detectNewsCategoryForNews({
        title: 'Major announcement from Panaji today',
        description: 'Details awaited.',
        url: 'https://prudentmedia.in/politics/major-announcement/39400.html',
      }).categoryId,
      'government'
    );
    assert.equal(
      detectNewsCategoryForNews({
        title: 'Weekend weather remains pleasant across Goa',
        description: 'General community update.',
      }).categoryId,
      'goa_news'
    );

    // YouTube channel boilerplate & hashtag dump must NOT pollute category or locality
    const prudentCricketLoc = detectGoaLocalitiesForNews({
      title: 'Tennisball Cricket Tournament | Antruz Patrakar Sangh | Ponda | Live | Prudent | 251226',
      description:
        'PRUDENT MEDIA GOA | Most Popular Goa News Channel Check out latest news on Goa, Politics, Business, Cricket, Technology, Automobile, Lifestyle & Health and Travel. #Goa_news_channel #konkani_news #prudent #goa #sankhali #cabinet #bjp #tourism #goatourism',
    });
    assert.equal(prudentCricketLoc.primary.id, 'loc_in_ga_sg_ponda_ponda_town');
    assert.ok(!prudentCricketLoc.localityIds.includes('loc_in_ga_ng_bicholim_sanquelim'));

    const prudentCricketCat = detectNewsCategoryForNews({
      title: 'Tennisball Cricket Tournament | Antruz Patrakar Sangh | Ponda | Live | Prudent | 251226',
      description:
        'PRUDENT MEDIA GOA | Most Popular Goa News Channel Check out latest news on Goa, Politics, Business, Cricket, Technology, Automobile, Lifestyle & Health and Travel. #Goa_news_channel #konkani_news #prudent #goa #sankhali #tourism #goatourism',
    });
    assert.equal(prudentCricketCat.categoryId, 'sports');

    // Dateline extraction ("MARGAO:") + landmarks (GMC, Zuari Bridge, Fort Aguada)
    assert.equal(
      detectGoaLocalitiesForNews({
        title: 'Civic body approves wholesale market modernisation plan',
        description: 'MARGAO: Councillors cleared the tender after reviewing stall allocations.',
      }).primary.id,
      'loc_in_ga_sg_salcete_margao'
    );
    assert.equal(
      detectGoaLocalitiesForNews({
        title: 'GMC opens new cardiology wing for emergency patients',
        description: 'Doctors welcomed the upgraded catheterisation lab.',
      }).primary.id,
      'loc_in_ga_ng_tiswadi_bambolim'
    );
    assert.equal(
      detectGoaLocalitiesForNews({
        title: 'Zuari Bridge lane closure announced for night maintenance',
        description: 'Motorists advised to use service lanes.',
      }).primary.id,
      'loc_in_ga_sg_mormugao_cortalim'
    );
    assert.equal(
      detectGoaLocalitiesForNews({
        title: 'Fort Aguada coastal restoration trail reopens to visitors',
        description: 'Heritage walkway upgraded ahead of peak season.',
      }).primary.id,
      'loc_in_ga_ng_bardez_candolim'
    );

    // Word-boundary raw RSS category mapping + ambiguous "Broad" guard + generic tag handling
    assert.equal(
      detectNewsCategoryForNews({
        title: 'General community notice issued for weekend schedule',
        description: 'Routine departmental notice.',
        categoryRaw: 'Broad updates',
      }).categoryId,
      'goa_news'
    );
    assert.equal(
      detectNewsCategoryForNews({
        title: 'Annual heritage trail attracts visitors along coastal belt',
        description: 'Repair crew cleared a fallen branch on one access lane.',
        categoryRaw: 'Tourism & Travel',
      }).categoryId,
      'tourism'
    );

    // Out-of-state Nerul guard (Navi Mumbai vs Bardez Goa)
    assert.equal(
      detectGoaLocalitiesForNews({
        title: 'Nerul Metro station escalator repaired in Navi Mumbai',
        description: 'CIDCO commuter update.',
      }).primary.id,
      'loc_in_ga'
    );
    assert.ok(
      detectGoaLocalitiesForNews({
        title: 'Nerul panchayat near Candolim starts pre-monsoon drain desilting',
        description: 'Ward members inspected coastal nullahs.',
      }).localityIds.includes('loc_in_ga_ng_bardez_nerul')
    );

    const validSample = {
      externalArticleId: 'art_good',
      originalUrl: 'https://news.example.com/road-work',
      canonicalUrl: 'https://news.example.com/road-work',
      title: 'Mapusa municipal road resurfacing work starts today',
      description: 'Short factual summary.',
      thumbnailUrl: null,
      publishedAt: 1796900000000,
      author: 'Staff Reporter',
      categoryRaw: 'Roads',
      articleSource: 'news.example.com',
      isAudioEnclosure: false,
      parseWarnings: [],
    };
    const autoPubPublisher = makePublisher({
      publishingMode: 'AUTO_PUBLISH',
      autoPublishEnabled: true,
      trustLevel: 'TRUSTED',
      verificationStatus: 'verified',
    });

    // Global kill switch stops auto-publish -> queued
    const pausedDecision = evaluateArticleValidationAndDecision({
      sample: validSample,
      publisher: autoPubPublisher,
      source: makeSource(),
      categoryId: 'roads',
      categoryLabel: 'Roads',
      settings: { ...DEFAULT_PUBLISHING_SETTINGS, pauseAllAutoPublishing: true },
      nowMs: 1796900100000,
    });
    assert.equal(pausedDecision.publishingStatus, 'queued');

    // Authorized AUTO_PUBLISH -> published when active and valid
    const autoDecision = evaluateArticleValidationAndDecision({
      sample: validSample,
      publisher: autoPubPublisher,
      source: makeSource(),
      categoryId: 'roads',
      categoryLabel: 'Roads',
      settings: DEFAULT_PUBLISHING_SETTINGS,
      nowMs: 1796900100000,
    });
    assert.equal(autoDecision.publishingStatus, 'published');

    // Validation failure or podcast feed NEVER auto-publishes
    const podcastBlocked = evaluateArticleValidationAndDecision({
      sample: { ...validSample, isAudioEnclosure: true },
      publisher: autoPubPublisher,
      source: makeSource({ sourceType: 'podcast_rss', contentClassification: 'podcast_audio' }),
      categoryId: 'roads',
      categoryLabel: 'Roads',
      settings: DEFAULT_PUBLISHING_SETTINGS,
      nowMs: 1796900100000,
    });
    assert.equal(podcastBlocked.publishingStatus, 'queued');

    const scriptRejected = evaluateArticleValidationAndDecision({
      sample: { ...validSample, description: 'Bad <script>alert(1)</script>' },
      publisher: autoPubPublisher,
      source: makeSource(),
      categoryId: 'roads',
      categoryLabel: 'Roads',
      settings: DEFAULT_PUBLISHING_SETTINGS,
      nowMs: 1796900100000,
    });
    assert.equal(scriptRejected.publishingStatus, 'rejected');

    const publicItem = buildPublicNewsItemFromArticle(existing);
    assert.equal(publicItem.status, 'published');
    assert.equal(publicItem.categoryLabel, 'Infrastructure');
    assert.equal(publicItem.label, 'verified_news');

    // Moderator-approved article from an unverified publisher must NOT be labeled under_review,
    // and raw/slug categoryLabels normalize canonically.
    const approvedUnverified = buildPublicNewsItemFromArticle({
      ...existing,
      publisherVerified: false,
      publishingStatus: 'published',
      reviewRequired: false,
      categoryId: 'government',
      categoryLabel: 'government',
    });
    assert.equal(approvedUnverified.label, 'verified_news');
    assert.equal(approvedUnverified.categoryLabel, 'Politics & Govt');

    // Official/government publisher type maps to official_update
    const officialNotice = buildPublicNewsItemFromArticle(existing, 'government_department');
    assert.equal(officialNotice.label, 'official_update');

    // Raw unmapped RSS tags fall back cleanly to canonical category label
    const unmappedRss = detectNewsCategoryForNews({
      title: 'Weekly community roundup across Goa',
      description: 'General summary.',
      categoryRaw: 'Uncategorized',
    });
    assert.equal(unmappedRss.categoryId, 'goa_news');
    assert.equal(unmappedRss.categoryLabel, 'Goa News');

    const refinedLocFields = buildNewsLocalityFields('loc_in_ga_sg_ponda_ponda_town');
    assert.equal(refinedLocFields.localityId, 'loc_in_ga_sg_ponda_ponda_town');
    assert.equal(refinedLocFields.localitySnapshot.name, 'Ponda Town');
    assert.equal(refinedLocFields.localitySnapshot.talukaName, 'Ponda');
    console.log('PASS 5: Dedupe, locality conservation, validation & global pause verified');
  }

  // 6. Trust deterioration auto-pause (never auto-grants AUTO_PUBLISH)
  {
    const autoPub = makePublisher({
      publishingMode: 'AUTO_PUBLISH',
      autoPublishEnabled: true,
      trustLevel: 'VERIFIED',
    });
    const failingSource = makeSource({ consecutiveFailures: 4 });
    const evalFail = evaluatePublisherReliability({
      publisher: autoPub,
      source: failingSource,
      runStats: {
        discovered: 0,
        invalid: 0,
        duplicates: 0,
        brokenUrls: 0,
        malformed: 0,
        fetchSucceeded: false,
      },
      settings: DEFAULT_PUBLISHING_SETTINGS,
    });
    assert.equal(evalFail.shouldPauseAutoPublish, true);
    assert.ok(evalFail.pauseReason?.includes('Repeated source failures'));

    const unverifiedReview = makePublisher({
      publishingMode: 'REVIEW_REQUIRED',
      autoPublishEnabled: false,
      trustLevel: 'TRUSTED',
    });
    const healthyEval = evaluatePublisherReliability({
      publisher: unverifiedReview,
      source: makeSource({ consecutiveFailures: 0 }),
      runStats: {
        discovered: 10,
        invalid: 0,
        duplicates: 0,
        brokenUrls: 0,
        malformed: 0,
        fetchSucceeded: true,
      },
      settings: DEFAULT_PUBLISHING_SETTINGS,
    });
    assert.equal(healthyEval.shouldPauseAutoPublish, false);
    assert.equal(healthyEval.trustScore, 100);
    console.log('PASS 6: Trust deterioration pause without auto-publish auto-grant verified');
  }

  // 7. Worker RBAC enforcement for /v1/admin/news/*
  {
    const noAuth = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/news/publishers', { method: 'GET' }),
      TEST_ENV
    );
    assert.equal(noAuth.status, 401);

    const normalBlocked = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/news/sources/discover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteUrl: 'https://news.example.com' }),
      }),
      TEST_ENV,
      async () => NORMAL_USER
    );
    assert.equal(normalBlocked.status, 403);

    const modAdminOnlyBlocked = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/news/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ pauseAllAutoPublishing: true }),
      }),
      TEST_ENV,
      async () => MODERATOR_USER
    );
    assert.equal(modAdminOnlyBlocked.status, 403);

    const ssrfBlocked = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/news/sources/discover/', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ websiteUrl: 'http://127.0.0.1/secret' }),
      }),
      TEST_ENV,
      async () => ADMIN_USER
    );
    assert.equal(ssrfBlocked.status, 403);

    const modSourceEditBlocked = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/news/sources/src_demo_1', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Updated Feed' }),
      }),
      TEST_ENV,
      async () => MODERATOR_USER
    );
    assert.equal(modSourceEditBlocked.status, 403);

    const modSourceDeleteBlocked = await handleWorkerRequest(
      new Request('https://worker.test/v1/admin/news/sources/src_demo_1', {
        method: 'DELETE',
      }),
      TEST_ENV,
      async () => MODERATOR_USER
    );
    assert.equal(modSourceDeleteBlocked.status, 403);

    const tokenCred = JSON.parse(
      buildUserTokenFirestoreAuth('money-manager-b394e', 'eyJ.fake.token')
    ) as { __firebaseUserToken?: string; projectId?: string };
    assert.equal(tokenCred.__firebaseUserToken, 'eyJ.fake.token');
    assert.equal(tokenCred.projectId, 'money-manager-b394e');
    console.log('PASS 7: Worker RBAC, trailing-slash normalization & SSRF rejection verified');

    const alertProjection = buildLocalityAlertFromNewsArticle({
      id: 'art_pwd_water_1',
      publisherId: 'pub_pwd',
      publisherName: 'PWD Goa',
      publisherLogoUrl: null,
      publisherVerified: true,
      sourceId: 'src_pwd_alerts',
      sourceType: 'rss',
      externalArticleId: 'ext_1',
      canonicalUrl: 'https://pwd.goa.gov.in/water-notice',
      canonicalUrlHash: 'abcd1234abcd1234',
      originalUrl: 'https://pwd.goa.gov.in/water-notice',
      title: 'Water supply shutdown in Ponda on Dec 22',
      description: 'Pipe maintenance works scheduled in Ponda wards.',
      thumbnailUrl: null,
      imageRightsStatus: 'source_link_only',
      author: null,
      categoryId: 'infrastructure',
      categoryLabel: 'Infrastructure',
      localityIds: ['loc_in_ga_sg_ponda'],
      originalPublishedAt: 1700000000000,
      importedAt: 1700000001000,
      publishedAt: 1700000002000,
      expiresAt: 1700086400000,
      updatedAt: 1700000002000,
      contentFingerprint: 'fp1234567890123456',
      validationStatus: 'valid',
      validationErrors: [],
      publishingStatus: 'published',
      reviewRequired: false,
      rejectionReason: null,
      isWithdrawn: false,
    });
    assert.equal(alertProjection['id'], 'pubalert_art_pwd_water_1');
    assert.equal(alertProjection['severity'], 'warning');
    assert.equal(alertProjection['active'], true);
    assert.equal(alertProjection['expiresAt'], 1700086400000);
    assert.equal(alertProjection['localityId'], 'loc_in_ga_sg_ponda');
    console.log('PASS 8: Publisher news-to-alert projection & expiry preserved');

    // 9. YouTube Channel RSS resolution, parsing, classification & cron syncability
    const ytAtomXml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
        <title>Prudent Media Goa</title>
        <entry>
          <id>yt:video:dQw4w9WgXcQ</id>
          <yt:videoId>dQw4w9WgXcQ</yt:videoId>
          <yt:channelId>UC1234567890123456789012</yt:channelId>
          <title>Goa Tonight Bulletin - Panaji Smart City Update</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=dQw4w9WgXcQ"/>
          <author><name>Prudent Media Goa</name></author>
          <published>2026-12-25T14:00:00+00:00</published>
          <media:group>
            <media:thumbnail url="https://i4.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg" width="480" height="360"/>
            <media:description>Latest updates from Panaji Smart City and Mapusa market.</media:description>
          </media:group>
        </entry>
      </feed>`;
    const mockYtFetcher: typeof fetch = async (input) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes('/@prudentgoa')) {
        return new Response(
          '<html><head><link rel="alternate" type="application/rss+xml" href="https://www.youtube.com/feeds/videos.xml?channel_id=UC1234567890123456789012"></head></html>',
          { status: 200 }
        );
      }
      if (u.includes('feeds/videos.xml?channel_id=UC1234567890123456789012')) {
        return new Response(ytAtomXml, {
          status: 200,
          headers: { 'Content-Type': 'application/atom+xml' },
        });
      }
      return new Response('Disallowed', { status: 403 });
    };
    assert.equal(
      extractYouTubeChannelIdFromInput('https://www.youtube.com/channel/UC1234567890123456789012'),
      'UC1234567890123456789012'
    );
    const resolvedYt = await resolveYouTubeChannelFeed({
      input: 'https://www.youtube.com/@prudentgoa',
      fetcher: mockYtFetcher,
    });
    assert.equal(
      resolvedYt.feedUrl,
      'https://www.youtube.com/feeds/videos.xml?channel_id=UC1234567890123456789012'
    );
    assert.equal(
      resolvedYt.sourceUrl,
      'https://www.youtube.com/channel/UC1234567890123456789012'
    );

    const ytTest = await testExternalNewsSource({
      feedUrl: 'https://www.youtube.com/@prudentgoa',
      sourceType: 'atom',
      respectRobotsTxt: true,
      fetcher: mockYtFetcher,
    });
    assert.equal(ytTest.validStructure, true);
    assert.equal(ytTest.sourceType, 'atom');
    assert.equal(ytTest.contentClassification, 'video');
    assert.equal(ytTest.samples.length, 1);
    assert.equal(ytTest.samples[0]?.canonicalUrl, 'https://www.youtube.com/watch?v=dQw4w9WgXcQ');
    assert.equal(
      ytTest.samples[0]?.description,
      'Latest updates from Panaji Smart City and Mapusa market.'
    );
    assert.equal(
      ytTest.samples[0]?.thumbnailUrl,
      'https://i4.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg'
    );
    assert.equal(
      isSyncableNewsOrAlertSource({ contentClassification: 'video', contentTypes: ['video'] }),
      true
    );
    console.log('PASS 9: YouTube RSS feed resolution, Atom parsing, classification & cron syncability verified');
  }

  // 10. YouTube RSS HTTP 503 temporary failure, backoff retry, recovery, permanent error classification & logging safety
  {
    const sleepCalls: number[] = [];
    const instantSleep = async (ms: number) => {
      sleepCalls.push(ms);
    };

    const goaTourismFeedUrl = 'https://www.youtube.com/feeds/videos.xml?channel_id=UCDZ_y9jl_j3niJQB8n4ZXvg';
    const validAtomXml = `<?xml version="1.0" encoding="UTF-8"?>
      <feed xmlns:yt="http://www.youtube.com/xml/schemas/2015" xmlns:media="http://search.yahoo.com/mrss/" xmlns="http://www.w3.org/2005/Atom">
        <title>Goa Tourism Official</title>
        <entry>
          <yt:videoId>AbCdEf12345</yt:videoId>
          <title>Explore Dudhsagar &amp; Old Goa</title>
          <link rel="alternate" href="https://www.youtube.com/watch?v=AbCdEf12345"/>
          <published>2026-12-26T08:00:00+00:00</published>
          <media:group>
            <media:thumbnail url="https://i4.ytimg.com/vi/AbCdEf12345/hqdefault.jpg" width="480" height="360"/>
          </media:group>
        </entry>
      </feed>`;

    // 10a. Transient 503 -> 503 -> 200 recovery + User-Agent + XML parse strictly on 200
    let attemptCount = 0;
    let capturedUserAgent = '';
    const recoverFetcher: typeof fetch = async (_input, init) => {
      attemptCount += 1;
      const headers = new Headers(init?.headers);
      capturedUserAgent = headers.get('User-Agent') ?? '';
      if (attemptCount <= 2) {
        return new Response('<html><body>Service Unavailable</body></html>', {
          status: 503,
          headers: { 'Content-Type': 'text/html' },
        });
      }
      return new Response(validAtomXml, {
        status: 200,
        headers: { 'Content-Type': 'application/atom+xml; charset=UTF-8' },
      });
    };

    const recovered = await testExternalNewsSource({
      feedUrl: goaTourismFeedUrl,
      sourceType: 'atom',
      fetcher: recoverFetcher,
      maxRetries: 2,
      baseBackoffMs: 100,
      maxBackoffMs: 1000,
      sleepFn: instantSleep,
      randomFn: () => 0.5,
    });
    assert.equal(attemptCount, 3);
    assert.equal(sleepCalls.length, 2);
    assert.ok(sleepCalls[0]! >= 100 && sleepCalls[1]! > sleepCalls[0]!);
    assert.equal(capturedUserAgent, DEFAULT_FEED_USER_AGENT);
    assert.equal(recovered.validStructure, true);
    assert.equal(recovered.httpStatus, 200);
    assert.equal(recovered.retryAttempts, 2);
    assert.equal(recovered.failureCategory, 'none');
    assert.equal(recovered.channelIdValid, true);
    assert.equal(recovered.samples[0]?.ytVideoId, 'AbCdEf12345');
    assert.equal(recovered.samples[0]?.thumbnailUrl, 'https://i4.ytimg.com/vi/AbCdEf12345/hqdefault.jpg');

    // 10b. Exhausted 503: classified temporary, XML never parsed, channel ID NOT marked invalid
    for (const tempStatus of [429, 500, 502, 503, 504]) {
      assert.equal(isTemporaryHttpStatus(tempStatus), true);
    }
    assert.equal(isTemporaryHttpStatus(404), false);

    const persistent503Fetcher: typeof fetch = async () =>
      new Response('<feed><entry><title>Should NOT be parsed on 503</title></entry></feed>', {
        status: 503,
        headers: { 'Content-Type': 'application/xml' },
      });
    const tempFail = await testExternalNewsSource({
      feedUrl: goaTourismFeedUrl,
      sourceType: 'atom',
      fetcher: persistent503Fetcher,
      maxRetries: 2,
      baseBackoffMs: 50,
      maxBackoffMs: 200,
      sleepFn: instantSleep,
    });
    assert.equal(tempFail.validStructure, false);
    assert.equal(tempFail.httpStatus, 503);
    assert.equal(tempFail.failureCategory, 'temporary');
    assert.equal(tempFail.retryable, true);
    assert.equal(tempFail.channelIdValid, true);
    assert.equal(tempFail.samples.length, 0);
    assert.match(tempFail.errors[0] ?? '', /UCDZ_y9jl_j3niJQB8n4ZXvg.*valid/i);

    // 10c. Permanent 404 failure: not retried, marked permanent
    let notFoundAttempts = 0;
    const perm404Fetcher: typeof fetch = async () => {
      notFoundAttempts += 1;
      return new Response('Not Found', { status: 404 });
    };
    const permFail = await testExternalNewsSource({
      feedUrl: 'https://www.youtube.com/feeds/videos.xml?channel_id=UCnonexistent00000000000000',
      sourceType: 'atom',
      fetcher: perm404Fetcher,
      maxRetries: 2,
      sleepFn: instantSleep,
    });
    assert.equal(notFoundAttempts, 1);
    assert.equal(permFail.validStructure, false);
    assert.equal(permFail.httpStatus, 404);
    assert.equal(permFail.failureCategory, 'permanent');
    assert.equal(permFail.retryable, false);

    // 10d. Creator directory webpage with linked YouTube handle resolves cleanly in youtubeMode
    const creatorPageFetcher: typeof fetch = async (input) => {
      const u = typeof input === 'string' ? input : input instanceof URL ? input.toString() : input.url;
      if (u.includes('goatonight.com/creators/lesleyingoa')) {
        return new Response(
          '<html><body><a href="https://www.youtube.com/@lesleyingoa">YouTube</a></body></html>',
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }
      if (u.includes('youtube.com/@lesleyingoa')) {
        return new Response(
          '<html><head><link rel="canonical" href="https://www.youtube.com/channel/UCB_w3lZ21STJ4j8S6dtD80g"></head></html>',
          { status: 200, headers: { 'Content-Type': 'text/html' } }
        );
      }
      if (u.includes('feeds/videos.xml?channel_id=UCB_w3lZ21STJ4j8S6dtD80g')) {
        return new Response(validAtomXml, {
          status: 200,
          headers: { 'Content-Type': 'application/atom+xml' },
        });
      }
      return new Response('<html><body>No youtube link here</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      });
    };
    const creatorResolved = await testExternalNewsSource({
      feedUrl: 'https://goatonight.com/creators/lesleyingoa/?utm_source=chatgpt.com',
      sourceType: 'atom',
      youtubeMode: true,
      fetcher: creatorPageFetcher,
      sleepFn: instantSleep,
    });
    assert.equal(creatorResolved.validStructure, true);
    assert.equal(
      creatorResolved.feedUrl,
      'https://www.youtube.com/feeds/videos.xml?channel_id=UCB_w3lZ21STJ4j8S6dtD80g'
    );
    const nonYtPage = await testExternalNewsSource({
      feedUrl: 'https://example.com/about-us',
      sourceType: 'atom',
      youtubeMode: true,
      fetcher: creatorPageFetcher,
      sleepFn: instantSleep,
    });
    assert.equal(nonYtPage.validStructure, false);
    assert.equal(nonYtPage.failureCategory, 'permanent');
    assert.match(nonYtPage.errors[0] ?? '', /No public YouTube channel/i);

    // 10e. Log URL sanitization strips query secrets but preserves channel_id
    assert.equal(
      sanitizeUrlForLog('https://user:pass@www.youtube.com/feeds/videos.xml?channel_id=UCDZ_y9jl_j3niJQB8n4ZXvg&token=secret123'),
      'https://www.youtube.com/feeds/videos.xml?channel_id=UCDZ_y9jl_j3niJQB8n4ZXvg&token=%5BREDACTED%5D'
    );
    assert.ok(calculateBackoffDelayMs(2, { baseBackoffMs: 200, maxBackoffMs: 500, randomFn: () => 0 }) >= 400);
    // 10f. Food & Dining category auto-detection works before tourism overlap
    const foodDetected = detectNewsCategoryForNews({
      title: 'Best Goan Fish Curry Thali in Panaji',
      description: 'Local seafood restaurant guide and authentic bebinca spots for Goa visitors.',
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      categoryRaw: 'Food & Dining',
    });
    assert.equal(foodDetected.categoryId, 'food');

    console.log('PASS 10: Temporary HTTP 429/500/502/503/504 vs permanent failure, backoff, UA & log sanitization verified');
  }
}

runTests().catch((err) => {
  console.error(err);
  process.exit(1);
});
