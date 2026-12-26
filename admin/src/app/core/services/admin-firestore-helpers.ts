import {
  getDoc,
  getDocs,
  query,
  where,
  writeBatch,
  type Firestore,
  type WriteBatch,
} from 'firebase/firestore';
import { adminCollection, adminDoc } from '../firebase/firestore-paths';
import type { FirebaseService } from '../firebase/firebase.service';
import {
  BUSINESS_CATEGORIES,
  GOA_LOCALITIES_SEED,
  MARKETPLACE_CATEGORIES,
  MARKETPLACE_CONDITIONS,
  MARKETPLACE_CONTACT_PREFERENCES,
  buildLocalitySnapshot,
  computeDefaultListingExpiry,
  hasCmsPermission,
  resolveCanonicalLocalityId,
  resolveEffectiveCmsRole,
  type AuthorSnapshot,
  type BusinessCategory,
  type BusinessProfile,
  type CmsContentType,
  type CmsPermission,
  type CmsRole,
  type CmsWorkflowState,
  type MarketplaceCategory,
  type MarketplaceCondition,
  type MarketplaceContactPreference,
  type MarketplaceListing,
  type MediaAttachment,
  type NewsCategory,
  type NewsPublishingSettings,
  type PublisherAuditLog,
  type SupportedLanguage,
  type UserRole,
} from '../../shared';
export { hasCmsPermission };
import {
  DEFAULT_PUBLISHING_SETTINGS,
  GOA_LOCALITY_MATCHERS,
  GOA_STATE_LOC,
  SENSITIVE_ESCALATION_KEYWORDS,
  type GoaLocalityHint,
} from './cms-seed-constants';

export interface StaffActorContext {
  uid: string;
  email: string | null;
  tokenRole: UserRole;
  cmsRole: CmsRole;
  isAdmin: boolean;
}

export async function requireStaffContext(
  fb: FirebaseService,
  options: { requireAdmin?: boolean; permission?: CmsPermission } = {}
): Promise<StaffActorContext> {
  const user = fb.auth.currentUser ?? (await fb.waitForAuthState());
  if (!user) {
    throw new Error('Authentication required.');
  }
  const token = await user.getIdTokenResult(false);
  const accountStatus = token.claims['accountStatus'];
  if (accountStatus === 'suspended' || accountStatus === 'deleted') {
    throw new Error('Staff account is inactive.');
  }
  const rawRole = token.claims['role'];
  const tokenRole: UserRole =
    rawRole === 'admin' || rawRole === 'moderator' ? rawRole : 'user';
  const rawCmsRole =
    typeof token.claims['cmsRole'] === 'string'
      ? (token.claims['cmsRole'] as CmsRole)
      : null;
  const cmsRole = resolveEffectiveCmsRole(tokenRole, rawCmsRole);
  if (!cmsRole) {
    throw new Error('Admin or Moderator privileges are required.');
  }
  const isAdmin =
    tokenRole === 'admin' || cmsRole === 'super_admin' || cmsRole === 'admin';
  if (options.requireAdmin && !isAdmin) {
    throw new Error('Administrator privileges are required for this action.');
  }
  if (options.permission && !hasCmsPermission(cmsRole, options.permission)) {
    throw new Error(`Missing CMS permission: ${options.permission}`);
  }
  return {
    uid: user.uid,
    email: user.email ?? null,
    tokenRole,
    cmsRole,
    isAdmin,
  };
}

function isPrivateOrLocalHostname(hostname: string): boolean {
  const host = hostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (
    host === 'localhost' ||
    host === '::1' ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.startsWith('fe80:') ||
    host.startsWith('fc') ||
    host.startsWith('fd')
  ) {
    return true;
  }
  const ipv4Match = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4Match) return false;
  const [a, b] = [Number(ipv4Match[1]), Number(ipv4Match[2])];
  return (
    a === 0 ||
    a === 10 ||
    a === 127 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168)
  );
}

/**
 * Browser-safe external HTTP(S) validation matching Worker `assertSafeExternalUrl`.
 */
export function assertSafeExternalHttpUrl(rawUrl: string): string {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new Error(`Invalid URL: ${rawUrl}`);
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Only HTTP and HTTPS external URLs are permitted.');
  }
  if (parsed.username || parsed.password) {
    throw new Error('URLs with embedded credentials are not allowed.');
  }
  if (isPrivateOrLocalHostname(parsed.hostname)) {
    throw new Error('Private or loopback hostnames are not allowed.');
  }
  return parsed.toString();
}

export function safeCommunityExternalLinks(rawLinks: unknown): string[] {
  if (!Array.isArray(rawLinks)) return [];
  const valid: string[] = [];
  for (const item of rawLinks) {
    if (typeof item !== 'string' || !item.trim()) continue;
    const normalized = assertSafeExternalHttpUrl(item.trim());
    if (!valid.includes(normalized)) valid.push(normalized);
    if (valid.length >= 5) break;
  }
  return valid;
}

export async function sha256HexBrowser(input: string): Promise<string> {
  const bytes = new TextEncoder().encode(input);
  const digest = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function syncPublisherDimensionDocsFirestore(params: {
  fb: FirebaseService;
  publisherId: string;
  collectionName: 'publisherCategories' | 'publisherLocations';
  fieldName: 'categoryId' | 'localityId';
  values: string[];
}): Promise<void> {
  const { fb, publisherId, collectionName, fieldName, values } = params;
  const selected = Array.from(
    new Set(values.map((v) => v.trim()).filter(Boolean))
  ).slice(0, 50);

  const snap = await getDocs(
    query(adminCollection(fb.db, collectionName), where('publisherId', '==', publisherId))
  );
  const wantedIds = new Set(
    selected.map((v) =>
      `${publisherId}_${v}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 140)
    )
  );
  const staleDocs = snap.docs.filter((d) => !wantedIds.has(d.id));
  const existingIds = new Set(snap.docs.map((d) => d.id));
  const now = Date.now();
  const missingDocs = selected
    .map((v) => ({
      id: `${publisherId}_${v}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 140),
      data: {
        id: `${publisherId}_${v}`.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 140),
        publisherId,
        [fieldName]: v,
        updatedAt: now,
      },
    }))
    .filter((item) => !existingIds.has(item.id));

  const ops: Array<(batch: WriteBatch) => void> = [
    ...staleDocs.map((d) => (batch: WriteBatch) => batch.delete(d.ref)),
    ...missingDocs.map(
      (item) => (batch: WriteBatch) =>
        batch.set(adminDoc(fb.db, collectionName, item.id), item.data)
    ),
  ];

  for (let i = 0; i < ops.length; i += 400) {
    const batch = writeBatch(fb.db);
    for (const op of ops.slice(i, i + 400)) {
      op(batch);
    }
    await batch.commit();
  }
}

export function randomShortId(): string {
  return typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
    ? crypto.randomUUID().slice(0, 6)
    : Math.random().toString(36).slice(2, 8);
}

