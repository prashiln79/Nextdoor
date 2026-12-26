import {
  firestoreGetDoc,
  firestoreListCollection,
  firestorePatchDoc,
  firestoreQueryByField,
  firestoreSetDoc,
} from './firebaseRestAdmin';
import {
  testExternalNewsSource,
  type FeedTestResult,
  type ParsedFeedArticleSample,
  type SourceAdapterConfigInput,
  type WorkerContentClassification,
  type WorkerSourceType,
} from './feedDiscoveryAndParser';
import {
  canonicalizeArticleUrl,
  isTemporaryHttpStatus,
  sanitizeUrlForLog,
  sha256Hex,
} from './urlSecurity';

export type NewsFeedCategory =
  | 'goa_news'
  | 'local_news'
  | 'government'
  | 'infrastructure'
  | 'roads'
  | 'education'
  | 'tourism'
  | 'food'
  | 'environment'
  | 'business'
  | 'agriculture'
  | 'sports'
  | 'events';

export type PublisherTrustLevel = 'UNVERIFIED' | 'VERIFIED' | 'TRUSTED' | 'SUSPENDED';
export type PublishingMode = 'AUTO_PUBLISH' | 'REVIEW_REQUIRED' | 'IMPORT_ONLY';
export type PublisherVerificationStatus =
  | 'unverified'
  | 'pending'
  | 'in_progress'
  | 'verified'
  | 'rejected'
  | 'suspended';

export interface PublisherTypeRecord {
  id: string;
  label: string;
  isActive: boolean;
  isSystem: boolean;
  createdAt: number;
  updatedAt: number;
}

export const DEFAULT_PUBLISHER_TYPES: readonly PublisherTypeRecord[] = [
  ['news_media', 'News Media'],
  ['newspaper', 'Newspaper'],
  ['digital_news_portal', 'Digital News Portal'],
  ['news_agency', 'News Agency'],
  ['tv_broadcaster', 'TV Broadcaster'],
  ['radio_broadcaster', 'Radio Broadcaster'],
  ['government_department', 'Government Department'],
  ['local_authority', 'Local Authority'],
  ['educational_institution', 'Educational Institution'],
  ['ngo_association', 'NGO / Association'],
  ['business', 'Business'],
  ['event_organizer', 'Event Organizer'],
  ['journalist_contributor', 'Journalist / Individual Contributor'],
  ['podcast_media_creator', 'Podcast / Media Creator'],
  ['other', 'Other'],
  // Keep stored legacy publisher types selectable during migration.
  ['organization', 'Organization (legacy)'],
  ['journalist', 'Journalist (legacy)'],
  ['official', 'Official (legacy)'],
  ['community_media', 'Community Media (legacy)'],
].map(([id, label]) => ({
  id: id as string,
  label: label as string,
  isActive: true,
  isSystem: true,
  createdAt: 0,
  updatedAt: 0,
}));

export const DEFAULT_PUBLISHER_CONTENT_TYPES: readonly PublisherTypeRecord[] = [
  ['news', 'News'],
  ['government_notice', 'Government Notices'],
  ['public_alert', 'Public Alerts'],
  ['event', 'Events'],
  ['community_update', 'Community Updates'],
  ['video', 'Videos'],
  ['podcast', 'Podcasts'],
  ['guide', 'Articles & Guides'],
].map(([id, label]) => ({
  id: id as string,
  label: label as string,
  isActive: true,
  isSystem: true,
  createdAt: 0,
  updatedAt: 0,
}));

export interface PublisherRecord {
  id: string;
  name: string;
  type: string;
  logoUrl: string | null;
  bio: string;
  description?: string;
  websiteUrl: string;
  country?: string;
  stateId?: string;
  districtIds?: string[];
  contactEmail?: string | null;
  contactPhone?: string | null;
  approvedLocalityIds: string[];
  ownerUserIds: string[];
  rssFeedUrl: string | null;
  rssApproved: boolean;
  isVerified: boolean;
  status: 'pending' | 'active' | 'suspended';
  verificationStatus?: PublisherVerificationStatus;
  trustLevel?: PublisherTrustLevel;
  trustScore?: number;
  publishingMode?: PublishingMode;
  autoPublishEnabled?: boolean;
  maxArticlesPerSync?: number;
  allowedCategories?: string[];
  allowedLocalities?: string[];
  languages?: string[];
  supportedContentTypes?: string[];
  supportedContentFormats?: string[];
  verificationEvidenceUrls?: string[];
  verificationTracks?: Record<string, PublisherVerificationStatus>;
  connectedSourcesCount?: number;
  importedArticleCount?: number;
  publishedArticleCount?: number;
  lastSuccessfulSyncAt?: number | null;
  lastAttemptedSyncAt?: number | null;
  qualityMetrics?: {
    feedAvailabilityPct: number;
    invalidArticlePct: number;
    duplicateArticlePct: number;
    brokenUrlPct: number;
    malformedArticlePct: number;
    correctionWithdrawalCount: number;
    moderationIncidentsCount: number;
  };
  approvedBy?: string | null;
  approvedAt?: number | null;
  lastReviewedAt?: number | null;
  isActive?: boolean;
  createdAt: number;
  updatedAt: number;
}

export interface PublisherSourceRecord {
  id: string;
  publisherId: string;
  publisherName?: string;
  sourceUrl: string;
  feedUrl: string;
  sourceType: WorkerSourceType;
  contentClassification: WorkerContentClassification;
  contentTypes?: string[];
  verificationStatus?: PublisherVerificationStatus;
  verificationEvidenceUrl?: string | null;
  title: string;
  description: string;
  discoveryStatus: 'detected' | 'tested' | 'confirmed' | 'error';
  isActive: boolean;
  autoSyncEnabled: boolean;
  syncFrequencyMinutes: number;
  robotsAllowed: boolean;
  adapterConfig?: SourceAdapterConfigInput;
  lastTestedAt: number | null;
  lastAttemptedSyncAt: number | null;
  lastSuccessfulSyncAt: number | null;
  nextSyncAt: number | null;
  consecutiveFailures: number;
  backoffUntil: number | null;
  lastError: string | null;
  articleSampleCount: number;
  createdAt: number;
  updatedAt: number;
}

/** Legacy sources without contentTypes are treated as news only when the parser classified them as articles. */
export function isNewsOnlyPublisherSource(
  source: Pick<PublisherSourceRecord, 'contentClassification' | 'contentTypes'>
): boolean {
  return (
    source.contentClassification === 'news_article' &&
    (!source.contentTypes ||
      (source.contentTypes.length === 1 && source.contentTypes[0] === 'news'))
  );
}

export function isSyncableNewsOrAlertSource(
  source: Pick<PublisherSourceRecord, 'contentClassification' | 'contentTypes'>
): boolean {
  const isSyncableClass =
    source.contentClassification === 'news_article' ||
    source.contentClassification === 'video';
  return (
    isSyncableClass &&
    (!source.contentTypes ||
      source.contentTypes.length === 0 ||
      source.contentTypes.every(
        (t) =>
          t === 'news' ||
          t === 'video' ||
          t === 'public_alert' ||
          t === 'government_notice'
      ))
  );
}

export function isPublicAlertPublisherSource(
  source: Pick<PublisherSourceRecord, 'contentTypes'>
): boolean {
  return Array.isArray(source.contentTypes) && source.contentTypes.includes('public_alert');
}

export interface GoaLocalityHint {
  id: string;
  name: string;
  level: 'state' | 'district' | 'taluka' | 'city_village' | 'ward';
  ancestors: string[];
  talukaName?: string;
  districtName?: string;
  keywords: string[];
}

export interface LocationAliasHint {
  locationId: string;
  alias: string;
}

export interface DetectedGoaLocalitiesResult {
  primary: GoaLocalityHint;
  localityIds: string[];
  matchedKeywords: string[];
  matchedNames: string[];
}

function makePlaceHint(
  parent: {
    id: string;
    ancestors: string[];
    talukaName?: string;
    districtName?: string;
  },
  idSuffix: string,
  name: string,
  level: 'taluka' | 'city_village' | 'ward',
  keywords: string[]
): GoaLocalityHint {
  const id = `${parent.id}_${idSuffix}`;
  return {
    id,
    name,
    level,
    ...(parent.talukaName ? { talukaName: parent.talukaName } : level === 'taluka' ? { talukaName: name } : {}),
    ...(parent.districtName ? { districtName: parent.districtName } : {}),
    ancestors: [...parent.ancestors, id],
    keywords,
  };
}

const DIST_NORTH_GOA: GoaLocalityHint = {
  id: 'loc_in_ga_ng',
  name: 'North Goa',
  level: 'district',
  districtName: 'North Goa',
  ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_ng'],
  keywords: ['north goa', 'north-goa'],
};

const DIST_SOUTH_GOA: GoaLocalityHint = {
  id: 'loc_in_ga_sg',
  name: 'South Goa',
  level: 'district',
  districtName: 'South Goa',
  ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_sg'],
  keywords: ['south goa', 'south-goa'],
};

const DIST_KUSHAVATI: GoaLocalityHint = {
  id: 'loc_in_ga_kv',
  name: 'Kushavati',
  level: 'district',
  districtName: 'Kushavati',
  ancestors: ['loc_in', 'loc_in_ga', 'loc_in_ga_kv'],
  keywords: ['kushavati'],
};

const TAL_TISWADI = makePlaceHint(DIST_NORTH_GOA, 'tiswadi', 'Tiswadi', 'taluka', ['tiswadi', 'ilhas']);
const TAL_BARDEZ = makePlaceHint(DIST_NORTH_GOA, 'bardez', 'Bardez', 'taluka', ['bardez']);
const TAL_PERNEM = makePlaceHint(DIST_NORTH_GOA, 'pernem', 'Pernem', 'taluka', ['pernem taluka']);
const TAL_BICHOLIM = makePlaceHint(DIST_NORTH_GOA, 'bicholim', 'Bicholim', 'taluka', ['bicholim taluka']);
const TAL_SATTARI = makePlaceHint(DIST_NORTH_GOA, 'sattari', 'Sattari', 'taluka', ['sattari']);

const TAL_PONDA = makePlaceHint(DIST_SOUTH_GOA, 'ponda', 'Ponda', 'taluka', ['ponda taluka']);
const TAL_SALCETE = makePlaceHint(DIST_SOUTH_GOA, 'salcete', 'Salcete', 'taluka', ['salcete', 'salcette']);
const TAL_MORMUGAO = makePlaceHint(DIST_SOUTH_GOA, 'mormugao', 'Mormugao', 'taluka', ['mormugao taluka']);

const TAL_QUEPEM = makePlaceHint(DIST_KUSHAVATI, 'quepem', 'Quepem', 'taluka', ['quepem taluka']);
const TAL_SANGUEM = makePlaceHint(DIST_KUSHAVATI, 'sanguem', 'Sanguem', 'taluka', ['sanguem taluka']);
const TAL_CANACONA = makePlaceHint(DIST_KUSHAVATI, 'canacona', 'Canacona', 'taluka', ['canacona taluka']);
const TAL_DHARBANDORA = makePlaceHint(DIST_KUSHAVATI, 'dharbandora', 'Dharbandora', 'taluka', ['dharbandora taluka']);

const TOWN_PANAJI = makePlaceHint(TAL_TISWADI, 'panaji', 'Panaji', 'city_village', ['panaji', 'panjim', 'patto']);
const TOWN_MARGAO = makePlaceHint(TAL_SALCETE, 'margao', 'Margao', 'city_village', ['margao', 'madgaon']);

