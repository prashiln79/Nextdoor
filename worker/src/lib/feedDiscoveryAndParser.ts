import { PolicyError } from './mediaPolicy';
import {
  assertSafeExternalUrl,
  canonicalizeArticleUrl,
  checkRobotsTxtForUrl,
  fetchBoundedExternalText,
  isTemporaryHttpStatus,
  sanitizeUrlForLog,
} from './urlSecurity';

export type WorkerSourceType =
  | 'rss'
  | 'atom'
  | 'api'
  | 'sitemap'
  | 'manual_url'
  | 'podcast_rss';

export type WorkerContentClassification =
  | 'news_article'
  | 'podcast_audio'
  | 'video'
  | 'unknown';

export interface SourceAdapterConfigInput {
  kind: 'rss_atom' | 'sitemap' | 'json_api' | 'manual_url';
  itemsPath?: string;
  titleField?: string;
  urlField?: string;
  summaryField?: string;
  publishedAtField?: string;
  thumbnailField?: string;
  authorField?: string;
  categoryField?: string;
  customHeaders?: Record<string, string>;
}

export interface DiscoveredSourceCandidate {
  sourceUrl: string;
  feedUrl: string;
  sourceType: WorkerSourceType;
  contentClassification: WorkerContentClassification;
  title: string;
  description: string;
  discoveryStatus: 'detected' | 'tested' | 'error';
  lastTestedAt: number | null;
  robotsAllowed: boolean;
  warnings: string[];
  sampleCount: number;
}

export interface ParsedFeedArticleSample {
  externalArticleId: string;
  originalUrl: string;
  canonicalUrl: string;
  title: string;
  description: string;
  thumbnailUrl: string | null;
  publishedAt: number | null;
  author: string | null;
  categoryRaw: string | null;
  keywordsRaw?: string | null;
  articleSource: string;
  isAudioEnclosure: boolean;
  ytVideoId?: string | null;
  parseWarnings: string[];
}

export type ValidationFailureCategory = 'none' | 'temporary' | 'permanent';

export interface FeedTestResult {
  sourceUrl: string;
  feedUrl: string;
  sourceType: WorkerSourceType;
  contentClassification: WorkerContentClassification;
  feedTitle: string;
  feedDescription: string;
  robotsAllowed: boolean;
  validStructure: boolean;
  failureCategory?: ValidationFailureCategory;
  httpStatus?: number | null;
  responseTimeMs?: number | null;
  retryAttempts?: number;
  retryable?: boolean;
  channelIdValid?: boolean;
  errors: string[];
  warnings: string[];
  samples: ParsedFeedArticleSample[];
}

const MAX_EXCERPT_CHARS = 450;
const MAX_ITEMS_PER_PARSE = 50;

export function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ')
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    })
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) && code > 0 && code < 0x10ffff
        ? String.fromCodePoint(code)
        : '';
    });
}

export function stripHtmlToExcerpt(raw: string, maxLen = MAX_EXCERPT_CHARS): string {
  const withoutTags = decodeHtmlEntities(raw)
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\[object Object\]/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  if (withoutTags.length <= maxLen) return withoutTags;
  return `${withoutTags.slice(0, maxLen - 3).trimEnd()}...`;
}

function extractAttributes(attrString: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  const attrRegex = /([a-zA-Z0-9_:-]+)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+))/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(attrString)) !== null) {
    const key = match[1]!.toLowerCase();
    const val = match[2] ?? match[3] ?? match[4] ?? '';
    attrs[key] = decodeHtmlEntities(val.trim());
  }
  return attrs;
}

function readFirstTagText(block: string, tagNames: readonly string[]): string {
  for (const tag of tagNames) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'i');
    const match = re.exec(block);
    if (match?.[1]) {
      const cleaned = decodeHtmlEntities(match[1]).trim();
      if (cleaned) return cleaned;
    }
  }
  return '';
}