export function addPublisherAuditLogToBatch(
  batch: WriteBatch,
  db: Firestore,
  params: {
    staff: StaffActorContext;
    action: string;
    targetType: PublisherAuditLog['targetType'];
    targetId: string;
    publisherId: string | null;
    details: string;
    nowMs?: number;
  }
): void {
  const now = params.nowMs ?? Date.now();
  const id = `paudit_${now}_${randomShortId()}`;
  const actorRole: UserRole =
    params.staff.tokenRole === 'user'
      ? params.staff.isAdmin
        ? 'admin'
        : 'moderator'
      : params.staff.tokenRole;
  const entry: PublisherAuditLog = {
    id,
    actorId: params.staff.uid,
    actorRole,
    action: params.action,
    targetType: params.targetType,
    targetId: params.targetId,
    publisherId: params.publisherId,
    details: params.details.trim().slice(0, 500),
    createdAt: now,
  };
  batch.set(adminDoc(db, 'publisherAuditLogs', id), entry);
}

export function addCmsAuditLogToBatch(
  batch: WriteBatch,
  db: Firestore,
  params: {
    actorUid: string;
    actorCmsRole: CmsRole | 'system';
    action: string;
    targetCollection: string;
    targetId: string;
    summary: string;
    nowMs?: number;
  }
): void {
  const now = params.nowMs ?? Date.now();
  const id = `cmsaudit_${now.toString(36)}_${randomShortId()}`;
  batch.set(adminDoc(db, 'cmsAuditLogs', id), {
    id,
    actorUid: params.actorUid,
    actorCmsRole: params.actorCmsRole,
    action: params.action,
    targetCollection: params.targetCollection,
    targetId: params.targetId,
    summary: params.summary.trim().slice(0, 500),
    createdAt: now,
  });
}

export async function fetchPublishingSettingsFirestore(
  db: Firestore
): Promise<NewsPublishingSettings> {
  const snap = await getDoc(adminDoc(db, 'newsPublishingSettings', 'global')).catch(() => null);
  if (!snap || !snap.exists()) {
    return { ...DEFAULT_PUBLISHING_SETTINGS, updatedAt: Date.now() };
  }
  const raw = snap.data() as Partial<NewsPublishingSettings>;
  return {
    ...DEFAULT_PUBLISHING_SETTINGS,
    ...raw,
    trustThresholds: {
      ...DEFAULT_PUBLISHING_SETTINGS.trustThresholds,
      ...(raw.trustThresholds ?? {}),
    },
  };
}

export interface DetectedGoaLocalitiesLocalResult {
  primary: GoaLocalityHint;
  localityIds: string[];
  matchedKeywords: string[];
  matchedNames: string[];
}

function escapeRegexLiteralLocal(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractUrlSlugTextLocal(rawUrl: string | null | undefined): string {
  if (!rawUrl || !rawUrl.trim()) return '';
  try {
    const parsed = new URL(rawUrl.trim());
    return decodeURIComponent(parsed.pathname)
      .replace(/[-/_+.]+/g, ' ')
      .toLowerCase()
      .trim();
  } catch {
    return rawUrl.replace(/[-/_+.]+/g, ' ').toLowerCase();
  }
}

export function detectGoaLocalitiesLocal(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
  allowedLocalities?: readonly string[];
  customAliases?: ReadonlyArray<{ locationId: string; alias: string }>;
  maxLocalities?: number;
}): DetectedGoaLocalitiesLocalResult {
  const titleText = (params.title || '').toLowerCase();
  const descText = (params.description || '').toLowerCase();
  const tagsText = [params.keywordsRaw ?? '', params.categoryRaw ?? '']
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const urlSlugText = extractUrlSlugTextLocal(params.url);

  const scores = new Map<
    string,
    { loc: GoaLocalityHint; score: number; matchedKeywords: Set<string>; order: number }
  >();
  let orderCounter = 0;

  const recordMatch = (loc: GoaLocalityHint, kw: string, re: RegExp) => {
    let score = 0;
    if (titleText && re.test(titleText)) score += 10;
    if (tagsText && re.test(tagsText)) score += 7;
    if (descText && re.test(descText)) score += 5;
    if (urlSlugText && re.test(urlSlugText)) score += 4;
    if (score === 0) return;

    const bonus =
      loc.level === 'ward'
        ? 4
        : loc.level === 'city_village'
          ? 3
          : loc.level === 'taluka'
            ? 2
            : 1;
    score += bonus;
    const existing = scores.get(loc.id);
    if (existing) {
      existing.score += score;
      existing.matchedKeywords.add(kw);
    } else {
      scores.set(loc.id, {
        loc,
        score,
        matchedKeywords: new Set([kw]),
        order: orderCounter++,
      });
    }
  };

  for (const loc of GOA_LOCALITY_MATCHERS) {
    for (const kw of loc.keywords) {
      const re = new RegExp(`\\b${escapeRegexLiteralLocal(kw)}\\b`, 'i');
      recordMatch(loc, kw, re);
    }
  }

  if (Array.isArray(params.customAliases) && params.customAliases.length > 0) {
    for (const item of params.customAliases) {
      const alias = (item.alias ?? '').trim().toLowerCase();
      if (alias.length < 3 || alias === 'goa') continue;
      const loc = GOA_LOCALITY_MATCHERS.find((m) => m.id === item.locationId);
      if (!loc || loc.id === GOA_STATE_LOC.id) continue;
      const re = new RegExp(`\\b${escapeRegexLiteralLocal(alias)}\\b`, 'i');
      recordMatch(loc, alias, re);
    }
  }

  let ranked = Array.from(scores.values());
  const specificEntries = ranked.filter(
    (entry) => entry.loc.level === 'city_village' || entry.loc.level === 'ward'
  );
  if (specificEntries.length > 0) {
    const coveredAncestors = new Set<string>();
    for (const spec of specificEntries) {
      for (const ancId of spec.loc.ancestors) {
        if (ancId !== spec.loc.id) coveredAncestors.add(ancId);
      }
    }
    ranked = ranked.filter(
      (entry) =>
        !(
          (entry.loc.level === 'district' || entry.loc.level === 'taluka') &&
          coveredAncestors.has(entry.loc.id)
        )
    );
  }

  const specificAllowed = (params.allowedLocalities ?? []).filter(
    (id) => id !== GOA_STATE_LOC.id
  );
  if (specificAllowed.length > 0) {
    const allowedSet = new Set(specificAllowed);
    const scoped = ranked.filter(
      (entry) =>
        allowedSet.has(entry.loc.id) ||
        entry.loc.ancestors.some((ancId) => allowedSet.has(ancId))
    );
    if (scoped.length > 0) {
      ranked = scoped;
    } else if (specificAllowed.length === 1) {
      const exact = GOA_LOCALITY_MATCHERS.find((m) => m.id === specificAllowed[0]);
      if (exact) {
        return {
          primary: exact,
          localityIds: [exact.id],
          matchedKeywords: [],
          matchedNames: [exact.name],
        };
      }
    }
  }

  if (ranked.length === 0) {
    return {
      primary: GOA_STATE_LOC,
      localityIds: [GOA_STATE_LOC.id],
      matchedKeywords: [],
      matchedNames: [GOA_STATE_LOC.name],
    };
  }

  ranked.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    return a.order - b.order;
  });

  const cap = Math.max(1, Math.min(10, params.maxLocalities ?? 5));
  const selected = ranked.slice(0, cap);
  const kwSet = new Set<string>();
  for (const item of selected) {
    for (const kw of item.matchedKeywords) kwSet.add(kw);
  }

  return {
    primary: selected[0]!.loc,
    localityIds: selected.map((s) => s.loc.id),
    matchedKeywords: [...kwSet],
    matchedNames: selected.map((s) => s.loc.name),
  };
}

