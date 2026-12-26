import type { CmsRole, UserRole, VerifiedFirebaseUser } from './firebaseAuth';
import { PolicyError } from './mediaPolicy';
import type { NewsFeedCategory } from './newsEngine';

export type CmsPermission =
  | 'view_dashboard'
  | 'view_analytics'
  | 'manage_sources'
  | 'trigger_ingestion'
  | 'create_editorial_content'
  | 'edit_content'
  | 'approve_news_content'
  | 'publish_official_notice'
  | 'publish_public_alert'
  | 'moderate_community'
  | 'publish_community_post'
  | 'escalate_sensitive'
  | 'manage_events'
  | 'manage_localities'
  | 'manage_distribution'
  | 'manage_roles'
  | 'manage_system_settings'
  | 'view_audit_logs';

export const CMS_ROLE_LABELS: Record<CmsRole, string> = {
  super_admin: 'Super Admin',
  admin: 'Administrator',
  editor_in_chief: 'Editor-in-Chief',
  news_editor: 'News Editor',
  content_editor: 'Content Editor',
  moderator: 'Moderator',
  source_manager: 'Source Manager',
  analyst: 'Analyst',
};

export const CMS_ROLE_DESCRIPTIONS: Record<CmsRole, string> = {
  super_admin: 'Full platform governance, role assignment, emergency override, and system settings.',
  admin: 'Operational administration, official notice publishing, localization, and staff management.',
  editor_in_chief: 'Senior editorial oversight, official notices, public alerts, corrections, and escalation.',
  news_editor: 'Reviews, verifies, and publishes publisher/editorial news stories and schedules.',
  content_editor: 'Drafts and edits editorial articles, guides, and events for approval.',
  moderator: 'Reviews community submissions, reported posts, and escalates sensitive content.',
  source_manager: 'Manages source registry, RSS/Atom integrations, and fetch health monitoring.',
  analyst: 'Read-only access to coverage metrics, performance analytics, and audit trails.',
};

export const CMS_ROLE_PERMISSIONS: Record<CmsRole, readonly CmsPermission[]> = {
  super_admin: [
    'view_dashboard',
    'view_analytics',
    'manage_sources',
    'trigger_ingestion',
    'create_editorial_content',
    'edit_content',
    'approve_news_content',
    'publish_official_notice',
    'publish_public_alert',
    'moderate_community',
    'publish_community_post',
    'escalate_sensitive',
    'manage_events',
    'manage_localities',
    'manage_distribution',
    'manage_roles',
    'manage_system_settings',
    'view_audit_logs',
  ],
  admin: [
    'view_dashboard',
    'view_analytics',
    'manage_sources',
    'trigger_ingestion',
    'create_editorial_content',
    'edit_content',
    'approve_news_content',
    'publish_official_notice',
    'publish_public_alert',
    'moderate_community',
    'publish_community_post',
    'escalate_sensitive',
    'manage_events',
    'manage_localities',
    'manage_distribution',
    'manage_roles',
    'manage_system_settings',
    'view_audit_logs',
  ],
  editor_in_chief: [
    'view_dashboard',
    'view_analytics',
    'manage_sources',
    'trigger_ingestion',
    'create_editorial_content',
    'edit_content',
    'approve_news_content',
    'publish_official_notice',
    'publish_public_alert',
    'moderate_community',
    'publish_community_post',
    'escalate_sensitive',
    'manage_events',
    'manage_distribution',
    'view_audit_logs',
  ],
  news_editor: [
    'view_dashboard',
    'view_analytics',
    'trigger_ingestion',
    'create_editorial_content',
    'edit_content',
    'approve_news_content',
    'manage_events',
    'manage_distribution',
  ],
  content_editor: [
    'view_dashboard',
    'create_editorial_content',
    'edit_content',
    'manage_events',
  ],
  moderator: [
    'view_dashboard',
    'moderate_community',
    'escalate_sensitive',
    'view_audit_logs',
  ],
  source_manager: [
    'view_dashboard',
    'manage_sources',
    'trigger_ingestion',
  ],
  analyst: [
    'view_dashboard',
    'view_analytics',
    'view_audit_logs',
  ],
};

