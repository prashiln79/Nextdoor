import { PolicyError } from './mediaPolicy';
import { assertSafeExternalUrl } from './urlSecurity';

export type GeminiDiscoveryCollector =
  | 'auto'
  | 'local_faves'
  | 'events'
  | 'public_info'
  | 'cms_content'
  | 'marketplace'
  | 'news';

export type GeminiLocalityMode = 'strict' | 'nearby' | 'district';
export type GeminiEvidenceMode =
  | 'original_required'
  | 'official_preferred'
  | 'allow_secondary';
export type GeminiVerificationStatus =
  | 'verified'
  | 'needs_review'
  | 'low_confidence'
  | 'rejected';

export interface CandidateVerification {
  title: string;
  collector: string;
  url: string | null;
  score: number;
  status: GeminiVerificationStatus;
  reasons: string[];
  sourceReachable: boolean | null;
  localityConfirmed: boolean | null;
}

export interface GeminiDiscoveryStageCounts {
  returned: number;
  parsed: number;
  validUrl: number;
  passedScore: number;
  notDuplicate: number;
}

export interface GeminiDiscoveryResult {
  jsonText: string;
  parsed: unknown;
  model: string;
  grounded: boolean;
  fallbackFromGrounded?: boolean;
  groundingSources: Array<{ title: string; url: string }>;
  stageCounts: GeminiDiscoveryStageCounts;
  verification: CandidateVerification[];
  verificationSummary: {
    total: number;
    verified: number;
    needsReview: number;
    lowConfidence: number;
    rejected: number;
  };
}

const SYSTEM_PROMPT = `You are a structured data extraction and research assistant for Goa Connect (Goa, India).
Your job is to output STRICT, VALID JSON matching Goa Connect's Data Discovery multi-collector bundle format.
Return ONLY raw JSON (no markdown commentary outside the JSON).

Top-level format:
{
  "local_faves": [...],
  "events": [...],
  "public_info": [...],
  "cms_content": [...],
  "marketplace": [...],
  "news": [...]
}

Include ONLY the collector key(s) relevant to the user's request (or the requested targetCollector).

Collector schemas:
1. "local_faves": { "collector": "local_faves", "name": string, "category": "restaurants"|"hotels"|"shops"|"electricians"|"plumbers"|"mechanics"|"healthcare"|"travel_operators"|"local_professionals"|"home_services"|"beaches"|"parks_zoos"|"heritage_landmarks"|"museums_culture"|"public_services", "localityId": string, "address": string, "description": string, "openingHours": string?, "contactPhone": string?, "websiteUrl": string?, "services": string[] }
2. "events": { "collector": "events", "name": string, "category": "festivals"|"music"|"community"|"workshops"|"sports"|"food"|"exhibitions", "recurrencePattern": "one_time"|"annual_fixed"|"annual_lunar", "typicalMonth": 1-12, "startDateIso": "YYYY-MM-DD", "localityId": string, "venue": string, "description": string }
3. "public_info": { "collector": "public_info", "contentType": "official_notice"|"service_update"|"public_alert"|"community_update", "title": string, "summary": string, "body": string, "localityId": string, "mappedFeedCategory": "government"|"infrastructure"|"roads"|"education"|"health"|"global_emergency", "department": string, "referenceNumber": string?, "helpline": string?, "severity": "advisory"|"warning"|"emergency"? }
4. "cms_content": { "collector": "cms_content", "contentType": "local_guide"|"editorial_original", "title": string, "summary": string, "body": string, "localityId": string, "mappedFeedCategory": "tourism"|"food"|"environment"|"events"|"local_news", "sourceAttribution": string?, "sourceUrl": string?, "language": "en" }
5. "marketplace": { "collector": "marketplace", "title": string, "description": string, "category": "furniture"|"electronics"|"vehicles"|"books"|"clothing"|"home_garden"|"sports"|"other", "priceInr": number, "condition": "new"|"like_new"|"good"|"fair", "localityId": string }
6. "news": { "collector": "news", "headline": string, "excerpt": string, "sourceUrl": "https://...", "sourceName": string, "category": "goa_news"|"local_news"|"government"|"infrastructure"|"roads"|"education"|"health"|"tourism"|"food"|"environment"|"business"|"agriculture"|"sports"|"events"|"global_emergency", "localityId": string, "sourcePublishedAt": "ISO-8601 string", "isBreaking": false }

Common canonical Goa localityIds:
- All Goa: "loc_in_ga"
- North Goa: "loc_in_ga_ng", Panaji: "loc_in_ga_ng_panaji", Mapusa: "loc_in_ga_ng_mapusa", Calangute: "loc_in_ga_ng_calangute", Porvorim: "loc_in_ga_ng_porvorim", Pernem: "loc_in_ga_ng_pernem"
- South Goa: "loc_in_ga_sg", Margao: "loc_in_ga_sg_margao", Ponda: "loc_in_ga_sg_ponda", Vasco: "loc_in_ga_sg_vasco", Canacona: "loc_in_ga_sg_canacona", Agonda: "loc_in_ga_sg_canacona_agonda"

Rules:
- NEVER invent fake URLs, fake image URLs, fake phone numbers, or fake official reference numbers. Omit optional fields if unknown.
- Include "thumbnailUrl" (or "coverUrl" for local_faves) ONLY if a real verified http(s) image URL is present.
- Keep descriptions accurate, concise, and useful for Goa residents.
- Default "isBreaking" to false unless explicitly verified urgent breaking news.
- Return at most 15 items total per request.`;

