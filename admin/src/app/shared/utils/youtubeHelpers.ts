const YOUTUBE_CHANNEL_ID_RE = /^UC[A-Za-z0-9_-]{20,30}$/;
const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

/**
 * Normalizes a YouTube channel ID (`UC...`), channel URL, or YouTube RSS feed URL.
 * Returns null for non-channel URLs such as `@handle` or custom slugs that require HTML lookup.
 */
export function extractYouTubeChannelIdFromInput(input: string): string | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (YOUTUBE_CHANNEL_ID_RE.test(raw)) {
    return raw;
  }

  let parsed: URL;
  try {
    parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }

  const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
  if (host !== 'youtube.com') return null;

  const queryChannelId = parsed.searchParams.get('channel_id')?.trim();
  if (queryChannelId && YOUTUBE_CHANNEL_ID_RE.test(queryChannelId)) {
    return queryChannelId;
  }

  const channelMatch = /^\/channel\/(UC[A-Za-z0-9_-]{20,30})(?:\/|$)/i.exec(parsed.pathname);
  if (channelMatch?.[1] && YOUTUBE_CHANNEL_ID_RE.test(channelMatch[1])) {
    return channelMatch[1];
  }

  return null;
}

export function buildYouTubeChannelFeedUrl(channelId: string): string {
  return `https://www.youtube.com/feeds/videos.xml?channel_id=${encodeURIComponent(channelId.trim())}`;
}

export function buildYouTubeChannelUrl(channelId: string): string {
  return `https://www.youtube.com/channel/${encodeURIComponent(channelId.trim())}`;
}

export function normalizeYouTubeUserOrHandleInput(input: string): string | null {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (YOUTUBE_CHANNEL_ID_RE.test(raw)) {
    return buildYouTubeChannelUrl(raw);
  }
  if (/^@[A-Za-z0-9._-]{3,50}$/.test(raw)) {
    return `https://www.youtube.com/${raw}`;
  }
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    if (host === 'youtube.com' || host === 'youtu.be') {
      return `https://www.youtube.com${parsed.pathname}${parsed.search}`;
    }
  } catch {
    return null;
  }
  return null;
}

export function isYouTubeFeedUrl(url: string | null | undefined): boolean {
  const raw = String(url ?? '').trim();
  if (!raw) return false;
  try {
    const parsed = new URL(raw);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '');
    return host === 'youtube.com' && parsed.pathname.toLowerCase().startsWith('/feeds/videos.xml');
  } catch {
    return false;
  }
}

export function isYouTubeSourceUrlOrInput(input: string | null | undefined): boolean {
  const raw = String(input ?? '').trim();
  if (!raw) return false;
  if (YOUTUBE_CHANNEL_ID_RE.test(raw) || /^@[A-Za-z0-9._-]{3,50}$/.test(raw)) {
    return true;
  }
  try {
    const parsed = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    const host = parsed.hostname.toLowerCase().replace(/^www\./, '').replace(/^m\./, '');
    return host === 'youtube.com' || host === 'youtu.be';
  } catch {
    return false;
  }
}

export function extractYouTubeVideoId(urlOrId: string | null | undefined): string | null {
  const raw = String(urlOrId ?? '').trim();
  if (!raw) return null;
  if (YOUTUBE_VIDEO_ID_RE.test(raw)) {
    return raw;
  }

  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    return null;
  }

  const host = parsed.hostname
    .toLowerCase()
    .replace(/^www\./, '')
    .replace(/^m\./, '');

  if (host === 'youtu.be') {
    const seg = parsed.pathname.split('/').filter(Boolean)[0] ?? '';
    return YOUTUBE_VIDEO_ID_RE.test(seg) ? seg : null;
  }

  if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    const vParam = parsed.searchParams.get('v')?.trim() ?? '';
    if (YOUTUBE_VIDEO_ID_RE.test(vParam)) {
      return vParam;
    }
    const segs = parsed.pathname.split('/').filter(Boolean);
    if (
      segs.length >= 2 &&
      (segs[0] === 'shorts' || segs[0] === 'embed' || segs[0] === 'live' || segs[0] === 'v') &&
      YOUTUBE_VIDEO_ID_RE.test(segs[1] ?? '')
    ) {
      return segs[1]!;
    }
  }

  return null;
}

export function buildYouTubeThumbnailUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`;
}

export function buildYouTubeWatchUrl(videoId: string): string {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function resolveYouTubeWatchUrl(urlOrId: string | null | undefined): string | null {
  const ytId = extractYouTubeVideoId(urlOrId);
  if (ytId) {
    return buildYouTubeWatchUrl(ytId);
  }
  const raw = String(urlOrId ?? '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    return parsed.protocol === 'https:' || parsed.protocol === 'http:' ? raw : null;
  } catch {
    return null;
  }
}

export function buildYouTubeEmbedUrl(
  videoId: string,
  options?: { autoplay?: boolean }
): string {
  const params = new URLSearchParams({
    rel: '0',
    playsinline: '1',
    modestbranding: '1',
  });
  if (options?.autoplay) {
    params.set('autoplay', '1');
  }
  return `https://www.youtube.com/embed/${videoId}?${params.toString()}`;
}

export function isYouTubeSourceRecord(
  source: {
    feedUrl?: string | null;
    sourceUrl?: string | null;
    originalUrl?: string | null;
    canonicalUrl?: string | null;
    contentClassification?: string | null;
  } | null | undefined
): boolean {
  if (!source) return false;
  if (source.contentClassification === 'video') return true;
  if (isYouTubeFeedUrl(source.feedUrl)) return true;
  if (isYouTubeSourceUrlOrInput(source.feedUrl) || isYouTubeSourceUrlOrInput(source.sourceUrl)) {
    return true;
  }
  return Boolean(
    extractYouTubeVideoId(source.originalUrl || source.canonicalUrl || source.sourceUrl)
  );
}
