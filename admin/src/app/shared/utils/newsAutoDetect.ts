export type NewsFeedCategory =
  | 'goa_news'
  | 'local_news'
  | 'government'
  | 'infrastructure'
  | 'roads'
  | 'education'
  | 'health'
  | 'tourism'
  | 'food'
  | 'environment'
  | 'business'
  | 'agriculture'
  | 'sports'
  | 'events'
  | 'global_emergency';

export const NEWS_CATEGORY_LABELS: Record<NewsFeedCategory, string> = {
  goa_news: 'Goa News',
  local_news: 'Local News',
  government: 'Politics & Govt',
  infrastructure: 'Infrastructure',
  roads: 'Roads & Transport',
  education: 'Education',
  health: 'Health',
  tourism: 'Tourism',
  food: 'Food & Dining',
  environment: 'Environment',
  business: 'Business',
  agriculture: 'Agriculture',
  sports: 'Sports',
  events: 'Events',
  global_emergency: 'Global & Health Emergency',
};

export const NEWS_TRUST_LABELS: Record<
  'verified_news' | 'official_update' | 'global_advisory' | 'citizen_report' | 'under_review' | 'sponsored',
  string
> = {
  verified_news: 'Verified News',
  official_update: 'Official Update',
  global_advisory: 'Global Advisory',
  citizen_report: 'Citizen Report',
  under_review: 'Under Review',
  sponsored: 'Sponsored Content',
};