export function matchConservativeGoaLocalityLocal(params: {
  title: string;
  description: string;
  allowedLocalities?: readonly string[];
}): GoaLocalityHint {
  return detectGoaLocalitiesLocal(params).primary;
}

const ADMIN_NEWS_CATEGORY_RULES: ReadonlyArray<{
  categoryId: NewsCategory;
  categoryLabel: string;
  keywords: readonly string[];
}> = [
  {
    categoryId: 'government',
    categoryLabel: 'Politics & Govt',
    keywords: [
      'politics', 'political', 'chief minister', 'minister', 'mla', 'mp',
      'assembly', 'cabinet', 'election', 'bjp', 'congress', 'aap', 'mgp', 'rgp',
      'panchayat', 'municipality', 'municipal', 'govt', 'government', 'circular',
      'notification', 'ordinance', 'high court', 'governor', 'collector', 'budget',
    ],
  },
  {
    categoryId: 'roads',
    categoryLabel: 'Roads & Transport',
    keywords: [
      'road', 'roads', 'highway', 'nh-66', 'nh66', 'nh-4a', 'traffic', 'bridge',
      'flyover', 'bypass', 'junction', 'pothole', 'accident', 'bus', 'kadamba',
      'ktcl', 'ferry', 'roro', 'railway', 'konkan railway', 'airport', 'mopa',
      'dabolim', 'taxi', 'transport',
    ],
  },
  {
    categoryId: 'infrastructure',
    categoryLabel: 'Infrastructure',
    keywords: [
      'electricity', 'power', 'feeder', 'transformer', 'substation', 'outage',
      'water supply', 'pipeline', 'pwd', 'wrd', 'sewage', 'drainage', 'stormwater',
      'garbage', 'waste', 'smart city', 'streetlight', 'telecom', 'infrastructure',
    ],
  },
  {
    categoryId: 'education',
    categoryLabel: 'Education',
    keywords: [
      'education', 'school', 'college', 'university', 'goa university', 'gbshse',
      'ssc', 'hssc', 'exam', 'exams', 'student', 'students', 'teacher', 'teachers',
      'scholarship', 'admission', 'neet', 'jee', 'iit', 'nit', 'campus',
    ],
  },
  {
    categoryId: 'food',
    categoryLabel: 'Food & Dining',
    keywords: [
      'food', 'foodie', 'dining', 'dine', 'restaurant', 'restaurants', 'cafe', 'cafes',
      'bakery', 'cuisine', 'culinary', 'chef', 'recipe', 'recipes', 'thali',
      'fish curry', 'seafood', 'street food', 'xacuti', 'vindaloo', 'sorpotel',
      'bebinca', 'cafreal', 'ros omelette', 'poi', 'sannas', 'brunch', 'breakfast',
      'lunch', 'dinner', 'biryani', 'tiffin', 'eatery', 'eateries',
    ],
  },
  {
    categoryId: 'tourism',
    categoryLabel: 'Tourism',
    keywords: [
      'tourism', 'tourist', 'tourists', 'travel', 'traveller', 'travellers', 'traveler', 'travelers',
      'beach', 'beaches', 'shack', 'shacks', 'hotel', 'hotels', 'resort', 'resorts',
      'cruise', 'cruises', 'charter', 'charters', 'chartered', 'heritage', 'fort', 'forts',
      'waterfall', 'waterfalls', 'dudhsagar', 'hospitality', 'homestay', 'homestays',
      'lifeguard', 'lifeguards', 'gtdc', 'drishti', 'visitor', 'visitors',
      'sightseeing', 'vacation', 'holiday', 'holidaymakers', 'nightlife', 'casino', 'casinos',
      'water sports', 'watersports', 'parasailing', 'scuba', 'yacht', 'boating',
      'villa', 'villas', 'guest house', 'guesthouse', 'airbnb', 'ecotourism', 'eco-tourism',
      'agrotourism', 'agro-tourism', 'hinterland', 'occupancy', 'footfall', 'aguada', 'chapora',
      'spice plantation',
    ],
  },
  {
    categoryId: 'environment',
    categoryLabel: 'Environment',
    keywords: [
      'environment', 'forest', 'wildlife', 'tiger', 'sanctuary', 'crz', 'coastal',
      'pollution', 'mining', 'river', 'mandovi', 'zuari', 'mhadei', 'mahadayi',
      'flood', 'cyclone', 'rain', 'rainfall', 'imd', 'monsoon', 'landslide', 'climate',
    ],
  },
  {
    categoryId: 'business',
    categoryLabel: 'Business',
    keywords: [
      'business', 'economy', 'industry', 'industrial', 'idc', 'startup', 'it park',
      'investment', 'bank', 'gst', 'tax', 'market', 'price', 'fuel', 'petrol',
      'diesel', 'export', 'pharma', 'revenue', 'trade',
    ],
  },
  {
    categoryId: 'agriculture',
    categoryLabel: 'Agriculture',
    keywords: [
      'agriculture', 'farmer', 'farmers', 'farming', 'paddy', 'rice', 'cashew',
      'coconut', 'feni', 'horticulture', 'crop', 'crops', 'irrigation', 'dairy',
      'fisheries', 'fish production', 'trawler', 'fishermen',
    ],
  },
  {
    categoryId: 'sports',
    categoryLabel: 'Sports',
    keywords: [
      'sports', 'football', 'soccer', 'isl', 'fc goa', 'churchill', 'dempo',
      'cricket', 'hockey', 'badminton', 'athletics', 'marathon', 'tournament',
      'championship', 'medal', 'stadium', 'fatorda',
    ],
  },
  {
    categoryId: 'events',
    categoryLabel: 'Events',
    keywords: [
      'festival', 'carnival', 'shigmo', 'shigmotsav', 'sao joao', 'chavoth',
      'ganesh chaturthi', 'zatra', 'feast', 'iffi', 'film festival', 'concert',
      'exhibition', 'cultural', 'event', 'events',
    ],
  },
  {
    categoryId: 'local_news',
    categoryLabel: 'Local News',
    keywords: [
      'crime', 'police', 'arrest', 'arrested', 'theft', 'robbery', 'murder',
      'assault', 'fire', 'rescue', 'hospital', 'opd', 'ward', 'gram sabha',
      'civic', 'local', 'raid', 'seized',
    ],
  },
];