export const GOA_LOCALITY_MATCHERS: readonly GoaLocalityHint[] = [
  // Panaji Wards (most specific)
  makePlaceHint(TOWN_PANAJI, 'altinho', 'Altinho', 'ward', ['altinho']),
  makePlaceHint(TOWN_PANAJI, 'bhatlem', 'Bhatlem', 'ward', ['bhatlem']),
  makePlaceHint(TOWN_PANAJI, 'campal', 'Campal', 'ward', ['campal']),
  makePlaceHint(TOWN_PANAJI, 'caranzalem', 'Caranzalem', 'ward', ['caranzalem']),
  makePlaceHint(TOWN_PANAJI, 'fontainhas', 'Fontainhas', 'ward', ['fontainhas', 'mala panaji']),
  makePlaceHint(TOWN_PANAJI, 'miramar', 'Miramar', 'ward', ['miramar']),
  makePlaceHint(TOWN_PANAJI, 'st_inez', 'St. Inez', 'ward', ['st inez', 'st. inez', 'santa inez', 'tonca']),

  // Margao Wards
  makePlaceHint(TOWN_MARGAO, 'fatorda', 'Fatorda', 'ward', ['fatorda']),
  makePlaceHint(TOWN_MARGAO, 'gogol', 'Gogol', 'ward', ['gogol']),
  makePlaceHint(TOWN_MARGAO, 'borda', 'Borda', 'ward', ['borda margao', 'borda']),
  makePlaceHint(TOWN_MARGAO, 'comba', 'Comba', 'ward', ['comba']),
  makePlaceHint(TOWN_MARGAO, 'malbhat', 'Malbhat', 'ward', ['malbhat']),
  makePlaceHint(TOWN_MARGAO, 'pajifond', 'Pajifond', 'ward', ['pajifond']),

  // Tiswadi
  TOWN_PANAJI,
  makePlaceHint(TAL_TISWADI, 'bambolim', 'Bambolim', 'city_village', ['bambolim']),
  makePlaceHint(TAL_TISWADI, 'taleigao', 'Taleigao', 'city_village', ['taleigao', 'taleigaon']),
  makePlaceHint(TAL_TISWADI, 'dona_paula', 'Dona Paula', 'city_village', ['dona paula']),
  makePlaceHint(TAL_TISWADI, 'calapor', 'Calapor (St. Cruz)', 'city_village', ['st cruz', 'st. cruz', 'santa cruz', 'calapor']),
  makePlaceHint(TAL_TISWADI, 'murda', 'Murda (Merces)', 'city_village', ['merces', 'murda']),
  makePlaceHint(TAL_TISWADI, 'chimbel', 'Chimbel', 'city_village', ['chimbel']),
  makePlaceHint(TAL_TISWADI, 'old_goa', 'Old Goa', 'city_village', ['old goa', 'velha goa']),
  makePlaceHint(TAL_TISWADI, 'ribandar', 'Ribandar', 'city_village', ['ribandar']),
  makePlaceHint(TAL_TISWADI, 'corlim', 'Corlim', 'city_village', ['corlim', 'karmali industrial']),
  makePlaceHint(TAL_TISWADI, 'cumbarjua', 'Cumbarjua', 'city_village', ['cumbarjua', 'cumbharjua']),
  makePlaceHint(TAL_TISWADI, 'chorao', 'Chorao (Chodan)', 'city_village', ['chorao', 'chodan']),
  makePlaceHint(TAL_TISWADI, 'goltim', 'Goltim (Divar)', 'city_village', ['divar', 'goltim']),
  makePlaceHint(TAL_TISWADI, 'jua', 'Jua (St. Estevam)', 'city_village', ['st estevam', 'st. estevam']),
  makePlaceHint(TAL_TISWADI, 'mercurim', 'Mercurim (Agassaim)', 'city_village', ['agassaim', 'agacaim', 'mercurim']),
  makePlaceHint(TAL_TISWADI, 'goa_velha', 'Goa Velha', 'city_village', ['goa velha']),
  makePlaceHint(TAL_TISWADI, 'siridao', 'Siridao', 'city_village', ['siridao']),
  makePlaceHint(TAL_TISWADI, 'carambolim', 'Carambolim', 'city_village', ['carambolim', 'karmali']),
  makePlaceHint(TAL_TISWADI, 'bainguinim', 'Bainguinim', 'city_village', ['bainguinim']),
  makePlaceHint(TAL_TISWADI, 'cujira', 'Cujira', 'city_village', ['cujira']),

  // Bardez
  makePlaceHint(TAL_BARDEZ, 'mapusa', 'Mapusa', 'city_village', ['mapusa', 'mapuca']),
  makePlaceHint(TAL_BARDEZ, 'porvorim', 'Porvorim', 'city_village', ['porvorim', 'alto porvorim']),
  makePlaceHint(TAL_BARDEZ, 'calangute', 'Calangute', 'city_village', ['calangute']),
  makePlaceHint(TAL_BARDEZ, 'candolim', 'Candolim', 'city_village', ['candolim']),
  makePlaceHint(TAL_BARDEZ, 'anjuna', 'Anjuna', 'city_village', ['anjuna']),
  makePlaceHint(TAL_BARDEZ, 'vagator', 'Vagator', 'city_village', ['vagator']),
  makePlaceHint(TAL_BARDEZ, 'baga', 'Baga', 'city_village', ['baga beach', 'baga calangute', 'baga']),
  makePlaceHint(TAL_BARDEZ, 'siolim', 'Siolim', 'city_village', ['siolim']),
  makePlaceHint(TAL_BARDEZ, 'assagao', 'Assagao', 'city_village', ['assagao']),
  makePlaceHint(TAL_BARDEZ, 'saligao', 'Saligao', 'city_village', ['saligao']),
  makePlaceHint(TAL_BARDEZ, 'arpora', 'Arpora', 'city_village', ['arpora']),
  makePlaceHint(TAL_BARDEZ, 'nerul', 'Nerul', 'city_village', ['nerul goa', 'nerul bardez', 'nerul']),
  makePlaceHint(TAL_BARDEZ, 'reis_magos', 'Reis Magos', 'city_village', ['reis magos']),
  makePlaceHint(TAL_BARDEZ, 'betim', 'Betim', 'city_village', ['betim']),
  makePlaceHint(TAL_BARDEZ, 'verem', 'Verem', 'city_village', ['verem']),
  makePlaceHint(TAL_BARDEZ, 'aldona', 'Aldona', 'city_village', ['aldona']),
  makePlaceHint(TAL_BARDEZ, 'colvale', 'Colvale', 'city_village', ['colvale']),
  makePlaceHint(TAL_BARDEZ, 'tivim', 'Tivim', 'city_village', ['tivim', 'thivim']),
  makePlaceHint(TAL_BARDEZ, 'assonora', 'Assonora', 'city_village', ['assonora']),
  makePlaceHint(TAL_BARDEZ, 'guirim', 'Guirim', 'city_village', ['guirim']),
  makePlaceHint(TAL_BARDEZ, 'sangolda', 'Sangolda', 'city_village', ['sangolda']),
  makePlaceHint(TAL_BARDEZ, 'socorro', 'Socorro', 'city_village', ['socorro porvorim', 'socorro bardez', 'socorro']),
  makePlaceHint(TAL_BARDEZ, 'moira', 'Moira', 'city_village', ['moira goa', 'moira bardez', 'moira']),
  makePlaceHint(TAL_BARDEZ, 'parra', 'Parra', 'city_village', ['parra goa', 'parra bardez', 'parra']),
  makePlaceHint(TAL_BARDEZ, 'bastora', 'Bastora', 'city_village', ['bastora']),
  makePlaceHint(TAL_BARDEZ, 'pomburpa', 'Pomburpa', 'city_village', ['pomburpa']),
  makePlaceHint(TAL_BARDEZ, 'pilerne', 'Pilerne', 'city_village', ['pilerne']),
  makePlaceHint(TAL_BARDEZ, 'penha_de_franca', 'Penha-de-Franca', 'city_village', ['penha de franca', 'penha-de-franca']),

  // Pernem
  makePlaceHint(TAL_PERNEM, 'pernem_town', 'Pernem Town', 'city_village', ['pernem']),
  makePlaceHint(TAL_PERNEM, 'mopa', 'Mopa', 'city_village', ['mopa', 'manohar international airport']),
  makePlaceHint(TAL_PERNEM, 'arambol', 'Arambol', 'city_village', ['arambol', 'harmal']),
  makePlaceHint(TAL_PERNEM, 'morjim', 'Morjim', 'city_village', ['morjim']),
  makePlaceHint(TAL_PERNEM, 'mandrem', 'Mandrem', 'city_village', ['mandrem']),
  makePlaceHint(TAL_PERNEM, 'dargalim_dhargal', 'Dargalim (Dhargal)', 'city_village', ['dargalim', 'dhargal']),
  makePlaceHint(TAL_PERNEM, 'tuem', 'Tuem', 'city_village', ['tuem']),
  makePlaceHint(TAL_PERNEM, 'querim_keri', 'Querim (Keri)', 'city_village', ['keri pernem', 'querim pernem', 'keri beach', 'keri']),
  makePlaceHint(TAL_PERNEM, 'tiracol_terekhol', 'Tiracol (Terekhol)', 'city_village', ['tiracol', 'terekhol']),

  // Bicholim
  makePlaceHint(TAL_BICHOLIM, 'bicholim_town', 'Bicholim Town', 'city_village', ['bicholim']),
  makePlaceHint(TAL_BICHOLIM, 'sanquelim', 'Sanquelim', 'city_village', ['sanquelim', 'sankhali']),
  makePlaceHint(TAL_BICHOLIM, 'maem_mayem', 'Maem (Mayem)', 'city_village', ['mayem', 'maem']),
  makePlaceHint(TAL_BICHOLIM, 'harvalem', 'Harvalem', 'city_village', ['harvalem', 'arvalem']),
  makePlaceHint(TAL_BICHOLIM, 'latambarcem', 'Latambarcem', 'city_village', ['latambarcem']),
  makePlaceHint(TAL_BICHOLIM, 'mulgao', 'Mulgao', 'city_village', ['mulgao']),
  makePlaceHint(TAL_BICHOLIM, 'piligao', 'Piligao', 'city_village', ['piligao']),
  makePlaceHint(TAL_BICHOLIM, 'sirigao', 'Sirigao', 'city_village', ['sirigao']),

  // Sattari
  makePlaceHint(TAL_SATTARI, 'valpoi', 'Valpoi', 'city_village', ['valpoi']),
  makePlaceHint(TAL_SATTARI, 'onda_honda', 'Onda (Honda)', 'city_village', ['honda sattari', 'honda industrial', 'honda panchayat', 'onda']),
  makePlaceHint(TAL_SATTARI, 'pissurlem', 'Pissurlem', 'city_village', ['pissurlem']),
  makePlaceHint(TAL_SATTARI, 'melauli', 'Melauli', 'city_village', ['melauli']),
  makePlaceHint(TAL_SATTARI, 'morlem', 'Morlem', 'city_village', ['morlem']),

  // Ponda
  makePlaceHint(TAL_PONDA, 'ponda_town', 'Ponda Town', 'city_village', ['ponda']),
  makePlaceHint(TAL_PONDA, 'farmagudi', 'Farmagudi', 'city_village', ['farmagudi']),
  makePlaceHint(TAL_PONDA, 'mardol', 'Mardol', 'city_village', ['mardol', 'mangueshi', 'mangeshi']),
  makePlaceHint(TAL_PONDA, 'bandora', 'Bandora', 'city_village', ['bandora', 'bandiwade']),
  makePlaceHint(TAL_PONDA, 'curti', 'Curti', 'city_village', ['curti', 'curti-khandepar']),
  makePlaceHint(TAL_PONDA, 'candepar_khandepar', 'Candepar (Khandepar)', 'city_village', ['khandepar', 'candepar']),
  makePlaceHint(TAL_PONDA, 'siroda_shiroda', 'Siroda (Shiroda)', 'city_village', ['shiroda', 'siroda']),
  makePlaceHint(TAL_PONDA, 'borim', 'Borim', 'city_village', ['borim']),
  makePlaceHint(TAL_PONDA, 'cundaim', 'Cundaim', 'city_village', ['kundaim', 'cundaim']),
  makePlaceHint(TAL_PONDA, 'usgao', 'Usgao', 'city_village', ['usgao', 'usgaon', 'tiska usgao']),
  makePlaceHint(TAL_PONDA, 'orgao_marcela', 'Orgao (Marcela)', 'city_village', ['marcela', 'marcel goa', 'marcel']),
  makePlaceHint(TAL_PONDA, 'quela_queula', 'Quela (Queula)', 'city_village', ['queula', 'kavlem', 'quela']),
  makePlaceHint(TAL_PONDA, 'betora', 'Betora', 'city_village', ['betora', 'bethora']),
  makePlaceHint(TAL_PONDA, 'priol', 'Priol', 'city_village', ['priol']),
  makePlaceHint(TAL_PONDA, 'khandola', 'Khandola', 'city_village', ['khandola']),
  makePlaceHint(TAL_PONDA, 'marcaim', 'Marcaim', 'city_village', ['marcaim', 'madkai']),

  // Salcete
  TOWN_MARGAO,
  makePlaceHint(TAL_SALCETE, 'colva', 'Colva', 'city_village', ['colva']),
  makePlaceHint(TAL_SALCETE, 'benaulim', 'Benaulim', 'city_village', ['benaulim']),
  makePlaceHint(TAL_SALCETE, 'cuncolim', 'Cuncolim', 'city_village', ['cuncolim']),
  makePlaceHint(TAL_SALCETE, 'verna', 'Verna', 'city_village', ['verna']),
  makePlaceHint(TAL_SALCETE, 'nuvem', 'Nuvem', 'city_village', ['nuvem']),
  makePlaceHint(TAL_SALCETE, 'navelim', 'Navelim', 'city_village', ['navelim']),
  makePlaceHint(TAL_SALCETE, 'curtorim', 'Curtorim', 'city_village', ['curtorim']),
  makePlaceHint(TAL_SALCETE, 'chinchinim', 'Chinchinim', 'city_village', ['chinchinim']),
  makePlaceHint(TAL_SALCETE, 'raia', 'Raia', 'city_village', ['raia']),
  makePlaceHint(TAL_SALCETE, 'loutolim_loutulim', 'Loutolim (Loutulim)', 'city_village', ['loutolim', 'loutulim']),
  makePlaceHint(TAL_SALCETE, 'betalbatim', 'Betalbatim', 'city_village', ['betalbatim']),
  makePlaceHint(TAL_SALCETE, 'majorda', 'Majorda', 'city_village', ['majorda']),
  makePlaceHint(TAL_SALCETE, 'cavelossim', 'Cavelossim', 'city_village', ['cavelossim']),
  makePlaceHint(TAL_SALCETE, 'varca', 'Varca', 'city_village', ['varca']),
  makePlaceHint(TAL_SALCETE, 'assolna', 'Assolna', 'city_village', ['assolna']),
  makePlaceHint(TAL_SALCETE, 'velim', 'Velim', 'city_village', ['velim']),
  makePlaceHint(TAL_SALCETE, 'aquem', 'Aquem', 'city_village', ['aquem']),
  makePlaceHint(TAL_SALCETE, 'chandor', 'Chandor', 'city_village', ['chandor']),
  makePlaceHint(TAL_SALCETE, 'utorda', 'Utorda', 'city_village', ['utorda']),
  makePlaceHint(TAL_SALCETE, 'carmona', 'Carmona', 'city_village', ['carmona']),
  makePlaceHint(TAL_SALCETE, 'davorlim', 'Davorlim', 'city_village', ['davorlim']),

  // Mormugao
  makePlaceHint(TAL_MORMUGAO, 'vasco', 'Vasco da Gama', 'city_village', ['vasco da gama', 'vasco', 'mormugao']),
  makePlaceHint(TAL_MORMUGAO, 'dabolim', 'Dabolim', 'city_village', ['dabolim']),
  makePlaceHint(TAL_MORMUGAO, 'chicalim', 'Chicalim', 'city_village', ['chicalim']),
  makePlaceHint(TAL_MORMUGAO, 'sancoale', 'Sancoale', 'city_village', ['sancoale', 'sankwal']),
  makePlaceHint(TAL_MORMUGAO, 'zuarinagar', 'Zuarinagar', 'city_village', ['zuarinagar']),
  makePlaceHint(TAL_MORMUGAO, 'bogmalo', 'Bogmalo', 'city_village', ['bogmalo']),
  makePlaceHint(TAL_MORMUGAO, 'cortalim', 'Cortalim', 'city_village', ['cortalim']),
  makePlaceHint(TAL_MORMUGAO, 'cansaulim', 'Cansaulim', 'city_village', ['cansaulim']),
  makePlaceHint(TAL_MORMUGAO, 'baina', 'Baina', 'city_village', ['baina']),
  makePlaceHint(TAL_MORMUGAO, 'vadem', 'Vadem', 'city_village', ['vadem']),
  makePlaceHint(TAL_MORMUGAO, 'mormugao_harbour', 'Mormugao Harbour', 'city_village', ['mormugao harbour', 'mormugao port', 'headland sada']),

  // Quepem
  makePlaceHint(TAL_QUEPEM, 'quepem_town', 'Quepem Town', 'city_village', ['quepem']),
  makePlaceHint(TAL_QUEPEM, 'curchorem', 'Curchorem', 'city_village', ['curchorem']),
  makePlaceHint(TAL_QUEPEM, 'bali_balli', 'Bali (Balli)', 'city_village', ['balli', 'bali quepem', 'bali village']),
  makePlaceHint(TAL_QUEPEM, 'fatorpa', 'Fatorpa', 'city_village', ['fatorpa']),
  makePlaceHint(TAL_QUEPEM, 'quitol', 'Quitol', 'city_village', ['quitol']),
  makePlaceHint(TAL_QUEPEM, 'cacora', 'Cacora', 'city_village', ['cacora']),

  // Sanguem
  makePlaceHint(TAL_SANGUEM, 'sanguem_town', 'Sanguem Town', 'city_village', ['sanguem']),
  makePlaceHint(TAL_SANGUEM, 'sanvordem', 'Sanvordem', 'city_village', ['sanvordem']),
  makePlaceHint(TAL_SANGUEM, 'neturlim_netravali', 'Neturlim (Netravali)', 'city_village', ['netravali', 'neturlim']),
  makePlaceHint(TAL_SANGUEM, 'rivona', 'Rivona', 'city_village', ['rivona']),
  makePlaceHint(TAL_SANGUEM, 'salauli', 'Salauli', 'city_village', ['salaulim', 'salauli']),

  // Canacona
  makePlaceHint(TAL_CANACONA, 'chaudi', 'Canacona', 'city_village', ['canacona', 'chaudi']),
  makePlaceHint(TAL_CANACONA, 'palolem', 'Palolem', 'city_village', ['palolem']),
  makePlaceHint(TAL_CANACONA, 'agonda', 'Agonda', 'city_village', ['agonda']),
  makePlaceHint(TAL_CANACONA, 'cotigao', 'Cotigao', 'city_village', ['cotigao']),
  makePlaceHint(TAL_CANACONA, 'poinguinim', 'Poinguinim', 'city_village', ['poinguinim']),
  makePlaceHint(TAL_CANACONA, 'loliem', 'Loliem', 'city_village', ['loliem']),

  // Dharbandora
  makePlaceHint(TAL_DHARBANDORA, 'dharbandora_town', 'Dharbandora Town', 'city_village', ['dharbandora']),
  makePlaceHint(TAL_DHARBANDORA, 'molem', 'Molem', 'city_village', ['mollem', 'molem']),
  makePlaceHint(TAL_DHARBANDORA, 'colem_collem', 'Colem (Collem)', 'city_village', ['collem', 'colem', 'dudhsagar']),
  makePlaceHint(TAL_DHARBANDORA, 'surla_tambdi_surla', 'Surla (Tambdi Surla)', 'city_village', ['tambdi surla']),

  // Talukas
  TAL_TISWADI,
  TAL_BARDEZ,
  TAL_PERNEM,
  TAL_BICHOLIM,
  TAL_SATTARI,
  TAL_PONDA,
  TAL_SALCETE,
  TAL_MORMUGAO,
  TAL_QUEPEM,
  TAL_SANGUEM,
  TAL_CANACONA,
  TAL_DHARBANDORA,

  // Districts
  DIST_NORTH_GOA,
  DIST_KUSHAVATI,
  DIST_SOUTH_GOA,
];