function stripJsonCodeFence(raw: string): string {
  const trimmed = raw.trim();
  const match = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed);
  if (match && match[1]) return match[1].trim();
  const firstBrace = trimmed.indexOf('{');
  const firstBracket = trimmed.indexOf('[');
  const start =
    firstBrace >= 0 && firstBracket >= 0
      ? Math.min(firstBrace, firstBracket)
      : Math.max(firstBrace, firstBracket);
  if (start > 0) {
    const slice = trimmed.slice(start);
    const lastBrace = slice.lastIndexOf('}');
    const lastBracket = slice.lastIndexOf(']');
    const end = Math.max(lastBrace, lastBracket);
    if (end >= 0) return slice.slice(0, end + 1).trim();
  }
  return trimmed;
}

function isPublicHttpUrl(raw: string): boolean {
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') return false;
    const h = u.hostname.toLowerCase();
    if (
      h === 'localhost' ||
      h === '127.0.0.1' ||
      h === '0.0.0.0' ||
      h.endsWith('.local') ||
      /^10\./.test(h) ||
      /^192\.168\./.test(h) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(h)
    ) {
      return false;
    }
    return true;
  } catch {
    return false;
  }
}

function extractOgImageUrl(html: string, baseUrl: string): string | null {
  const patterns = [
    /<meta[^>]+property=["']og:image(?::secure_url)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+property=["']og:image(?::secure_url)?["']/i,
    /<meta[^>]+name=["']twitter:image(?::src)?["'][^>]+content=["']([^"']+)["']/i,
    /<meta[^>]+content=["']([^"']+)["'][^>]+name=["']twitter:image(?::src)?["']/i,
  ];
  for (const re of patterns) {
    const match = re.exec(html);
    if (match && match[1]) {
      const raw = match[1].trim().replace(/&amp;/g, '&');
      try {
        const resolved = new URL(raw, baseUrl).toString();
        if (isPublicHttpUrl(resolved)) return resolved;
      } catch {
        // skip invalid image URL
      }
    }
  }
  return null;
}

function extractPageTitle(html: string): string {
  const match = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);
  return match && match[1] ? match[1].replace(/\s+/g, ' ').trim() : '';
}

function htmlToReadableText(html: string, maxChars = 8000): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<\/?(?:p|div|li|tr|br|h[1-6]|section|article|header|footer|td|th)[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/[ \t]+/g, ' ')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
    .slice(0, maxChars);
}

async function fetchSafeExternalHtml(
  rawUrl: string,
  timeoutMs = 5000,
  maxRedirects = 3
): Promise<{ finalUrl: string; html: string } | null> {
  let currentUrl = rawUrl.trim();
  for (let hop = 0; hop <= maxRedirects; hop++) {
    let parsed: URL;
    try {
      parsed = assertSafeExternalUrl(currentUrl);
    } catch {
      return null;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let res: Response;
    try {
      res = await fetch(parsed.toString(), {
        method: 'GET',
        redirect: 'manual',
        headers: {
          'User-Agent': 'GoaConnectDiscovery/1.0',
          Accept: 'text/html,application/xhtml+xml,text/plain;q=0.9,*/*;q=0.5',
        },
        signal: controller.signal,
      });
    } finally {
      clearTimeout(timer);
    }
    if (res.status >= 300 && res.status < 400) {
      const location = res.headers.get('location');
      if (!location || hop === maxRedirects) return null;
      currentUrl = new URL(location, parsed.toString()).toString();
      continue;
    }
    if (!res.ok) return null;
    const raw = await res.text().catch(() => '');
    return { finalUrl: parsed.toString(), html: raw.slice(0, 120_000) };
  }
  return null;
}

async function fetchProvidedSourcePage(rawUrl: string): Promise<{
  url: string;
  title: string;
  text: string;
  imageUrl: string | null;
} | null> {
  try {
    const fetched = await fetchSafeExternalHtml(rawUrl, 5000, 3);
    if (!fetched) return null;
    const text = htmlToReadableText(fetched.html, 8000);
    if (text.length < 40) return null;
    return {
      url: fetched.finalUrl,
      title: extractPageTitle(fetched.html) || fetched.finalUrl,
      text,
      imageUrl: extractOgImageUrl(fetched.html, fetched.finalUrl),
    };
  } catch {
    return null;
  }
}

async function fetchWikipediaImageUrl(placeName: string): Promise<string | null> {
  const clean = placeName.trim();
  if (clean.length < 3) return null;
  const queryTitle = clean.replace(/\s+/g, '_');
  const tryUrl = async (title: string): Promise<string | null> => {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3000);
      const res = await fetch(
        `https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`,
        {
          headers: { 'User-Agent': 'GoaConnectDiscovery/1.0' },
          signal: controller.signal,
        }
      ).finally(() => clearTimeout(timer));
      if (!res.ok) return null;
      const data = (await res.json()) as {
        type?: string;
        description?: string;
        extract?: string;
        thumbnail?: { source?: string };
        originalimage?: { source?: string };
      };
      if (data.type === 'disambiguation') return null;
      const text = `${data.description ?? ''} ${data.extract ?? ''}`.toLowerCase();
      if (!text.includes('goa')) return null;
      const img = data.thumbnail?.source || data.originalimage?.source || '';
      return img && isPublicHttpUrl(img) ? img : null;
    } catch {
      return null;
    }
  };
  return (await tryUrl(queryTitle)) || (await tryUrl(`${queryTitle}_Goa`));
}