export function detectNewsCategoryLocal(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
}): { categoryId: NewsCategory; categoryLabel: string; matchedKeywords: string[] } {
  const titleText = (params.title || '').toLowerCase();
  const descText = (params.description || '').toLowerCase();
  const tagsText = [params.keywordsRaw ?? '', params.categoryRaw ?? '']
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const urlSlugText = extractUrlSlugTextLocal(params.url);

  const scores = new Map<
    NewsCategory,
    { label: string; score: number; matchedKeywords: Set<string>; order: number }
  >();
  let orderCounter = 0;

  const rawLower = (params.categoryRaw ?? '').trim().toLowerCase();
  if (rawLower) {
    let explicitCategory: { categoryId: NewsCategory; categoryLabel: string } | null = null;
    if (
      rawLower.includes('food') ||
      rawLower.includes('dining') ||
      rawLower.includes('cuisine') ||
      rawLower.includes('restaurant') ||
      rawLower.includes('culinary')
    ) {
      explicitCategory = { categoryId: 'food', categoryLabel: 'Food & Dining' };
    } else if (
      rawLower.includes('tour') ||
      rawLower.includes('travel') ||
      rawLower.includes('hospitality') ||
      rawLower.includes('vacation')
    ) {
      explicitCategory = { categoryId: 'tourism', categoryLabel: 'Tourism' };
    } else if (rawLower.includes('politic') || rawLower.includes('govt') || rawLower.includes('government')) {
      explicitCategory = { categoryId: 'government', categoryLabel: 'Politics & Govt' };
    } else if (rawLower.includes('road') || rawLower.includes('traffic') || rawLower.includes('transport')) {
      explicitCategory = { categoryId: 'roads', categoryLabel: 'Roads & Transport' };
    } else if (rawLower.includes('infra')) {
      explicitCategory = { categoryId: 'infrastructure', categoryLabel: 'Infrastructure' };
    } else if (rawLower.includes('edu') || rawLower.includes('school') || rawLower.includes('college')) {
      explicitCategory = { categoryId: 'education', categoryLabel: 'Education' };
    } else if (rawLower.includes('weather') || rawLower.includes('rain') || rawLower.includes('env') || rawLower.includes('forest')) {
      explicitCategory = { categoryId: 'environment', categoryLabel: 'Environment' };
    } else if (rawLower.includes('busi') || rawLower.includes('econ')) {
      explicitCategory = { categoryId: 'business', categoryLabel: 'Business' };
    } else if (rawLower.includes('agri') || rawLower.includes('farm')) {
      explicitCategory = { categoryId: 'agriculture', categoryLabel: 'Agriculture' };
    } else if (rawLower.includes('sport') || rawLower.includes('football') || rawLower.includes('cricket')) {
      explicitCategory = { categoryId: 'sports', categoryLabel: 'Sports' };
    } else if (rawLower.includes('event') || rawLower.includes('entertain') || rawLower.includes('fest')) {
      explicitCategory = { categoryId: 'events', categoryLabel: 'Events' };
    } else if (rawLower.includes('crime') || rawLower.includes('local') || rawLower.includes('city')) {
      explicitCategory = { categoryId: 'local_news', categoryLabel: 'Local News' };
    }
    if (explicitCategory) {
      scores.set(explicitCategory.categoryId, {
        label: explicitCategory.categoryLabel,
        score: 12,
        matchedKeywords: new Set([rawLower]),
        order: orderCounter++,
      });
    }
  }

  for (const rule of ADMIN_NEWS_CATEGORY_RULES) {
    let score = 0;
    const matched = new Set<string>();
    for (const kw of rule.keywords) {
      const re = new RegExp(`\\b${escapeRegexLiteralLocal(kw)}\\b`, 'i');
      let hit = false;
      if (titleText && re.test(titleText)) {
        score += 10;
        hit = true;
      }
      if (tagsText && re.test(tagsText)) {
        score += 7;
        hit = true;
      }
      if (descText && re.test(descText)) {
        score += 5;
        hit = true;
      }
      if (urlSlugText && re.test(urlSlugText)) {
        score += 4;
        hit = true;
      }
      if (hit) matched.add(kw);
    }
    if (score > 0) {
      scores.set(rule.categoryId, {
        label: rule.categoryLabel,
        score,
        matchedKeywords: matched,
        order: orderCounter++,
      });
    }
  }

  if (scores.size === 0) {
    return { categoryId: 'goa_news', categoryLabel: 'Goa News', matchedKeywords: [] };
  }

  const ranked = Array.from(scores.entries()).sort((a, b) => {
    if (b[1].score !== a[1].score) return b[1].score - a[1].score;
    return a[1].order - b[1].order;
  });
  const [bestId, best] = ranked[0]!;
  return {
    categoryId: bestId,
    categoryLabel: best.label,
    matchedKeywords: [...best.matchedKeywords],
  };
}

export function requiresSensitiveEscalationLocal(text: string): {
  escalate: boolean;
  matchedKeywords: string[];
} {
  const lower = text.toLowerCase();
  const matchedKeywords = SENSITIVE_ESCALATION_KEYWORDS.filter((kw) =>
    lower.includes(kw)
  );
  return {
    escalate: matchedKeywords.length > 0,
    matchedKeywords: [...matchedKeywords],
  };
}

export function buildAiEditorialSuggestionLocal(params: {
  title: string;
  body: string;
}): Record<string, unknown> {
  const combined = `${params.title} ${params.body}`.toLowerCase();
  let suggestedCategory: NewsCategory = 'local_news';
  if (/power|electricity|water|feeder|pipeline/.test(combined)) {
    suggestedCategory = 'infrastructure';
  } else if (/road|traffic|highway|bridge|accident/.test(combined)) {
    suggestedCategory = 'roads';
  } else if (/circular|gazette|collector|govt|government|panchayat/.test(combined)) {
    suggestedCategory = 'government';
  } else if (/festival|carnival|shigmo|zatra|feast|event/.test(combined)) {
    suggestedCategory = 'events';
  }

  const loc = matchConservativeGoaLocalityLocal({
    title: params.title,
    description: params.body,
  });
  const esc = requiresSensitiveEscalationLocal(combined);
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
  return {
    isAiDraft: true,
    requiresHumanReview: true,
    suggestedCategory,
    suggestedLocalityId: loc.id,
    suggestedLocalityName: loc.name,
    suggestedSummary: cleanBody
      ? cleanBody.slice(0, 220)
      : params.title.trim().slice(0, 160),
    warnings,
  };
}

export interface CmsContentDoc {
  id: string;
  contentType: CmsContentType;
  workflowState: CmsWorkflowState;
  title: string;
  summary: string;
  body: string;
  categoryId: string;
  mappedFeedCategory: NewsCategory;
  language: SupportedLanguage;
  primaryLocalityId: string;
  localityIds: string[];
  sourceId: string | null;
  sourceUrl: string | null;
  sourceAttribution: string | null;
  requiresHumanVerification: boolean;
  verificationChecklist: {
    sourceCrossChecked: boolean;
    localityConfirmed: boolean;
    safetyReviewed: boolean;
  };
  verifiedBy: string | null;
  verifiedAt: number | null;
  scheduledAt: number | null;
  publishedAt: number | null;
  expiresAt: number | null;
  currentVersion: number;
  templateFields: Record<string, unknown>;
  authorUid: string;
  updatedBy: string;
  createdAt: number;
  updatedAt: number;
}