export const GOA_STATE_LOC: GoaLocalityHint = {
  id: 'loc_in_ga',
  name: 'Goa',
  level: 'state',
  ancestors: ['loc_in', 'loc_in_ga'],
  keywords: ['goa'],
};

const LEGACY_EXACT_LOCALITY_ID_MAP: Readonly<Record<string, string>> = {
  loc_in_ga_ng_pernem_pernem: 'loc_in_ga_ng_pernem_pernem_town',
  loc_in_ga_ng_bicholim_bicholim: 'loc_in_ga_ng_bicholim_bicholim_town',
  loc_in_ga_sg_mormugao_vasco_da_gama: 'loc_in_ga_sg_mormugao_vasco',
  loc_in_ga_kv_quepem_quepem: 'loc_in_ga_kv_quepem_quepem_town',
};

const LEGACY_PREFIX_MAP: ReadonlyArray<readonly [string, string]> = [
  ['loc_in_ga_ng_ponda', 'loc_in_ga_sg_ponda'],
  ['loc_in_ga_sg_quepem', 'loc_in_ga_kv_quepem'],
  ['loc_in_ga_sg_sanguem', 'loc_in_ga_kv_sanguem'],
  ['loc_in_ga_sg_canacona', 'loc_in_ga_kv_canacona'],
  ['loc_in_ga_sg_dharbandora', 'loc_in_ga_kv_dharbandora'],
];

const LOCALITY_BY_ID = new Map<string, GoaLocalityHint>(
  [GOA_STATE_LOC, ...GOA_LOCALITY_MATCHERS].map((loc) => [loc.id, loc])
);

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const COMPILED_LOCALITY_MATCHERS = GOA_LOCALITY_MATCHERS.map((loc) => ({
  loc,
  patterns: loc.keywords.map((kw) => ({
    kw,
    re: new RegExp(`\\b${escapeRegexLiteral(kw)}\\b`, 'i'),
  })),
}));

