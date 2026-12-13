import type { CmsContentType } from './cmsContentEngine';
import { matchConservativeGoaLocality, type NewsFeedCategory } from './newsEngine';

export interface GoaFestivalSeedSeries {
  id: string;
  name: string;
  category: 'cultural' | 'religious_social' | 'festivals' | 'sports';
  recurrencePattern: 'annual_fixed' | 'annual_lunar' | 'annual_movable';
  typicalMonth: number;
  localityIds: string[];
  description: string;
  defaultConfirmationStatus: 'confirmed' | 'tentative';
}

export const GOA_ANNUAL_FESTIVALS_SEED: readonly GoaFestivalSeedSeries[] = [
  {
    id: 'evt_goa_carnival',
    name: 'Goa Carnival',
    category: 'festivals',
    recurrencePattern: 'annual_movable',
    typicalMonth: 2,
    localityIds: ['loc_in_ga_ng_tiswadi_panaji', 'loc_in_ga_sg_salcete_margao', 'loc_in_ga_sg_ponda'],
    description: 'Statewide pre-Lenten parades, floats, and cultural celebrations.',
    defaultConfirmationStatus: 'tentative',
  },
  {
    id: 'evt_goa_shigmo',
    name: 'Shigmo / Shigmotsav',
    category: 'cultural',
    recurrencePattern: 'annual_lunar',
    typicalMonth: 3,
    localityIds: ['loc_in_ga_sg_ponda', 'loc_in_ga_ng_tiswadi_panaji', 'loc_in_ga_ng_bicholim'],
    description: 'Traditional Goan spring festival with Romtamel, folk dances, and parades.',
    defaultConfirmationStatus: 'tentative',
  },
  {
    id: 'evt_sao_joao',
    name: 'Sao Joao (Feast of St. John the Baptist)',
    category: 'festivals',
    recurrencePattern: 'annual_fixed',
    typicalMonth: 6,
    localityIds: ['loc_in_ga_ng_bardez', 'loc_in_ga_ng_tiswadi', 'loc_in_ga_sg_salcete'],
    description: 'Monsoon feast celebrated on 24 June with kopel flower crowns and sangodd boat floats.',
    defaultConfirmationStatus: 'confirmed',
  },
  {
    id: 'evt_bonderam',
    name: 'Bonderam Festival (Divar Island)',
    category: 'cultural',
    recurrencePattern: 'annual_movable',
    typicalMonth: 8,
    localityIds: ['loc_in_ga_ng_tiswadi'],
    description: 'Traditional flag festival on Divar Island with float parades.',
    defaultConfirmationStatus: 'tentative',
  },
  {
    id: 'evt_ganesh_chaturthi',
    name: 'Ganesh Chaturthi (Chavoth)',
    category: 'religious_social',
    recurrencePattern: 'annual_lunar',
    typicalMonth: 9,
    localityIds: ['loc_in_ga', 'loc_in_ga_sg_ponda'],
    description: 'Goa’s biggest family and sarvajanik festival; dates follow lunar calendar.',
    defaultConfirmationStatus: 'tentative',
  },
  {
    id: 'evt_chikhal_kalo',
    name: 'Chikhal Kalo (Marcel Mud Festival)',
    category: 'cultural',
    recurrencePattern: 'annual_lunar',
    typicalMonth: 7,
    localityIds: ['loc_in_ga_sg_ponda'],
    description: 'Traditional mud-play festival at Devki Krishna Temple, Marcel (Ponda taluka).',
    defaultConfirmationStatus: 'tentative',
  },
  {
    id: 'evt_st_francis_xavier',
    name: 'Feast of St. Francis Xavier (Old Goa)',
    category: 'religious_social',
    recurrencePattern: 'annual_fixed',
    typicalMonth: 12,
    localityIds: ['loc_in_ga_ng_tiswadi_old_goa'],
    description: 'Annual feast on 3 December at Basilica of Bom Jesus, Old Goa.',
    defaultConfirmationStatus: 'confirmed',
  },
  {
    id: 'evt_goa_liberation_day',
    name: 'Goa Liberation Day',
    category: 'cultural',
    recurrencePattern: 'annual_fixed',
    typicalMonth: 12,
    localityIds: ['loc_in_ga'],
    description: 'Statewide official commemoration on 19 December.',
    defaultConfirmationStatus: 'confirmed',
  },
];

export interface StoryClusterCandidate {
  id: string;
  title: string;
  localityIds: string[];
  publishedAt: number;
  sourceName?: string;
}

export interface StoryClusterSummary {
  id: string;
  canonicalTitle: string;
  primaryArticleId: string;
  articleIds: string[];
  localityIds: string[];
  sourceCount: number;
  updatedAt: number;
}

function normalizeTitleTokens(title: string): string[] {
  return title
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((w) => w.length >= 4);
}

/**
 * Groups multi-source articles reporting the same local incident/story by token overlap.
 */