function readAllTagTexts(block: string, tagNames: readonly string[], maxItems = 12): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const tag of tagNames) {
    const escaped = tag.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${escaped}>`, 'gi');
    let match: RegExpExecArray | null;
    while ((match = re.exec(block)) !== null && out.length < maxItems) {
      const cleaned = stripHtmlToExcerpt(match[1] ?? '', 80);
      const norm = cleaned.toLowerCase();
      if (cleaned && !seen.has(norm)) {
        seen.add(norm);
        out.push(cleaned);
      }
    }
  }
  return out;
}

function readAtomCategoryTerms(block: string, maxItems = 12): string[] {
  const out: string[] = [];
  const tags = block.match(/<category\b[^>]*>/gi) ?? [];
  for (const tag of tags) {
    if (out.length >= maxItems) break;
    const attrs = extractAttributes(tag);
    const term = stripHtmlToExcerpt(attrs.label || attrs.term || '', 80);
    if (term) out.push(term);
  }
  return out;
}

function extractAllBlocks(xml: string, tagName: string): string[] {
  const escaped = tagName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`<${escaped}(?:\\s[^>]*)?>[\\s\\S]*?<\\/${escaped}>`, 'gi');
  const out: string[] = [];
  let match: RegExpExecArray | null;
  while ((match = re.exec(xml)) !== null && out.length < MAX_ITEMS_PER_PARSE) {
    out.push(match[0]);
  }
  return out;
}

function parseTimestamp(rawDate: string): number | null {
  const trimmed = rawDate.trim();
  if (!trimmed) return null;
  if (/^\d{10,13}$/.test(trimmed)) {
    const num = Number(trimmed);
    return trimmed.length === 10 ? num * 1000 : num;
  }
  const ms = Date.parse(trimmed);
  return Number.isFinite(ms) ? ms : null;
}

function isAudioMimeOrUrl(typeOrUrl: string): boolean {
  const lower = typeOrUrl.toLowerCase();
  return (
    lower.startsWith('audio/') ||
    /\.(mp3|m4a|aac|ogg|wav|opus)(\?|$)/i.test(lower)
  );
}

function isImageMimeOrUrl(type: string, url: string): boolean {
  const t = type.toLowerCase();
  const u = url.toLowerCase();
  if (t.startsWith('image/')) return true;
  if (/\.(jpe?g|png|webp|gif|avif)(\?|$)/i.test(u)) return true;
  return false;
}

function resolveOptionalThumbnail(rawUrl: string | null, baseUrl: string): string | null {
  if (!rawUrl) return null;
  try {
    const resolved = new URL(rawUrl, baseUrl).toString();
    assertSafeExternalUrl(resolved);
    return resolved;
  } catch {
    return null;
  }
}

const YOUTUBE_CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{20,30}$/;
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function isYouTubeFeedUrl(url: string | null | undefined): boolean {
  const raw = String(url ?? '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    return host === 'youtube.com' && parsed.pathname.toLowerCase().startsWith('/feeds/videos.xml');
  } catch {
    return false;
  }
}

export function extractYouTubeChannelIdFromInput(input: string): string | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (YOUTUBE_CHANNEL_ID_RE.test(raw)) return raw;
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host !== 'youtube.com') return null;
    const qId = parsed.searchParams.get('channel_id')?.trim();
    if (qId && YOUTUBE_CHANNEL_ID_RE.test(qId)) return qId;
    const m = /^\/channel\/(UC[A-Za-z0-9_-]{20,30})(?:\/|$)/i.exec(parsed.pathname);
    if (m?.[1] && YOUTUBE_CHANNEL_ID_RE.test(m[1])) return m[1];
  } catch {
    return null;
  }
  return null;
}

function isYouTubeChannelInput(input: string): boolean {
  const raw = String(input ?? '').trim();
  if (!raw) return false;
  if (YOUTUBE_CHANNEL_ID_RE.test(raw) || /^@[A-Za-z0-9._-]{3,50}$/.test(raw)) return true;
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host !== 'youtube.com') return false;
    return !parsed.pathname.toLowerCase().startsWith('/watch');
  } catch {
    return false;
  }
}

export async function resolveYouTubeChannelFeed(params: {
  input: string;
  fetcher?: typeof fetch;
  userAgent?: string;
  allowLinkedWebpageDiscovery?: boolean;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  randomFn?: () => number;
}): Promise<{ channelId: string | null; feedUrl: string; sourceUrl: string }> {
  const raw = params.input.trim();
  const directChannelId = extractYouTubeChannelIdFromInput(raw);
  if (directChannelId) {
    return {
      channelId: directChannelId,
      feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(directChannelId)}`,
      sourceUrl: `https://www.youtube.com/channel/${encodeURIComponent(directChannelId)}`,
    };
  }

  const normalizedUrl = /^@[A-Za-z0-9._-]{3,50}$/.test(raw)
    ? `https://www.youtube.com/${raw}`
    : /^https?:\/\//i.test(raw)
      ? raw
      : `https://${raw}`;
  const safePageUrl = assertSafeExternalUrl(normalizedUrl);
  const host = safePageUrl.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host !== 'youtube.com') {
    if (params.allowLinkedWebpageDiscovery) {
      const pageRes = await fetchBoundedExternalText({
        url: safePageUrl.toString(),
        fetcher: params.fetcher,
        maxBytes: 1536 * 1024,
        truncateOnLimit: true,
        maxRetries: 1,
        baseBackoffMs: params.baseBackoffMs,
        maxBackoffMs: params.maxBackoffMs,
        sleepFn: params.sleepFn,
        randomFn: params.randomFn,
        userAgent: params.userAgent,
      });
      if (pageRes.status === 200) {
        const directFeedMatch =
          /(?:https?:\/\/(?:www\.|m\.)?youtube\.com)?\/feeds\/videos\.xml\?channel_id=(UC[A-Za-z0-9_-]{20,30})/i.exec(
            pageRes.text
          ) ||
          /https?:\/\/(?:www\.|m\.)?youtube\.com\/channel\/(UC[A-Za-z0-9_-]{20,30})/i.exec(
            pageRes.text
          );
        if (directFeedMatch?.[1] && YOUTUBE_CHANNEL_ID_RE.test(directFeedMatch[1])) {
          const cid = directFeedMatch[1];
          return {
            channelId: cid,
            feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(cid)}`,
            sourceUrl: `https://www.youtube.com/channel/${encodeURIComponent(cid)}`,
          };
        }
        const linkedChannelMatch =
          /https?:\/\/(?:www\.|m\.)?youtube\.com\/(@[A-Za-z0-9._-]{3,50}|c\/[A-Za-z0-9._-]{2,80}|user\/[A-Za-z0-9._-]{2,80})/i.exec(
            pageRes.text
          );
        if (linkedChannelMatch?.[0]) {
          return resolveYouTubeChannelFeed({
            input: linkedChannelMatch[0],
            fetcher: params.fetcher,
            userAgent: params.userAgent,
            allowLinkedWebpageDiscovery: false,
            maxRetries: params.maxRetries,
            baseBackoffMs: params.baseBackoffMs,
            maxBackoffMs: params.maxBackoffMs,
            sleepFn: params.sleepFn,
            randomFn: params.randomFn,
          });
        }
      }
      throw new PolicyError(
        400,
        'No public YouTube channel link or Channel ID was found on that webpage. Enter a youtube.com/@handle, youtube.com/channel/UC..., UC... Channel ID, or feeds/videos.xml?channel_id=... URL.'
      );
    }
    throw new PolicyError(400, 'Enter a valid youtube.com channel URL, @handle, UC channel ID, or YouTube RSS URL.');
  }

  if (safePageUrl.pathname.toLowerCase().startsWith('/feeds/videos.xml')) {
    const userParam = safePageUrl.searchParams.get('user')?.trim();
    if (userParam) {
      return {
        channelId: null,
        feedUrl: safePageUrl.toString(),
        sourceUrl: `https://www.youtube.com/user/${encodeURIComponent(userParam)}`,
      };
    }
    throw new PolicyError(400, 'YouTube RSS URL must include channel_id=UC... or user=...');
  }

  const pageRes = await fetchBoundedExternalText({
    url: safePageUrl.toString(),
    fetcher: params.fetcher,
    maxBytes: 1536 * 1024,
    truncateOnLimit: true,
    maxRetries: params.maxRetries ?? 2,
    baseBackoffMs: params.baseBackoffMs,
    maxBackoffMs: params.maxBackoffMs,
    sleepFn: params.sleepFn,
    randomFn: params.randomFn,
    userAgent: params.userAgent,
  });
  if (pageRes.status !== 200) {
    if (isTemporaryHttpStatus(pageRes.status)) {
      throw new PolicyError(
        pageRes.status,
        `YouTube channel page temporarily returned HTTP ${pageRes.status} (${pageRes.responseTimeMs}ms, retries=${pageRes.retryAttempts}). Retry shortly or paste the UC... channel ID directly.`
      );
    }
    throw new PolicyError(400, `Could not open YouTube channel page (HTTP ${pageRes.status}).`);
  }

  const html = pageRes.text;
  const patterns: RegExp[] = [
    /feeds\/videos\.xml\?channel_id=(UC[A-Za-z0-9_-]{20,30})/i,
    /<meta[^>]+itemprop=["']channelId["'][^>]+content=["'](UC[A-Za-z0-9_-]{20,30})["']/i,
    /"(?:channelId|externalId|browseId)"\s*:\s*"(UC[A-Za-z0-9_-]{20,30})"/,
    /https:\/\/www\.youtube\.com\/channel\/(UC[A-Za-z0-9_-]{20,30})/i,
  ];
  for (const re of patterns) {
    const match = re.exec(html);
    if (match?.[1] && YOUTUBE_CHANNEL_ID_RE.test(match[1])) {
      const cid = match[1];
      return {
        channelId: cid,
        feedUrl: `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(cid)}`,
        sourceUrl: `https://www.youtube.com/channel/${encodeURIComponent(cid)}`,
      };
    }
  }

  throw new PolicyError(
    400,
    'Could not resolve a YouTube Channel ID (UC...) from that URL. Paste the https://www.youtube.com/channel/UC... URL or https://www.youtube.com/feeds/videos.xml?channel_id=UC... directly.'
  );
}