export const ALLOWED_CMS_WORKFLOW_TRANSITIONS: Record<
  CmsWorkflowState,
  readonly CmsWorkflowState[]
> = {
  new: ['processing', 'needs_verification', 'draft', 'rejected', 'archived'],
  processing: ['needs_verification', 'draft', 'pending_approval', 'rejected', 'archived'],
  needs_verification: ['draft', 'pending_approval', 'approved', 'rejected', 'archived'],
  draft: ['needs_verification', 'pending_approval', 'approved', 'scheduled', 'published', 'archived'],
  pending_approval: ['needs_verification', 'draft', 'approved', 'scheduled', 'published', 'rejected', 'archived'],
  approved: ['scheduled', 'published', 'draft', 'archived'],
  scheduled: ['published', 'draft', 'archived'],
  published: ['archived', 'expired', 'draft'],
  rejected: ['draft', 'archived'],
  archived: ['draft'],
  expired: ['archived', 'draft'],
};

export function requiredPermissionForTransitionLocal(
  contentType: CmsContentType,
  targetState: CmsWorkflowState
): CmsPermission {
  if (targetState === 'published' || targetState === 'scheduled' || targetState === 'approved') {
    if (contentType === 'official_notice' || contentType === 'service_update') {
      return 'publish_official_notice';
    }
    if (contentType === 'public_alert') return 'publish_public_alert';
    if (contentType === 'community_update') return 'moderate_community';
    return 'approve_news_content';
  }
  if (targetState === 'rejected') {
    return contentType === 'community_update' ? 'moderate_community' : 'approve_news_content';
  }
  if (targetState === 'archived' || targetState === 'expired') {
    return 'edit_content';
  }
  return 'create_editorial_content';
}