export function buildStoryClusters(
  items: readonly StoryClusterCandidate[],
  nowMs = Date.now()
): StoryClusterSummary[] {
  const clusters: Array<{
    tokens: Set<string>;
    items: StoryClusterCandidate[];
  }> = [];

  for (const item of items) {
    const tokens = new Set(normalizeTitleTokens(item.title));
    if (tokens.size === 0) continue;

    let matched: (typeof clusters)[number] | null = null;
    for (const c of clusters) {
      let overlap = 0;
      for (const t of tokens) {
        if (c.tokens.has(t)) overlap += 1;
      }
      const ratio = overlap / Math.min(tokens.size, c.tokens.size);
      if (overlap >= 2 && ratio >= 0.45) {
        matched = c;
        break;
      }
    }

    if (matched) {
      matched.items.push(item);
      for (const t of tokens) matched.tokens.add(t);
    } else {
      clusters.push({ tokens, items: [item] });
    }
  }

  return clusters
    .filter((c) => c.items.length >= 1)
    .map((c, idx) => {
      const sorted = [...c.items].sort((a, b) => b.publishedAt - a.publishedAt);
      const primary = sorted[0]!;
      const locSet = new Set<string>();
      for (const it of sorted) {
        for (const l of it.localityIds) locSet.add(l);
      }
      return {
        id: `cluster_${nowMs.toString(36)}_${idx}`,
        canonicalTitle: primary.title,
        primaryArticleId: primary.id,
        articleIds: sorted.map((it) => it.id),
        localityIds: [...locSet],
        sourceCount: sorted.length,
        updatedAt: nowMs,
      };
    })
    .sort((a, b) => b.sourceCount - a.sourceCount);
}

/**
 * Location-aware feed ranking safeguard:
 * Public alerts and official government notices are NEVER buried by engagement clicks.
 */
export function computeDistributionScore(params: {
  contentType: CmsContentType;
  publishedAt: number;
  matchesUserLocality: boolean;
  engagementCount: number;
  nowMs?: number;
}): number {
  const now = params.nowMs ?? Date.now();
  const ageHours = Math.max(0, (now - params.publishedAt) / 3600_000);
  const recencyScore = Math.max(0, 100 - ageHours * 2);
  const localityBoost = params.matchesUserLocality ? 50 : 0;

  let priorityTier = 0;
  if (params.contentType === 'public_alert') priorityTier = 1000;
  else if (params.contentType === 'official_notice') priorityTier = 600;
  else if (params.contentType === 'publisher_news' || params.contentType === 'editorial_original') {
    priorityTier = 200;
  } else if (params.contentType === 'sponsored') {
    priorityTier = -100;
  }

  const cappedEngagement = Math.min(25, params.engagementCount * 0.5);
  return priorityTier + localityBoost + recencyScore + cappedEngagement;
}

export const SENSITIVE_ESCALATION_KEYWORDS = [
  'murder',
  'assault',
  'rape',
  'pocso',
  'minor',
  'suicide',
  'riot',
  'communal',
  'election',
  'bribe',
  'hospital',
  'epidemic',
  'cyclone',
  'flood',
  'landslide',
] as const;

export function requiresSensitiveEscalation(text: string): {
  escalate: boolean;
  matchedKeywords: string[];
} {
  const lower = text.toLowerCase();
  const matched = SENSITIVE_ESCALATION_KEYWORDS.filter((kw) => lower.includes(kw));
  return {
    escalate: matched.length > 0,
    matchedKeywords: [...matched],
  };
}

/**
 * AI-assisted draft suggestion helper (strictly advisory, never auto-publishes or fabricates facts).
 */
export function buildAiEditorialSuggestion(params: {
  title: string;
  body: string;
}): {
  isAiDraft: true;
  requiresHumanReview: true;
  suggestedCategory: NewsFeedCategory;
  suggestedLocalityId: string;
  suggestedLocalityName: string;
  suggestedSummary: string;
  warnings: string[];
} {
  const combined = `${params.title} ${params.body}`.toLowerCase();
  let suggestedCategory: NewsFeedCategory = 'local_news';
  if (/power|electricity|water|feeder|pipeline/.test(combined)) suggestedCategory = 'infrastructure';
  else if (/road|traffic|highway|bridge|accident/.test(combined)) suggestedCategory = 'roads';
  else if (/circular|gazette|collector|govt|government|panchayat/.test(combined)) {
    suggestedCategory = 'government';
  } else if (/festival|carnival|shigmo|zatra|feast|event/.test(combined)) {
    suggestedCategory = 'events';
  }

  const loc = matchConservativeGoaLocality({ title: params.title, description: params.body });
  const esc = requiresSensitiveEscalation(combined);
  const warnings: string[] = [];
  if (esc.escalate) {
    warnings.push(
      `Sensitive keywords detected (${esc.matchedKeywords.join(', ')}): human verification mandatory before publishing.`
    );
  }
  if (params.body.trim().length < 40) {
    warnings.push('Body text is very short; verify factual context and source URL.');
  }

  const cleanBody = params.body.trim().replace(/\s+/g, ' ');
  const suggestedSummary = cleanBody ? cleanBody.slice(0, 220) : params.title.trim().slice(0, 160);

  return {
    isAiDraft: true,
    requiresHumanReview: true,
    suggestedCategory,
    suggestedLocalityId: loc.id,
    suggestedLocalityName: loc.name,
    suggestedSummary,
    warnings,
  };
}