export function classifyFeedSource(params: {
  feedUrl: string;
  title: string;
  description: string;
  rawXml?: string;
  detectedType?: WorkerSourceType;
  samples?: readonly ParsedFeedArticleSample[];
}): { sourceType: WorkerSourceType; contentClassification: WorkerContentClassification; warnings: string[] } {
  const warnings: string[] = [];
  const raw = params.rawXml ?? '';
  const urlLower = params.feedUrl.toLowerCase();
  const titleDescLower = `${params.title} ${params.description}`.toLowerCase();

  const isYouTubeXml =
    isYouTubeFeedUrl(params.feedUrl) ||
    /xmlns:yt=|<yt:videoId>|<yt:channelId>/i.test(raw);
  if (isYouTubeXml) {
    return {
      sourceType: 'atom',
      contentClassification: 'video',
      warnings,
    };
  }

  const hasItunesTags = /xmlns:itunes|<itunes:(author|summary|image|type|category|duration|explicit)|<podcast:/i.test(raw);
  const samples = params.samples ?? [];
  const audioCount = samples.filter((s) => s.isAudioEnclosure).length;
  const audioRatio = samples.length > 0 ? audioCount / samples.length : 0;
  const hasPodcastKeywords =
    urlLower.includes('podcast') ||
    urlLower.includes('anchor.fm') ||
    urlLower.includes('spreaker') ||
    urlLower.includes('podbean') ||
    titleDescLower.includes('podcast');

  if (audioRatio >= 0.4 || hasItunesTags || (hasPodcastKeywords && audioCount > 0)) {
    warnings.push(
      'Classified as a Podcast RSS feed (audio/iTunes metadata detected). Keep separate from regular news feeds.'
    );
    return {
      sourceType: 'podcast_rss',
      contentClassification: 'podcast_audio',
      warnings,
    };
  }

  if (hasPodcastKeywords && params.detectedType !== 'sitemap' && params.detectedType !== 'api') {
    warnings.push(
      'URL/title suggests podcast content. Confirm manually before treating as written news articles.'
    );
    return {
      sourceType: 'podcast_rss',
      contentClassification: 'podcast_audio',
      warnings,
    };
  }

  if (params.detectedType === 'sitemap') {
    return { sourceType: 'sitemap', contentClassification: 'news_article', warnings };
  }
  if (params.detectedType === 'api') {
    return { sourceType: 'api', contentClassification: 'news_article', warnings };
  }
  if (params.detectedType === 'manual_url') {
    return { sourceType: 'manual_url', contentClassification: 'news_article', warnings };
  }
  if (params.detectedType === 'atom') {
    return { sourceType: 'atom', contentClassification: 'news_article', warnings };
  }

  return {
    sourceType: params.detectedType ?? 'rss',
    contentClassification: 'news_article',
    warnings,
  };
}

export function parseRssOrAtomFeed(params: {
  xml: string;
  feedUrl: string;
  publisherHost?: string;
}): {
  detectedType: 'rss' | 'atom';
  feedTitle: string;
  feedDescription: string;
  errors: string[];
  samples: ParsedFeedArticleSample[];
} {
  const xml = params.xml.trim();
  const isAtom = /<feed[\s>]/i.test(xml) && /<\/feed>/i.test(xml);
  const detectedType: 'rss' | 'atom' = isAtom ? 'atom' : 'rss';

  if (
    !isAtom &&
    !/<rss[\s>]/i.test(xml) &&
    !/<rdf:RDF[\s>]/i.test(xml) &&
    !/<channel[\s>]/i.test(xml)
  ) {
    return {
      detectedType: 'rss',
      feedTitle: '',
      feedDescription: '',
      errors: ['Document does not appear to be a valid RSS 2.0 or Atom 1.0 feed.'],
      samples: [],
    };
  }

  const headerScope = isAtom
    ? xml.split(/<entry[\s>]/i)[0] ?? xml
    : xml.split(/<item[\s>]/i)[0] ?? xml;

  const feedTitle = stripHtmlToExcerpt(readFirstTagText(headerScope, ['title']), 160);
  const feedDescription = stripHtmlToExcerpt(
    readFirstTagText(headerScope, ['description', 'subtitle', 'tagline']),
    300
  );

  const blocks = extractAllBlocks(xml, isAtom ? 'entry' : 'item');
  const samples: ParsedFeedArticleSample[] = [];
  const articleSource = params.publisherHost || new URL(params.feedUrl).hostname;

  for (const block of blocks) {
    const parseWarnings: string[] = [];
    const title = stripHtmlToExcerpt(readFirstTagText(block, ['title', 'media:title']), 180);

    const ytVideoIdRaw = readFirstTagText(block, ['yt:videoId']).trim();
    const ytVideoId = YOUTUBE_VIDEO_ID_RE.test(ytVideoIdRaw) ? ytVideoIdRaw : '';

    let rawLink = '';
    if (isAtom) {
      const linkMatches = block.match(/<link\b[^>]*>/gi) ?? [];
      for (const tag of linkMatches) {
        const attrs = extractAttributes(tag);
        if (!attrs.rel || attrs.rel === 'alternate') {
          rawLink = attrs.href ?? '';
          if (rawLink) break;
        }
      }
    }
    if (!rawLink && ytVideoId) {
      rawLink = `https://www.youtube.com/watch?v=${ytVideoId}`;
    }
    if (!rawLink) {
      rawLink = readFirstTagText(block, ['link', 'guid', 'id']);
    }

    let originalUrl = '';
    let canonicalUrl = '';
    if (rawLink) {
      try {
        originalUrl = new URL(rawLink, params.feedUrl).toString();
        canonicalUrl = canonicalizeArticleUrl(originalUrl);
      } catch {
        parseWarnings.push('Invalid or unsafe article URL');
      }
    } else {
      parseWarnings.push('Missing article link');
    }

    const rawGuid = readFirstTagText(block, ['guid', 'id']) || (ytVideoId ? `yt:video:${ytVideoId}` : '') || canonicalUrl || title;
    const rawDesc = readFirstTagText(block, [
      'description',
      'summary',
      'content:encoded',
      'content',
      'media:description',
      'itunes:summary',
    ]);
    const description = stripHtmlToExcerpt(rawDesc, MAX_EXCERPT_CHARS);

    const rawDate = readFirstTagText(block, [
      'pubDate',
      'published',
      'updated',
      'dc:date',
    ]);
    const publishedAt = parseTimestamp(rawDate);
    if (!publishedAt) {
      parseWarnings.push('Missing or unparseable publication timestamp');
    }

    const author =
      stripHtmlToExcerpt(
        readFirstTagText(block, ['dc:creator', 'author', 'itunes:author']),
        100
      ) || null;
    const categoryTags = [
      ...readAllTagTexts(block, ['category', 'dc:subject', 'news:keywords']),
      ...readAtomCategoryTerms(block),
    ];
    const uniqueTags = Array.from(new Set(categoryTags.map((t) => t.trim()).filter(Boolean)));
    const categoryRaw =
      stripHtmlToExcerpt(readFirstTagText(block, ['category']), 60) ||
      (uniqueTags[0]?.slice(0, 60) ?? null);
    const keywordsRaw = uniqueTags.length > 0 ? uniqueTags.join(', ').slice(0, 300) : null;

    let isAudioEnclosure = /<itunes:duration|<enclosure[^>]+audio\//i.test(block);
    let rawThumb: string | null = null;

    const enclosureTags = block.match(/<(?:enclosure|media:content|media:thumbnail)\b[^>]*>/gi) ?? [];
    for (const tag of enclosureTags) {
      const attrs = extractAttributes(tag);
      const url = attrs.url ?? '';
      const type = attrs.type ?? '';
      const medium = (attrs.medium ?? '').toLowerCase();

      if (isAudioMimeOrUrl(type) || isAudioMimeOrUrl(url) || medium === 'audio') {
        isAudioEnclosure = true;
      }
      if (!rawThumb && url && (tag.toLowerCase().includes('media:thumbnail') || medium === 'image' || isImageMimeOrUrl(type, url))) {
        rawThumb = url;
      }
    }

    if (!rawThumb && rawDesc) {
      const imgMatch = /<img[^>]+src=["']([^"']+)["']/i.exec(decodeHtmlEntities(rawDesc));
      if (imgMatch?.[1]) rawThumb = imgMatch[1];
    }
    if (!rawThumb && ytVideoId) {
      rawThumb = `https://i.ytimg.com/vi/${ytVideoId}/hqdefault.jpg`;
    }

    const thumbnailUrl = resolveOptionalThumbnail(rawThumb, params.feedUrl);
    if (!title) {
      parseWarnings.push('Missing article title');
    }

    samples.push({
      externalArticleId: rawGuid.slice(0, 240),
      originalUrl,
      canonicalUrl,
      title,
      description,
      thumbnailUrl,
      publishedAt,
      author,
      categoryRaw,
      keywordsRaw,
      articleSource,
      isAudioEnclosure,
      ytVideoId: ytVideoId || null,
      parseWarnings,
    });
  }

  return {
    detectedType,
    feedTitle: feedTitle || articleSource,
    feedDescription,
    errors: samples.length === 0 ? ['Feed parsed with 0 items.'] : [],
    samples,
  };
}