export function sanitizeCmsContentInputLocal(params: {
  input: Partial<CmsContentDoc>;
  existing?: CmsContentDoc | null;
  uid: string;
  nowMs?: number;
}): CmsContentDoc {
  const now = params.nowMs ?? Date.now();
  const { input, existing } = params;

  const title = (input.title ?? existing?.title ?? '').trim().slice(0, 180);
  if (title.length < 3) {
    throw new Error('Content title must be at least 3 characters.');
  }
  const summary = (input.summary ?? existing?.summary ?? '').trim().slice(0, 500);
  const body = (input.body ?? existing?.body ?? '').trim().slice(0, 15000);
  const contentType = input.contentType ?? existing?.contentType ?? 'editorial_original';

  if (typeof input.sourceUrl === 'string' && input.sourceUrl.trim()) {
    assertSafeExternalHttpUrl(input.sourceUrl.trim());
  }
  const tf = (input.templateFields ?? {}) as Record<string, unknown>;
  if (typeof tf['officialDocumentUrl'] === 'string' && tf['officialDocumentUrl'].trim()) {
    assertSafeExternalHttpUrl(tf['officialDocumentUrl'].trim());
  }
  if (typeof tf['registrationUrl'] === 'string' && tf['registrationUrl'].trim()) {
    assertSafeExternalHttpUrl(tf['registrationUrl'].trim());
  }
  if (typeof tf['featuredImageUrl'] === 'string' && tf['featuredImageUrl'].trim()) {
    assertSafeExternalHttpUrl(tf['featuredImageUrl'].trim());
  }

  const localityIds =
    Array.isArray(input.localityIds) && input.localityIds.length > 0
      ? [...new Set(input.localityIds.map((id) => id.trim()).filter(Boolean))]
      : existing?.localityIds?.length
        ? existing.localityIds
        : ['loc_in_ga_sg_ponda'];

  const primaryLocalityId =
    input.primaryLocalityId?.trim() || localityIds[0] || 'loc_in_ga_sg_ponda';

  const id =
    existing?.id ??
    (input.id?.trim() || `cmsc_${now.toString(36)}_${randomShortId()}`);

  return {
    id,
    contentType,
    workflowState: existing?.workflowState ?? input.workflowState ?? 'draft',
    title,
    summary,
    body,
    categoryId: input.categoryId?.trim() || existing?.categoryId || 'cat_local_news',
    mappedFeedCategory:
      input.mappedFeedCategory ?? existing?.mappedFeedCategory ?? 'local_news',
    language: input.language ?? existing?.language ?? 'en',
    primaryLocalityId,
    localityIds,
    sourceId: input.sourceId !== undefined ? input.sourceId : existing?.sourceId ?? null,
    sourceUrl:
      input.sourceUrl !== undefined
        ? input.sourceUrl?.trim() || null
        : existing?.sourceUrl ?? null,
    sourceAttribution:
      input.sourceAttribution !== undefined
        ? input.sourceAttribution?.trim() || null
        : existing?.sourceAttribution ?? null,
    requiresHumanVerification:
      input.requiresHumanVerification ??
      existing?.requiresHumanVerification ??
      (contentType === 'official_notice' ||
        contentType === 'public_alert' ||
        contentType === 'service_update'),
    verificationChecklist: {
      sourceCrossChecked: Boolean(
        input.verificationChecklist?.sourceCrossChecked ??
          existing?.verificationChecklist?.sourceCrossChecked
      ),
      localityConfirmed: Boolean(
        input.verificationChecklist?.localityConfirmed ??
          existing?.verificationChecklist?.localityConfirmed
      ),
      safetyReviewed: Boolean(
        input.verificationChecklist?.safetyReviewed ??
          existing?.verificationChecklist?.safetyReviewed
      ),
    },
    verifiedBy: existing?.verifiedBy ?? null,
    verifiedAt: existing?.verifiedAt ?? null,
    scheduledAt:
      input.scheduledAt !== undefined ? input.scheduledAt : existing?.scheduledAt ?? null,
    publishedAt: existing?.publishedAt ?? null,
    expiresAt:
      input.expiresAt !== undefined ? input.expiresAt : existing?.expiresAt ?? null,
    currentVersion: (existing?.currentVersion ?? 0) + 1,
    templateFields: {
      ...(existing?.templateFields ?? {}),
      ...(input.templateFields ?? {}),
    },
    authorUid: existing?.authorUid ?? params.uid,
    updatedBy: params.uid,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
}

export function buildMobileNewsProjectionLocal(
  doc: CmsContentDoc,
  nowMs = Date.now()
): Record<string, unknown> {
  const loc = matchConservativeGoaLocalityLocal({
    title: doc.title,
    description: doc.summary,
  });
  const localityId = doc.primaryLocalityId || loc.id;
  const label =
    doc.contentType === 'official_notice' ||
    doc.contentType === 'public_alert' ||
    doc.contentType === 'service_update'
      ? 'official_update'
      : doc.contentType === 'sponsored' || doc.contentType === 'sponsored_content'
        ? 'sponsored'
        : doc.contentType === 'community_update'
          ? 'citizen_report'
          : 'verified_news';
  const status =
    doc.workflowState === 'published'
      ? 'published'
      : doc.workflowState === 'archived' || doc.workflowState === 'expired'
        ? 'removed'
        : 'pending_review';
  const featuredImageUrl =
    typeof doc.templateFields['featuredImageUrl'] === 'string'
      ? doc.templateFields['featuredImageUrl']
      : null;

  return {
    id: `cms_${doc.id}`,
    headline: doc.title.slice(0, 160),
    excerpt: (doc.summary || doc.body).slice(0, 500),
    category: doc.mappedFeedCategory,
    categoryLabel: doc.contentType.replace(/_/g, ' '),
    label,
    sourceType: doc.contentType === 'official_notice' ? 'official' : 'admin',
    publisherId: doc.sourceId,
    publisherSnapshot: {
      name: doc.sourceAttribution || 'Goa Connect Editorial',
      logoUrl: null,
      isVerified:
        doc.contentType === 'official_notice' ||
        doc.contentType === 'editorial_original',
    },
    authorId: doc.authorUid,
    sourceName: doc.sourceAttribution || 'Goa Connect',
    sourceUrl: doc.sourceUrl || 'https://prashiln79.github.io/Nextdoor/',
    thumbnailUrl: featuredImageUrl,
    localityId,
    localityAncestors: Array.from(
      new Set(['loc_in', 'loc_in_ga', ...doc.localityIds])
    ),
    localitySnapshot: {
      id: localityId,
      name: loc.name,
      level: 'city_village',
    },
    sourcePublishedAt: doc.publishedAt ?? nowMs,
    ingestedAt: doc.createdAt,
    status,
    isWithdrawn: false,
    engagement: {
      likeCount: 0,
      commentCount: 0,
      shareCount: 0,
      bookmarkCount: 0,
    },
    createdAt: doc.createdAt,
    updatedAt: nowMs,
  };
}

export function buildMobilePostProjectionLocal(
  doc: CmsContentDoc,
  nowMs = Date.now()
): Record<string, unknown> {
  const loc = matchConservativeGoaLocalityLocal({
    title: doc.title,
    description: doc.summary,
  });
  const localityId = doc.primaryLocalityId || loc.id;
  const postType =
    doc.contentType === 'official_notice' || doc.contentType === 'service_update'
      ? 'announcement'
      : doc.contentType === 'local_guide'
        ? 'recommendation'
        : 'text';
  const moderationStatus =
    doc.workflowState === 'published' ? 'active' : 'hidden';
  const body = doc.body?.trim()
    ? `${doc.title}\n\n${doc.body.trim()}`
    : doc.summary?.trim()
      ? `${doc.title}\n\n${doc.summary.trim()}`
      : doc.title;

  return {
    id: `cms_${doc.id}`,
    authorId: doc.authorUid,
    authorSnapshot: {
      displayName: doc.sourceAttribution || 'Goa Connect Editorial',
      avatarUrl: null,
      badges: {
        verifiedResident: false,
        verifiedPublisher: doc.contentType === 'news' || doc.contentType === 'official_notice',
        verifiedBusiness: false,
      },
    },
    type: postType,
    body: body.slice(0, 4000),
    media: [],
    localityId,
    localityAncestors: Array.from(
      new Set(['loc_in', 'loc_in_ga', ...doc.localityIds])
    ),
    localitySnapshot: {
      id: localityId,
      name: loc.name,
      level: 'city_village',
    },
    visibility: 'public',
    groupId: null,
    groupVisibility: null,
    categoryTag: doc.mappedFeedCategory || 'local_updates',
    moderationStatus,
    engagement: { likeCount: 0, commentCount: 0, shareCount: 0 },
    isEdited: false,
    editedAt: null,
    createdAt: doc.publishedAt ?? doc.createdAt ?? nowMs,
    updatedAt: nowMs,
  };
}

export function buildMobileAlertProjectionLocal(
  doc: CmsContentDoc,
  nowMs = Date.now()
): Record<string, unknown> {
  const severity =
    typeof doc.templateFields['severity'] === 'string'
      ? doc.templateFields['severity']
      : 'warning';
  return {
    id: `cmsalert_${doc.id}`,
    localityId: doc.primaryLocalityId,
    localityAncestors: Array.from(
      new Set(['loc_in', 'loc_in_ga', ...doc.localityIds])
    ),
    localitySnapshot: {
      id: doc.primaryLocalityId,
      name: doc.primaryLocalityId,
      level: 'city_village',
    },
    title: doc.title,
    body: doc.summary || doc.body.slice(0, 500),
    severity,
    active: doc.workflowState === 'published',
    expiresAt: doc.expiresAt,
    createdBy: doc.authorUid,
    createdAt: doc.publishedAt ?? nowMs,
  };
}

export function buildStoryClustersLocal(
  items: ReadonlyArray<{
    id: string;
    title: string;
    localityIds: string[];
    publishedAt: number;
  }>,
  nowMs = Date.now()
): Array<{
  id: string;
  canonicalTitle: string;
  primaryArticleId: string;
  articleIds: string[];
  localityIds: string[];
  sourceCount: number;
  updatedAt: number;
}> {
  const clusters: Array<{
    tokens: Set<string>;
    items: Array<{ id: string; title: string; localityIds: string[]; publishedAt: number }>;
  }> = [];

  for (const item of items) {
    const words = item.title
      .toLowerCase()
      .replace(/[^a-z0-9\s]/g, ' ')
      .split(/\s+/)
      .filter((w) => w.length >= 4);
    const tokens = new Set(words);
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

const seedLocalityById = new Map(GOA_LOCALITIES_SEED.map((loc) => [loc.id, loc]));

function normalizeBusinessCategoryValue(rawCategory: unknown): BusinessCategory {
  const normalized = String(rawCategory ?? 'local_professionals')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if ((BUSINESS_CATEGORIES as readonly string[]).includes(normalized)) {
    return normalized as BusinessCategory;
  }
  throw new Error(
    `Unsupported Local Fave category "${String(rawCategory ?? '')}". Allowed: ${BUSINESS_CATEGORIES.join(', ')}`
  );
}

function assertOptionalNullableUrl(rawValue: unknown, fieldName: string): string | null {
  if (typeof rawValue !== 'string' || !rawValue.trim()) return null;
  const normalized = assertSafeExternalHttpUrl(rawValue.trim());
  if (normalized.length < 10 || normalized.length > 600) {
    throw new Error(`${fieldName} must be between 10 and 600 characters.`);
  }
  return normalized;
}

/**
 * Validates and normalizes an Admin/JSON Local Fave entry into a strict `BusinessProfile` record
 * compatible with Firestore `isValidBusinessProfile` rules.
 */
export function buildLocalFavBusinessProfileLocal(params: {
  id?: string;
  ownerId: string;
  name: unknown;
  category: unknown;
  description?: unknown;
  serviceAreaText?: unknown;
  address?: unknown;
  services?: unknown;
  localityId?: unknown;
  contactPhone?: unknown;
  websiteUrl?: unknown;
  openingHours?: unknown;
  logoUrl?: unknown;
  coverUrl?: unknown;
  isVerified?: unknown;
  status?: unknown;
  nowMs?: number;
}): BusinessProfile {
  const now = params.nowMs ?? Date.now();
  const name = typeof params.name === 'string' ? params.name.trim().slice(0, 120) : '';
  if (name.length < 2) {
    throw new Error('Business name must be at least 2 characters.');
  }

  const category = normalizeBusinessCategoryValue(params.category);
  const requestedLoc =
    typeof params.localityId === 'string' && params.localityId.trim()
      ? resolveCanonicalLocalityId(params.localityId.trim())
      : 'loc_in_ga_sg_ponda';
  const locNode = seedLocalityById.get(requestedLoc) ?? seedLocalityById.get('loc_in_ga')!;
  const localityAncestors = Array.from(
    new Set([...(locNode.ancestors ?? []), locNode.id])
  ).slice(0, 6);
  const localitySnapshot = buildLocalitySnapshot(locNode, seedLocalityById);

  const rawServiceArea =
    typeof params.serviceAreaText === 'string' ? params.serviceAreaText.trim() : '';
  const serviceAreaText = (rawServiceArea || localitySnapshot.name).slice(0, 200);

  const address =
    typeof params.address === 'string' && params.address.trim()
      ? params.address.trim().slice(0, 240)
      : null;

  const services = Array.isArray(params.services)
    ? params.services
        .map((s) => (typeof s === 'string' ? s.trim().slice(0, 60) : ''))
        .filter(Boolean)
        .slice(0, 15)
    : typeof params.services === 'string'
      ? params.services
          .split(',')
          .map((s) => s.trim().slice(0, 60))
          .filter(Boolean)
          .slice(0, 15)
      : [];

  const description =
    typeof params.description === 'string' ? params.description.trim().slice(0, 1500) : '';

  let contactPhone: string | null = null;
  if (typeof params.contactPhone === 'string' && params.contactPhone.trim()) {
    const cleanPhone = params.contactPhone.trim().slice(0, 30);
    if (cleanPhone.length < 3) {
      throw new Error('Contact phone must be at least 3 characters when provided.');
    }
    contactPhone = cleanPhone;
  }

  let openingHours: string | null = null;
  if (typeof params.openingHours === 'string' && params.openingHours.trim()) {
    openingHours = params.openingHours.trim().slice(0, 120);
  }

  const websiteUrl = assertOptionalNullableUrl(params.websiteUrl, 'Website URL');
  const logoUrl = assertOptionalNullableUrl(params.logoUrl, 'Logo URL');
  const coverUrl = assertOptionalNullableUrl(params.coverUrl, 'Cover URL');

  const id =
    typeof params.id === 'string' && params.id.trim().length >= 3
      ? params.id.trim().slice(0, 120)
      : `biz_${now.toString(36)}_${randomShortId()}`;

  const rawStatus = typeof params.status === 'string' ? params.status : 'pending';
  const status: BusinessProfile['status'] =
    rawStatus === 'active' || rawStatus === 'suspended' ? rawStatus : 'pending';
  const isVerified = Boolean(params.isVerified);

  return {
    id,
    ownerId: params.ownerId,
    name,
    logoUrl,
    coverUrl,
    gallery: [],
    description,
    category,
    serviceAreaText,
    address,
    localityId: localitySnapshot.id,
    localityAncestors,
    localitySnapshot,
    contactPhone,
    websiteUrl,
    openingHours,
    services,
    authorizedRepresentatives: [],
    claimedStatus: 'unclaimed',
    claimedBy: null,
    claimedAt: null,
    verificationStatus: isVerified ? 'verified' : 'unverified',
    verifiedBy: isVerified ? params.ownerId : null,
    verifiedAt: isVerified ? now : null,
    isVerified,
    recommendationCount: 0,
    status,
    createdAt: now,
    updatedAt: now,
  };
}

function normalizeMarketplaceCategoryValue(rawCategory: unknown): MarketplaceCategory {
  const normalized = String(rawCategory ?? 'household')
    .trim()
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
  if ((MARKETPLACE_CATEGORIES as readonly string[]).includes(normalized)) {
    return normalized as MarketplaceCategory;
  }
  throw new Error(
    `Unsupported Marketplace category "${String(rawCategory ?? '')}". Allowed: ${MARKETPLACE_CATEGORIES.join(', ')}`
  );
}

/**
 * Validates and normalizes an Admin/JSON Marketplace entry into a strict `MarketplaceListing` record
 * compatible with Firestore `isValidMarketplaceListing` rules.
 */
export function buildSeededMarketplaceListingLocal(params: {
  id?: string;
  sellerId: string;
  sellerName?: string;
  title: unknown;
  description: unknown;
  category: unknown;
  priceInr?: unknown;
  originalPriceInr?: unknown;
  isFree?: unknown;
  condition?: unknown;
  contactPreference?: unknown;
  localityId?: unknown;
  media?: MediaAttachment[];
  imageUrl?: unknown;
  status?: unknown;
  expiresAt?: unknown;
  nowMs?: number;
}): MarketplaceListing {
  const now = params.nowMs ?? Date.now();
  const title = typeof params.title === 'string' ? params.title.trim().slice(0, 140) : '';
  if (title.length < 3) {
    throw new Error('Listing title must be at least 3 characters.');
  }
  const description =
    typeof params.description === 'string' ? params.description.trim().slice(0, 2000) : '';
  if (description.length < 5) {
    throw new Error('Listing description must be at least 5 characters.');
  }

  const isFree = Boolean(params.isFree);
  const parsedPrice = Number(params.priceInr ?? 0);
  const priceInr = isFree
    ? 0
    : Number.isFinite(parsedPrice) && parsedPrice >= 0
      ? Math.min(100_000_000, Math.round(parsedPrice))
      : 0;
  const parsedOrig = params.originalPriceInr !== undefined && params.originalPriceInr !== null && params.originalPriceInr !== ''
    ? Number(params.originalPriceInr)
    : null;
  const originalPriceInr =
    !isFree && parsedOrig !== null && Number.isFinite(parsedOrig) && parsedOrig > priceInr
      ? Math.min(100_000_000, Math.round(parsedOrig))
      : null;

  const category: MarketplaceCategory = isFree
    ? 'free_items'
    : normalizeMarketplaceCategoryValue(params.category);

  const rawCond =
    typeof params.condition === 'string' ? params.condition.trim().toLowerCase().replace(/[\s-]+/g, '_') : '';
  const condition: MarketplaceCondition | null = (MARKETPLACE_CONDITIONS as readonly string[]).includes(rawCond)
    ? (rawCond as MarketplaceCondition)
    : null;

  const rawContactPref =
    typeof params.contactPreference === 'string'
      ? params.contactPreference.trim().toLowerCase()
      : 'in_app_inquiry';
  const contactPreference: MarketplaceContactPreference = (
    MARKETPLACE_CONTACT_PREFERENCES as readonly string[]
  ).includes(rawContactPref)
    ? (rawContactPref as MarketplaceContactPreference)
    : 'in_app_inquiry';

  const requestedLoc =
    typeof params.localityId === 'string' && params.localityId.trim()
      ? resolveCanonicalLocalityId(params.localityId.trim())
      : 'loc_in_ga_sg_ponda';
  const locNode = seedLocalityById.get(requestedLoc) ?? seedLocalityById.get('loc_in_ga')!;
  const localityAncestors = Array.from(
    new Set([...(locNode.ancestors ?? []), locNode.id])
  ).slice(0, 6);
  const localitySnapshot = buildLocalitySnapshot(locNode, seedLocalityById);

  const media: MediaAttachment[] = Array.isArray(params.media) ? [...params.media] : [];
  const imageUrl = assertOptionalNullableUrl(params.imageUrl, 'Image URL');
  if (imageUrl && media.length === 0) {
    media.push({
      mediaId: `seed_${now.toString(36)}_${randomShortId()}`,
      objectKey: `marketplace/seed/${now.toString(36)}.jpg`,
      url: imageUrl,
      type: 'image',
      mimeType: 'image/jpeg',
      fileSize: 1024,
    });
  }

  const rawStatus = typeof params.status === 'string' ? params.status : 'active';
  const status: MarketplaceListing['status'] =
    rawStatus === 'reserved' || rawStatus === 'sold' ? rawStatus : 'active';

  const id =
    typeof params.id === 'string' && params.id.trim().length >= 3
      ? params.id.trim().slice(0, 120)
      : `mkt_${now.toString(36)}_${randomShortId()}`;

  const sellerSnapshot: AuthorSnapshot = {
    displayName: (params.sellerName || 'Goa Connect Seller').trim().slice(0, 60),
    avatarUrl: null,
    badges: {
      verifiedResident: false,
      verifiedLocalityId: null,
      verifiedPublisher: false,
      verifiedBusiness: false,
    },
  };

  const expiresAt =
    typeof params.expiresAt === 'number' && params.expiresAt > now
      ? params.expiresAt
      : computeDefaultListingExpiry(now);

  return {
    id,
    sellerId: params.sellerId,
    sellerSnapshot,
    title,
    description,
    category,
    priceInr,
    originalPriceInr,
    isFree,
    condition,
    contactPreference,
    media: media.slice(0, 10),
    localityId: localitySnapshot.id,
    localityAncestors,
    localitySnapshot,
    status,
    expiresAt,
    createdAt: now,
    updatedAt: now,
  };
}

export function normalizeSeedingText(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function normalizeDedupeUrlValue(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    const keepParams = Array.from(parsed.searchParams.entries())
      .filter(([k]) => !/^utm_|^fbclid$|^gclid$/i.test(k))
      .sort(([a], [b]) => a.localeCompare(b));
    const search = keepParams.length > 0 ? `?${new URLSearchParams(keepParams).toString()}` : '';
    const pathname = parsed.pathname.replace(/\/+$/, '') || '';
    return `${parsed.protocol.toLowerCase()}//${parsed.hostname.toLowerCase()}${pathname}${search}`;
  } catch {
    return trimmed.toLowerCase().replace(/\/+$/, '');
  }
}

export function buildCmsContentDedupeKeys(item: {
  id?: unknown;
  title?: unknown;
  contentType?: unknown;
  primaryLocalityId?: unknown;
  localityIds?: unknown;
  sourceUrl?: unknown;
}): string[] {
  const keys: string[] = [];
  if (typeof item.id === 'string' && item.id.trim().length >= 3) {
    keys.push(`id:${item.id.trim()}`);
  }
  const titleKey = normalizeSeedingText(item.title);
  const typeKey = String(item.contentType ?? 'local_guide').trim().toLowerCase();
  const locs = new Set<string>();
  if (typeof item.primaryLocalityId === 'string' && item.primaryLocalityId.trim()) {
    locs.add(resolveCanonicalLocalityId(item.primaryLocalityId.trim()));
  }
  if (Array.isArray(item.localityIds)) {
    for (const loc of item.localityIds) {
      if (typeof loc === 'string' && loc.trim()) {
        locs.add(resolveCanonicalLocalityId(loc.trim()));
      }
    }
  }
  if (locs.size === 0) locs.add('loc_in_ga');
  if (titleKey) {
    for (const loc of locs) {
      keys.push(`cms:${typeKey}:${loc}:${titleKey}`);
    }
    const urlKey = normalizeDedupeUrlValue(item.sourceUrl);
    if (urlKey) {
      keys.push(`cmsurl:${typeKey}:${urlKey}:${titleKey}`);
    }
  }
  return keys;
}

export function buildLocalFavDedupeKeys(item: {
  id?: unknown;
  name?: unknown;
  localityId?: unknown;
  contactPhone?: unknown;
}): string[] {
  const keys: string[] = [];
  if (typeof item.id === 'string' && item.id.trim().length >= 3) {
    keys.push(`id:${item.id.trim()}`);
  }
  const nameKey = normalizeSeedingText(item.name);
  const locKey =
    typeof item.localityId === 'string' && item.localityId.trim()
      ? resolveCanonicalLocalityId(item.localityId.trim())
      : 'loc_in_ga';
  if (nameKey) {
    keys.push(`biz:${locKey}:${nameKey}`);
    const phoneDigits = String(item.contactPhone ?? '').replace(/\D+/g, '');
    if (phoneDigits.length >= 6) {
      keys.push(`bizphone:${nameKey}:${phoneDigits}`);
    }
  }
  return keys;
}

export function buildMarketplaceDedupeKeys(item: {
  id?: unknown;
  title?: unknown;
  localityId?: unknown;
  priceInr?: unknown;
  isFree?: unknown;
  description?: unknown;
}): string[] {
  const keys: string[] = [];
  if (typeof item.id === 'string' && item.id.trim().length >= 3) {
    keys.push(`id:${item.id.trim()}`);
  }
  const titleKey = normalizeSeedingText(item.title);
  const locKey =
    typeof item.localityId === 'string' && item.localityId.trim()
      ? resolveCanonicalLocalityId(item.localityId.trim())
      : 'loc_in_ga';
  const pricePart = item.isFree ? 'free' : String(Math.max(0, Math.round(Number(item.priceInr ?? 0))));
  if (titleKey) {
    keys.push(`mkt:${locKey}:${titleKey}:${pricePart}`);
    const descKey = normalizeSeedingText(item.description);
    if (descKey) {
      keys.push(`mktdesc:${locKey}:${titleKey}:${descKey.slice(0, 140)}`);
    }
  }
  return keys;
}

export function findDuplicateMatch(
  keys: readonly string[],
  existingKeyMap: ReadonlyMap<string, string>,
  batchKeyMap: ReadonlyMap<string, string>
): { source: 'existing' | 'batch'; matchedLabel: string } | null {
  for (const key of keys) {
    const existingLabel = existingKeyMap.get(key);
    if (existingLabel) {
      return { source: 'existing', matchedLabel: existingLabel };
    }
    const batchLabel = batchKeyMap.get(key);
    if (batchLabel) {
      return { source: 'batch', matchedLabel: batchLabel };
    }
  }
  return null;
}