async function verifyCandidateSource(
  item: Record<string, unknown>,
  collector: string,
  localityHints: string[],
  minScore: number
): Promise<CandidateVerification> {
  const title = String(item.headline ?? item.title ?? item.name ?? 'Untitled').trim();
  const rawUrl = String(
    item.sourceUrl ?? item.canonicalUrl ?? item.websiteUrl ?? item.officialDocumentUrl ?? ''
  ).trim();
  const validUrl = rawUrl && isPublicHttpUrl(rawUrl) ? rawUrl : null;
  const reasons: string[] = [];

  let sourceScore = 0;
  let sourceReachable: boolean | null = null;
  let localityConfirmed: boolean | null = null;
  let pageText = '';

  if (!validUrl) {
    if (collector === 'news' || collector === 'public_info') {
      reasons.push('Missing valid original source URL (mandatory)');
    } else {
      sourceScore = 10;
      reasons.push('No external URL provided');
    }
  } else {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3500);
      const res = await fetch(validUrl, {
        method: 'GET',
        redirect: 'follow',
        headers: { 'User-Agent': 'GoaConnectVerifier/1.0' },
        signal: controller.signal,
      }).finally(() => clearTimeout(timer));
      sourceReachable = res.ok;
      if (res.ok) {
        sourceScore = 30;
        const snippet = await res.text().catch(() => '');
        const rawHtml = snippet.slice(0, 60_000);
        pageText = rawHtml.toLowerCase();
        // Auto-extract real og:image / twitter:image from the fetched source page (0 extra requests)
        const existingImg = String(item.thumbnailUrl ?? item.coverUrl ?? item.imageUrl ?? '').trim();
        if (!existingImg || !isPublicHttpUrl(existingImg)) {
          const foundImg = extractOgImageUrl(rawHtml, validUrl);
          if (foundImg) {
            if (collector === 'local_faves') {
              item.coverUrl = foundImg;
            } else {
              item.thumbnailUrl = foundImg;
            }
          }
        }
      } else {
        sourceScore = 8;
        reasons.push(`Source returned HTTP ${res.status}`);
      }
    } catch {
      sourceReachable = false;
      sourceScore = 10;
      reasons.push('Source page could not be fetched (needs review)');
    }
  }

  // Fallback: fetch a real Wikimedia Commons image for Goa landmarks/places when og:image is missing
  const currentImg = String(item.thumbnailUrl ?? item.coverUrl ?? item.imageUrl ?? '').trim();
  if (
    (!currentImg || !isPublicHttpUrl(currentImg)) &&
    (collector === 'local_faves' || collector === 'cms_content' || collector === 'events') &&
    title &&
    title !== 'Untitled'
  ) {
    const wikiImg = await fetchWikipediaImageUrl(title);
    if (wikiImg) {
      if (collector === 'local_faves') {
        item.coverUrl = wikiImg;
      } else {
        item.thumbnailUrl = wikiImg;
      }
    }
  }

  // Locality relevance (0..25)
  const itemText = JSON.stringify(item).toLowerCase();
  const hints = localityHints.map((h) => h.trim().toLowerCase()).filter(Boolean);
  let localityScore = 10;
  if (hints.length === 0 || hints.includes('goa')) {
    localityScore = 20;
  } else {
    const matchedInPage = pageText && hints.some((h) => pageText.includes(h));
    const matchedInItem = hints.some((h) => itemText.includes(h));
    if (matchedInPage) {
      localityScore = 25;
      localityConfirmed = true;
    } else if (matchedInItem) {
      localityScore = 18;
      localityConfirmed = false;
      if (pageText) reasons.push('Locality mentioned in summary, not confirmed on source page');
    } else {
      localityScore = 5;
      localityConfirmed = false;
      reasons.push('Target locality not confirmed in candidate data');
    }
  }

  // Date & freshness (0..20)
  const dateField =
    item.sourcePublishedAt ?? item.publishedAt ?? item.startDateIso ?? item.noticeDate;
  let dateScore = 0;
  let expired = false;
  if (dateField) {
    const ts = typeof dateField === 'number' ? dateField : Date.parse(String(dateField));
    if (!Number.isNaN(ts)) {
      if (collector === 'events' && ts < Date.now() - 86_400_000) {
        expired = true;
        reasons.push('Event date is in the past');
      } else {
        dateScore = 20;
      }
    } else {
      dateScore = 8;
      reasons.push('Unparseable date field');
    }
  } else if (collector === 'local_faves' || collector === 'cms_content') {
    dateScore = 14;
  } else {
    dateScore = 5;
    reasons.push('Missing publication or event date');
  }

  // Content accuracy & collector evidence (0..15)
  const hasDesc = String(item.description ?? item.excerpt ?? item.summary ?? item.body ?? '').trim().length >= 25;
  const contentScore = hasDesc ? 15 : 6;
  if (!hasDesc) reasons.push('Description is too brief');

  // URL / duplicate baseline (0..10)
  const urlIntegrityScore = validUrl ? 10 : 4;
  const totalScore = Math.min(100, sourceScore + localityScore + dateScore + contentScore + urlIntegrityScore);

  // Mandatory checks cannot be overridden by a high score,
  // but low-score items are marked "needs_review" so admins see and review them instead of dropping them.
  let status: GeminiVerificationStatus;
  if (expired) {
    status = 'rejected';
  } else if (totalScore >= minScore && sourceReachable !== false && localityConfirmed !== false && (!(collector === 'news' || collector === 'public_info') || Boolean(validUrl))) {
    status = 'verified';
  } else {
    status = 'needs_review';
  }

  return {
    title,
    collector,
    url: validUrl,
    score: totalScore,
    status,
    reasons,
    sourceReachable,
    localityConfirmed,
  };
}