export function parseSitemapXml(params: {
  xml: string;
  sitemapUrl: string;
}): {
  isIndex: boolean;
  childSitemaps: string[];
  samples: ParsedFeedArticleSample[];
  errors: string[];
} {
  const xml = params.xml.trim();
  if (!/<urlset[\s>]/i.test(xml) && !/<sitemapindex[\s>]/i.test(xml)) {
    return {
      isIndex: false,
      childSitemaps: [],
      samples: [],
      errors: ['XML is not a valid sitemap <urlset> or <sitemapindex>.'],
    };
  }

  const host = new URL(params.sitemapUrl).hostname;
  if (/<sitemapindex[\s>]/i.test(xml)) {
    const childBlocks = extractAllBlocks(xml, 'sitemap');
    const childSitemaps: string[] = [];
    for (const block of childBlocks) {
      const loc = readFirstTagText(block, ['loc']);
      try {
        if (loc) childSitemaps.push(assertSafeExternalUrl(loc).toString());
      } catch {
        // Ignore unsafe child sitemap
      }
    }
    return {
      isIndex: true,
      childSitemaps,
      samples: [],
      errors: [],
    };
  }

  const urlBlocks = extractAllBlocks(xml, 'url');
  const samples: ParsedFeedArticleSample[] = [];
  for (const block of urlBlocks) {
    const loc = readFirstTagText(block, ['loc']);
    if (!loc) continue;
    let canonicalUrl = '';
    try {
      canonicalUrl = canonicalizeArticleUrl(loc);
    } catch {
      continue;
    }

    const newsTitle = readFirstTagText(block, ['news:title', 'title']);
    const fallbackSlugTitle = decodeURIComponent(
      new URL(canonicalUrl).pathname.split('/').filter(Boolean).pop() ?? ''
    )
      .replace(/[-_]+/g, ' ')
      .replace(/\.(html?|php|aspx)$/i, '')
      .trim();

    const title = stripHtmlToExcerpt(newsTitle || fallbackSlugTitle, 180);
    const pubRaw = readFirstTagText(block, ['news:publication_date', 'lastmod']);
    const publishedAt = parseTimestamp(pubRaw);
    const thumbRaw = readFirstTagText(block, ['image:loc']);
    const thumbnailUrl = resolveOptionalThumbnail(thumbRaw || null, params.sitemapUrl);

    const sitemapKeywords = stripHtmlToExcerpt(readFirstTagText(block, ['news:keywords']), 300) || null;
    samples.push({
      externalArticleId: canonicalUrl.slice(0, 240),
      originalUrl: loc,
      canonicalUrl,
      title,
      description: '',
      thumbnailUrl,
      publishedAt,
      author: null,
      categoryRaw: sitemapKeywords ? sitemapKeywords.slice(0, 60) : null,
      keywordsRaw: sitemapKeywords,
      articleSource: host,
      isAudioEnclosure: false,
      parseWarnings: newsTitle ? [] : ['Sitemap entry lacks <news:title>; review metadata before publishing.'],
    });
  }

  return {
    isIndex: false,
    childSitemaps: [],
    samples,
    errors: samples.length === 0 ? ['Sitemap contained 0 valid URLs.'] : [],
  };
}