export function resolveLocalityHintById(rawId: string | null | undefined): GoaLocalityHint {
  if (!rawId) return GOA_STATE_LOC;
  let id = LEGACY_EXACT_LOCALITY_ID_MAP[rawId] ?? rawId;
  for (const [legacyPrefix, canonicalPrefix] of LEGACY_PREFIX_MAP) {
    if (id === legacyPrefix || id.startsWith(`${legacyPrefix}_`)) {
      id = `${canonicalPrefix}${id.slice(legacyPrefix.length)}`;
      break;
    }
  }
  const exact = LOCALITY_BY_ID.get(id);
  if (exact) return exact;

  // Fallback for villages/wards present in Goa seed but not in keyword list:
  // preserve the exact locality ID and reconstruct its taluka/district ancestors.
  const parts = id.split('_');
  if (parts.length >= 4 && id.startsWith('loc_in_ga_')) {
    const districtId = parts.slice(0, 4).join('_');
    const talukaId = parts.length >= 5 ? parts.slice(0, 5).join('_') : undefined;
    const dist = LOCALITY_BY_ID.get(districtId);
    const tal = talukaId ? LOCALITY_BY_ID.get(talukaId) : undefined;
    const rawSuffix = parts.slice(tal ? 5 : 4).join(' ');
    const displayName = rawSuffix
      ? rawSuffix.replace(/\b\w/g, (ch) => ch.toUpperCase())
      : tal?.name ?? dist?.name ?? 'Goa';
    const ancestors = [
      'loc_in',
      'loc_in_ga',
      ...(dist ? [dist.id] : []),
      ...(tal ? [tal.id] : []),
      ...(tal && id !== tal.id ? [id] : []),
    ];
    return {
      id,
      name: displayName,
      level: tal && id !== tal.id ? 'city_village' : tal ? 'taluka' : 'district',
      ...(tal ? { talukaName: tal.name } : {}),
      ...(dist ? { districtName: dist.name } : {}),
      ancestors: Array.from(new Set(ancestors)),
      keywords: [],
    };
  }

  return GOA_STATE_LOC;
}

export interface NewsArticleRecord {
  id: string;
  publisherId: string;
  publisherName: string;
  publisherLogoUrl: string | null;
  publisherVerified: boolean;
  sourceId: string | null;
  sourceType: WorkerSourceType | 'manual';
  externalArticleId: string;
  canonicalUrl: string;
  canonicalUrlHash: string;
  originalUrl: string;
  title: string;
  description: string;
  thumbnailUrl: string | null;
  imageRightsStatus: 'source_link_only' | 'publisher_permitted' | 'rehost_authorized' | 'restricted';
  author: string | null;
  categoryId: NewsFeedCategory;
  categoryLabel: string;
  localityIds: string[];
  originalPublishedAt: number;
  importedAt: number;
  publishedAt: number | null;
  expiresAt?: number | null;
  updatedAt: number;
  contentFingerprint: string;
  validationStatus: 'valid' | 'warning' | 'failed' | 'duplicate';
  validationErrors: string[];
  publishingStatus:
    | 'queued'
    | 'imported_draft'
    | 'published'
    | 'unpublished'
    | 'archived'
    | 'rejected'
    | 'withdrawn'
    | 'duplicate';
  reviewRequired: boolean;
  rejectionReason: string | null;
  isWithdrawn: boolean;
  duplicateOfArticleId?: string | null;
  revisionCount?: number;
}

export interface PublishingSettingsRecord {
  id: string;
  pauseAllAutoPublishing: boolean;
  scheduledSyncEnabled: boolean;
  communityPostSchedulingEnabled: boolean;
  defaultSyncFrequencyMinutes: number;
  defaultMaxArticlesPerSync: number;
  respectRobotsTxt: boolean;
  trustThresholds: {
    minTrustScoreForAutoPublish: number;
    maxInvalidArticlePct: number;
    maxDuplicateArticlePct: number;
    maxBrokenUrlPct: number;
    maxMalformedArticlePct: number;
    maxConsecutiveFailures: number;
  };
  pausedBy?: string | null;
  pausedAt?: number | null;
  pauseReason?: string | null;
  updatedBy?: string | null;
  updatedAt: number;
}

export const DEFAULT_PUBLISHING_SETTINGS: PublishingSettingsRecord = {
  id: 'global',
  pauseAllAutoPublishing: false,
  scheduledSyncEnabled: true,
  communityPostSchedulingEnabled: false,
  defaultSyncFrequencyMinutes: 30,
  defaultMaxArticlesPerSync: 20,
  respectRobotsTxt: true,
  trustThresholds: {
    minTrustScoreForAutoPublish: 65,
    maxInvalidArticlePct: 25,
    maxDuplicateArticlePct: 65,
    maxBrokenUrlPct: 20,
    maxMalformedArticlePct: 25,
    maxConsecutiveFailures: 3,
  },
  updatedAt: 0,
};

export function mapRawCategoryToFeedCategory(raw: string | null | undefined): {
  categoryId: NewsFeedCategory;
  categoryLabel: string;
} {
  const clean = (raw ?? '').trim();
  const lower = clean.toLowerCase();
  if (!lower) return { categoryId: 'goa_news', categoryLabel: 'Goa News' };
  if (lower.includes('politic') || lower.includes('govt') || lower.includes('government')) {
    return { categoryId: 'government', categoryLabel: clean || 'Politics & Govt' };
  }
  if (lower.includes('road') || lower.includes('traffic') || lower.includes('transport')) {
    return { categoryId: 'roads', categoryLabel: clean || 'Roads & Transport' };
  }
  if (lower.includes('infra')) return { categoryId: 'infrastructure', categoryLabel: clean };
  if (lower.includes('edu') || lower.includes('school') || lower.includes('college')) {
    return { categoryId: 'education', categoryLabel: clean };
  }
  if (
    lower.includes('food') ||
    lower.includes('dining') ||
    lower.includes('cuisine') ||
    lower.includes('restaurant') ||
    lower.includes('culinary')
  ) {
    return { categoryId: 'food', categoryLabel: clean || 'Food & Dining' };
  }
  if (
    lower.includes('tour') ||
    lower.includes('travel') ||
    lower.includes('hospitality') ||
    lower.includes('vacation')
  ) {
    return { categoryId: 'tourism', categoryLabel: clean || 'Tourism' };
  }
  if (lower.includes('weather') || lower.includes('rain') || lower.includes('env') || lower.includes('forest')) {
    return { categoryId: 'environment', categoryLabel: clean };
  }
  if (lower.includes('busi') || lower.includes('econ')) {
    return { categoryId: 'business', categoryLabel: clean };
  }
  if (lower.includes('agri') || lower.includes('farm')) {
    return { categoryId: 'agriculture', categoryLabel: clean };
  }
  if (lower.includes('sport') || lower.includes('football') || lower.includes('cricket')) {
    return { categoryId: 'sports', categoryLabel: clean };
  }
  if (lower.includes('event') || lower.includes('entertain') || lower.includes('fest')) {
    return { categoryId: 'events', categoryLabel: clean };
  }
  if (lower.includes('crime') || lower.includes('local') || lower.includes('city')) {
    return { categoryId: 'local_news', categoryLabel: clean };
  }
  return { categoryId: 'goa_news', categoryLabel: clean };
}

interface CategoryKeywordRule {
  categoryId: NewsFeedCategory;
  categoryLabel: string;
  keywords: readonly string[];
}