export async function runGeminiDataDiscovery(params: {
  apiKey: string | undefined;
  prompt: string;
  targetCollector?: GeminiDiscoveryCollector;
  useSearchGrounding?: boolean;
  sourceUrls?: string[];
  localityMode?: GeminiLocalityMode;
  localityId?: string;
  localityName?: string;
  talukaName?: string;
  districtName?: string;
  recency?: string;
  maxItems?: number;
  evidenceMode?: GeminiEvidenceMode;
  minQualityScore?: number;
}): Promise<GeminiDiscoveryResult> {
  const apiKey = params.apiKey?.trim();
  if (!apiKey) {
    throw new PolicyError(
      503,
      'Gemini API key is not configured on the Worker yet. Run: npx wrangler secret put GEMINI_API_KEY'
    );
  }

  const prompt = params.prompt.trim();
  if (prompt.length < 5) {
    throw new PolicyError(400, 'Please enter a descriptive prompt (at least 5 characters).');
  }
  if (prompt.length > 4000) {
    throw new PolicyError(400, 'Prompt is too long (maximum 4000 characters).');
  }

  const model = 'gemini-3.5-flash-lite';
  const collector = params.targetCollector ?? 'auto';
  const maxItems = Math.min(12, Math.max(1, Number(params.maxItems ?? 5)));
  const localityMode = params.localityMode ?? 'strict';
  const evidenceMode = params.evidenceMode ?? 'original_required';
  const minScore = Math.min(95, Math.max(40, Number(params.minQualityScore ?? 75)));

  const collectorRules: Record<GeminiDiscoveryCollector, string> = {
    auto: 'Include each collector key requested by the user (local_faves, events, public_info, cms_content, marketplace, news). If the user asks for all types or a full bundle, return a balanced multi-collector JSON object with relevant entries under each key and omit keys with no qualifying real items.',
    local_faves: 'Return ONLY real businesses/places/services with actual physical Goa location and operational evidence (address/website/phone if known).',
    events: 'Return ONLY upcoming Goa events with explicit startDateIso and venue. Exclude past or expired events.',
    public_info: 'Return ONLY official government notices, civic updates, or public advisories with issuing department and original sourceUrl.',
    cms_content: 'Return ONLY credible local guides/editorial stories with real location and supporting sourceUrl when available.',
    marketplace: 'Return ONLY genuinely available listings with realistic pricing and availability evidence.',
    news: 'Return ONLY real news articles or YouTube news videos with original sourceUrl, sourceName, and sourcePublishedAt date. Do NOT return publisher homepages as articles.',
  };

  const targetLocalityId = (params.localityId ?? '').trim() || 'loc_in_ga';
  const localityInstruction = params.localityName
    ? `Target locality: ${params.localityName} (canonical localityId: "${targetLocalityId}")${params.talukaName ? ` (Taluka: ${params.talukaName})` : ''}${params.districtName ? ` (District: ${params.districtName})` : ''}. Locality matching mode: ${localityMode.toUpperCase()}. Always use localityId "${targetLocalityId}" unless a more specific valid canonical Goa localityId is known — never leave localityId blank.`
    : `Target locality: Goa, India (canonical localityId: "${targetLocalityId}"). Never leave localityId blank.`;

  const recencyInstruction = params.recency
    ? `Timeframe / recency filter: ${params.recency}.`
    : '';

  const evidenceInstruction =
    evidenceMode === 'original_required'
      ? 'Original source page URL is mandatory for each item. Skip any candidate without a real, verifiable URL.'
      : evidenceMode === 'official_preferred'
        ? 'Prefer official government or primary source URLs over third-party blogs.'
        : 'Credible secondary sources are allowed when primary URLs are unavailable.';

  const userContent = [
    collector === 'auto'
      ? 'Target collector: "auto" — include every collector key requested (single collector or multi-collector JSON bundle).'
      : `Target collector: "${collector}". Return a JSON bundle with ONLY the "${collector}" key.`,
    `Maximum items: ${maxItems}. Return FEWER items if fewer than ${maxItems} genuinely qualify. NEVER pad or fabricate entries.`,
    localityInstruction,
    ...(recencyInstruction ? [recencyInstruction] : []),
    evidenceInstruction,
    `Collector validation rule: ${collectorRules[collector]}`,
    '',
    'Request:',
    prompt,
  ].join('\n');

  const extractGroundingSources = (
    metadata:
      | {
          groundingChunks?: Array<{ web?: { title?: string; uri?: string } }>;
          webSearchQueries?: string[];
        }
      | undefined,
    limit = 25
  ): Array<{ title: string; url: string }> => {
    const out: Array<{ title: string; url: string }> = [];
    const seen = new Set<string>();
    for (const chunk of metadata?.groundingChunks ?? []) {
      const uri = chunk.web?.uri?.trim();
      if (!uri || !isPublicHttpUrl(uri) || seen.has(uri)) continue;
      seen.add(uri);
      out.push({
        title: chunk.web?.title?.trim() || uri,
        url: uri,
      });
      if (out.length >= limit) break;
    }
    return out;
  };

  const invokeGeminiCall = async (opts: {
    systemText: string;
    textPrompt: string;
    withSearch: boolean;
    jsonMode: boolean;
    temperature?: number;
    label: string;
  }) => {
    const body: Record<string, unknown> = {
      system_instruction: { parts: [{ text: opts.systemText }] },
      contents: [{ role: 'user', parts: [{ text: opts.textPrompt }] }],
      generationConfig: {
        temperature: opts.temperature ?? 0.2,
        ...(opts.jsonMode ? { responseMimeType: 'application/json' } : {}),
      },
      ...(opts.withSearch ? { tools: [{ google_search: {} }] } : {}),
    };

    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(
      apiKey
    )}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Gemini API failed (${res.status}): ${errText.slice(0, 240)}`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
        groundingMetadata?: {
          groundingChunks?: Array<{ web?: { title?: string; uri?: string } }>;
          webSearchQueries?: string[];
        };
      }>;
    };
    const cand = json.candidates?.[0];
    const text = (cand?.content?.parts ?? [])
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('\n')
      .trim();

    // Structured debug logging: final prompt, raw Gemini response, grounding metadata
    console.log(
      `[geminiDiscovery:${opts.label}]`,
      JSON.stringify({
        model,
        withSearch: opts.withSearch,
        jsonMode: opts.jsonMode,
        finalPrompt: opts.textPrompt,
        rawResponse: text.slice(0, 12_000),
        groundingMetadata: cand?.groundingMetadata ?? null,
      })
    );

    return { text, groundingMetadata: cand?.groundingMetadata };
  };

  let grounded = Boolean(params.useSearchGrounding);
  let fallbackFromGrounded = false;
  const groundingSources: Array<{ title: string; url: string }> = [];
  const seenGroundingUrls = new Set<string>();
  const appendGrounding = (items: Array<{ title: string; url: string }>, maxTotal = 25) => {
    for (const s of items) {
      if (!seenGroundingUrls.has(s.url) && groundingSources.length < maxTotal) {
        seenGroundingUrls.add(s.url);
        groundingSources.push(s);
      }
    }
  };

  let researchNotes = '';

  // Direct source URL fetching: if admin provided explicit source URL(s), fetch them safely and use as grounded context
  const cleanSourceUrls = (params.sourceUrls ?? [])
    .map((u) => String(u ?? '').trim())
    .filter((u) => u.length > 0 && isPublicHttpUrl(u))
    .slice(0, 5);

  if (cleanSourceUrls.length > 0) {
    const fetchedPages = (
      await Promise.all(cleanSourceUrls.map((u) => fetchProvidedSourcePage(u)))
    ).filter((p): p is NonNullable<typeof p> => Boolean(p));

    console.log(
      '[geminiDiscovery:source_fetch]',
      JSON.stringify({
        requested: cleanSourceUrls,
        fetchedCount: fetchedPages.length,
        fetched: fetchedPages.map((p) => ({
          url: p.url,
          title: p.title,
          textLength: p.text.length,
          hasImage: Boolean(p.imageUrl),
        })),
      })
    );

    if (fetchedPages.length === 0) {
      throw new PolicyError(
        502,
        'Could not fetch readable content from the provided source URL(s). Please check that the links are public and accessible.'
      );
    }

    appendGrounding(
      fetchedPages.map((p) => ({ title: p.title, url: p.url })),
      25
    );
    researchNotes = fetchedPages
      .map(
        (p, idx) =>
          `=== SOURCE [${idx + 1}]: ${p.title} (${p.url}) ===\n${p.imageUrl ? `Image: ${p.imageUrl}\n` : ''}${p.text}`
      )
      .join('\n\n');
    // Facts are grounded directly in the fetched source page(s); skip redundant web search
    grounded = true;
    fallbackFromGrounded = false;
  } else if (grounded) {
    const RESEARCH_SYSTEM_PROMPT = `You are a factual research assistant for Goa Connect (Goa, India).
Write concise plain-text bullet points summarizing verified real-world findings for the request.
Include names, localities, addresses/venues, dates, departments, phone numbers, and descriptions when found.
Do NOT output JSON. Do NOT fabricate facts, dates, phone numbers, or URLs.`;

    if (collector === 'public_info') {
      // Run separate grounded searches for water, power, roads, and weather, then merge
      const publicInfoTopics: Array<{ key: string; focus: string }> = [
        { key: 'water', focus: 'PWD water supply disruptions, pipeline maintenance, or water advisories' },
        { key: 'power', focus: 'Goa Electricity Department planned power outages, shutdowns, or feeder maintenance' },
        { key: 'roads', focus: 'traffic diversions, road closures, highway repairs, or transport advisories' },
        { key: 'weather', focus: 'IMD weather warnings, rainfall/flood alerts, heat/cyclone, or coastal advisories' },
      ];
      const topicResults = await Promise.all(
        publicInfoTopics.map(async (topic) => {
          const topicPrompt = [
            userContent,
            '',
            `Specific topic focus (${topic.key.toUpperCase()}): ${topic.focus}.`,
            'Return factual plain-text bullet points with department, locality, and dates if available.',
          ].join('\n');
          try {
            const out = await invokeGeminiCall({
              systemText: RESEARCH_SYSTEM_PROMPT,
              textPrompt: topicPrompt,
              withSearch: true,
              jsonMode: false,
              temperature: 0.2,
              label: `research_public_info_${topic.key}`,
            });
            return { key: topic.key, ok: true, ...out };
          } catch (err) {
            console.warn(`[geminiDiscovery:research_public_info_${topic.key}] failed`, err);
            return { key: topic.key, ok: false, text: '', groundingMetadata: undefined };
          }
        })
      );

      const okTopics = topicResults.filter((t) => t.ok && t.text);
      if (okTopics.length === 0) {
        // All grounded topic searches failed; fall back to ungrounded plain text
        grounded = false;
        fallbackFromGrounded = true;
      } else {
        researchNotes = okTopics
          .map((t) => `=== ${t.key.toUpperCase()} ===\n${t.text}`)
          .join('\n\n');
        for (const t of okTopics) {
          appendGrounding(extractGroundingSources(t.groundingMetadata, 10), 25);
        }
      }
    } else {
      // Single grounded plain-text research call
      try {
        const researchOut = await invokeGeminiCall({
          systemText: RESEARCH_SYSTEM_PROMPT,
          textPrompt: userContent,
          withSearch: true,
          jsonMode: false,
          temperature: 0.2,
          label: 'research_plaintext',
        });
        researchNotes = researchOut.text;
        appendGrounding(extractGroundingSources(researchOut.groundingMetadata, 20), 25);
      } catch (err) {
        console.warn('[geminiDiscovery:research_plaintext] grounding failed, falling back to ungrounded JSON call', err);
        grounded = false;
        fallbackFromGrounded = true;
      }
    }
  }

  // Step 2: Convert plain-text research notes (or direct ungrounded request) to strict JSON.
  // Take source URLs from grounding metadata.
  const groundingListText =
    groundingSources.length > 0
      ? [
          '',
          'Verified source URLs from Google Search grounding metadata (use ONLY these URLs for sourceUrl / websiteUrl where they match the item; never invent URLs):',
          ...groundingSources.map((s, idx) => `[${idx + 1}] ${s.title} — ${s.url}`),
        ].join('\n')
      : '';

  const jsonConversionPrompt = researchNotes
    ? [
        userContent,
        '',
        'Grounded research findings (convert these factual items into strict JSON matching the schema):',
        researchNotes,
        groundingListText,
      ].join('\n')
    : userContent;

  let payloadText = '';
  try {
    const jsonOut = await invokeGeminiCall({
      systemText: SYSTEM_PROMPT,
      textPrompt: jsonConversionPrompt,
      withSearch: false,
      jsonMode: true,
      temperature: 0.1,
      label: 'convert_to_json',
    });
    payloadText = jsonOut.text;
  } catch (err) {
    throw new PolicyError(
      502,
      err instanceof Error ? err.message : 'Gemini discovery request failed.'
    );
  }

  if (!payloadText) {
    throw new PolicyError(502, 'Gemini returned an empty response. Please refine your prompt.');
  }

  const cleaned = stripJsonCodeFence(payloadText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new PolicyError(
      502,
      'Gemini did not return valid JSON. Try rephrasing your prompt or disabling live web grounding.'
    );
  }

  // Normalize discovered items: fill blank localityId, normalize invalid local_faves categories & URLs
  const LOCAL_FAVES_CATEGORY_MAP: Record<string, string> = {
    tourist_attraction: 'parks_zoos',
    nature_attraction: 'parks_zoos',
    nature_attractions: 'parks_zoos',
    scenic_spot: 'parks_zoos',
    viewpoint: 'parks_zoos',
    attraction: 'parks_zoos',
    beach: 'beaches',
    beaches: 'beaches',
    coast: 'beaches',
    coastline: 'beaches',
    waterfall: 'parks_zoos',
    park: 'parks_zoos',
    zoo: 'parks_zoos',
    wildlife: 'parks_zoos',
    nature: 'parks_zoos',
    restaurant: 'restaurants',
    food: 'restaurants',
    bakery: 'cafes',
    cafe: 'cafes',
    hotel: 'hotels',
    resort: 'hotels',
    homestay: 'hotels',
    stay: 'hotels',
    shop: 'shops',
    store: 'shops',
    market: 'shops',
    clinic: 'healthcare',
    hospital: 'healthcare',
    pharmacy: 'healthcare',
    fort: 'heritage',
    church: 'heritage',
    temple: 'heritage',
    monument: 'heritage',
    museum: 'museums',
    electrician: 'electricians',
    plumber: 'plumbers',
    mechanic: 'mechanics',
  };
  const VALID_LOCAL_FAVES_CATEGORIES = new Set([
    'restaurants', 'hotels', 'shops', 'electricians', 'plumbers',
    'mechanics', 'healthcare', 'travel_operators', 'local_professionals',
    'home_services', 'beaches', 'parks_zoos', 'heritage_landmarks',
    'museums_culture', 'public_services',
  ]);
  const normalizeItem = (key: string, raw: Record<string, unknown>) => {
    if (!raw.collector || typeof raw.collector !== 'string') {
      raw.collector = key;
    }
    const existingLoc = typeof raw.localityId === 'string' ? raw.localityId.trim() : '';
    if (!existingLoc || !existingLoc.startsWith('loc_in_ga')) {
      raw.localityId = targetLocalityId;
    }
    if (key === 'local_faves') {
      const cat = typeof raw.category === 'string' ? raw.category.trim().toLowerCase() : '';
      if (!VALID_LOCAL_FAVES_CATEGORIES.has(cat)) {
        raw.category = LOCAL_FAVES_CATEGORY_MAP[cat] ?? 'parks_zoos';
      }
      if (!raw.websiteUrl && typeof raw.sourceUrl === 'string' && raw.sourceUrl.trim()) {
        raw.websiteUrl = raw.sourceUrl.trim();
      }
    }
  };

  // Stage 2: Independent source verification & evidence-based accuracy scoring (max 12 candidates)
  let returnedCount = 0;
  const candidates: Array<{ collector: string; item: Record<string, unknown> }> = [];
  if (Array.isArray(parsed)) {
    returnedCount = parsed.length;
    for (const raw of parsed.slice(0, 12)) {
      if (raw && typeof raw === 'object') {
        const rec = raw as Record<string, unknown>;
        normalizeItem(collector, rec);
        candidates.push({ collector, item: rec });
      }
    }
  } else if (parsed && typeof parsed === 'object') {
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        returnedCount += val.length;
        for (const raw of val) {
          if (raw && typeof raw === 'object' && candidates.length < 12) {
            const rec = raw as Record<string, unknown>;
            normalizeItem(key, rec);
            candidates.push({ collector: key, item: rec });
          }
        }
      }
    }
  }

  // Deterministic grounding URL fallback: if an item has no valid URL, match by title tokens
  if (groundingSources.length > 0) {
    for (const c of candidates) {
      const existingUrl = String(
        c.item.sourceUrl ?? c.item.canonicalUrl ?? c.item.websiteUrl ?? c.item.officialDocumentUrl ?? ''
      ).trim();
      if (existingUrl && isPublicHttpUrl(existingUrl)) continue;
      const titleTokens = String(c.item.headline ?? c.item.title ?? c.item.name ?? '')
        .toLowerCase()
        .split(/\W+/)
        .filter((t) => t.length >= 4);
      if (titleTokens.length === 0) continue;
      let best: { url: string; hits: number } | null = null;
      for (const gs of groundingSources) {
        const hay = `${gs.title} ${gs.url}`.toLowerCase();
        const hits = titleTokens.filter((t) => hay.includes(t)).length;
        if (hits >= 2 && (!best || hits > best.hits)) {
          best = { url: gs.url, hits };
        }
      }
      if (best) {
        if (c.collector === 'local_faves') {
          c.item.websiteUrl = best.url;
        } else {
          c.item.sourceUrl = best.url;
        }
      }
    }
  }

  const localityHints = [
    params.localityName ?? '',
    ...(localityMode !== 'strict' && params.talukaName ? [params.talukaName] : []),
    ...(localityMode === 'district' && params.districtName ? [params.districtName] : []),
  ].filter(Boolean);

  const verification = await Promise.all(
    candidates.map((c) => verifyCandidateSource(c.item, c.collector, localityHints, minScore))
  );
  const verificationSummary = {
    total: verification.length,
    verified: verification.filter((v) => v.status === 'verified').length,
    needsReview: verification.filter((v) => v.status === 'needs_review').length,
    lowConfidence: verification.filter((v) => v.status === 'low_confidence').length,
    rejected: verification.filter((v) => v.status === 'rejected').length,
  };

  // Compute stage funnel counts (notDuplicate here is intra-batch; Admin UI refines against Firestore/D1)
  const seenKeys = new Set<string>();
  let notDuplicateCount = 0;
  for (let i = 0; i < candidates.length; i++) {
    const v = verification[i]!;
    const key = v.url
      ? `url:${v.url.toLowerCase().replace(/\/+$/, '')}`
      : `title:${v.collector}:${v.title.toLowerCase().trim()}`;
    if (!seenKeys.has(key)) {
      seenKeys.add(key);
      notDuplicateCount++;
    }
  }
  const stageCounts: GeminiDiscoveryStageCounts = {
    returned: returnedCount,
    parsed: candidates.length,
    validUrl: verification.filter((v) => Boolean(v.url)).length,
    passedScore: verification.filter((v) => v.status === 'verified').length,
    notDuplicate: notDuplicateCount,
  };

  return {
    jsonText: JSON.stringify(parsed, null, 2),
    parsed,
    model,
    grounded,
    fallbackFromGrounded,
    groundingSources,
    stageCounts,
    verification,
    verificationSummary,
  };
}

export interface GeminiVerificationIssue {
  severity: 'error' | 'warning' | 'info';
  collector: string;
  itemTitle: string;
  field: string;
  message: string;
  suggestion?: string;
}

export interface GeminiJsonVerificationResult {
  overallStatus: 'verified' | 'needs_review' | 'issues_found';
  summary: string;
  issues: GeminiVerificationIssue[];
  fixedJsonText: string | null;
  model: string;
  verification: CandidateVerification[];
  verificationSummary: {
    total: number;
    verified: number;
    needsReview: number;
    lowConfidence: number;
    rejected: number;
  };
}

export async function runGeminiJsonVerification(params: {
  apiKey?: string;
  jsonText: string;
  targetCollector?: GeminiDiscoveryCollector;
}): Promise<GeminiJsonVerificationResult> {
  const apiKey = (params.apiKey ?? '').trim();
  if (!apiKey) {
    throw new PolicyError(
      503,
      'Gemini API key is not configured on the Worker. Run: npx wrangler secret put GEMINI_API_KEY'
    );
  }
  const rawText = (params.jsonText ?? '').trim();
  if (rawText.length < 2) {
    throw new PolicyError(400, 'Please paste or upload valid JSON before verifying.');
  }
  if (rawText.length > 200_000) {
    throw new PolicyError(400, 'JSON payload is too large to verify (max 200 KB).');
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch (err) {
    throw new PolicyError(
      400,
      `Invalid JSON syntax: ${err instanceof Error ? err.message : 'parse error'}`
    );
  }

  const defaultCollector = params.targetCollector ?? 'auto';
  const candidates: Array<{ collector: string; item: Record<string, unknown> }> = [];
  if (Array.isArray(parsed)) {
    for (const raw of parsed.slice(0, 12)) {
      if (raw && typeof raw === 'object') {
        candidates.push({ collector: defaultCollector, item: raw as Record<string, unknown> });
      }
    }
  } else if (parsed && typeof parsed === 'object') {
    for (const [key, val] of Object.entries(parsed as Record<string, unknown>)) {
      if (Array.isArray(val)) {
        for (const raw of val) {
          if (raw && typeof raw === 'object' && candidates.length < 12) {
            candidates.push({ collector: key, item: raw as Record<string, unknown> });
          }
        }
      }
    }
  }

  const verification = await Promise.all(
    candidates.map((c) => verifyCandidateSource(c.item, c.collector, [], 75))
  );
  const verificationSummary = {
    total: verification.length,
    verified: verification.filter((v) => v.status === 'verified').length,
    needsReview: verification.filter((v) => v.status === 'needs_review').length,
    lowConfidence: verification.filter((v) => v.status === 'low_confidence').length,
    rejected: verification.filter((v) => v.status === 'rejected').length,
  };

  const model = 'gemini-3.5-flash-lite';
  const verifySystemPrompt = `You are a strict data QA & verification reviewer for Goa Connect (Goa, India).
Review the provided JSON import bundle AND the live URL verification results.
Check every item for:
1. Schema compliance & missing required fields for its collector ("local_faves", "events", "public_info", "cms_content", "marketplace", "news").
2. Valid category values (note: normal health/hospital/clinic news uses "health", NOT "global_emergency"; only outbreaks/pandemics/emergencies use "global_emergency").
3. Locality correctness: flag if localityId clearly contradicts the address, title, or description.
4. URL validity / unreachable links (use the live verification results), suspicious or placeholder values, or expired past events.
5. Output ONLY strict valid JSON with this shape:
{
  "overallStatus": "verified" | "needs_review" | "issues_found",
  "summary": "1-2 sentence concise overview",
  "issues": [
    {
      "severity": "error" | "warning" | "info",
      "collector": string,
      "itemTitle": string,
      "field": string,
      "message": string,
      "suggestion": string
    }
  ],
  "fixedBundle": { ...corrected copy of the input JSON fixing safe schema/category/locality issues, or null if no fixes needed... }
}
Do NOT invent fake URLs, phone numbers, or dates.`;

  const userPayload = [
    `Live URL/source verification results (${verification.length} checked):`,
    JSON.stringify(
      verification.map((v) => ({
        title: v.title,
        collector: v.collector,
        url: v.url,
        score: v.score,
        status: v.status,
        sourceReachable: v.sourceReachable,
        reasons: v.reasons,
      })),
      null,
      2
    ),
    '',
    'Input JSON bundle to verify:',
    rawText.slice(0, 45_000),
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      system_instruction: { parts: [{ text: verifySystemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: userPayload }] }],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json',
      },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new PolicyError(502, `Gemini API failed (${res.status}): ${errText.slice(0, 300)}`);
  }

  const data = (await res.json()) as {
    candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
  };
  const aiText = (data.candidates?.[0]?.content?.parts ?? [])
    .map((p) => p.text ?? '')
    .join('\n')
    .trim();

  let aiParsed: {
    overallStatus?: 'verified' | 'needs_review' | 'issues_found';
    summary?: string;
    issues?: GeminiVerificationIssue[];
    fixedBundle?: unknown;
  } = {};
  try {
    aiParsed = JSON.parse(stripJsonCodeFence(aiText)) as typeof aiParsed;
  } catch {
    aiParsed = {
      overallStatus: verificationSummary.rejected > 0 ? 'issues_found' : 'needs_review',
      summary: 'AI response could not be parsed cleanly; live URL verification results are shown below.',
      issues: [],
      fixedBundle: null,
    };
  }

  const overallStatus =
    aiParsed.overallStatus === 'verified' ||
    aiParsed.overallStatus === 'needs_review' ||
    aiParsed.overallStatus === 'issues_found'
      ? aiParsed.overallStatus
      : verificationSummary.rejected > 0
        ? 'issues_found'
        : verificationSummary.needsReview > 0
          ? 'needs_review'
          : 'verified';

  const fixedJsonText =
    aiParsed.fixedBundle && typeof aiParsed.fixedBundle === 'object'
      ? JSON.stringify(aiParsed.fixedBundle, null, 2)
      : null;

  return {
    overallStatus,
    summary:
      typeof aiParsed.summary === 'string' && aiParsed.summary.trim()
        ? aiParsed.summary.trim()
        : `Checked ${verification.length} item(s).`,
    issues: Array.isArray(aiParsed.issues) ? aiParsed.issues.slice(0, 40) : [],
    fixedJsonText,
    model,
    verification,
    verificationSummary,
  };
}