function readNestedValue(obj: unknown, pathExpr?: string): unknown {
  if (!obj || typeof obj !== 'object' || !pathExpr || !pathExpr.trim()) return undefined;
  const parts = pathExpr.split('.').filter(Boolean);
  let cursor: unknown = obj;
  for (const part of parts) {
    if (!cursor || typeof cursor !== 'object') return undefined;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  return cursor;
}

function extractJsonTextValue(value: unknown, depth = 0): string {
  if (value === null || value === undefined || depth > 4) return '';
  if (typeof value === 'string') {
    const cleaned = value.trim();
    return /^\[object Object\]$/i.test(cleaned) ? '' : cleaned;
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value
      .map((item) => extractJsonTextValue(item, depth + 1))
      .filter(Boolean)
      .join(', ');
  }
  if (typeof value === 'object') {
    const rec = value as Record<string, unknown>;
    const candidateKeys = [
      'rendered',
      '#text',
      'text',
      'value',
      'summary',
      'description',
      'excerpt',
      'content',
      'title',
      'headline',
      'name',
      'label',
      'source_url',
      'url',
      'href',
    ];
    for (const key of candidateKeys) {
      if (rec[key] !== undefined && rec[key] !== null) {
        const extracted = extractJsonTextValue(rec[key], depth + 1);
        if (extracted) return extracted;
      }
    }
  }
  return '';
}

export function parseJsonApiFeed(params: {
  jsonText: string;
  apiUrl: string;
  adapter?: SourceAdapterConfigInput;
}): {
  samples: ParsedFeedArticleSample[];
  errors: string[];
} {
  let parsed: unknown;
  try {
    parsed = JSON.parse(params.jsonText);
  } catch {
    return { samples: [], errors: ['API response is not valid JSON.'] };
  }

  const candidateList = params.adapter?.itemsPath
    ? readNestedValue(parsed, params.adapter.itemsPath)
    : Array.isArray(parsed)
      ? parsed
      : (parsed as Record<string, unknown>)?.items ??
        (parsed as Record<string, unknown>)?.articles ??
        (parsed as Record<string, unknown>)?.data ??
        (parsed as Record<string, unknown>)?.results;

  if (!Array.isArray(candidateList)) {
    return {
      samples: [],
      errors: ['Could not locate article array in JSON response. Configure "itemsPath" in API adapter.'],
    };
  }

  const cfg = params.adapter;
  const host = new URL(params.apiUrl).hostname;
  const samples: ParsedFeedArticleSample[] = [];

  for (const row of candidateList.slice(0, MAX_ITEMS_PER_PARSE)) {
    if (!row || typeof row !== 'object') continue;
    const rec = row as Record<string, unknown>;
    const rawUrl = extractJsonTextValue(
      readNestedValue(rec, cfg?.urlField) ?? rec.url ?? rec.link ?? rec.canonicalUrl ?? rec.guid
    );
    const title = stripHtmlToExcerpt(
      extractJsonTextValue(readNestedValue(rec, cfg?.titleField) ?? rec.title ?? rec.headline),
      180
    );
    const rawSummary =
      extractJsonTextValue(
        readNestedValue(rec, cfg?.summaryField) ??
          rec.description ??
          rec.summary ??
          rec.excerpt
      ) || extractJsonTextValue(rec.content);
    const description = stripHtmlToExcerpt(rawSummary, MAX_EXCERPT_CHARS);

    const pubRaw = extractJsonTextValue(
      readNestedValue(rec, cfg?.publishedAtField) ??
        rec.publishedAt ??
        rec.pubDate ??
        rec.date_gmt ??
        rec.date ??
        rec.modified_gmt ??
        rec.modified
    );
    const thumbCandidate =
      readNestedValue(rec, cfg?.thumbnailField) ??
      rec.thumbnailUrl ??
      rec.jetpack_featured_media_url ??
      readNestedValue(rec, '_embedded.wp:featuredmedia.0.source_url') ??
      rec.image ??
      rec.urlToImage;
    const thumbUrlStr = extractJsonTextValue(thumbCandidate) || null;

    const embeddedAuthor = readNestedValue(rec, '_embedded.author.0.name');
    const authorCandidate =
      readNestedValue(rec, cfg?.authorField) ??
      (typeof embeddedAuthor === 'string' && embeddedAuthor.trim() ? embeddedAuthor : rec.author);
    const authorStr =
      typeof authorCandidate === 'number' ? '' : extractJsonTextValue(authorCandidate);

    const wpTerms = readNestedValue(rec, '_embedded.wp:term');
    const categoryCandidate = readNestedValue(rec, cfg?.categoryField) ?? rec.category;
    const categoryText =
      typeof categoryCandidate === 'number' ? '' : extractJsonTextValue(categoryCandidate);

    const rawKeywordsCandidates = [
      categoryText,
      rec.tags,
      rec.keywords,
      rec.locality,
      rec.location,
      rec.localities,
      ...(Array.isArray(wpTerms) ? wpTerms.flat() : []),
    ]
      .flatMap((v) => (Array.isArray(v) ? v : v !== undefined && v !== null ? [v] : []))
      .map((v) => (typeof v === 'number' ? '' : stripHtmlToExcerpt(extractJsonTextValue(v), 80)))
      .filter(Boolean);
    const jsonKeywordsRaw =
      rawKeywordsCandidates.length > 0 ? Array.from(new Set(rawKeywordsCandidates)).join(', ').slice(0, 300) : null;

    let canonicalUrl = '';
    const parseWarnings: string[] = [];
    if (rawUrl) {
      try {
        canonicalUrl = canonicalizeArticleUrl(new URL(rawUrl, params.apiUrl).toString());
      } catch {
        parseWarnings.push('Invalid article URL');
      }
    } else {
      parseWarnings.push('Missing article URL');
    }
    const publishedAt = parseTimestamp(pubRaw);
    if (!publishedAt) parseWarnings.push('Invalid or missing publication timestamp');
    if (!title) parseWarnings.push('Missing title');

    samples.push({
      externalArticleId: String(rec.id ?? (canonicalUrl || title)).slice(0, 240),
      originalUrl: rawUrl,
      canonicalUrl,
      title,
      description,
      thumbnailUrl: resolveOptionalThumbnail(thumbUrlStr, params.apiUrl),
      publishedAt,
      author: authorStr ? stripHtmlToExcerpt(authorStr, 100) || null : null,
      categoryRaw: (categoryText ? stripHtmlToExcerpt(categoryText, 60) : null) ||
        (rawKeywordsCandidates[0]?.slice(0, 60) ?? null),
      keywordsRaw: jsonKeywordsRaw,
      articleSource: host,
      isAudioEnclosure: false,
      parseWarnings,
    });
  }

  return {
    samples,
    errors: samples.length === 0 ? ['JSON API returned 0 extractable articles.'] : [],
  };
}

export function extractHtmlAlternateFeeds(
  html: string,
  baseUrl: string
): Array<{ url: string; sourceType: 'rss' | 'atom'; title: string }> {
  const results: Array<{ url: string; sourceType: 'rss' | 'atom'; title: string }> = [];
  const seen = new Set<string>();
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];

  for (const tag of linkTags) {
    const attrs = extractAttributes(tag);
    const rel = (attrs.rel ?? '').toLowerCase();
    const type = (attrs.type ?? '').toLowerCase();
    const href = attrs.href ?? '';
    if (!href || !rel.includes('alternate')) continue;
    if (!type.includes('rss') && !type.includes('atom') && !type.includes('xml')) continue;
    try {
      const resolved = assertSafeExternalUrl(new URL(href, baseUrl).toString()).toString();
      if (seen.has(resolved)) continue;
      seen.add(resolved);
      results.push({
        url: resolved,
        sourceType: type.includes('atom') ? 'atom' : 'rss',
        title: attrs.title || '',
      });
    } catch {
      // Skip unsafe link targets
    }
  }
  return results;
}

export function extractHtmlArticleMetadata(
  html: string,
  pageUrl: string
): ParsedFeedArticleSample {
  const metas = html.match(/<meta\b[^>]*>/gi) ?? [];
  const metaMap = new Map<string, string>();
  for (const tag of metas) {
    const attrs = extractAttributes(tag);
    const key = (attrs.property || attrs.name || '').toLowerCase();
    const val = attrs.content || '';
    if (key && val && !metaMap.has(key)) {
      metaMap.set(key, val);
    }
  }

  let canonicalRaw = pageUrl;
  const linkTags = html.match(/<link\b[^>]*>/gi) ?? [];
  for (const tag of linkTags) {
    const attrs = extractAttributes(tag);
    if ((attrs.rel ?? '').toLowerCase() === 'canonical' && attrs.href) {
      canonicalRaw = attrs.href;
      break;
    }
  }

  const host = new URL(pageUrl).hostname;
  const rawTitle =
    metaMap.get('og:title') ||
    metaMap.get('twitter:title') ||
    readFirstTagText(html, ['title']);
  const rawDesc =
    metaMap.get('og:description') ||
    metaMap.get('description') ||
    metaMap.get('twitter:description') ||
    '';
  const rawPub =
    metaMap.get('article:published_time') ||
    metaMap.get('og:published_time') ||
    metaMap.get('pubdate') ||
    metaMap.get('date') ||
    '';
  const rawImage = metaMap.get('og:image') || metaMap.get('twitter:image') || null;
  const author = metaMap.get('author') || metaMap.get('article:author') || null;
  const categoryRaw = metaMap.get('article:section') || null;
  const htmlTagChunks: string[] = [];
  for (const tag of metas) {
    const attrs = extractAttributes(tag);
    const key = (attrs.property || attrs.name || '').toLowerCase();
    const val = attrs.content || '';
    if (
      val &&
      (key === 'keywords' ||
        key === 'news_keywords' ||
        key === 'article:tag' ||
        key === 'article:section')
    ) {
      htmlTagChunks.push(stripHtmlToExcerpt(val, 120));
    }
  }
  const htmlKeywordsRaw =
    htmlTagChunks.length > 0 ? Array.from(new Set(htmlTagChunks.filter(Boolean))).join(', ').slice(0, 300) : null;

  let canonicalUrl = '';
  const parseWarnings: string[] = [];
  try {
    const resolved = new URL(canonicalRaw, pageUrl).toString();
    canonicalUrl = canonicalizeArticleUrl(resolved);
  } catch {
    canonicalUrl = canonicalizeArticleUrl(pageUrl);
    parseWarnings.push('Canonical URL invalid; defaulted to submitted URL');
  }

  const publishedAt = parseTimestamp(rawPub);
  if (!publishedAt) {
    parseWarnings.push('No publication timestamp metadata found; admin verification recommended.');
  }

  return {
    externalArticleId: canonicalUrl.slice(0, 240),
    originalUrl: pageUrl,
    canonicalUrl,
    title: stripHtmlToExcerpt(rawTitle, 180),
    description: stripHtmlToExcerpt(rawDesc, MAX_EXCERPT_CHARS),
    thumbnailUrl: resolveOptionalThumbnail(rawImage, pageUrl),
    publishedAt,
    author: author ? stripHtmlToExcerpt(author, 100) : null,
    categoryRaw: categoryRaw ? stripHtmlToExcerpt(categoryRaw, 60) : null,
    keywordsRaw: htmlKeywordsRaw,
    articleSource: host,
    isAudioEnclosure: false,
    parseWarnings,
  };
}