export function formatNewsCategoryLabel(
  categoryId: string | null | undefined,
  rawLabel?: string | null
): string {
  const key = (categoryId ?? '').trim() as NewsFeedCategory;
  if (key && Object.prototype.hasOwnProperty.call(NEWS_CATEGORY_LABELS, key)) {
    return NEWS_CATEGORY_LABELS[key];
  }
  const fallback = (rawLabel ?? key).trim();
  if (!fallback) return NEWS_CATEGORY_LABELS.goa_news;
  return fallback.replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function formatNewsTrustLabel(label: string | null | undefined): string | null {
  const key = (label ?? '').trim() as keyof typeof NEWS_TRUST_LABELS;
  if (key && Object.prototype.hasOwnProperty.call(NEWS_TRUST_LABELS, key)) {
    return NEWS_TRUST_LABELS[key];
  }
  return null;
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

export interface DetectedNewsCategoryResult {
  categoryId: NewsFeedCategory;
  categoryLabel: string;
  matchedKeywords: string[];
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
    ...(parent.talukaName
      ? { talukaName: parent.talukaName }
      : level === 'taluka'
        ? { talukaName: name }
        : {}),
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

const TOWN_PANAJI = makePlaceHint(TAL_TISWADI, 'panaji', 'Panaji', 'city_village', [
  'panaji', 'panjim', 'patto', 'atal setu', 'mandovi bridge', 'mala panaji', 'panaji market',
]);
const TOWN_MARGAO = makePlaceHint(TAL_SALCETE, 'margao', 'Margao', 'city_village', [
  'margao', 'madgaon', 'hospicio', 'south goa district hospital', 'margao railway', 'margao ktc',
]);

export const GOA_LOCALITY_MATCHERS: readonly GoaLocalityHint[] = [
  // Panaji Wards (most specific)
  makePlaceHint(TOWN_PANAJI, 'altinho', 'Altinho', 'ward', ['altinho']),
  makePlaceHint(TOWN_PANAJI, 'bhatlem', 'Bhatlem', 'ward', ['bhatlem']),
  makePlaceHint(TOWN_PANAJI, 'campal', 'Campal', 'ward', ['campal', 'kala academy']),
  makePlaceHint(TOWN_PANAJI, 'caranzalem', 'Caranzalem', 'ward', ['caranzalem']),
  makePlaceHint(TOWN_PANAJI, 'fontainhas', 'Fontainhas', 'ward', ['fontainhas', 'mala panaji']),
  makePlaceHint(TOWN_PANAJI, 'miramar', 'Miramar', 'ward', ['miramar']),
  makePlaceHint(TOWN_PANAJI, 'st_inez', 'St. Inez', 'ward', ['st inez', 'st. inez', 'santa inez', 'tonca']),

  // Margao Wards
  makePlaceHint(TOWN_MARGAO, 'fatorda', 'Fatorda', 'ward', ['fatorda', 'nehru stadium', 'fatorda stadium']),
  makePlaceHint(TOWN_MARGAO, 'gogol', 'Gogol', 'ward', ['gogol']),
  makePlaceHint(TOWN_MARGAO, 'borda', 'Borda', 'ward', ['borda margao', 'borda']),
  makePlaceHint(TOWN_MARGAO, 'comba', 'Comba', 'ward', ['comba']),
  makePlaceHint(TOWN_MARGAO, 'malbhat', 'Malbhat', 'ward', ['malbhat']),
  makePlaceHint(TOWN_MARGAO, 'pajifond', 'Pajifond', 'ward', ['pajifond']),

  // Tiswadi
  TOWN_PANAJI,
  makePlaceHint(TAL_TISWADI, 'bambolim', 'Bambolim', 'city_village', ['bambolim', 'goa medical college', 'gmc goa', 'gmc bambolim', 'gmc']),
  makePlaceHint(TAL_TISWADI, 'taleigao', 'Taleigao', 'city_village', ['taleigao', 'taleigaon', 'goa university']),
  makePlaceHint(TAL_TISWADI, 'dona_paula', 'Dona Paula', 'city_village', ['dona paula', 'nio goa']),
  makePlaceHint(TAL_TISWADI, 'calapor', 'Calapor (St. Cruz)', 'city_village', ['st cruz', 'st. cruz', 'santa cruz', 'calapor']),
  makePlaceHint(TAL_TISWADI, 'murda', 'Murda (Merces)', 'city_village', ['merces', 'murda']),
  makePlaceHint(TAL_TISWADI, 'chimbel', 'Chimbel', 'city_village', ['chimbel']),
  makePlaceHint(TAL_TISWADI, 'old_goa', 'Old Goa', 'city_village', ['old goa', 'velha goa', 'bom jesus']),
  makePlaceHint(TAL_TISWADI, 'ribandar', 'Ribandar', 'city_village', ['ribandar']),
  makePlaceHint(TAL_TISWADI, 'corlim', 'Corlim', 'city_village', ['corlim', 'karmali industrial']),
  makePlaceHint(TAL_TISWADI, 'cumbarjua', 'Cumbarjua', 'city_village', ['cumbarjua', 'cumbharjua', 'banastarim']),
  makePlaceHint(TAL_TISWADI, 'chorao', 'Chorao (Chodan)', 'city_village', ['chorao', 'chodan', 'salim ali sanctuary']),
  makePlaceHint(TAL_TISWADI, 'goltim', 'Goltim (Divar)', 'city_village', ['divar', 'goltim']),
  makePlaceHint(TAL_TISWADI, 'jua', 'Jua (St. Estevam)', 'city_village', ['st estevam', 'st. estevam', 'jua']),
  makePlaceHint(TAL_TISWADI, 'mercurim', 'Mercurim (Agassaim)', 'city_village', ['agassaim', 'agacaim', 'mercurim']),
  makePlaceHint(TAL_TISWADI, 'goa_velha', 'Goa Velha', 'city_village', ['goa velha', 'pilar goa']),
  makePlaceHint(TAL_TISWADI, 'siridao', 'Siridao', 'city_village', ['siridao']),
  makePlaceHint(TAL_TISWADI, 'carambolim', 'Carambolim', 'city_village', ['carambolim', 'karmali']),
  makePlaceHint(TAL_TISWADI, 'bainguinim', 'Bainguinim', 'city_village', ['bainguinim']),
  makePlaceHint(TAL_TISWADI, 'cujira', 'Cujira', 'city_village', ['cujira']),
  makePlaceHint(TAL_TISWADI, 'neura', 'Neura', 'city_village', ['neura']),
  makePlaceHint(TAL_TISWADI, 'batima', 'Batim', 'city_village', ['batim']),

  // Bardez
  makePlaceHint(TAL_BARDEZ, 'mapusa', 'Mapusa', 'city_village', ['mapusa', 'mapuca', 'asilo hospital', 'north goa district hospital']),
  makePlaceHint(TAL_BARDEZ, 'porvorim', 'Porvorim', 'city_village', ['porvorim', 'alto porvorim', 'mantralaya goa', 'goa secretariat', 'assembly complex']),
  makePlaceHint(TAL_BARDEZ, 'calangute', 'Calangute', 'city_village', ['calangute']),
  makePlaceHint(TAL_BARDEZ, 'candolim', 'Candolim', 'city_village', ['candolim', 'sinquerim', 'aguada', 'fort aguada']),
  makePlaceHint(TAL_BARDEZ, 'anjuna', 'Anjuna', 'city_village', ['anjuna']),
  makePlaceHint(TAL_BARDEZ, 'vagator', 'Vagator', 'city_village', ['vagator', 'chapora']),
  makePlaceHint(TAL_BARDEZ, 'baga', 'Baga', 'city_village', ['baga beach', 'baga calangute', 'baga']),
  makePlaceHint(TAL_BARDEZ, 'siolim', 'Siolim', 'city_village', ['siolim']),
  makePlaceHint(TAL_BARDEZ, 'assagao', 'Assagao', 'city_village', ['assagao']),
  makePlaceHint(TAL_BARDEZ, 'saligao', 'Saligao', 'city_village', ['saligao']),
  makePlaceHint(TAL_BARDEZ, 'arpora', 'Arpora', 'city_village', ['arpora']),
  makePlaceHint(TAL_BARDEZ, 'nerul', 'Nerul', 'city_village', ['nerul goa', 'nerul bardez', 'coco beach', 'nerul']),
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
  makePlaceHint(TAL_BARDEZ, 'nachinola', 'Nachinola', 'city_village', ['nachinola']),
  makePlaceHint(TAL_BARDEZ, 'pirna', 'Pirna', 'city_village', ['pirna goa', 'pirna']),
  makePlaceHint(TAL_BARDEZ, 'revora', 'Revora', 'city_village', ['revora']),
  makePlaceHint(TAL_BARDEZ, 'nadora', 'Nadora', 'city_village', ['nadora']),
  makePlaceHint(TAL_BARDEZ, 'oxel', 'Oxel', 'city_village', ['oxel']),

  // Pernem
  makePlaceHint(TAL_PERNEM, 'pernem_town', 'Pernem Town', 'city_village', ['pernem']),
  makePlaceHint(TAL_PERNEM, 'mopa', 'Mopa', 'city_village', ['mopa', 'manohar international airport', 'mopa airport']),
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
  makePlaceHint(TAL_BICHOLIM, 'surla', 'Surla', 'city_village', ['surla bicholim']),

  // Sattari
  makePlaceHint(TAL_SATTARI, 'valpoi', 'Valpoi', 'city_village', ['valpoi']),
  makePlaceHint(TAL_SATTARI, 'onda_honda', 'Onda (Honda)', 'city_village', ['honda sattari', 'honda industrial', 'honda panchayat', 'onda sattari', 'onda panchayat', 'onda goa']),
  makePlaceHint(TAL_SATTARI, 'pissurlem', 'Pissurlem', 'city_village', ['pissurlem']),
  makePlaceHint(TAL_SATTARI, 'melauli', 'Melauli', 'city_village', ['melauli']),
  makePlaceHint(TAL_SATTARI, 'morlem', 'Morlem', 'city_village', ['morlem']),

  // Ponda
  makePlaceHint(TAL_PONDA, 'ponda_town', 'Ponda Town', 'city_village', ['ponda']),
  makePlaceHint(TAL_PONDA, 'farmagudi', 'Farmagudi', 'city_village', ['farmagudi', 'iit goa']),
  makePlaceHint(TAL_PONDA, 'mardol', 'Mardol', 'city_village', ['mardol', 'mangueshi', 'mangeshi']),
  makePlaceHint(TAL_PONDA, 'bandora', 'Bandora', 'city_village', ['bandora', 'bandiwade']),
  makePlaceHint(TAL_PONDA, 'curti', 'Curti', 'city_village', ['curti', 'curti-khandepar']),
  makePlaceHint(TAL_PONDA, 'candepar_khandepar', 'Candepar (Khandepar)', 'city_village', ['khandepar', 'candepar']),
  makePlaceHint(TAL_PONDA, 'siroda_shiroda', 'Siroda (Shiroda)', 'city_village', ['shiroda', 'siroda']),
  makePlaceHint(TAL_PONDA, 'borim', 'Borim', 'city_village', ['borim']),
  makePlaceHint(TAL_PONDA, 'cundaim', 'Cundaim', 'city_village', ['kundaim', 'cundaim']),
  makePlaceHint(TAL_PONDA, 'usgao', 'Usgao', 'city_village', ['usgao', 'usgaon', 'tiska usgao']),
  makePlaceHint(TAL_PONDA, 'orgao_marcela', 'Orgao (Marcela)', 'city_village', ['marcela', 'marcel goa', 'marcel']),
  makePlaceHint(TAL_PONDA, 'quela_queula', 'Quela (Queula)', 'city_village', ['queula', 'kavlem', 'quela', 'shantadurga']),
  makePlaceHint(TAL_PONDA, 'betora', 'Betora', 'city_village', ['betora', 'bethora']),
  makePlaceHint(TAL_PONDA, 'priol', 'Priol', 'city_village', ['priol']),
  makePlaceHint(TAL_PONDA, 'khandola', 'Khandola', 'city_village', ['khandola']),
  makePlaceHint(TAL_PONDA, 'marcaim', 'Marcaim', 'city_village', ['marcaim', 'madkai']),
  makePlaceHint(TAL_PONDA, 'querim', 'Querim', 'city_village', ['querim ponda', 'keri ponda', 'savoi verem']),

  // Salcete
  TOWN_MARGAO,
  makePlaceHint(TAL_SALCETE, 'colva', 'Colva', 'city_village', ['colva']),
  makePlaceHint(TAL_SALCETE, 'benaulim', 'Benaulim', 'city_village', ['benaulim']),
  makePlaceHint(TAL_SALCETE, 'cuncolim', 'Cuncolim', 'city_village', ['cuncolim', 'nit goa']),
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
  makePlaceHint(TAL_SALCETE, 'orlim', 'Orlim', 'city_village', ['orlim']),
  makePlaceHint(TAL_SALCETE, 'seraulim', 'Seraulim', 'city_village', ['seraulim']),
  makePlaceHint(TAL_SALCETE, 'guirdolim', 'Guirdolim', 'city_village', ['guirdolim']),
  makePlaceHint(TAL_SALCETE, 'sarzora', 'Sarzora', 'city_village', ['sarzora']),

  // Mormugao
  makePlaceHint(TAL_MORMUGAO, 'vasco', 'Vasco da Gama', 'city_village', ['vasco da gama', 'vasco', 'mormugao', 'goa shipyard']),
  makePlaceHint(TAL_MORMUGAO, 'dabolim', 'Dabolim', 'city_village', ['dabolim', 'dabolim airport']),
  makePlaceHint(TAL_MORMUGAO, 'chicalim', 'Chicalim', 'city_village', ['chicalim']),
  makePlaceHint(TAL_MORMUGAO, 'sancoale', 'Sancoale', 'city_village', ['sancoale', 'sankwal']),
  makePlaceHint(TAL_MORMUGAO, 'zuarinagar', 'Zuarinagar', 'city_village', ['zuarinagar', 'bits pilani goa', 'bits goa']),
  makePlaceHint(TAL_MORMUGAO, 'bogmalo', 'Bogmalo', 'city_village', ['bogmalo']),
  makePlaceHint(TAL_MORMUGAO, 'cortalim', 'Cortalim', 'city_village', ['cortalim', 'zuari bridge']),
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
    globalRe: new RegExp(`\\b${escapeRegexLiteral(kw)}\\b`, 'gi'),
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

/**
 * Strips recurring YouTube/publisher channel promo footers, URLs, and dense hashtag dumps
 * from article descriptions so boilerplate words (e.g. `#tourism`, `#sankhali`, `"Politics, Business, Cricket"`)
 * do not distort locality or category detection.
 */
export function stripChannelBoilerplateForAutoDetect(rawDescription: string): string {
  if (!rawDescription) return '';
  let text = rawDescription
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(
      /(?:prudent media goa\s*\|\s*most popular goa news channel|check out latest news on goa\s*,\s*politics\s*,?\s*business|subscribe\s+to\s+(?:our|the)\s+channel|follow\s+us\s+on|for\s+(?:more|latest)\s+(?:news|updates)\s+visit|download\s+our\s+app)[\s\S]*$/i,
      ' '
    );

  // Drop trailing or inline blocks containing 3+ consecutive hashtags
  text = text.replace(/(?:\s|^)(?:#[a-z0-9_]{2,}(?:\s+|$)){3,}[\s\S]*$/i, ' ');

  const hashCount = (text.match(/#[a-z0-9_]{2,}/gi) ?? []).length;
  if (hashCount >= 3) {
    text = text.replace(/#[a-z0-9_]{2,}/gi, ' ');
  } else {
    text = text.replace(/#([a-z0-9_]{2,})/gi, (_m, tag: string) => tag.replace(/_/g, ' '));
  }

  return text.replace(/\s+/g, ' ').trim();
}

function extractGoaDateline(title: string, cleanDescription: string): string {
  const regex = /^\s*([A-Za-z][A-Za-z.\s]{2,28}?)(?:\s*,\s*Goa)?\s*(?::|—|–|\s-\s)/;
  const fromDesc = regex.exec(cleanDescription);
  const fromTitle = regex.exec(title);
  return [fromDesc?.[1] ?? '', fromTitle?.[1] ?? '']
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

const GENERIC_CATEGORY_LABELS = new Set([
  'news',
  'goa',
  'goa news',
  'general',
  'latest',
  'latest news',
  'top stories',
  'uncategorized',
  'updates',
  'update',
  'all',
]);

export function mapRawCategoryToFeedCategory(raw: string | null | undefined): {
  categoryId: NewsFeedCategory;
  categoryLabel: string;
} {
  const lower = (raw ?? '').trim().toLowerCase();
  if (!lower || GENERIC_CATEGORY_LABELS.has(lower)) {
    return { categoryId: 'goa_news', categoryLabel: NEWS_CATEGORY_LABELS.goa_news };
  }
  if (
    /\b(covid|covid[- ]?19|coronavirus|pandemic|epidemic|outbreak|global emergency|health emergency|who advisory|public health|travel advisory|nipah|mpox|hmpv)\b/i.test(
      lower
    )
  ) {
    return {
      categoryId: 'global_emergency',
      categoryLabel: NEWS_CATEGORY_LABELS.global_emergency,
    };
  }
  if (/\b(politic\w*|govt|government|civic body|municipality|panchayat)\b/i.test(lower)) {
    return { categoryId: 'government', categoryLabel: NEWS_CATEGORY_LABELS.government };
  }
  if (/\b(road|roads|traffic|highway|highways|transport|commute|aviation)\b/i.test(lower)) {
    return { categoryId: 'roads', categoryLabel: NEWS_CATEGORY_LABELS.roads };
  }
  if (/\b(infra\w*|utilities|electricity|water supply|power)\b/i.test(lower)) {
    return { categoryId: 'infrastructure', categoryLabel: NEWS_CATEGORY_LABELS.infrastructure };
  }
  if (/\b(educat\w*|school|schools|college|colleges|university|campus|exam|exams)\b/i.test(lower)) {
    return { categoryId: 'education', categoryLabel: NEWS_CATEGORY_LABELS.education };
  }
  if (
    /\b(health|hospital|hospitals|clinic|clinics|doctor|doctors|medical|medicine|pharmacy|gmc|wellness|vaccine|vaccination|blood donation|mental health|dental|ayurveda)\b/i.test(
      lower
    )
  ) {
    return { categoryId: 'health', categoryLabel: NEWS_CATEGORY_LABELS.health };
  }
  if (/\b(food|foodie|dining|cuisine|culinary|restaurant|restaurants|recipe|recipes)\b/i.test(lower)) {
    return { categoryId: 'food', categoryLabel: NEWS_CATEGORY_LABELS.food };
  }
  if (/\b(tour|tours|tourism|tourist|tourists|travel|traveller|travellers|hospitality|vacation)\b/i.test(lower)) {
    return { categoryId: 'tourism', categoryLabel: NEWS_CATEGORY_LABELS.tourism };
  }
  if (/\b(weather|rain|rainfall|monsoon|env\w*|forest|wildlife|climate|nature)\b/i.test(lower)) {
    return { categoryId: 'environment', categoryLabel: NEWS_CATEGORY_LABELS.environment };
  }
  if (/\b(busi\w*|econ\w*|finance|startup|startups|industry|trade)\b/i.test(lower)) {
    return { categoryId: 'business', categoryLabel: NEWS_CATEGORY_LABELS.business };
  }
  if (/\b(agri\w*|farm|farming|farmers|fisheries|horticulture)\b/i.test(lower)) {
    return { categoryId: 'agriculture', categoryLabel: NEWS_CATEGORY_LABELS.agriculture };
  }
  if (/\b(sport|sports|football|cricket|hockey|athletics|badminton)\b/i.test(lower)) {
    return { categoryId: 'sports', categoryLabel: NEWS_CATEGORY_LABELS.sports };
  }
  if (/\b(event|events|festival|festivals|entertain\w*|cultural|concert|concerts)\b/i.test(lower)) {
    return { categoryId: 'events', categoryLabel: NEWS_CATEGORY_LABELS.events };
  }
  if (/\b(crime|local news|city news)\b/i.test(lower)) {
    return { categoryId: 'local_news', categoryLabel: NEWS_CATEGORY_LABELS.local_news };
  }
  return { categoryId: 'goa_news', categoryLabel: NEWS_CATEGORY_LABELS.goa_news };
}

interface CategoryKeywordRule {
  categoryId: NewsFeedCategory;
  categoryLabel: string;
  keywords: readonly string[];
}

const NEWS_CATEGORY_RULES: readonly CategoryKeywordRule[] = [
  {
    categoryId: 'global_emergency',
    categoryLabel: 'Global & Health Emergency',
    keywords: [
      'covid', 'covid-19', 'coronavirus', 'pandemic', 'epidemic', 'outbreak',
      'who', 'world health organization', 'icmr', 'public health emergency',
      'global emergency', 'health advisory', 'travel advisory', 'quarantine',
      'lockdown', 'mpox', 'hmpv', 'nipah', 'bird flu', 'avian flu', 'sars',
      'vaccination drive', 'booster dose', 'tsunami warning', 'earthquake',
    ],
  },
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
      'electricity', 'power outage', 'power cut', 'power shutdown', 'power supply',
      'feeder', 'transformer', 'substation', 'outage', 'blackout',
      'water supply', 'pipeline', 'pwd', 'wrd', 'sewage', 'drainage', 'stormwater',
      'garbage', 'waste management', 'smart city', 'streetlight', 'telecom', 'infrastructure',
    ],
  },
  {
    categoryId: 'education',
    categoryLabel: 'Education',
    keywords: [
      'education', 'school', 'schools', 'college', 'colleges', 'university', 'goa university',
      'gbshse', 'ssc', 'hssc', 'exam', 'exams', 'student', 'students', 'teacher', 'teachers',
      'scholarship', 'admission', 'neet', 'jee', 'iit', 'nit', 'campus',
    ],
  },
  {
    categoryId: 'health',
    categoryLabel: 'Health',
    keywords: [
      'health', 'hospital', 'hospitals', 'clinic', 'clinics', 'doctor', 'doctors',
      'medical', 'medicine', 'pharmacy', 'phc', 'chc', 'gmc', 'goa medical college',
      'wellness', 'vaccine', 'vaccination', 'blood donation', 'mental health',
      'fitness', 'ayurveda', 'dental', 'healthcare', 'health camp', 'checkup',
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
      'business', 'economy', 'industry', 'industrial', 'idc', 'startup', 'startups', 'it park',
      'investment', 'bank', 'gst', 'income tax', 'stock market', 'share market',
      'fuel price', 'petrol price', 'diesel price', 'petrol', 'diesel',
      'export', 'pharma', 'revenue', 'trade', 'msme',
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
      'civic', 'raid', 'seized',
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
    return url.replace(/[-/_+.]+/g, ' ').toLowerCase();
  }
}

export function detectNewsCategory(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
}): DetectedNewsCategoryResult {
  const titleText = (params.title || '').toLowerCase();
  const descText = stripChannelBoilerplateForAutoDetect(params.description || '').toLowerCase();
  const explicitRaw = (params.categoryRaw ?? '').trim();
  const explicitLower = explicitRaw.toLowerCase();
  const tagsText = [
    params.keywordsRaw ?? '',
    GENERIC_CATEGORY_LABELS.has(explicitLower) ? '' : explicitRaw,
  ]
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
      score: 18,
      matchedKeywords: new Set(explicitRaw ? [explicitLower] : []),
      order: orderCounter++,
    });
  }

  for (const rule of COMPILED_CATEGORY_RULES) {
    let score = 0;
    const matched = new Set<string>();
    for (const pattern of rule.patterns) {
      let hit = false;
      if (titleText && pattern.re.test(titleText)) {
        score += 14;
        hit = true;
      }
      if (tagsText && pattern.re.test(tagsText)) {
        score += 8;
        hit = true;
      }
      if (descText && pattern.re.test(descText)) {
        score += 4;
        hit = true;
      }
      if (urlSlugText && pattern.re.test(urlSlugText)) {
        score += 5;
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
      categoryLabel: NEWS_CATEGORY_LABELS.goa_news,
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

function localityLevelWeight(level: GoaLocalityHint['level']): number {
  if (level === 'ward') return 4;
  if (level === 'city_village') return 3;
  if (level === 'taluka') return 2;
  if (level === 'district') return 1;
  return 0;
}

const NON_GOA_METRO_RE = /\b(navi mumbai|mumbai|thane|pune|bengaluru|bangalore|delhi|hyderabad|chennai|kolkata|maharashtra|karnataka|kerala)\b/i;
const GOA_ANCHOR_RE = /\b(goa|north goa|south goa|bardez|tiswadi|ponda|salcete|mormugao|pernem|bicholim|sattari|quepem|sanguem|canacona|dharbandora|panaji|panjim|margao|mapusa|vasco|candolim|calangute|sinquerim|reis magos)\b/i;
const GMC_MEDICAL_OR_GOA_RE = /\b(goa|bambolim|panaji|hospital|medical|doctor|doctors|patient|patients|cardiology|ward|dean|opd|emergency|health|surgery|morgue)\b/i;
const GMC_AUTO_NOISE_RE = /\b(sierra|yukon|pickup|truck|trucks|suv|motors|chevrolet)\b/i;

function countCappedMatches(re: RegExp, text: string, cap = 3): number {
  if (!text) return 0;
  let count = 0;
  re.lastIndex = 0;
  while (count < cap && re.exec(text) !== null) {
    count += 1;
  }
  return count;
}

export function detectGoaLocalities(params: {
  title: string;
  description: string;
  url?: string | null;
  categoryRaw?: string | null;
  keywordsRaw?: string | null;
  allowedLocalities?: readonly string[];
  customAliases?: readonly LocationAliasHint[];
  extraLocalityHints?: readonly GoaLocalityHint[];
  maxLocalities?: number;
}): DetectedGoaLocalitiesResult {
  const titleText = (params.title || '').toLowerCase();
  const cleanDesc = stripChannelBoilerplateForAutoDetect(params.description || '');
  const descText = cleanDesc.toLowerCase();
  const datelineText = extractGoaDateline(params.title || '', cleanDesc);
  const tagsText = [params.keywordsRaw ?? '', params.categoryRaw ?? '']
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
  const urlSlugText = extractUrlSlugText(params.url);

  const combinedText = `${titleText} ${descText} ${tagsText} ${urlSlugText}`;
  const hasNonGoaMetro = NON_GOA_METRO_RE.test(combinedText);
  const hasGoaAnchor = GOA_ANCHOR_RE.test(combinedText);

  const scores = new Map<
    string,
    { loc: GoaLocalityHint; score: number; matchedKeywords: Set<string>; order: number }
  >();
  let orderCounter = 0;

  const recordMatch = (loc: GoaLocalityHint, kw: string, re: RegExp, globalRe: RegExp) => {
    if (loc.id === 'loc_in_ga_ng_bardez_nerul' && kw === 'nerul' && hasNonGoaMetro && !hasGoaAnchor) {
      return;
    }
    if (
      loc.id === 'loc_in_ga_ng_tiswadi_bambolim' &&
      kw === 'gmc' &&
      (GMC_AUTO_NOISE_RE.test(combinedText) || !GMC_MEDICAL_OR_GOA_RE.test(combinedText))
    ) {
      return;
    }

    let score = 0;
    const titleHits = countCappedMatches(globalRe, titleText, 3);
    if (titleHits > 0) score += 16 + (titleHits - 1) * 4;
    if (datelineText && re.test(datelineText)) score += 14;
    if (tagsText && re.test(tagsText)) score += 8;
    const descHits = countCappedMatches(globalRe, descText, 3);
    if (descHits > 0) score += 4 + (descHits - 1) * 2;
    if (urlSlugText && re.test(urlSlugText)) score += 5;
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
      recordMatch(entry.loc, pattern.kw, pattern.re, pattern.globalRe);
    }
  }

  if (Array.isArray(params.extraLocalityHints) && params.extraLocalityHints.length > 0) {
    for (const hint of params.extraLocalityHints) {
      if (hint.id === GOA_STATE_LOC.id || LOCALITY_BY_ID.has(hint.id)) continue;
      for (const rawKw of hint.keywords) {
        const kw = rawKw.trim().toLowerCase();
        if (kw.length < 3) continue;
        const esc = escapeRegexLiteral(kw);
        recordMatch(hint, kw, new RegExp(`\\b${esc}\\b`, 'i'), new RegExp(`\\b${esc}\\b`, 'gi'));
      }
    }
  }

  if (Array.isArray(params.customAliases) && params.customAliases.length > 0) {
    for (const item of params.customAliases) {
      const alias = (item.alias ?? '').trim().toLowerCase();
      if (alias.length < 3 || alias === 'goa') continue;
      const loc = resolveLocalityHintById(item.locationId);
      if (loc.id === GOA_STATE_LOC.id) continue;
      const esc = escapeRegexLiteral(alias);
      recordMatch(loc, alias, new RegExp(`\\b${esc}\\b`, 'i'), new RegExp(`\\b${esc}\\b`, 'gi'));
    }
  }

  let ranked = Array.from(scores.values());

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