export function resolveEffectiveCmsRoleForUser(user: VerifiedFirebaseUser): CmsRole | null {
  if (user.isAnonymous || user.accountStatus === 'suspended' || user.accountStatus === 'deleted') {
    return null;
  }
  if (user.cmsRole && user.cmsRole in CMS_ROLE_PERMISSIONS) {
    return user.cmsRole;
  }
  if (user.role === 'admin') return 'admin';
  if (user.role === 'moderator') return 'moderator';
  return null;
}

export function hasCmsPermission(
  cmsRole: CmsRole | null | undefined,
  permission: CmsPermission
): boolean {
  if (!cmsRole) return false;
  return CMS_ROLE_PERMISSIONS[cmsRole].includes(permission);
}

export function assertCmsPermission(
  user: VerifiedFirebaseUser,
  permission: CmsPermission
): CmsRole {
  if (user.accountStatus === 'suspended' || user.accountStatus === 'deleted') {
    throw new PolicyError(403, 'Staff account is suspended or inactive.');
  }
  if (user.isAnonymous) {
    throw new PolicyError(403, 'Guest accounts cannot access CMS APIs.');
  }
  const effectiveRole = resolveEffectiveCmsRoleForUser(user);
  if (!effectiveRole || !hasCmsPermission(effectiveRole, permission)) {
    throw new PolicyError(
      403,
      `Role "${effectiveRole ?? 'user'}" lacks required CMS permission "${permission}".`
    );
  }
  return effectiveRole;
}

export function canAssignCmsRole(
  actorRole: CmsRole | null | undefined,
  targetRole: CmsRole
): boolean {
  if (!hasCmsPermission(actorRole, 'manage_roles')) return false;
  if (targetRole === 'super_admin' && actorRole !== 'super_admin') {
    return false;
  }
  return true;
}

export function mapCmsRoleToLegacyUserRole(cmsRole: CmsRole): UserRole {
  if (cmsRole === 'super_admin' || cmsRole === 'admin') {
    return 'admin';
  }
  return 'moderator';
}

export interface CmsCategorySeedDoc {
  id: string;
  slug: string;
  name: string;
  localizedNames: { kok?: string; mr?: string };
  contentTypes: string[];
  mappedFeedCategory: NewsFeedCategory;
  requiresHumanVerification: boolean;
  sortOrder: number;
  isActive: boolean;
  updatedAt: number;
}