/**
 * Fetches and tests any candidate news source (RSS, Atom, Sitemap, JSON API, or manual URL),
 * classifying podcast audio feeds separately from written news sources.
 */
export async function testExternalNewsSource(params: {
  feedUrl: string;
  sourceType?: WorkerSourceType;
  youtubeMode?: boolean;
  adapter?: SourceAdapterConfigInput;
  respectRobotsTxt?: boolean;
  userAgent?: string;
  fetcher?: typeof fetch;
  maxRetries?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  randomFn?: () => number;
}): Promise<FeedTestResult> {
  let targetUrl = params.feedUrl.trim();
  let resolvedSourceUrl: string | null = null;
  let directChannelId = extractYouTubeChannelIdFromInput(targetUrl);

  if (
    params.sourceType !== 'manual_url' &&
    params.sourceType !== 'api' &&
    (params.youtubeMode || isYouTubeChannelInput(targetUrl))
  ) {
    try {
      const resolvedYt = await resolveYouTubeChannelFeed({
        input: targetUrl,
        fetcher: params.fetcher,
        userAgent: params.userAgent,
        allowLinkedWebpageDiscovery: Boolean(params.youtubeMode),
        maxRetries: params.maxRetries,
        baseBackoffMs: params.baseBackoffMs,
        maxBackoffMs: params.maxBackoffMs,
        sleepFn: params.sleepFn,
        randomFn: params.randomFn,
      });
      targetUrl = resolvedYt.feedUrl;
      resolvedSourceUrl = resolvedYt.sourceUrl;
      if (resolvedYt.channelId) {
        directChannelId = resolvedYt.channelId;
      }
    } catch (err) {
      if (err instanceof PolicyError && (isTemporaryHttpStatus(err.status) || err.status === 502 || err.status === 504)) {
        return {
          sourceUrl: targetUrl,
          feedUrl: targetUrl,
          sourceType: params.sourceType ?? 'atom',
          contentClassification: isYouTubeChannelInput(targetUrl) ? 'video' : 'unknown',
          feedTitle: '',
          feedDescription: '',
          robotsAllowed: true,
          validStructure: false,
          failureCategory: 'temporary',
          httpStatus: err.status,
          responseTimeMs: null,
          retryAttempts: params.maxRetries ?? 2,
          retryable: true,
          channelIdValid: Boolean(directChannelId),
          errors: [err.message],
          warnings: [],
          samples: [],
        };
      }
      if (params.youtubeMode && err instanceof PolicyError) {
        return {
          sourceUrl: targetUrl,
          feedUrl: targetUrl,
          sourceType: params.sourceType ?? 'atom',
          contentClassification: 'unknown',
          feedTitle: '',
          feedDescription: '',
          robotsAllowed: true,
          validStructure: false,
          failureCategory: 'permanent',
          httpStatus: err.status,
          responseTimeMs: null,
          retryAttempts: 0,
          retryable: false,
          channelIdValid: false,
          errors: [err.message],
          warnings: [],
          samples: [],
        };
      }
      throw err;
    }
  }

  const safeUrl = assertSafeExternalUrl(targetUrl).toString();
  const skipRobotsForOfficialYouTubeFeed = isYouTubeFeedUrl(safeUrl);
  const robots =
    params.respectRobotsTxt === false || skipRobotsForOfficialYouTubeFeed
      ? { allowed: true, sitemaps: [] }
      : await checkRobotsTxtForUrl({
          targetUrl: safeUrl,
          fetcher: params.fetcher,
          userAgent: params.userAgent,
        });

  if (!robots.allowed) {
    return {
      sourceUrl: resolvedSourceUrl ?? safeUrl,
      feedUrl: safeUrl,
      sourceType: params.sourceType ?? 'rss',
      contentClassification: 'unknown',
      feedTitle: '',
      feedDescription: '',
      robotsAllowed: false,
      validStructure: false,
      failureCategory: 'permanent',
      httpStatus: null,
      responseTimeMs: null,
      retryAttempts: 0,
      retryable: false,
      errors: ['Access disallowed by publisher robots.txt policy.'],
      warnings: [],
      samples: [],
    };
  }

  const isJsonTarget = params.sourceType === 'api';
  const maxFeedBytes = isJsonTarget ? 4 * 1024 * 1024 : 3 * 1024 * 1024;
  const maxRetries = params.maxRetries ?? 2;
  let res: Awaited<ReturnType<typeof fetchBoundedExternalText>>;
  try {
    res = await fetchBoundedExternalText({
      url: safeUrl,
      fetcher: params.fetcher,
      maxBytes: maxFeedBytes,
      truncateOnLimit: !isJsonTarget,
      maxRetries,
      baseBackoffMs: params.baseBackoffMs,
      maxBackoffMs: params.maxBackoffMs,
      sleepFn: params.sleepFn,
      randomFn: params.randomFn,
      userAgent: params.userAgent,
      customHeaders: params.adapter?.customHeaders,
    });
  } catch (err) {
    if (
      err instanceof PolicyError &&
      (isTemporaryHttpStatus(err.status) || err.status === 502 || err.status === 504)
    ) {
      const channelIdValid = Boolean(
        directChannelId || extractYouTubeChannelIdFromInput(safeUrl)
      );
      console.warn(
        `[source-validation] temporary fetch exception status=${err.status} channelIdValid=${channelIdValid} retries=${maxRetries} url=${sanitizeUrlForLog(safeUrl)}`
      );
      return {
        sourceUrl: resolvedSourceUrl ?? safeUrl,
        feedUrl: safeUrl,
        sourceType: params.sourceType ?? (skipRobotsForOfficialYouTubeFeed ? 'atom' : 'rss'),
        contentClassification: skipRobotsForOfficialYouTubeFeed ? 'video' : 'unknown',
        feedTitle: '',
        feedDescription: '',
        robotsAllowed: true,
        validStructure: false,
        failureCategory: 'temporary',
        httpStatus: err.status,
        responseTimeMs: null,
        retryAttempts: maxRetries,
        retryable: true,
        channelIdValid,
        errors: [
          channelIdValid
            ? `YouTube channel ID (${directChannelId}) is valid, but YouTube RSS is temporarily unavailable (${err.message}). Please retry shortly.`
            : `Temporary fetch failure (${err.message}). Please retry shortly.`,
        ],
        warnings: [],
        samples: [],
      };
    }
    throw err;
  }

  // Parse feed/XML ONLY after receiving HTTP 200.
  if (res.status !== 200) {
    const temporary = isTemporaryHttpStatus(res.status);
    const channelIdValid = Boolean(
      directChannelId || extractYouTubeChannelIdFromInput(res.finalUrl || safeUrl)
    );
    const isYtTarget = skipRobotsForOfficialYouTubeFeed || isYouTubeFeedUrl(res.finalUrl);
    const failureCategory: ValidationFailureCategory = temporary ? 'temporary' : 'permanent';
    console.warn(
      `[source-validation] non-200 status=${res.status} category=${failureCategory} durationMs=${res.responseTimeMs} retries=${res.retryAttempts} channelIdValid=${channelIdValid} url=${sanitizeUrlForLog(res.finalUrl)}`
    );
    const errorMsg = temporary && isYtTarget && channelIdValid
      ? `YouTube channel ID (${directChannelId}) is valid, but YouTube RSS temporarily returned HTTP ${res.status} after ${res.retryAttempts} retry attempt(s) (${res.responseTimeMs}ms). Please retry shortly.`
      : temporary
        ? `Source temporarily returned HTTP ${res.status} after ${res.retryAttempts} retry attempt(s) (${res.responseTimeMs}ms). Please retry shortly.`
        : `Source returned HTTP ${res.status} (permanent error, ${res.responseTimeMs}ms).`;

    return {
      sourceUrl: resolvedSourceUrl ?? safeUrl,
      feedUrl: res.finalUrl,
      sourceType: params.sourceType ?? (isYtTarget ? 'atom' : 'rss'),
      contentClassification: isYtTarget ? 'video' : 'unknown',
      feedTitle: '',
      feedDescription: '',
      robotsAllowed: true,
      validStructure: false,
      failureCategory,
      httpStatus: res.status,
      responseTimeMs: res.responseTimeMs,
      retryAttempts: res.retryAttempts,
      retryable: temporary,
      channelIdValid,
      errors: [errorMsg],
      warnings: [],
      samples: [],
    };
  }

  if (params.sourceType === 'manual_url') {
    const sample = extractHtmlArticleMetadata(res.text, res.finalUrl);
    const validStructure = Boolean(sample.title && sample.canonicalUrl);
    return {
      sourceUrl: safeUrl,
      feedUrl: res.finalUrl,
      sourceType: 'manual_url',
      contentClassification: 'news_article',
      feedTitle: sample.title || new URL(res.finalUrl).hostname,
      feedDescription: sample.description,
      robotsAllowed: true,
      validStructure,
      failureCategory: validStructure ? 'none' : 'permanent',
      httpStatus: res.status,
      responseTimeMs: res.responseTimeMs,
      retryAttempts: res.retryAttempts,
      retryable: false,
      errors: validStructure ? [] : ['Could not extract article headline from target page.'],
      warnings: sample.parseWarnings,
      samples: validStructure ? [sample] : [],
    };
  }

  if (params.sourceType === 'api' || res.contentType.toLowerCase().includes('json')) {
    if (res.truncated) {
      throw new PolicyError(
        413,
        `JSON API response exceeded ${Math.round(maxFeedBytes / 1024)} KB size limit. Narrow it with query params like ?per_page=10&_fields=title,link,date_gmt,excerpt.`
      );
    }
    const parsedApi = parseJsonApiFeed({
      jsonText: res.text,
      apiUrl: res.finalUrl,
      adapter: params.adapter,
    });
    const host = new URL(res.finalUrl).hostname;
    const validStructure = parsedApi.errors.length === 0 && parsedApi.samples.length > 0;
    return {
      sourceUrl: safeUrl,
      feedUrl: res.finalUrl,
      sourceType: 'api',
      contentClassification: 'news_article',
      feedTitle: `${host} API`,
      feedDescription: 'JSON API News Adapter',
      robotsAllowed: true,
      validStructure,
      failureCategory: validStructure ? 'none' : 'permanent',
      httpStatus: res.status,
      responseTimeMs: res.responseTimeMs,
      retryAttempts: res.retryAttempts,
      retryable: false,
      errors: parsedApi.errors,
      warnings: [],
      samples: parsedApi.samples,
    };
  }

  const trimmed = res.text.trim();
  if (
    params.sourceType === 'sitemap' ||
    /<(urlset|sitemapindex)[\s>]/i.test(trimmed)
  ) {
    const parsedSitemap = parseSitemapXml({ xml: trimmed, sitemapUrl: res.finalUrl });
    let samples = parsedSitemap.samples;
    const warnings: string[] = [];

    if (parsedSitemap.isIndex && parsedSitemap.childSitemaps.length > 0) {
      const prioritized = [
        ...parsedSitemap.childSitemaps.filter((u) => /news|post|article/i.test(u)),
        ...parsedSitemap.childSitemaps.filter((u) => !/news|post|article/i.test(u)),
      ].slice(0, 2);

      for (const childUrl of prioritized) {
        try {
          const childRes = await fetchBoundedExternalText({
            url: childUrl,
            fetcher: params.fetcher,
            maxBytes: maxFeedBytes,
            truncateOnLimit: true,
            maxRetries: 1,
            sleepFn: params.sleepFn,
            userAgent: params.userAgent,
          });
          if (childRes.status === 200) {
            const childParsed = parseSitemapXml({ xml: childRes.text, sitemapUrl: childRes.finalUrl });
            samples = [...samples, ...childParsed.samples].slice(0, MAX_ITEMS_PER_PARSE);
          }
        } catch {
          warnings.push(`Failed reading child sitemap: ${childUrl}`);
        }
      }
    }

    const validStructure = parsedSitemap.errors.length === 0 && samples.length > 0;
    return {
      sourceUrl: safeUrl,
      feedUrl: res.finalUrl,
      sourceType: 'sitemap',
      contentClassification: 'news_article',
      feedTitle: `${new URL(res.finalUrl).hostname} Sitemap`,
      feedDescription: 'XML Sitemap article discovery',
      robotsAllowed: true,
      validStructure,
      failureCategory: validStructure ? 'none' : 'permanent',
      httpStatus: res.status,
      responseTimeMs: res.responseTimeMs,
      retryAttempts: res.retryAttempts,
      retryable: false,
      errors: parsedSitemap.errors,
      warnings: res.truncated
        ? [
            ...warnings,
            `Sitemap exceeded ${Math.round(maxFeedBytes / 1024)} KB; parsed the top entries cleanly.`,
          ]
        : warnings,
      samples,
    };
  }

  // RSS / Atom feed parse + podcast distinction (HTTP 200 confirmed)
  const parsedFeed = parseRssOrAtomFeed({
    xml: trimmed,
    feedUrl: res.finalUrl,
    publisherHost: new URL(res.finalUrl).hostname,
  });

  const classified = classifyFeedSource({
    feedUrl: res.finalUrl,
    title: parsedFeed.feedTitle,
    description: parsedFeed.feedDescription,
    rawXml: trimmed,
    detectedType: parsedFeed.detectedType,
    samples: parsedFeed.samples,
  });

  const validStructure = parsedFeed.errors.length === 0 && parsedFeed.samples.length > 0;
  const channelIdValid = Boolean(
    directChannelId || extractYouTubeChannelIdFromInput(res.finalUrl || safeUrl)
  );
  return {
    sourceUrl: resolvedSourceUrl ?? safeUrl,
    feedUrl: res.finalUrl,
    sourceType: classified.sourceType,
    contentClassification: classified.contentClassification,
    feedTitle: parsedFeed.feedTitle,
    feedDescription: parsedFeed.feedDescription,
    robotsAllowed: true,
    validStructure,
    failureCategory: validStructure ? 'none' : 'permanent',
    httpStatus: res.status,
    responseTimeMs: res.responseTimeMs,
    retryAttempts: res.retryAttempts,
    retryable: false,
    channelIdValid,
    errors: parsedFeed.errors,
    warnings: res.truncated
      ? [
          ...classified.warnings,
          `Feed exceeded ${Math.round(maxFeedBytes / 1024)} KB; parsed the latest entries from the top of the feed.`,
        ]
      : classified.warnings,
    samples: parsedFeed.samples,
  };
}