const NEWS_CATEGORY_RULES: readonly CategoryKeywordRule[] = [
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

const COMPILED_CATEGORY_RULES = NEWS_CATEGORY_RULES.map((rule) => ({
  ...rule,
  patterns: rule.keywords.map((kw) => ({
    kw,
    re: new RegExp(`\\b${escapeRegexLiteral(kw)}\\b`, 'i'),
  })),
}));

export interface DetectedNewsCategoryResult {
  categoryId: NewsFeedCategory;
  categoryLabel: string;
  matchedKeywords: string[];
}

/**
 * Detects the best Goa Connect news category from explicit feed category tags
 * plus keyword signals across headline, tags, description/excerpt, and URL slug.
 */
export function detectNewsCategoryForNews(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
}): DetectedNewsCategoryResult {
  const titleText = (params.title || '').toLowerCase();
  const descText = (params.description || '').toLowerCase();
  const tagsText = [params.keywordsRaw ?? '', params.categoryRaw ?? '']
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const urlSlugText = extractUrlSlugText(params.url);

  const explicit = mapRawCategoryToFeedCategory(params.categoryRaw);
  const scores = new Map<
    NewsFeedCategory,
    { label: string; score: number; matchedKeywords: Set<string>; order: number }
  >();
  let orderCounter = 0;

  if (explicit.categoryId !== 'goa_news') {
    scores.set(explicit.categoryId, {
      label: explicit.categoryLabel || explicit.categoryId,
      score: 12,
      matchedKeywords: new Set(
        params.categoryRaw?.trim() ? [params.categoryRaw.trim().toLowerCase()] : []
      ),
      order: orderCounter++,
    });
  }

  for (const rule of COMPILED_CATEGORY_RULES) {
    let score = 0;
    const matched = new Set<string>();
    for (const pattern of rule.patterns) {
      let hit = false;
      if (titleText && pattern.re.test(titleText)) {
        score += 10;
        hit = true;
      }
      if (tagsText && pattern.re.test(tagsText)) {
        score += 7;
        hit = true;
      }
      if (descText && pattern.re.test(descText)) {
        score += 5;
        hit = true;
      }
      if (urlSlugText && pattern.re.test(urlSlugText)) {
        score += 4;
        hit = true;
      }
      if (hit) matched.add(pattern.kw);
    }
    if (score > 0) {
      const existing = scores.get(rule.categoryId);
      if (existing) {
        existing.score += score;
        for (const kw of matched) existing.matchedKeywords.add(kw);
      } else {
        scores.set(rule.categoryId, {
          label: rule.categoryLabel,
          score,
          matchedKeywords: matched,
          order: orderCounter++,
        });
      }
    }
  }

  if (scores.size === 0) {
    return {
      categoryId: 'goa_news',
      categoryLabel: explicit.categoryLabel || 'Goa News',
      matchedKeywords: [],
    };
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

function extractUrlSlugText(url: string | null | undefined): string {
  if (!url) return '';
  try {
    const parsed = new URL(url);
    return decodeURIComponent(parsed.pathname)
      .replace(/[-_/+.]+/g, ' ')
      .replace(/\b(html?|php|aspx|amp|news|goa|article|story)\b/gi, ' ')
      .trim()
      .toLowerCase();
  } catch {
    return '';
  }
}

function localityLevelWeight(level: GoaLocalityHint['level']): number {
  if (level === 'ward') return 4;
  if (level === 'city_village') return 3;
  if (level === 'taluka') return 2;
  if (level === 'district') return 1;
  return 0;
}

/**
 * Determines one or more Goa localities from keywords found inside fetched news metadata
 * (headline, RSS/HTML keyword tags, excerpt/description, URL slug, and optional CMS aliases).
 * Ranks title hits highest, prunes broad district/taluka parents when child places match,
 * and falls back cleanly to `allowedLocalities` or Goa state (`loc_in_ga`) when ambiguous.
 */
export function detectGoaLocalitiesForNews(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
  allowedLocalities?: readonly string[];
  customAliases?: readonly LocationAliasHint[];
  maxLocalities?: number;
}): DetectedGoaLocalitiesResult {
  const titleText = (params.title || '').toLowerCase();
  const descText = (params.description || '').toLowerCase();
  const tagsText = [params.keywordsRaw ?? '', params.categoryRaw ?? '']
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const urlSlugText = extractUrlSlugText(params.url);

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

    score += localityLevelWeight(loc.level);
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

  for (const entry of COMPILED_LOCALITY_MATCHERS) {
    for (const pattern of entry.patterns) {
      recordMatch(entry.loc, pattern.kw, pattern.re);
    }
  }

  if (Array.isArray(params.customAliases) && params.customAliases.length > 0) {
    for (const item of params.customAliases) {
      const alias = (item.alias ?? '').trim().toLowerCase();
      if (alias.length < 3 || alias === 'goa') continue;
      const loc = resolveLocalityHintById(item.locationId);
      if (loc.id === GOA_STATE_LOC.id) continue;
      const re = new RegExp(`\\b${escapeRegexLiteral(alias)}\\b`, 'i');
      recordMatch(loc, alias, re);
    }
  }

  let ranked = Array.from(scores.values());

  // Prune broad district/taluka matches when a specific town/village/ward inside them also matched.
  const specificEntries = ranked.filter(
    (entry) => entry.loc.level === 'city_village' || entry.loc.level === 'ward'
  );
  if (specificEntries.length > 0) {
    const ancestorIdsCoveredBySpecific = new Set<string>();
    for (const spec of specificEntries) {
      for (const ancId of spec.loc.ancestors) {
        if (ancId !== spec.loc.id) {
          ancestorIdsCoveredBySpecific.add(ancId);
        }
      }
    }
    ranked = ranked.filter(
      (entry) =>
        !(
          (entry.loc.level === 'district' || entry.loc.level === 'taluka') &&
          ancestorIdsCoveredBySpecific.has(entry.loc.id)
        )
    );
  }

  // Respect publisher-scoped allowedLocalities if provided (other than statewide loc_in_ga)
  const specificAllowed = (params.allowedLocalities ?? [])
    .map((id) => resolveLocalityHintById(id).id)
    .filter((id) => id !== GOA_STATE_LOC.id);

  if (specificAllowed.length > 0) {
    const allowedSet = new Set(specificAllowed);
    const scopedRanked = ranked.filter(
      (entry) =>
        allowedSet.has(entry.loc.id) ||
        entry.loc.ancestors.some((ancId) => allowedSet.has(ancId))
    );
    if (scopedRanked.length > 0) {
      ranked = scopedRanked;
    } else if (specificAllowed.length === 1) {
      const singleLoc = resolveLocalityHintById(specificAllowed[0]!);
      return {
        primary: singleLoc,
        localityIds: [singleLoc.id],
        matchedKeywords: [],
        matchedNames: [singleLoc.name],
      };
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
  const primary = selected[0]!.loc;
  const matchedKeywords = Array.from(
    new Set(selected.flatMap((item) => Array.from(item.matchedKeywords)))
  );

  return {
    primary,
    localityIds: selected.map((item) => item.loc.id),
    matchedKeywords,
    matchedNames: selected.map((item) => item.loc.name),
  };
}

/**
 * Conservatively assigns a locality ONLY when textual evidence matches a Goa town/district
 * or the publisher is scoped to one exact locality; otherwise falls back to Goa state (`loc_in_ga`).
 */
export function matchConservativeGoaLocality(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
  allowedLocalities?: readonly string[];
}): GoaLocalityHint {
  return detectGoaLocalitiesForNews(params).primary;
}

export async function computeArticleContentFingerprint(params: {
  publisherId: string;
  title: string;
}): Promise<string> {
  const normTitle = params.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return sha256Hex(`${params.publisherId}::${normTitle}`);
}

export function detectDuplicateArticle(params: {
  canonicalUrlHash: string;
  canonicalUrl: string;
  publisherId: string;
  externalArticleId: string;
  contentFingerprint: string;
  existingArticles: readonly NewsArticleRecord[];
}): NewsArticleRecord | null {
  for (const existing of params.existingArticles) {
    if (existing.canonicalUrlHash === params.canonicalUrlHash) return existing;
    if (existing.canonicalUrl === params.canonicalUrl) return existing;
    if (
      existing.publisherId === params.publisherId &&
      existing.externalArticleId &&
      existing.externalArticleId === params.externalArticleId
    ) {
      return existing;
    }
    if (
      existing.publisherId === params.publisherId &&
      existing.contentFingerprint === params.contentFingerprint
    ) {
      return existing;
    }
  }
  return null;
}

export interface ValidationAndDecisionResult {
  validationStatus: 'valid' | 'warning' | 'failed';
  validationErrors: string[];
  publishingStatus: 'published' | 'queued' | 'imported_draft' | 'rejected';
  reviewRequired: boolean;
  rejectionReason: string | null;
}

export function evaluateArticleValidationAndDecision(params: {
  sample: ParsedFeedArticleSample;
  publisher: PublisherRecord;
  source: Pick<PublisherSourceRecord, 'isActive' | 'contentClassification' | 'sourceType'>;
  categoryId: NewsFeedCategory;
  categoryLabel: string;
  settings: PublishingSettingsRecord;
  nowMs?: number;
}): ValidationAndDecisionResult {
  const now = params.nowMs ?? Date.now();
  const hardErrors: string[] = [];
  const reviewReasons: string[] = [];

  if (!params.publisher.id) {
    hardErrors.push('Missing publisher association.');
  }
  if (params.publisher.isActive === false || params.publisher.status === 'suspended' || params.publisher.trustLevel === 'SUSPENDED') {
    hardErrors.push('Publisher is inactive or suspended.');
  }
  if (!params.source.isActive) {
    reviewReasons.push('Source is not currently active.');
  }
  if (params.source.contentClassification === 'podcast_audio' || params.source.sourceType === 'podcast_rss' || params.sample.isAudioEnclosure) {
    reviewReasons.push('Audio/Podcast item cannot auto-publish as written news.');
  }

  let safeOriginal = false;
  let safeCanonical = false;
  try {
    canonicalizeArticleUrl(params.sample.originalUrl);
    safeOriginal = true;
  } catch {
    hardErrors.push('Invalid or unsafe original article URL.');
  }
  try {
    canonicalizeArticleUrl(params.sample.canonicalUrl);
    safeCanonical = true;
  } catch {
    hardErrors.push('Invalid canonical URL.');
  }

  const title = params.sample.title.trim();
  if (title.length < 8) {
    hardErrors.push('Article title is missing or too short.');
  } else if (/^(404\b|page not found|access denied|just a moment|error\b)/i.test(title)) {
    hardErrors.push('Malformed or blocked web page title.');
  }

  if (!params.sample.publishedAt || !Number.isFinite(params.sample.publishedAt) || params.sample.publishedAt <= 0) {
    reviewReasons.push('Valid publication timestamp is required.');
  } else if (params.sample.publishedAt > now + 24 * 3600_000) {
    reviewReasons.push('Publication date is more than 24 hours in the future.');
  }

  if (/[<>]{1}(script|iframe|object|embed)/i.test(params.sample.description)) {
    hardErrors.push('Malformed script content detected.');
  }

  const allowedCats = params.publisher.allowedCategories ?? [];
  if (
    allowedCats.length > 0 &&
    !allowedCats.includes(params.categoryId) &&
    !allowedCats.some((c) => c.toLowerCase() === params.categoryLabel.toLowerCase())
  ) {
    reviewReasons.push(`Category "${params.categoryLabel}" is outside publisher's allowed categories.`);
  }

  if (hardErrors.length > 0 || !safeOriginal || !safeCanonical) {
    return {
      validationStatus: 'failed',
      validationErrors: [...hardErrors, ...reviewReasons],
      publishingStatus: 'rejected',
      reviewRequired: true,
      rejectionReason: hardErrors.join(' '),
    };
  }

  if (reviewReasons.length > 0) {
    return {
      validationStatus: 'failed',
      validationErrors: reviewReasons,
      publishingStatus: 'queued',
      reviewRequired: true,
      rejectionReason: null,
    };
  }

  if (params.settings.pauseAllAutoPublishing) {
    return {
      validationStatus: 'valid',
      validationErrors: [],
      publishingStatus: 'queued',
      reviewRequired: true,
      rejectionReason: null,
    };
  }

  const mode = params.publisher.publishingMode ?? 'REVIEW_REQUIRED';
  const trustLevel = params.publisher.trustLevel ?? 'UNVERIFIED';
  const verificationStatus = params.publisher.verificationStatus ?? (params.publisher.isVerified ? 'verified' : 'unverified');
  const explicitlyAuthorizedAuto =
    mode === 'AUTO_PUBLISH' &&
    params.publisher.autoPublishEnabled === true &&
    verificationStatus === 'verified' &&
    (trustLevel === 'VERIFIED' || trustLevel === 'TRUSTED');

  if (explicitlyAuthorizedAuto) {
    return {
      validationStatus: 'valid',
      validationErrors: [],
      publishingStatus: 'published',
      reviewRequired: false,
      rejectionReason: null,
    };
  }

  if (mode === 'IMPORT_ONLY') {
    return {
      validationStatus: 'valid',
      validationErrors: [],
      publishingStatus: 'imported_draft',
      reviewRequired: true,
      rejectionReason: null,
    };
  }

  return {
    validationStatus: 'valid',
    validationErrors: [],
    publishingStatus: 'queued',
    reviewRequired: true,
    rejectionReason: null,
  };
}

/**
 * Evaluates quality indicators after a sync. Can ONLY pause unreliable publishers
 * (`AUTO_PUBLISH` -> `REVIEW_REQUIRED`, `autoPublishEnabled -> false`); never
 * promotes or grants AUTO_PUBLISH automatically.
 */
export function evaluatePublisherReliability(params: {
  publisher: PublisherRecord;
  source: PublisherSourceRecord;
  runStats: {
    discovered: number;
    invalid: number;
    duplicates: number;
    brokenUrls: number;
    malformed: number;
    fetchSucceeded: boolean;
  };
  settings: PublishingSettingsRecord;
}): {
  trustScore: number;
  qualityMetrics: NonNullable<PublisherRecord['qualityMetrics']>;
  shouldPauseAutoPublish: boolean;
  pauseReason: string | null;
} {
  const prev = params.publisher.qualityMetrics ?? {
    feedAvailabilityPct: 100,
    invalidArticlePct: 0,
    duplicateArticlePct: 0,
    brokenUrlPct: 0,
    malformedArticlePct: 0,
    correctionWithdrawalCount: 0,
    moderationIncidentsCount: 0,
  };

  const denom = Math.max(1, params.runStats.discovered);
  const runInvalidPct = params.runStats.discovered > 0 ? Math.round((params.runStats.invalid / denom) * 100) : prev.invalidArticlePct;
  const runDupPct = params.runStats.discovered > 0 ? Math.round((params.runStats.duplicates / denom) * 100) : prev.duplicateArticlePct;
  const runBrokenPct = params.runStats.discovered > 0 ? Math.round((params.runStats.brokenUrls / denom) * 100) : prev.brokenUrlPct;
  const runMalformedPct = params.runStats.discovered > 0 ? Math.round((params.runStats.malformed / denom) * 100) : prev.malformedArticlePct;

  const feedAvailabilityPct = Math.round(prev.feedAvailabilityPct * 0.7 + (params.runStats.fetchSucceeded ? 100 : 0) * 0.3);
  const invalidArticlePct = Math.round(prev.invalidArticlePct * 0.5 + runInvalidPct * 0.5);
  const duplicateArticlePct = Math.round(prev.duplicateArticlePct * 0.5 + runDupPct * 0.5);
  const brokenUrlPct = Math.round(prev.brokenUrlPct * 0.5 + runBrokenPct * 0.5);
  const malformedArticlePct = Math.round(prev.malformedArticlePct * 0.5 + runMalformedPct * 0.5);

  const penalties =
    (100 - feedAvailabilityPct) * 0.4 +
    invalidArticlePct * 0.5 +
    brokenUrlPct * 0.8 +
    malformedArticlePct * 0.8 +
    prev.moderationIncidentsCount * 5 +
    prev.correctionWithdrawalCount * 3;
  const trustScore = Math.max(0, Math.min(100, Math.round(100 - penalties)));

  const qualityMetrics = {
    feedAvailabilityPct,
    invalidArticlePct,
    duplicateArticlePct,
    brokenUrlPct,
    malformedArticlePct,
    correctionWithdrawalCount: prev.correctionWithdrawalCount,
    moderationIncidentsCount: prev.moderationIncidentsCount,
  };

  const t = params.settings.trustThresholds;
  const reasons: string[] = [];
  if (params.source.consecutiveFailures >= t.maxConsecutiveFailures) {
    reasons.push(`Repeated source failures (${params.source.consecutiveFailures} consecutive errors)`);
  }
  if (invalidArticlePct > t.maxInvalidArticlePct) {
    reasons.push(`Invalid article rate (${invalidArticlePct}%) exceeded threshold (${t.maxInvalidArticlePct}%)`);
  }
  if (brokenUrlPct > t.maxBrokenUrlPct) {
    reasons.push(`Broken URL rate (${brokenUrlPct}%) exceeded threshold (${t.maxBrokenUrlPct}%)`);
  }
  if (malformedArticlePct > t.maxMalformedArticlePct) {
    reasons.push(`Malformed article rate (${malformedArticlePct}%) exceeded threshold (${t.maxMalformedArticlePct}%)`);
  }
  if (trustScore < t.minTrustScoreForAutoPublish && params.publisher.autoPublishEnabled) {
    reasons.push(`Trust score (${trustScore}) fell below minimum (${t.minTrustScoreForAutoPublish})`);
  }

  return {
    trustScore,
    qualityMetrics,
    shouldPauseAutoPublish: reasons.length > 0 && (params.publisher.autoPublishEnabled === true || params.publisher.publishingMode === 'AUTO_PUBLISH'),
    pauseReason: reasons.length > 0 ? reasons.join('; ') : null,
  };
}

export function buildNewsLocalityFields(localityId: string): {
  localityId: string;
  localityAncestors: string[];
  localitySnapshot: {
    id: string;
    name: string;
    level: GoaLocalityHint['level'];
    talukaName?: string;
    districtName?: string;
    stateName: string;
  };
} {
  const matchedLoc = resolveLocalityHintById(localityId);
  return {
    localityId: matchedLoc.id,
    localityAncestors: matchedLoc.ancestors,
    localitySnapshot: {
      id: matchedLoc.id,
      name: matchedLoc.name,
      level: matchedLoc.level,
      ...(matchedLoc.talukaName ? { talukaName: matchedLoc.talukaName } : {}),
      ...(matchedLoc.districtName ? { districtName: matchedLoc.districtName } : {}),
      stateName: 'Goa',
    },
  };
}

export function buildPublicNewsItemFromArticle(article: NewsArticleRecord): Record<string, unknown> {
  const firstLocId = article.localityIds[0] ?? GOA_STATE_LOC.id;
  const localityFields = buildNewsLocalityFields(firstLocId);

  return {
    id: article.id,
    headline: article.title.slice(0, 160),
    excerpt: (article.description || article.title).slice(0, 500),
    category: article.categoryId,
    categoryLabel: article.categoryLabel,
    label: article.publisherVerified ? 'verified_news' : 'under_review',
    sourceType: 'publisher',
    publisherId: article.publisherId,
    publisherSnapshot: {
      name: article.publisherName,
      logoUrl: article.publisherLogoUrl ?? null,
      isVerified: article.publisherVerified,
    },
    authorId: `publisher:${article.publisherId}`,
    sourceName: article.publisherName,
    sourceUrl: article.originalUrl,
    canonicalUrl: article.canonicalUrl,
    thumbnailUrl: article.thumbnailUrl ?? null,
    imageRightsStatus: article.imageRightsStatus,
    ...localityFields,
    sourcePublishedAt: article.originalPublishedAt,
    ingestedAt: article.importedAt,
    ...(article.expiresAt !== undefined ? { expiresAt: article.expiresAt } : {}),
    status: 'published',
    isWithdrawn: article.isWithdrawn,
    engagement: {
      likeCount: 0,
      commentCount: 0,
      shareCount: 0,
      bookmarkCount: 0,
    },
    createdAt: article.publishedAt ?? article.importedAt,
    updatedAt: article.updatedAt,
  };
}

export function getDeterministicPublisherAlertId(articleId: string): string {
  const safe = articleId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 100);
  return `pubalert_${safe || 'item'}`;
}

export function inferAlertSeverityFromNewsText(
  text: string
): 'advisory' | 'warning' | 'emergency' {
  const lower = text.toLowerCase();
  if (
    /\b(red alert|cyclone|evacuat|flood|landslide|curfew|emergency|wildfire|explosion|major accident)\b/.test(
      lower
    )
  ) {
    return 'emergency';
  }
  if (
    /\b(power outage|power cut|electricity|shutdown|water supply|road closed|diversion|orange alert|yellow alert|heavy rain|warning|alert|advisory|disruption|closure)\b/.test(
      lower
    )
  ) {
    return 'warning';
  }
  return 'advisory';
}

export function buildLocalityAlertFromNewsArticle(
  article: NewsArticleRecord,
  options?: {
    localityId?: string;
    severity?: 'advisory' | 'warning' | 'emergency';
    title?: string;
    body?: string;
    expiresAt?: number | null;
    actorUid?: string;
    nowMs?: number;
  }
): Record<string, unknown> {
  const now = options?.nowMs ?? Date.now();
  const targetLocId = options?.localityId || article.localityIds[0] || GOA_STATE_LOC.id;
  const matchedLoc = resolveLocalityHintById(targetLocId);
  let cleanTitle = (options?.title?.trim() || article.title).slice(0, 140);
  if (cleanTitle.length < 5) {
    cleanTitle = `${cleanTitle || 'Alert'} Advisory`.slice(0, 140);
  }
  let cleanBody = (options?.body?.trim() || article.description || article.title).trim();
  const pubName = article.publisherName.trim();
  if (pubName && !cleanBody.toLowerCase().includes(pubName.toLowerCase())) {
    const suffix = ` — Source: ${pubName}`;
    if (cleanBody.length + suffix.length <= 1000) {
      cleanBody = `${cleanBody}${suffix}`;
    }
  }
  if (cleanBody.length < 10) {
    cleanBody = `${cleanTitle} (${pubName || 'Goa Connect Advisory'})`.trim();
  }
  if (cleanBody.length < 10) {
    cleanBody = cleanBody.padEnd(10, '.');
  }
  const severity =
    options?.severity ?? inferAlertSeverityFromNewsText(`${cleanTitle} ${cleanBody}`);
  return {
    id: getDeterministicPublisherAlertId(article.id),
    localityId: matchedLoc.id,
    localityAncestors: matchedLoc.ancestors.slice(0, 6),
    localitySnapshot: {
      id: matchedLoc.id,
      name: matchedLoc.name,
      level: matchedLoc.level,
      ...(matchedLoc.talukaName ? { talukaName: matchedLoc.talukaName } : {}),
      ...(matchedLoc.districtName ? { districtName: matchedLoc.districtName } : {}),
      stateName: 'Goa',
    },
    title: cleanTitle,
    body: cleanBody.slice(0, 1000),
    severity,
    active: true,
    expiresAt: options?.expiresAt !== undefined ? options.expiresAt : article.expiresAt ?? null,
    createdBy: options?.actorUid ?? `publisher:${article.publisherId}`.slice(0, 128),
    createdAt: article.publishedAt ?? now,
  };
}

export async function recordPublisherAuditLog(
  saJson: string,
  entry: {
    actorId: string;
    actorRole: 'admin' | 'moderator' | 'system_cron';
    action: string;
    targetType: 'publisher' | 'source' | 'article' | 'settings' | 'category';
    targetId: string;
    publisherId: string | null;
    details: string;
  }
): Promise<void> {
  const now = Date.now();
  const id = `paud_${now}_${Math.random().toString(36).slice(2, 7)}`;
  await firestoreSetDoc(saJson, 'publisherAuditLogs', id, {
    id,
    ...entry,
    details: entry.details.slice(0, 500),
    createdAt: now,
  });
}

export async function createPublisherAdminAlert(
  saJson: string,
  alert: {
    type:
      | 'connection_failure'
      | 'rss_parse_failure'
      | 'repeated_failures'
      | 'duplicate_spike'
      | 'invalid_articles'
      | 'trust_deterioration'
      | 'auto_publish_paused'
      | 'review_needed';
    severity: 'info' | 'warning' | 'critical';
    publisherId: string | null;
    publisherName?: string | null;
    sourceId: string | null;
    title: string;
    message: string;
  }
): Promise<void> {
  const now = Date.now();
  const id = `palert_${now}_${Math.random().toString(36).slice(2, 7)}`;
  await firestoreSetDoc(saJson, 'publisherNotifications', id, {
    id,
    ...alert,
    isRead: false,
    createdAt: now,
  });
}

export async function getPublishingSettings(saJson: string): Promise<PublishingSettingsRecord> {
  const doc = await firestoreGetDoc<PublishingSettingsRecord>(saJson, 'newsPublishingSettings', 'global');
  if (!doc || !doc.id) {
    return { ...DEFAULT_PUBLISHING_SETTINGS, updatedAt: Date.now() };
  }
  return {
    ...DEFAULT_PUBLISHING_SETTINGS,
    ...doc,
    trustThresholds: {
      ...DEFAULT_PUBLISHING_SETTINGS.trustThresholds,
      ...(doc.trustThresholds ?? {}),
    },
  };
}

/**
 * Runs a single source sync through fetch -> parse -> validation -> duplicate detection
 * -> publishing decision -> Firestore persistence & audit telemetry.
 */
export async function syncPublisherSource(params: {
  saJson: string;
  publisher: PublisherRecord;
  source: PublisherSourceRecord;
  settings: PublishingSettingsRecord;
  triggerType: 'cron' | 'manual_source' | 'bulk_sync';
  triggeredBy: string;
  userAgent?: string;
  maxArticlesOverride?: number;
  locationAliases?: readonly LocationAliasHint[];
}): Promise<{
  logId: string;
  discovered: number;
  imported: number;
  published: number;
  queued: number;
  duplicates: number;
  errors: string[];
  queueReason?: string;
}> {
  const startedAt = Date.now();
  const jobId = `job_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;
  const executionId = `exec_${startedAt}_${Math.random().toString(36).slice(2, 7)}`;
  const maxPerSync = Math.min(
    100,
    Math.max(
      1,
      params.publisher.maxArticlesPerSync ?? params.settings.defaultMaxArticlesPerSync
    )
  );
  const boundedMaxPerSync = params.maxArticlesOverride === undefined
    ? maxPerSync
    : Math.max(1, Math.min(maxPerSync, Math.floor(params.maxArticlesOverride)));

  let discovered = 0;
  let imported = 0;
  let published = 0;
  let queued = 0;
  let duplicates = 0;
  let invalidCount = 0;
  let brokenUrlCount = 0;
  let malformedCount = 0;
  let fetchSucceeded = false;
  let lastTestedResult: FeedTestResult | null = null;
  const errors: string[] = [];

  try {
    const tested = await testExternalNewsSource({
      feedUrl: params.source.feedUrl,
      sourceType: params.source.sourceType,
      adapter: params.source.adapterConfig,
      respectRobotsTxt: params.settings.respectRobotsTxt,
      userAgent: params.userAgent,
    });
    lastTestedResult = tested;

    if (tested.contentClassification === 'podcast_audio') {
      errors.push('Podcast audio feed skipped for news ingestion.');
    } else if (!tested.validStructure && tested.errors.length > 0) {
      errors.push(...tested.errors);
    } else {
      fetchSucceeded = true;
    }

    if (fetchSucceeded) {
      const [existingArticles, locationAliases] = await Promise.all([
        firestoreQueryByField<NewsArticleRecord>(
          params.saJson,
          'newsArticles',
          'publisherId',
          params.publisher.id,
          150
        ),
        params.locationAliases
          ? Promise.resolve(params.locationAliases)
          : firestoreListCollection<LocationAliasHint>(
              params.saJson,
              'cmsLocationAliases',
              200
            ).catch(() => [] as LocationAliasHint[]),
      ]);

      const batchSamples = tested.samples.slice(0, boundedMaxPerSync);
      discovered = batchSamples.length;

      for (const sample of batchSamples) {
        let canonicalUrl = sample.canonicalUrl;
        if (!canonicalUrl && sample.originalUrl) {
          try {
            canonicalUrl = canonicalizeArticleUrl(sample.originalUrl);
          } catch {
            brokenUrlCount += 1;
            canonicalUrl = sample.originalUrl;
          }
        }
        const canonicalUrlHash = await sha256Hex(canonicalUrl || sample.originalUrl || sample.title);
        const fingerprint = await computeArticleContentFingerprint({
          publisherId: params.publisher.id,
          title: sample.title || canonicalUrl,
        });

        const existing = detectDuplicateArticle({
          canonicalUrlHash,
          canonicalUrl,
          publisherId: params.publisher.id,
          externalArticleId: sample.externalArticleId,
          contentFingerprint: fingerprint,
          existingArticles,
        });

        if (existing) {
          duplicates += 1;
          if (!existing.isWithdrawn) {
            const existingTitleCorrupt = /\[object Object\]/i.test(existing.title || '');
            const existingDescCorrupt = /\[object Object\]/i.test(existing.description || '');
            const cleanSampleTitle = sample.title.replace(/\[object Object\]/gi, '').trim();
            const cleanSampleDesc = sample.description.replace(/\[object Object\]/gi, '').trim();
            const cleanExistingTitle = (existing.title || '').replace(/\[object Object\]/gi, '').trim();
            const cleanExistingDesc = (existing.description || '').replace(/\[object Object\]/gi, '').trim();

            const titleChanged = Boolean(
              existingTitleCorrupt || (cleanSampleTitle && cleanSampleTitle !== existing.title)
            );
            const descChanged = Boolean(
              existingDescCorrupt || (cleanSampleDesc && cleanSampleDesc !== existing.description)
            );
            const nextTitle = cleanSampleTitle || cleanExistingTitle || existing.title;
            const nextDesc = cleanSampleDesc || cleanExistingDesc;

            const hasGenericLocality =
              existing.localityIds.length === 0 ||
              (existing.localityIds.length === 1 && existing.localityIds[0] === GOA_STATE_LOC.id);
            const refinedLocs = hasGenericLocality
              ? detectGoaLocalitiesForNews({
                  title: nextTitle,
                  description: nextDesc,
                  url: canonicalUrl || sample.originalUrl,
                  categoryRaw: sample.categoryRaw ?? existing.categoryLabel,
                  keywordsRaw: sample.keywordsRaw,
                  allowedLocalities: params.publisher.allowedLocalities,
                  customAliases: locationAliases,
                })
              : null;
            const localityRefined = Boolean(
              refinedLocs &&
                (existing.localityIds.length === 0 ||
                  refinedLocs.localityIds.some((id) => id !== GOA_STATE_LOC.id))
            );
            const nextLocalityIds = localityRefined
              ? refinedLocs!.localityIds
              : existing.localityIds;

            const hasGenericCategory = !existing.categoryId || existing.categoryId === 'goa_news';
            const refinedCat = hasGenericCategory
              ? detectNewsCategoryForNews({
                  title: nextTitle,
                  description: nextDesc,
                  url: canonicalUrl || sample.originalUrl,
                  categoryRaw: sample.categoryRaw ?? existing.categoryLabel,
                  keywordsRaw: sample.keywordsRaw,
                })
              : null;
            const categoryRefined = Boolean(refinedCat && refinedCat.categoryId !== 'goa_news');
            const nextCategoryId = categoryRefined
              ? refinedCat!.categoryId
              : existing.categoryId;
            const nextCategoryLabel = categoryRefined
              ? refinedCat!.categoryLabel
              : existing.categoryLabel;

            if (titleChanged || descChanged || localityRefined || categoryRefined) {
              const nowUpdate = Date.now();
              const nextRev =
                titleChanged || descChanged
                  ? (existing.revisionCount ?? 0) + 1
                  : existing.revisionCount ?? 0;
              await firestorePatchDoc(params.saJson, 'newsArticles', existing.id, {
                title: nextTitle,
                description: nextDesc,
                localityIds: nextLocalityIds,
                categoryId: nextCategoryId,
                categoryLabel: nextCategoryLabel,
                updatedAt: nowUpdate,
                revisionCount: nextRev,
              });
              if (existing.publishingStatus === 'published') {
                const localityFields = buildNewsLocalityFields(
                  nextLocalityIds[0] ?? GOA_STATE_LOC.id
                );
                await firestorePatchDoc(params.saJson, 'news', existing.id, {
                  headline: nextTitle.slice(0, 160),
                  excerpt: (nextDesc || nextTitle).slice(0, 500),
                  category: nextCategoryId,
                  categoryLabel: nextCategoryLabel,
                  ...localityFields,
                  updatedAt: nowUpdate,
                }).catch(() => undefined);
              }
            }
          }
          continue;
        }

        const { categoryId, categoryLabel } = detectNewsCategoryForNews({
          title: sample.title,
          description: sample.description,
          url: canonicalUrl || sample.originalUrl,
          categoryRaw: sample.categoryRaw,
          keywordsRaw: sample.keywordsRaw,
        });
        const decision = evaluateArticleValidationAndDecision({
          sample: { ...sample, canonicalUrl },
          publisher: params.publisher,
          source: params.source,
          categoryId,
          categoryLabel,
          settings: params.settings,
        });

        if (decision.validationStatus === 'failed') {
          invalidCount += 1;
          if (decision.validationErrors.some((e) => e.toLowerCase().includes('url'))) {
            brokenUrlCount += 1;
          }
          if (decision.validationErrors.some((e) => e.toLowerCase().includes('malformed') || e.toLowerCase().includes('title'))) {
            malformedCount += 1;
          }
        }

        const detectedLocs = detectGoaLocalitiesForNews({
          title: sample.title,
          description: sample.description,
          url: canonicalUrl || sample.originalUrl,
          categoryRaw: sample.categoryRaw,
          keywordsRaw: sample.keywordsRaw,
          allowedLocalities: params.publisher.allowedLocalities,
          customAliases: locationAliases,
        });

        const nowMs = Date.now();
        const articleId = `art_${canonicalUrlHash.slice(0, 20)}`;
        const articleDoc: NewsArticleRecord = {
          id: articleId,
          publisherId: params.publisher.id,
          publisherName: params.publisher.name,
          publisherLogoUrl: params.publisher.logoUrl ?? null,
          publisherVerified:
            (params.publisher.verificationStatus ?? (params.publisher.isVerified ? 'verified' : 'unverified')) === 'verified',
          sourceId: params.source.id,
          sourceType: params.source.sourceType,
          externalArticleId: sample.externalArticleId || articleId,
          canonicalUrl,
          canonicalUrlHash,
          originalUrl: sample.originalUrl,
          title: sample.title.slice(0, 180) || 'Untitled article',
          description: sample.description.slice(0, 500),
          thumbnailUrl: sample.thumbnailUrl ?? null,
          imageRightsStatus: 'source_link_only',
          author: sample.author,
          categoryId,
          categoryLabel,
          localityIds: detectedLocs.localityIds,
          originalPublishedAt: sample.publishedAt ?? nowMs,
          importedAt: nowMs,
          publishedAt: decision.publishingStatus === 'published' ? nowMs : null,
          updatedAt: nowMs,
          contentFingerprint: fingerprint,
          validationStatus: decision.validationStatus,
          validationErrors: decision.validationErrors,
          publishingStatus: decision.publishingStatus,
          reviewRequired: decision.reviewRequired,
          rejectionReason: decision.rejectionReason,
          isWithdrawn: false,
          revisionCount: 0,
        };

        await firestoreSetDoc(params.saJson, 'newsArticles', articleId, articleDoc);
        existingArticles.push(articleDoc);
        imported += 1;

        if (decision.publishingStatus === 'published') {
          await firestoreSetDoc(
            params.saJson,
            'news',
            articleId,
            buildPublicNewsItemFromArticle(articleDoc)
          );
          if (isPublicAlertPublisherSource(params.source)) {
            const alertDoc = buildLocalityAlertFromNewsArticle(articleDoc);
            await firestoreSetDoc(
              params.saJson,
              'localityAlerts',
              String(alertDoc['id']),
              alertDoc
            );
          }
          published += 1;
        } else if (decision.publishingStatus === 'queued') {
          queued += 1;
        }
      }
    }
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Unexpected sync failure.');
  }

  const nowEnd = Date.now();
  const nextConsecutiveFailures = fetchSucceeded ? 0 : params.source.consecutiveFailures + 1;
  const backoffMs = fetchSucceeded
    ? 0
    : Math.min(12 * 3600_000, 5 * 60_000 * 2 ** (nextConsecutiveFailures - 1));
  const freqMs = Math.max(5, params.source.syncFrequencyMinutes) * 60_000;

  const isTemporaryFailure =
    !fetchSucceeded &&
    (lastTestedResult?.failureCategory === 'temporary' ||
      isTemporaryHttpStatus(lastTestedResult?.httpStatus));

  const preservedTitle =
    fetchSucceeded && lastTestedResult?.feedTitle
      ? lastTestedResult.feedTitle.slice(0, 160)
      : params.source.title;
  const preservedDescription =
    fetchSucceeded && lastTestedResult?.feedDescription
      ? lastTestedResult.feedDescription.slice(0, 500)
      : params.source.description;
  const preservedSampleCount = fetchSucceeded
    ? discovered || params.source.articleSampleCount
    : params.source.articleSampleCount;
  const preservedDiscoveryStatus: PublisherSourceRecord['discoveryStatus'] = fetchSucceeded
    ? 'confirmed'
    : isTemporaryFailure && params.source.discoveryStatus === 'confirmed'
      ? 'confirmed'
      : 'error';

  const errorPrefix =
    !fetchSucceeded && lastTestedResult?.httpStatus
      ? `[${isTemporaryFailure ? 'Temporary' : 'Permanent'} HTTP ${lastTestedResult.httpStatus}${lastTestedResult.retryAttempts ? `, retries=${lastTestedResult.retryAttempts}` : ''}${lastTestedResult.responseTimeMs ? `, ${lastTestedResult.responseTimeMs}ms` : ''}] `
      : '';

  const updatedSource: PublisherSourceRecord = {
    ...params.source,
    contentClassification: params.source.contentClassification,
    title: preservedTitle,
    description: preservedDescription,
    articleSampleCount: preservedSampleCount,
    lastAttemptedSyncAt: nowEnd,
    lastSuccessfulSyncAt: fetchSucceeded ? nowEnd : params.source.lastSuccessfulSyncAt,
    nextSyncAt: nowEnd + freqMs,
    consecutiveFailures: nextConsecutiveFailures,
    backoffUntil: backoffMs > 0 ? nowEnd + backoffMs : null,
    lastError: errors.length > 0 ? `${errorPrefix}${errors.join(' | ')}`.slice(0, 500) : null,
    discoveryStatus: preservedDiscoveryStatus,
    updatedAt: nowEnd,
  };

  console.info(
    `[sync-source] id=${params.source.id} ok=${fetchSucceeded} status=${lastTestedResult?.httpStatus ?? 'n/a'} category=${lastTestedResult?.failureCategory ?? 'none'} retries=${lastTestedResult?.retryAttempts ?? 0} durationMs=${lastTestedResult?.responseTimeMs ?? nowEnd - startedAt} url=${sanitizeUrlForLog(params.source.feedUrl)}`
  );

  await firestorePatchDoc(params.saJson, 'publisherSources', params.source.id, {
    title: updatedSource.title,
    description: updatedSource.description,
    articleSampleCount: updatedSource.articleSampleCount,
    lastAttemptedSyncAt: updatedSource.lastAttemptedSyncAt,
    lastSuccessfulSyncAt: updatedSource.lastSuccessfulSyncAt,
    nextSyncAt: updatedSource.nextSyncAt,
    consecutiveFailures: updatedSource.consecutiveFailures,
    backoffUntil: updatedSource.backoffUntil,
    lastError: updatedSource.lastError,
    discoveryStatus: updatedSource.discoveryStatus,
    updatedAt: nowEnd,
  });

  const reliability = evaluatePublisherReliability({
    publisher: params.publisher,
    source: updatedSource,
    runStats: {
      discovered,
      invalid: invalidCount,
      duplicates,
      brokenUrls: brokenUrlCount,
      malformed: malformedCount,
      fetchSucceeded,
    },
    settings: params.settings,
  });

  const publisherPatch: Record<string, unknown> = {
    trustScore: reliability.trustScore,
    qualityMetrics: reliability.qualityMetrics,
    lastAttemptedSyncAt: nowEnd,
    importedArticleCount: (params.publisher.importedArticleCount ?? 0) + imported,
    publishedArticleCount: (params.publisher.publishedArticleCount ?? 0) + published,
    updatedAt: nowEnd,
  };
  if (fetchSucceeded) {
    publisherPatch.lastSuccessfulSyncAt = nowEnd;
  }
  if (reliability.shouldPauseAutoPublish) {
    publisherPatch.autoPublishEnabled = false;
    publisherPatch.publishingMode = 'REVIEW_REQUIRED';
  }
  await firestorePatchDoc(params.saJson, 'publishers', params.publisher.id, publisherPatch);

  const executionStatus =
    !fetchSucceeded ? 'failed' : errors.length > 0 ? 'partial' : 'success';

  await firestoreSetDoc(params.saJson, 'newsImportJobs', jobId, {
    id: jobId,
    publisherId: params.publisher.id,
    sourceId: params.source.id,
    triggerType: params.triggerType,
    triggeredBy: params.triggeredBy,
    status: executionStatus,
    startedAt,
    completedAt: nowEnd,
    articlesDiscovered: discovered,
    articlesImported: imported,
    articlesPublished: published,
    articlesQueuedForReview: queued,
    duplicatesSkipped: duplicates,
    errorCount: errors.length,
  });

  const logId = `implog_${nowEnd}_${Math.random().toString(36).slice(2, 7)}`;
  await firestoreSetDoc(params.saJson, 'newsImportLogs', logId, {
    id: logId,
    jobId,
    executionId,
    publisherId: params.publisher.id,
    publisherName: params.publisher.name,
    sourceId: params.source.id,
    sourceUrl: sanitizeUrlForLog(params.source.feedUrl),
    startedAt,
    completedAt: nowEnd,
    httpStatus: lastTestedResult?.httpStatus ?? null,
    responseTimeMs: lastTestedResult?.responseTimeMs ?? nowEnd - startedAt,
    retryAttempts: lastTestedResult?.retryAttempts ?? 0,
    failureCategory: lastTestedResult?.failureCategory ?? (fetchSucceeded ? 'none' : 'temporary'),
    articlesDiscovered: discovered,
    articlesImported: imported,
    articlesPublished: published,
    articlesQueuedForReview: queued,
    duplicatesSkipped: duplicates,
    errors,
    executionStatus,
  });

  if (!fetchSucceeded) {
    await createPublisherAdminAlert(params.saJson, {
      type: nextConsecutiveFailures >= 3 ? 'repeated_failures' : 'connection_failure',
      severity: nextConsecutiveFailures >= 3 ? 'critical' : 'warning',
      publisherId: params.publisher.id,
      publisherName: params.publisher.name,
      sourceId: params.source.id,
      title: `Source sync failed: ${params.publisher.name}`,
      message: errors[0] || `Failed to fetch ${params.source.feedUrl}`,
    });
  }
  if (reliability.shouldPauseAutoPublish && reliability.pauseReason) {
    await createPublisherAdminAlert(params.saJson, {
      type: 'trust_deterioration',
      severity: 'critical',
      publisherId: params.publisher.id,
      publisherName: params.publisher.name,
      sourceId: params.source.id,
      title: `Auto-publish paused for ${params.publisher.name}`,
      message: reliability.pauseReason,
    });
    await recordPublisherAuditLog(params.saJson, {
      actorId: 'system_cron',
      actorRole: 'system_cron',
      action: 'auto_publish_paused_reliability',
      targetType: 'publisher',
      targetId: params.publisher.id,
      publisherId: params.publisher.id,
      details: reliability.pauseReason,
    });
  }
  let queueReason: string | undefined;
  if (queued > 0) {
    const reasons: string[] = [];
    if (params.settings.pauseAllAutoPublishing) reasons.push('PAUSE_ALL_AUTO_PUBLISHING is ON');
    if (params.publisher.publishingMode !== 'AUTO_PUBLISH') reasons.push(`mode=${params.publisher.publishingMode ?? 'REVIEW_REQUIRED'}`);
    if (params.publisher.autoPublishEnabled !== true) reasons.push('autoPublishEnabled=false');
    const verStatus = params.publisher.verificationStatus ?? (params.publisher.isVerified ? 'verified' : 'unverified');
    if (verStatus !== 'verified') reasons.push(`verificationStatus=${verStatus}`);
    const tl = params.publisher.trustLevel ?? 'UNVERIFIED';
    if (tl !== 'VERIFIED' && tl !== 'TRUSTED') reasons.push(`trustLevel=${tl}`);
    queueReason = reasons.length > 0 ? reasons.join(', ') : 'article validation review required';

    await createPublisherAdminAlert(params.saJson, {
      type: 'review_needed',
      severity: 'info',
      publisherId: params.publisher.id,
      publisherName: params.publisher.name,
      sourceId: params.source.id,
      title: `${queued} imported article(s) queued for review`,
      message: `${params.publisher.name} added ${queued} article(s) to the Import Queue (${queueReason}).`,
    });
  }

  return {
    logId,
    discovered,
    imported,
    published,
    queued,
    duplicates,
    errors,
    ...(queueReason ? { queueReason } : {}),
  };
}

export async function runScheduledNewsSyncCycle(params: {
  saJson: string;
  triggeredBy: string;
  triggerType: 'cron' | 'bulk_sync';
  userAgent?: string;
  maxSources?: number;
  maxArticlesPerSource?: number;
}): Promise<{
  skippedReason?: string;
  sourcesChecked: number;
  sourcesSynced: number;
  totalPublished: number;
  totalQueued: number;
}> {
  const settings = await getPublishingSettings(params.saJson);
  if (params.triggerType === 'cron' && !settings.scheduledSyncEnabled) {
    return {
      skippedReason: 'scheduledSyncEnabled is false',
      sourcesChecked: 0,
      sourcesSynced: 0,
      totalPublished: 0,
      totalQueued: 0,
    };
  }

  const [publishers, sources, locationAliases] = await Promise.all([
    firestoreListCollection<PublisherRecord>(params.saJson, 'publishers', 200),
    firestoreListCollection<PublisherSourceRecord>(params.saJson, 'publisherSources', 300),
    firestoreListCollection<LocationAliasHint>(params.saJson, 'cmsLocationAliases', 200).catch(
      () => [] as LocationAliasHint[]
    ),
  ]);

  const pubById = new Map(publishers.map((p) => [p.id, p]));
  const now = Date.now();
  let sourcesSynced = 0;
  const cronWork = clampCronWork(params.maxSources ?? 3, params.maxArticlesPerSource ?? 10);
  const maxSources = cronWork.maxSources;
  let totalPublished = 0;
  let totalQueued = 0;

  // Fair rotation: sync never-synced or oldest-attempted due sources first so
  // bounded Free-tier Cron runs never starve sources #3, #4, etc.
  const orderedSources = [...sources].sort(
    (a, b) => (a.lastAttemptedSyncAt ?? 0) - (b.lastAttemptedSyncAt ?? 0)
  );

  for (const source of orderedSources) {
    if (sourcesSynced >= maxSources) break;
    if (!source.isActive || !source.autoSyncEnabled) continue;
    if (!isSyncableNewsOrAlertSource(source)) continue;
    if (params.triggerType === 'cron') {
      if (source.backoffUntil && now < source.backoffUntil) continue;
      if (source.nextSyncAt && now < source.nextSyncAt) continue;
    }

    const publisher = pubById.get(source.publisherId);
    if (!publisher || publisher.isActive === false || publisher.status === 'suspended' || publisher.trustLevel === 'SUSPENDED') {
      continue;
    }

    try {
      const res = await syncPublisherSource({
        saJson: params.saJson,
        publisher,
        source,
        settings,
        triggerType: params.triggerType,
        triggeredBy: params.triggeredBy,
        userAgent: params.userAgent,
        maxArticlesOverride: params.triggerType === 'cron' ? cronWork.maxArticlesPerSource : undefined,
        locationAliases,
      });
      sourcesSynced += 1;
      totalPublished += res.published;
      totalQueued += res.queued;
    } catch (err) {
      sourcesSynced += 1;
      console.error(
        JSON.stringify({
          event: 'news_source_sync_error',
          sourceId: source.id,
          publisherId: publisher.id,
          error: err instanceof Error ? err.message : String(err),
        })
      );
    }
  }

  return {
    sourcesChecked: sources.length,
    sourcesSynced,
    totalPublished,
    totalQueued,
  };
}

export async function expireStaleAlertsAndNews(
  saJson: string,
  now = Date.now()
): Promise<{ expiredAlerts: number; expiredNews: number }> {
  const [alerts, newsItems] = await Promise.all([
    firestoreListCollection<{ id?: string; active?: boolean; expiresAt?: number | null }>(
      saJson,
      'localityAlerts',
      60
    ).catch(() => []),
    firestoreListCollection<{
      id?: string;
      status?: string;
      expiresAt?: number | null;
    }>(saJson, 'news', 80).catch(() => []),
  ]);

  let expiredAlerts = 0;
  for (const alert of alerts) {
    if (
      alert.id &&
      alert.active === true &&
      typeof alert.expiresAt === 'number' &&
      alert.expiresAt > 0 &&
      alert.expiresAt <= now
    ) {
      await firestorePatchDoc(saJson, 'localityAlerts', alert.id, { active: false }).catch(
        () => undefined
      );
      expiredAlerts += 1;
    }
  }

  let expiredNews = 0;
  for (const item of newsItems) {
    if (
      item.id &&
      (item.status === 'published' || item.status === 'corrected') &&
      typeof item.expiresAt === 'number' &&
      item.expiresAt > 0 &&
      item.expiresAt <= now
    ) {
      await firestorePatchDoc(saJson, 'news', item.id, {
        status: 'removed',
        updatedAt: now,
      }).catch(() => undefined);
      await firestorePatchDoc(saJson, 'newsArticles', item.id, {
        publishingStatus: 'archived',
        updatedAt: now,
      }).catch(() => undefined);
      expiredNews += 1;
    }
  }

  return { expiredAlerts, expiredNews };
}

export function clampCronWork(maxSources: number, maxArticlesPerSource: number): {
  maxSources: number;
  maxArticlesPerSource: number;
} {
  return {
    maxSources: Number.isFinite(maxSources) ? Math.max(1, Math.min(10, Math.floor(maxSources))) : 2,
    maxArticlesPerSource: Number.isFinite(maxArticlesPerSource)
      ? Math.max(1, Math.min(25, Math.floor(maxArticlesPerSource)))
      : 10,
  };
}
