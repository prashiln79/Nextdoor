import { PolicyError } from './mediaPolicy';

export type GeminiDiscoveryCollector =
  | 'auto'
  | 'local_faves'
  | 'events'
  | 'public_info'
  | 'cms_content'
  | 'marketplace'
  | 'news';

export interface GeminiDiscoveryResult {
  jsonText: string;
  parsed: unknown;
  model: string;
  grounded: boolean;
  groundingSources: Array<{ title: string; url: string }>;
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
1. "local_faves": { "collector": "local_faves", "name": string, "category": "restaurants"|"cafes"|"hotels"|"shops"|"electricians"|"plumbers"|"mechanics"|"healthcare"|"professionals"|"heritage"|"parks_zoos"|"museums"|"travel"|"public_services", "localityId": string, "address": string, "description": string, "openingHours": string?, "contactPhone": string?, "websiteUrl": string?, "services": string[] }
2. "events": { "collector": "events", "name": string, "category": "festivals"|"music"|"community"|"workshops"|"sports"|"food"|"exhibitions", "recurrencePattern": "one_time"|"annual_fixed"|"annual_lunar", "typicalMonth": 1-12, "startDateIso": "YYYY-MM-DD", "localityId": string, "venue": string, "description": string }
3. "public_info": { "collector": "public_info", "contentType": "official_notice"|"service_update"|"public_alert"|"community_update", "title": string, "summary": string, "body": string, "localityId": string, "mappedFeedCategory": "government"|"infrastructure"|"roads"|"education"|"global_emergency", "department": string, "referenceNumber": string?, "helpline": string?, "severity": "advisory"|"warning"|"emergency"? }
4. "cms_content": { "collector": "cms_content", "contentType": "local_guide"|"editorial_original", "title": string, "summary": string, "body": string, "localityId": string, "mappedFeedCategory": "tourism"|"food"|"environment"|"events"|"local_news", "sourceAttribution": string?, "sourceUrl": string?, "language": "en" }
5. "marketplace": { "collector": "marketplace", "title": string, "description": string, "category": "furniture"|"electronics"|"vehicles"|"books"|"clothing"|"home_garden"|"sports"|"other", "priceInr": number, "condition": "new"|"like_new"|"good"|"fair", "localityId": string }
6. "news": { "collector": "news", "headline": string, "excerpt": string, "sourceUrl": "https://...", "sourceName": string, "category": "goa_news"|"local_news"|"government"|"infrastructure"|"roads"|"education"|"tourism"|"food"|"environment"|"business"|"agriculture"|"sports"|"events"|"global_emergency", "localityId": string, "sourcePublishedAt": "ISO-8601 string", "isBreaking": false }

Common canonical Goa localityIds:
- All Goa: "loc_in_ga"
- North Goa: "loc_in_ga_ng", Panaji: "loc_in_ga_ng_panaji", Mapusa: "loc_in_ga_ng_mapusa", Calangute: "loc_in_ga_ng_calangute", Porvorim: "loc_in_ga_ng_porvorim", Pernem: "loc_in_ga_ng_pernem"
- South Goa: "loc_in_ga_sg", Margao: "loc_in_ga_sg_margao", Ponda: "loc_in_ga_sg_ponda", Vasco: "loc_in_ga_sg_vasco", Canacona: "loc_in_ga_sg_canacona", Agonda: "loc_in_ga_sg_canacona_agonda"

Rules:
- NEVER invent fake URLs, fake phone numbers, or fake official reference numbers. Omit optional fields if unknown.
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

export async function runGeminiDataDiscovery(params: {
  apiKey: string | undefined;
  prompt: string;
  targetCollector?: GeminiDiscoveryCollector;
  useSearchGrounding?: boolean;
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
  const userContent =
    collector === 'auto'
      ? prompt
      : `Target collector: "${collector}". Return a JSON bundle with only "${collector}" items.\n\nRequest:\n${prompt}`;

  const invokeGemini = async (withSearch: boolean) => {
    const body: Record<string, unknown> = {
      system_instruction: { parts: [{ text: SYSTEM_PROMPT }] },
      contents: [{ role: 'user', parts: [{ text: userContent }] }],
      generationConfig: {
        temperature: 0.2,
        ...(withSearch ? {} : { responseMimeType: 'application/json' }),
      },
      ...(withSearch ? { tools: [{ google_search: {} }] } : {}),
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
    return (await res.json()) as {
      candidates?: Array<{
        content?: { parts?: Array<{ text?: string }> };
        groundingMetadata?: {
          groundingChunks?: Array<{ web?: { title?: string; uri?: string } }>;
        };
      }>;
    };
  };

  let grounded = Boolean(params.useSearchGrounding);
  let payload;
  try {
    payload = await invokeGemini(grounded);
  } catch (err) {
    // Graceful fallback if grounding tool is unavailable on the key/tier
    if (grounded) {
      grounded = false;
      payload = await invokeGemini(false);
    } else {
      throw new PolicyError(
        502,
        err instanceof Error ? err.message : 'Gemini discovery request failed.'
      );
    }
  }

  const candidate = payload.candidates?.[0];
  const rawText = (candidate?.content?.parts ?? [])
    .map((p) => (typeof p.text === 'string' ? p.text : ''))
    .join('\n')
    .trim();

  if (!rawText) {
    throw new PolicyError(502, 'Gemini returned an empty response. Please refine your prompt.');
  }

  const cleaned = stripJsonCodeFence(rawText);
  let parsed: unknown;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    throw new PolicyError(
      502,
      'Gemini did not return valid JSON. Try rephrasing your prompt or disabling live web grounding.'
    );
  }

  const groundingSources: Array<{ title: string; url: string }> = [];
  const seen = new Set<string>();
  for (const chunk of candidate?.groundingMetadata?.groundingChunks ?? []) {
    const uri = chunk.web?.uri?.trim();
    if (!uri || seen.has(uri)) continue;
    seen.add(uri);
    groundingSources.push({
      title: chunk.web?.title?.trim() || uri,
      url: uri,
    });
    if (groundingSources.length >= 10) break;
  }

  return {
    jsonText: JSON.stringify(parsed, null, 2),
    parsed,
    model,
    grounded,
    groundingSources,
  };
}