export function buildDefaultCmsCategories(nowMs = Date.now()): CmsCategorySeedDoc[] {
  return [
    {
      id: 'cat_local_news',
      slug: 'local-news',
      name: 'Local News',
      localizedNames: { kok: 'थळाव्यो खबरो', mr: 'स्थानिक बातम्या' },
      contentTypes: ['publisher_news', 'editorial_original', 'community_update'],
      mappedFeedCategory: 'local_news',
      requiresHumanVerification: false,
      sortOrder: 1,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_govt_notices',
      slug: 'government-notices',
      name: 'Government Notices & Circulars',
      localizedNames: { kok: 'सरकारी नोटीस', mr: 'सरकारी सूचना' },
      contentTypes: ['official_notice'],
      mappedFeedCategory: 'government',
      requiresHumanVerification: true,
      sortOrder: 2,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_public_alerts',
      slug: 'public-alerts',
      name: 'Public Safety & Emergency Alerts',
      localizedNames: { kok: 'तातडीची सुचोवणी', mr: 'सार्वजनिक इशारे' },
      contentTypes: ['public_alert', 'official_notice'],
      mappedFeedCategory: 'government',
      requiresHumanVerification: true,
      sortOrder: 3,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_power_water',
      slug: 'power-water-utilities',
      name: 'Power Shutdown & Water Supply',
      localizedNames: { kok: 'वीज आनी उदक', mr: 'वीज व पाणीपुरवठा' },
      contentTypes: ['official_notice', 'public_alert'],
      mappedFeedCategory: 'infrastructure',
      requiresHumanVerification: true,
      sortOrder: 4,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_roads_traffic',
      slug: 'roads-traffic',
      name: 'Roads, Bridges & Traffic',
      localizedNames: { kok: 'रस्ते आनी येरादारी', mr: 'रस्ते व वाहतूक' },
      contentTypes: ['public_alert', 'official_notice', 'publisher_news', 'community_update'],
      mappedFeedCategory: 'roads',
      requiresHumanVerification: false,
      sortOrder: 5,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_events_festivals',
      slug: 'events-festivals',
      name: 'Goa Events, Festivals & Zatras',
      localizedNames: { kok: 'सण आनी परबो', mr: 'सण व उत्सव' },
      contentTypes: ['event', 'editorial_original'],
      mappedFeedCategory: 'events',
      requiresHumanVerification: false,
      sortOrder: 6,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_heritage_tourism',
      slug: 'heritage-culture-tourism',
      name: 'Heritage, Culture & Tourism',
      localizedNames: { kok: 'संस्कृती आनी पर्यटन', mr: 'संस्कृती व पर्यटन' },
      contentTypes: ['guide', 'editorial_original', 'event'],
      mappedFeedCategory: 'tourism',
      requiresHumanVerification: false,
      sortOrder: 7,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_education_jobs',
      slug: 'education',
      name: 'Education & Schools',
      localizedNames: { kok: 'शिक्षण', mr: 'शिक्षण' },
      contentTypes: ['official_notice', 'publisher_news', 'guide'],
      mappedFeedCategory: 'education',
      requiresHumanVerification: false,
      sortOrder: 8,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_agriculture_env',
      slug: 'agriculture-environment',
      name: 'Agriculture & Environment',
      localizedNames: { kok: 'शेतकी आनी पर्यावरण', mr: 'कृषी व पर्यावरण' },
      contentTypes: ['official_notice', 'publisher_news', 'guide'],
      mappedFeedCategory: 'agriculture',
      requiresHumanVerification: false,
      sortOrder: 9,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_business_local',
      slug: 'business-sponsored',
      name: 'Local Business & Sponsored',
      localizedNames: { kok: 'वेवसाय आनी जाहिरात', mr: 'व्यवसाय व प्रायोजित' },
      contentTypes: ['sponsored', 'publisher_news'],
      mappedFeedCategory: 'business',
      requiresHumanVerification: false,
      sortOrder: 10,
      isActive: true,
      updatedAt: nowMs,
    },
    {
      id: 'cat_food_dining',
      slug: 'food-dining',
      name: 'Food & Dining',
      localizedNames: { kok: 'खाण आनी जेवण', mr: 'अन्न व खाद्यसंस्कृती' },
      contentTypes: ['guide', 'editorial_original', 'publisher_news'],
      mappedFeedCategory: 'food',
      requiresHumanVerification: false,
      sortOrder: 11,
      isActive: true,
      updatedAt: nowMs,
    },
  ];
}

export const SUPPORTED_CMS_LANGUAGES = [
  { code: 'en', label: 'English', nativeLabel: 'English', active: true },
  { code: 'kok', label: 'Konkani', nativeLabel: 'कोंकणी / Konkani', active: true },
  { code: 'mr', label: 'Marathi', nativeLabel: 'मराठी', active: true },
  { code: 'hi', label: 'Hindi', nativeLabel: 'हिन्दी', active: false },
] as const;

export interface VerifiedGoaSourceSeedRecord {
  id: string;
  publisherId: string | null;
  name: string;
  sourceType:
    | 'news_publisher'
    | 'government_department'
    | 'district_administration'
    | 'police'
    | 'weather_department'
    | 'electricity_department'
    | 'tourism_department'
    | 'event_organizer'
    | 'community_organization'
    | 'manual_source';
  websiteUrl: string;
  feedUrl: string | null;
  apiEndpoint: string | null;
  logoUrl: string | null;
  languages: string[];
  localityIds: string[];
  categoryIds: string[];
  ingestionMethod: 'rss' | 'atom' | 'api' | 'sitemap' | 'manual_monitor' | 'official_portal';
  fetchFrequencyMinutes: number;
  copyrightPolicy:
    | 'public_domain_govt'
    | 'link_and_excerpt_only'
    | 'licensed_syndication'
    | 'creative_commons'
    | 'community_consent'
    | 'restricted';
  attributionRequirement: string;
  verificationStatus: 'unverified' | 'pending' | 'verified' | 'rejected';
  trustLevel: 'UNVERIFIED' | 'VERIFIED' | 'TRUSTED' | 'SUSPENDED';
  publishingMode: 'AUTO_PUBLISH' | 'REVIEW_REQUIRED' | 'IMPORT_ONLY';
  isActive: boolean;
  lastSuccessfulFetchAt: number | null;
  lastError: string | null;
  itemsCollectedCount: number;
}