/**
 * Discovers candidate RSS, Atom, and Sitemap sources starting from a publisher's website URL.
 * Reachable sources are returned with discoveryStatus = 'detected' or 'tested' (never auto-verified).
 */
export async function discoverPublisherSources(params: {
  websiteUrl: string;
  respectRobotsTxt?: boolean;
  userAgent?: string;
  fetcher?: typeof fetch;
}): Promise<{
  websiteUrl: string;
  robotsAllowed: boolean;
  sources: DiscoveredSourceCandidate[];
}> {
  if (isYouTubeChannelInput(params.websiteUrl)) {
    const resolved = await resolveYouTubeChannelFeed({
      input: params.websiteUrl,
      fetcher: params.fetcher,
      userAgent: params.userAgent,
    });
    const tested = await testExternalNewsSource({
      feedUrl: resolved.feedUrl,
      sourceType: 'atom',
      respectRobotsTxt: params.respectRobotsTxt,
      userAgent: params.userAgent,
      fetcher: params.fetcher,
    });
    return {
      websiteUrl: resolved.sourceUrl,
      robotsAllowed: true,
      sources: [
        {
          sourceUrl: resolved.sourceUrl,
          feedUrl: tested.feedUrl || resolved.feedUrl,
          sourceType: 'atom',
          contentClassification: 'video',
          title: tested.feedTitle || 'YouTube Channel',
          description: tested.feedDescription,
          discoveryStatus: tested.validStructure ? 'detected' : 'error',
          lastTestedAt: Date.now(),
          robotsAllowed: true,
          warnings: tested.warnings,
          sampleCount: tested.samples.length,
        },
      ],
    };
  }

  const parsedHome = assertSafeExternalUrl(params.websiteUrl);
  const homeUrl = parsedHome.toString();
  const origin = `${parsedHome.protocol}//${parsedHome.host}`;
  const fetcher = params.fetcher ?? fetch;
  const robotsCache = new Map<string, string>();

  const robots = params.respectRobotsTxt === false
    ? { allowed: true, sitemaps: [] }
    : await checkRobotsTxtForUrl({
        targetUrl: homeUrl,
        fetcher,
        userAgent: params.userAgent,
        cache: robotsCache,
      });

  if (!robots.allowed) {
    throw new PolicyError(403, 'Publisher website disallows crawling in robots.txt.');
  }

  const candidateMap = new Map<string, { type?: WorkerSourceType; title?: string }>();
  for (const sm of robots.sitemaps.slice(0, 4)) {
    candidateMap.set(sm, { type: 'sitemap', title: 'Declared in robots.txt' });
  }

  try {
    const homeRes = await fetchBoundedExternalText({
      url: homeUrl,
      fetcher,
      maxBytes: 1024 * 1024,
      timeoutMs: 8_000,
      userAgent: params.userAgent,
    });
    if (homeRes.status >= 200 && homeRes.status < 300) {
      const altFeeds = extractHtmlAlternateFeeds(homeRes.text, homeRes.finalUrl);
      for (const feed of altFeeds) {
        candidateMap.set(feed.url, { type: feed.sourceType, title: feed.title });
      }
    }
  } catch {
    // Homepage optional if common endpoints exist
  }

  const commonPaths: Array<{ path: string; type: WorkerSourceType }> = [
    { path: '/feed', type: 'rss' },
    { path: '/rss', type: 'rss' },
    { path: '/rss.xml', type: 'rss' },
    { path: '/atom.xml', type: 'atom' },
    { path: '/news-sitemap.xml', type: 'sitemap' },
    { path: '/sitemap.xml', type: 'sitemap' },
  ];

  for (const probe of commonPaths) {
    const candidateUrl = `${origin}${probe.path}`;
    if (!candidateMap.has(candidateUrl) && candidateMap.size < 10) {
      candidateMap.set(candidateUrl, { type: probe.type });
    }
  }

  const testedSources: DiscoveredSourceCandidate[] = [];
  const entries = Array.from(candidateMap.entries()).slice(0, 8);
  const results = await Promise.allSettled(
    entries.map(([candidateUrl, meta]) =>
      testExternalNewsSource({
        feedUrl: candidateUrl,
        sourceType: meta.type,
        respectRobotsTxt: params.respectRobotsTxt,
        userAgent: params.userAgent,
        fetcher,
      })
    )
  );

  const now = Date.now();
  results.forEach((result, idx) => {
    const [candidateUrl, meta] = entries[idx]!;
    if (result.status !== 'fulfilled') return;
    const tested = result.value;
    if (!tested.validStructure && tested.errors.length > 0 && tested.samples.length === 0) {
      return;
    }

    testedSources.push({
      sourceUrl: homeUrl,
      feedUrl: tested.feedUrl || candidateUrl,
      sourceType: tested.sourceType,
      contentClassification: tested.contentClassification,
      title: tested.feedTitle || meta.title || candidateUrl,
      description: tested.feedDescription,
      discoveryStatus: tested.validStructure ? 'detected' : 'error',
      lastTestedAt: now,
      robotsAllowed: tested.robotsAllowed,
      warnings: tested.warnings,
      sampleCount: tested.samples.length,
    });
  });

  // Deduplicate by resolved final feedUrl
  const uniqueByFeedUrl = new Map<string, DiscoveredSourceCandidate>();
  for (const s of testedSources) {
    if (!uniqueByFeedUrl.has(s.feedUrl)) {
      uniqueByFeedUrl.set(s.feedUrl, s);
    }
  }

  return {
    websiteUrl: homeUrl,
    robotsAllowed: true,
    sources: Array.from(uniqueByFeedUrl.values()),
  };
}