export const VERIFIED_GOA_SOURCE_SEED_LIST: readonly VerifiedGoaSourceSeedRecord[] = [
  {
    id: 'src_goa_gov_in',
    publisherId: null,
    name: 'Goa State Official Portal',
    sourceType: 'government_department',
    websiteUrl: 'https://goa.gov.in',
    feedUrl: null,
    apiEndpoint: null,
    logoUrl: null,
    languages: ['en', 'kok'],
    localityIds: ['loc_in_ga'],
    categoryIds: ['cat_govt_notices'],
    ingestionMethod: 'official_portal',
    fetchFrequencyMinutes: 120,
    copyrightPolicy: 'public_domain_govt',
    attributionRequirement: 'Cite Government of Goa (goa.gov.in).',
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    publishingMode: 'REVIEW_REQUIRED',
    isActive: true,
    lastSuccessfulFetchAt: null,
    lastError: null,
    itemsCollectedCount: 0,
  },
  {
    id: 'src_south_goa_collectorate',
    publisherId: null,
    name: 'South Goa District Collectorate',
    sourceType: 'district_administration',
    websiteUrl: 'https://southgoa.nic.in',
    feedUrl: null,
    apiEndpoint: null,
    logoUrl: null,
    languages: ['en'],
    localityIds: ['loc_in_ga_sg', 'loc_in_ga_sg_ponda'],
    categoryIds: ['cat_govt_notices', 'cat_public_alerts'],
    ingestionMethod: 'official_portal',
    fetchFrequencyMinutes: 60,
    copyrightPolicy: 'public_domain_govt',
    attributionRequirement: 'Cite Collectorate of South Goa (southgoa.nic.in).',
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    publishingMode: 'REVIEW_REQUIRED',
    isActive: true,
    lastSuccessfulFetchAt: null,
    lastError: null,
    itemsCollectedCount: 0,
  },
  {
    id: 'src_north_goa_collectorate',
    publisherId: null,
    name: 'North Goa District Collectorate',
    sourceType: 'district_administration',
    websiteUrl: 'https://northgoa.gov.in',
    feedUrl: null,
    apiEndpoint: null,
    logoUrl: null,
    languages: ['en'],
    localityIds: ['loc_in_ga_ng'],
    categoryIds: ['cat_govt_notices', 'cat_public_alerts'],
    ingestionMethod: 'official_portal',
    fetchFrequencyMinutes: 60,
    copyrightPolicy: 'public_domain_govt',
    attributionRequirement: 'Cite Collectorate of North Goa (northgoa.gov.in).',
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    publishingMode: 'REVIEW_REQUIRED',
    isActive: true,
    lastSuccessfulFetchAt: null,
    lastError: null,
    itemsCollectedCount: 0,
  },
  {
    id: 'src_kushavati_district',
    publisherId: null,
    name: 'Kushavati District Administration',
    sourceType: 'district_administration',
    websiteUrl: 'https://kushavati.goa.gov.in',
    feedUrl: null,
    apiEndpoint: null,
    logoUrl: null,
    languages: ['en'],
    localityIds: ['loc_in_ga_kv'],
    categoryIds: ['cat_govt_notices', 'cat_public_alerts'],
    ingestionMethod: 'official_portal',
    fetchFrequencyMinutes: 60,
    copyrightPolicy: 'public_domain_govt',
    attributionRequirement: 'Cite Kushavati District Administration (kushavati.goa.gov.in).',
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    publishingMode: 'REVIEW_REQUIRED',
    isActive: true,
    lastSuccessfulFetchAt: null,
    lastError: null,
    itemsCollectedCount: 0,
  },
  {
    id: 'src_goa_electricity',
    publisherId: null,
    name: 'Goa Electricity Department',
    sourceType: 'electricity_department',
    websiteUrl: 'https://goaelectricity.gov.in',
    feedUrl: null,
    apiEndpoint: null,
    logoUrl: null,
    languages: ['en'],
    localityIds: ['loc_in_ga', 'loc_in_ga_sg_ponda'],
    categoryIds: ['cat_power_water', 'cat_public_alerts'],
    ingestionMethod: 'official_portal',
    fetchFrequencyMinutes: 30,
    copyrightPolicy: 'public_domain_govt',
    attributionRequirement: 'Cite Electricity Department Goa.',
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    publishingMode: 'REVIEW_REQUIRED',
    isActive: true,
    lastSuccessfulFetchAt: null,
    lastError: null,
    itemsCollectedCount: 0,
  },
  {
    id: 'src_goa_pwd',
    publisherId: null,
    name: 'Public Works Department (PWD) Goa',
    sourceType: 'government_department',
    websiteUrl: 'https://pwd.goa.gov.in',
    feedUrl: null,
    apiEndpoint: null,
    logoUrl: null,
    languages: ['en'],
    localityIds: ['loc_in_ga'],
    categoryIds: ['cat_roads_traffic'],
    ingestionMethod: 'official_portal',
    fetchFrequencyMinutes: 60,
    copyrightPolicy: 'public_domain_govt',
    attributionRequirement: 'Cite PWD Goa.',
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    publishingMode: 'REVIEW_REQUIRED',
    isActive: true,
    lastSuccessfulFetchAt: null,
    lastError: null,
    itemsCollectedCount: 0,
  },
  {
    id: 'src_goa_wrd',
    publisherId: null,
    name: 'Water Resources Department (WRD) Goa',
    sourceType: 'government_department',
    websiteUrl: 'https://wrd.goa.gov.in',
    feedUrl: null,
    apiEndpoint: null,
    logoUrl: null,
    languages: ['en'],
    localityIds: ['loc_in_ga'],
    categoryIds: ['cat_power_water'],
    ingestionMethod: 'official_portal',
    fetchFrequencyMinutes: 60,
    copyrightPolicy: 'public_domain_govt',
    attributionRequirement: 'Cite WRD Goa.',
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    publishingMode: 'REVIEW_REQUIRED',
    isActive: true,
    lastSuccessfulFetchAt: null,
    lastError: null,
    itemsCollectedCount: 0,
  },
  {
    id: 'src_goa_police',
    publisherId: null,
    name: 'Goa Police Citizen Portal',
    sourceType: 'police',
    websiteUrl: 'https://citizen.goapolice.gov.in',
    feedUrl: null,
    apiEndpoint: null,
    logoUrl: null,
    languages: ['en', 'kok'],
    localityIds: ['loc_in_ga'],
    categoryIds: ['cat_public_alerts', 'cat_roads_traffic'],
    ingestionMethod: 'official_portal',
    fetchFrequencyMinutes: 30,
    copyrightPolicy: 'public_domain_govt',
    attributionRequirement: 'Cite Goa Police.',
    verificationStatus: 'verified',
    trustLevel: 'VERIFIED',
    publishingMode: 'REVIEW_REQUIRED',
    isActive: true,
    lastSuccessfulFetchAt: null,
    lastError: null,
    itemsCollectedCount: 0,
  },
  {
    id: 'src_gomantak_times',
    publisherId: null,
    name: 'Gomantak Times',
    sourceType: 'news_publisher',
    websiteUrl: 'https://www.gomantaktimes.com',
    feedUrl: null,
    apiEndpoint: null,
    logoUrl: null,
    languages: ['en'],
    localityIds: ['loc_in_ga'],
    categoryIds: ['cat_local_news'],
    ingestionMethod: 'rss',
    fetchFrequencyMinutes: 30,
    copyrightPolicy: 'link_and_excerpt_only',
    attributionRequirement: 'Link to original Gomantak Times URL; excerpt only.',
    verificationStatus: 'pending',
    trustLevel: 'UNVERIFIED',
    publishingMode: 'REVIEW_REQUIRED',
    isActive: true,
    lastSuccessfulFetchAt: null,
    lastError: null,
    itemsCollectedCount: 0,
  },
];
