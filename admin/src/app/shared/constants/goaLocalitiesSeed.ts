import type { LocalityLevel, LocationEntityType } from '../constants/enums';

export interface LocalitySeedNode {
  id: string;
  name: string;
  slug: string;
  level: LocalityLevel;
  entityType?: LocationEntityType;
  parentId: string | null;
  ancestors: string[];
  legacyIds?: string[];
  pilotPriority?: boolean;
  localizedNames?: {
    kok?: string;
    mr?: string;
    hi?: string;
  };
  isActive: boolean;
}

interface RawChildLocality {
  name: string;
  idSuffix?: string;
  slug?: string;
  localizedNames?: {
    kok?: string;
    mr?: string;
    hi?: string;
  };
}

function toSlug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function toIdToken(value: string): string {
  return toSlug(value).replace(/-/g, '_');
}

function createChildren(
  parent: LocalitySeedNode,
  level: LocalityLevel,
  entries: readonly (string | RawChildLocality)[]
): LocalitySeedNode[] {
  return entries.map((entry) => {
    const item: RawChildLocality = typeof entry === 'string' ? { name: entry } : entry;
    const slug = item.slug ?? toSlug(item.name);
    const idSuffix = item.idSuffix ?? toIdToken(item.name);
    const id = `${parent.id}_${idSuffix}`;
    return {
      id,
      name: item.name,
      slug,
      level,
      parentId: parent.id,
      ancestors: [...parent.ancestors, id],
      ...(item.localizedNames ? { localizedNames: item.localizedNames } : {}),
      isActive: true,
    };
  });
}

const INDIA: LocalitySeedNode = {
  id: 'loc_in',
  name: 'India',
  slug: 'india',
  level: 'country',
  parentId: null,
  ancestors: ['loc_in'],
  localizedNames: { kok: 'भारत', mr: 'भारत', hi: 'भारत' },
  isActive: true,
};

const GOA: LocalitySeedNode = {
  id: 'loc_in_ga',
  name: 'Goa',
  slug: 'goa',
  level: 'state',
  parentId: INDIA.id,
  ancestors: [INDIA.id, 'loc_in_ga'],
  localizedNames: { kok: 'गोंय', mr: 'गोवा', hi: 'गोवा' },
  isActive: true,
};

const NORTH_GOA: LocalitySeedNode = {
  id: 'loc_in_ga_ng',
  name: 'North Goa',
  slug: 'north-goa',
  level: 'district',
  parentId: GOA.id,
  ancestors: [...GOA.ancestors, 'loc_in_ga_ng'],
  localizedNames: { kok: 'उत्तर गोंय', mr: 'उत्तर गोवा', hi: 'उत्तरी गोवा' },
  isActive: true,
};

const SOUTH_GOA: LocalitySeedNode = {
  id: 'loc_in_ga_sg',
  name: 'South Goa',
  slug: 'south-goa',
  level: 'district',
  entityType: 'district',
  parentId: GOA.id,
  ancestors: [...GOA.ancestors, 'loc_in_ga_sg'],
  localizedNames: { kok: 'दक्षिण गोंय', mr: 'दक्षिण गोवा', hi: 'दक्षिणी गोवा' },
  pilotPriority: true,
  isActive: true,
};

const KUSHAVATI: LocalitySeedNode = {
  id: 'loc_in_ga_kv',
  name: 'Kushavati',
  slug: 'kushavati',
  level: 'district',
  entityType: 'district',
  parentId: GOA.id,
  ancestors: [...GOA.ancestors, 'loc_in_ga_kv'],
  localizedNames: { kok: 'कुशावती', mr: 'कुशावती', hi: 'कुशावती' },
  isActive: true,
};

// North Goa Talukas (5) — HQ Panaji
const TISWADI: LocalitySeedNode = {
  id: 'loc_in_ga_ng_tiswadi',
  name: 'Tiswadi',
  slug: 'tiswadi',
  level: 'taluka',
  entityType: 'taluka',
  parentId: NORTH_GOA.id,
  ancestors: [...NORTH_GOA.ancestors, 'loc_in_ga_ng_tiswadi'],
  isActive: true,
};

const BARDEZ: LocalitySeedNode = {
  id: 'loc_in_ga_ng_bardez',
  name: 'Bardez',
  slug: 'bardez',
  level: 'taluka',
  entityType: 'taluka',
  parentId: NORTH_GOA.id,
  ancestors: [...NORTH_GOA.ancestors, 'loc_in_ga_ng_bardez'],
  isActive: true,
};

const PERNEM: LocalitySeedNode = {
  id: 'loc_in_ga_ng_pernem',
  name: 'Pernem',
  slug: 'pernem',
  level: 'taluka',
  entityType: 'taluka',
  parentId: NORTH_GOA.id,
  ancestors: [...NORTH_GOA.ancestors, 'loc_in_ga_ng_pernem'],
  isActive: true,
};

const BICHOLIM: LocalitySeedNode = {
  id: 'loc_in_ga_ng_bicholim',
  name: 'Bicholim',
  slug: 'bicholim',
  level: 'taluka',
  entityType: 'taluka',
  parentId: NORTH_GOA.id,
  ancestors: [...NORTH_GOA.ancestors, 'loc_in_ga_ng_bicholim'],
  isActive: true,
};

const SATTARI: LocalitySeedNode = {
  id: 'loc_in_ga_ng_sattari',
  name: 'Sattari',
  slug: 'sattari',
  level: 'taluka',
  entityType: 'taluka',
  parentId: NORTH_GOA.id,
  ancestors: [...NORTH_GOA.ancestors, 'loc_in_ga_ng_sattari'],
  isActive: true,
};

// South Goa Talukas (3) — HQ Margao (Ponda shifted to South Goa in 2015)
const PONDA: LocalitySeedNode = {
  id: 'loc_in_ga_sg_ponda',
  name: 'Ponda',
  slug: 'ponda',
  level: 'taluka',
  entityType: 'taluka',
  parentId: SOUTH_GOA.id,
  ancestors: [...SOUTH_GOA.ancestors, 'loc_in_ga_sg_ponda'],
  legacyIds: ['loc_in_ga_ng_ponda'],
  pilotPriority: true,
  isActive: true,
};

const SALCETE: LocalitySeedNode = {
  id: 'loc_in_ga_sg_salcete',
  name: 'Salcete',
  slug: 'salcete',
  level: 'taluka',
  entityType: 'taluka',
  parentId: SOUTH_GOA.id,
  ancestors: [...SOUTH_GOA.ancestors, 'loc_in_ga_sg_salcete'],
  isActive: true,
};

const MORMUGAO: LocalitySeedNode = {
  id: 'loc_in_ga_sg_mormugao',
  name: 'Mormugao',
  slug: 'mormugao',
  level: 'taluka',
  entityType: 'taluka',
  parentId: SOUTH_GOA.id,
  ancestors: [...SOUTH_GOA.ancestors, 'loc_in_ga_sg_mormugao'],
  isActive: true,
};

// Kushavati Talukas (4) — HQ Quepem (District notified 31 Dec 2025)
const QUEPEM: LocalitySeedNode = {
  id: 'loc_in_ga_kv_quepem',
  name: 'Quepem',
  slug: 'quepem',
  level: 'taluka',
  entityType: 'taluka',
  parentId: KUSHAVATI.id,
  ancestors: [...KUSHAVATI.ancestors, 'loc_in_ga_kv_quepem'],
  legacyIds: ['loc_in_ga_sg_quepem'],
  isActive: true,
};

const SANGUEM: LocalitySeedNode = {
  id: 'loc_in_ga_kv_sanguem',
  name: 'Sanguem',
  slug: 'sanguem',
  level: 'taluka',
  entityType: 'taluka',
  parentId: KUSHAVATI.id,
  ancestors: [...KUSHAVATI.ancestors, 'loc_in_ga_kv_sanguem'],
  legacyIds: ['loc_in_ga_sg_sanguem'],
  isActive: true,
};

const CANACONA: LocalitySeedNode = {
  id: 'loc_in_ga_kv_canacona',
  name: 'Canacona',
  slug: 'canacona',
  level: 'taluka',
  entityType: 'taluka',
  parentId: KUSHAVATI.id,
  ancestors: [...KUSHAVATI.ancestors, 'loc_in_ga_kv_canacona'],
  legacyIds: ['loc_in_ga_sg_canacona'],
  isActive: true,
};

const DHARBANDORA: LocalitySeedNode = {
  id: 'loc_in_ga_kv_dharbandora',
  name: 'Dharbandora',
  slug: 'dharbandora',
  level: 'taluka',
  entityType: 'taluka',
  parentId: KUSHAVATI.id,
  ancestors: [...KUSHAVATI.ancestors, 'loc_in_ga_kv_dharbandora'],
  legacyIds: ['loc_in_ga_sg_dharbandora'],
  pilotPriority: true,
  isActive: true,
};

// Complete Goa villages, census towns & municipal areas by Taluka (Census 2011 + Goa Panchayat & Electoral Directories)
const tiswadiPlaces = createChildren(TISWADI, 'city_village', [
  'Ambarim',
  'Azossim',
  'Bainguinim',
  { name: 'Bambolim', idSuffix: 'bambolim', slug: 'bambolim' },
  'Batim',
  { name: 'Calapor (St. Cruz)', idSuffix: 'calapor', slug: 'calapor-st-cruz' },
  'Capao',
  'Caraim',
  'Carambolim',
  'Chimbel',
  { name: 'Chorao (Chodan)', idSuffix: 'chorao', slug: 'chorao-chodan' },
  'Corlim',
  'Cujira',
  'Cumbarjua',
  'Curca',
  { name: 'Dona Paula', idSuffix: 'dona_paula', slug: 'dona-paula' },
  'Durgawadi',
  'Ella',
  'Gancim',
  'Gandaulim',
  'Goa Velha',
  'Goalim Moula',
  { name: 'Goltim (Divar)', idSuffix: 'goltim', slug: 'goltim-divar' },
  { name: 'Jua (St. Estevam)', idSuffix: 'jua', slug: 'jua-st-estevam' },
  { name: 'Malar (Divar)', idSuffix: 'malar', slug: 'malar-divar' },
  'Mandur',
  { name: 'Mercurim (Agassaim)', idSuffix: 'mercurim', slug: 'mercurim-agassaim' },
  'Morambi-O-Grande',
  'Morambi-O-Pequeno',
  { name: 'Murda (Merces)', idSuffix: 'murda', slug: 'murda-merces' },
  { name: 'Naroa (Divar)', idSuffix: 'naroa', slug: 'naroa-divar' },
  { name: 'Navelim (Divar)', idSuffix: 'navelim', slug: 'navelim-divar' },
  'Neura-O-Grande',
  'Neura-O-Pequeno',
  { name: 'Old Goa', idSuffix: 'old_goa', slug: 'old-goa' },
  { name: 'Panaji', idSuffix: 'panaji', slug: 'panaji' },
  'Panelim',
  'Renovadi',
  'Ribandar',
  'Siridao',
  'Talaulim',
  'Taleigao',
]);

const panajiNode = tiswadiPlaces.find((p) => p.id === 'loc_in_ga_ng_tiswadi_panaji')!;
const panajiWards = createChildren(panajiNode, 'ward', [
  { name: 'Altinho', idSuffix: 'altinho', slug: 'altinho' },
  'Bhatlem',
  'Campal',
  'Caranzalem',
  'Fontainhas',
  'Mala',
  { name: 'Miramar', idSuffix: 'miramar', slug: 'miramar' },
  'St. Inez',
]);

const bardezPlaces = createChildren(BARDEZ, 'city_village', [
  'Aldona',
  { name: 'Anjuna', idSuffix: 'anjuna', slug: 'anjuna' },
  'Arpora',
  'Assagao',
  'Assonora',
  'Baga',
  'Bastora',
  'Betim',
  { name: 'Calangute', idSuffix: 'calangute', slug: 'calangute' },
  'Calvim',
  'Camurlim',
  'Canca',
  { name: 'Candolim', idSuffix: 'candolim', slug: 'candolim' },
  'Colvale',
  'Corjuem',
  'Cunchelim',
  'Guirim',
  { name: 'Mapusa', idSuffix: 'mapusa', slug: 'mapusa' },
  'Marna',
  'Marra',
  'Moira',
  'Moitem',
  'Nachinola',
  'Nadora',
  'Nagoa',
  'Nerul',
  'Olaulim',
  'Oxel',
  'Paliem',
  'Parra',
  'Penha-de-Franca',
  'Pilerne',
  'Pirna',
  'Pomburpa',
  'Ponolem',
  { name: 'Porvorim', idSuffix: 'porvorim', slug: 'porvorim' },
  'Punola',
  'Reis Magos',
  'Revora',
  'Saligao',
  'Salvador do Mundo',
  'Sangolda',
  { name: 'Siolim', idSuffix: 'siolim', slug: 'siolim' },
  'Sircaim',
  'Socorro',
  'Tivim',
  'Ucassaim',
  'Vagator',
  'Verem',
  'Verla',
]);

const pernemPlaces = createChildren(PERNEM, 'city_village', [
  'Agarwada (Agarvado)',
  'Alorna',
  'Amberem',
  { name: 'Arambol', idSuffix: 'arambol', slug: 'arambol' },
  'Cansarvornem (Kasarvanem)',
  'Casnem',
  'Chandel-Hasapur',
  'Chopdem',
  'Corgao',
  'Dargalim (Dhargal)',
  'Ibrampur',
  { name: 'Mandrem', idSuffix: 'mandrem', slug: 'mandrem' },
  'Mopa',
  'Morjim',
  'Ozorim',
  'Paliem',
  'Parcem',
  { name: 'Pernem Town', idSuffix: 'pernem_town', slug: 'pernem-town' },
  'Poroscodem',
  'Querim (Keri)',
  'Tamboxem',
  'Tiracol (Terekhol)',
  'Torxem',
  'Tuem',
  'Uguem',
  'Varconda (Varkhand)',
  'Virnora (Virnoda)',
]);

const bicholimPlaces = createChildren(BICHOLIM, 'city_village', [
  'Adwalpale',
  'Amona',
  'Aturli',
  { name: 'Bicholim Town', idSuffix: 'bicholim_town', slug: 'bicholim-town' },
  'Bordem',
  'Carapur',
  'Cotombi',
  'Cudnem',
  'Curchirem',
  'Dumacem',
  'Harvalem',
  'Lamgao',
  'Latambarcem',
  'Maem (Mayem)',
  'Maulinguem North',
  'Maulinguem South',
  'Mencurem',
  'Mulgao',
  'Naroa',
  'Navelim',
  'Ona',
  'Pale',
  'Piligao',
  'Salem',
  { name: 'Sanquelim', idSuffix: 'sanquelim', slug: 'sanquelim' },
  'Sarvona (Sarvan)',
  'Sirigao',
  'Surla',
  'Vainguinim',
  'Velguem',
  'Virdi',
]);

const sattariPlaces = createChildren(SATTARI, 'city_village', [
  'Advoi',
  'Ambedem',
  'Ambeli',
  'Anjunem',
  'Ansolem',
  'Assodem',
  'Birondem',
  'Bombedem',
  'Buimpal',
  'Carambolim-Bozruco',
  'Carambolim-Brama',
  'Caranzol',
  'Choraundem',
  'Codal',
  'Codiem',
  'Codqui',
  'Codvol',
  'Compordem',
  'Conquirem',
  'Cotorem',
  'Cudcem',
  'Cumarconda',
  'Dabem',
  'Damocem',
  'Davem',
  'Derodem',
  'Dongurli',
  'Edorem',
  'Golauli',
  'Gonteli',
  'Govanem',
  'Guleli',
  'Gululem',
  'Ivrem-Buzruco',
  'Ivrem-Curdo',
  'Maloli',
  'Malpona',
  'Mauzi',
  'Melauli',
  'Morlem',
  'Nagargao',
  'Naguem',
  'Naneli',
  'Nanorem',
  'Onda (Honda)',
  'Padeli',
  'Pale',
  'Pendral',
  'Pissurlem',
  'Podocem',
  'Ponocem',
  'Ponsuli',
  'Poriem',
  'Quelaudem',
  'Querim',
  'Ravona',
  'Rivem',
  'Saleli',
  'Sanvorcem',
  'Sanvordem',
  'Satorem',
  'Satrem',
  'Sigonem',
  'Siranguli',
  'Siroli',
  'Sirsodem',
  'Sonal',
  'Sonus-Vonvoliem',
  'Surla',
  'Thane',
  'Ustem',
  'Vaguriem',
  'Vainguinim',
  { name: 'Valpoi', idSuffix: 'valpoi', slug: 'valpoi' },
  'Vantem',
  'Velguem',
  'Xelopo-Buzruco',
  'Xelopo-Curdo',
  'Zarani',
  'Zormen',
]);

const pondaPlaces = createChildren(PONDA, 'city_village', [
  'Adcolna',
  'Bandora',
  'Betora',
  'Betqui',
  'Boma',
  'Borim',
  'Candepar (Khandepar)',
  'Candola',
  'Codar',
  'Conxem',
  'Cuncoliem',
  'Cundaim',
  'Curti',
  'Durbhat',
  'Farmagudi',
  'Gangem (Ganjem)',
  'Khandola',
  { name: 'Marcaim', idSuffix: 'marcaim', slug: 'marcaim' },
  'Mardol',
  'Nirancal',
  'Orgao (Marcela)',
  'Ponchavadi (Panchawadi)',
  { name: 'Ponda Town', idSuffix: 'ponda_town', slug: 'ponda-town' },
  'Priol',
  'Quela (Queula)',
  'Querim',
  'Savoi-Verem',
  'Siroda (Shiroda)',
  'Telaulim',
  'Tivrem',
  'Usgao',
  'Vadi',
  'Vagurbem',
  'Velinga',
  'Volvoi',
]);

const salcetePlaces = createChildren(SALCETE, 'city_village', [
  'Adsulim',
  'Ambelim',
  'Aquem',
  'Aquem-Baixo',
  'Assolna',
  { name: 'Benaulim', idSuffix: 'benaulim', slug: 'benaulim' },
  'Betalbatim',
  'Calata',
  'Camurlim',
  'Cana',
  'Carmona',
  'Cavelossim',
  'Cavorim',
  'Chandor',
  'Chinchinim',
  { name: 'Colva', idSuffix: 'colva', slug: 'colva' },
  { name: 'Cuncolim', idSuffix: 'cuncolim', slug: 'cuncolim' },
  'Curtorim',
  'Davorlim',
  'Deussua',
  'Dicarpale',
  'Dramapur',
  'Duncolim',
  'Gandaulim',
  'Gonsua',
  'Guirdolim',
  'Loutolim (Loutulim)',
  'Macasana',
  'Majorda',
  { name: 'Margao', idSuffix: 'margao', slug: 'margao' },
  'Mulem',
  'Nagoa',
  'Navelim',
  'Nuvem',
  'Orlim',
  'Paroda',
  'Rachol',
  'Raia',
  'Sao Jose de Areal',
  'Sarzora',
  'Seraulim',
  'Sernabatim',
  'Sirlim',
  'Talaulim',
  'Talvorda',
  'Utorda',
  'Vanelim',
  'Varca',
  'Varoda',
  'Velim',
  'Verna',
]);

const margaoNode = salcetePlaces.find((p) => p.id === 'loc_in_ga_sg_salcete_margao')!;
const margaoWards = createChildren(margaoNode, 'ward', [
  'Borda',
  'Comba',
  'Fatorda',
  'Gogol',
  'Malbhat',
  'Pajifond',
]);

const mormugaoPlaces = createChildren(MORMUGAO, 'city_village', [
  'Arossim',
  'Baina',
  'Bogmalo',
  'Cansaulim',
  'Chicalim',
  'Chicolna',
  'Cortalim',
  'Cuelim',
  { name: 'Dabolim', idSuffix: 'dabolim', slug: 'dabolim' },
  'Issorcim',
  'Mormugao Harbour',
  'Pale',
  'Quelossim',
  'Sancoale',
  'Sao Jacinto Island',
  'Vadem',
  { name: 'Vasco da Gama', idSuffix: 'vasco', slug: 'vasco-da-gama' },
  'Velsao',
  'Zuarinagar',
]);

const quepemPlaces = createChildren(QUEPEM, 'city_village', [
  'Adnem',
  'Ambaulim',
  'Amona',
  'Assolda',
  'Avedem',
  'Bali (Balli)',
  'Barcem',
  'Bendordem',
  'Cacora',
  'Cavorem (Caurem)',
  'Cazur',
  'Chaifi',
  'Cordem',
  'Corla',
  'Cotombi',
  { name: 'Curchorem', idSuffix: 'curchorem', slug: 'curchorem' },
  'Cusmane',
  'Deao',
  'Fatorpa',
  'Gocoldem',
  'Hodar',
  'Maina',
  'Mangal',
  'Molcarnem',
  'Molcopona',
  'Morpila (Morpirla)',
  'Nagvem',
  'Naquerim',
  'Odar',
  'Padi',
  'Pirla',
  'Quedem',
  'Quepem Town',
  'Quisconda',
  'Quitol',
  'Sirvoi',
  'Sulcorna',
  'Tiloi',
  'Undorna',
  'Xeldem',
  'Xelvona',
  'Xic-Xelvona',
]);

const sanguemPlaces = createChildren(SANGUEM, 'city_village', [
  'Antoriem',
  'Bati',
  'Boma',
  'Calem (Kalay)',
  'Colomb',
  'Comproi',
  'Coranginim',
  'Costi',
  'Cotarli',
  'Cumbari',
  'Curdem (Curdi)',
  'Dongor',
  'Dongurli',
  'Dudal',
  'Kurpem',
  'Maulinguem',
  'Muguli',
  'Naiquinim',
  'Neturlim (Netravali)',
  'Nundem',
  'Oxel',
  'Patiem',
  'Porteem',
  'Potrem',
  'Rivona',
  'Rumbrem',
  'Salauli',
  { name: 'Sanguem Town', idSuffix: 'sanguem_town', slug: 'sanguem-town' },
  'Santona',
  'Sanvordem',
  'Sigonem',
  'Sonauli',
  'Tudou',
  'Uguem',
  'Verlem',
  'Vichundrem',
  'Viliena',
  'Xelpem',
]);

const canaconaPlaces = createChildren(CANACONA, 'city_village', [
  'Agonda',
  'Anjadip (Angediva)',
  'Canacona',
  { name: 'Chaudi', idSuffix: 'chaudi', slug: 'chaudi' },
  'Cola',
  'Cotigao',
  'Gaodongrem',
  'Loliem',
  'Nagorcem',
  { name: 'Palolem', idSuffix: 'palolem', slug: 'palolem' },
  'Poinguinim',
  'Shristhal',
]);

const dharbandoraPlaces = createChildren(DHARBANDORA, 'city_village', [
  'Aglote',
  'Bandoli',
  'Camarconda',
  'Caranzol',
  'Codli',
  'Colem (Collem)',
  'Cormonem',
  { name: 'Dharbandora Town', idSuffix: 'dharbandora_town', slug: 'dharbandora-town' },
  'Kirlapal-Dabal',
  'Moissal',
  'Molem',
  'Piliem',
  'Sancordem',
  'Sangod',
  'Sigao',
  'Sonauli',
  'Surla (Tambdi Surla)',
]);

/**
 * Structured Goa geographical hierarchy using non-name database IDs:
 * India -> Goa -> North Goa, South Goa (incl. Ponda) & Kushavati -> 12 Talukas -> Official Villages, Towns & Wards.
 */
export const GOA_LOCALITIES_SEED: readonly LocalitySeedNode[] = [
  INDIA,
  GOA,
  NORTH_GOA,
  SOUTH_GOA,
  KUSHAVATI,
  TISWADI,
  BARDEZ,
  PERNEM,
  BICHOLIM,
  SATTARI,
  PONDA,
  SALCETE,
  MORMUGAO,
  QUEPEM,
  SANGUEM,
  CANACONA,
  DHARBANDORA,
  ...tiswadiPlaces,
  ...panajiWards,
  ...bardezPlaces,
  ...pernemPlaces,
  ...bicholimPlaces,
  ...sattariPlaces,
  ...pondaPlaces,
  ...salcetePlaces,
  ...margaoWards,
  ...mormugaoPlaces,
  ...quepemPlaces,
  ...sanguemPlaces,
  ...canaconaPlaces,
  ...dharbandoraPlaces,
];

/**
 * Legacy locality ID prefix aliases from before Ponda (South Goa) and Kushavati District realignment.
 * Preserves backward compatibility with existing mobile profiles, saved localities, and feed documents.
 */
export const LEGACY_LOCALITY_ID_PREFIX_ALIASES: ReadonlyArray<readonly [string, string]> = [
  ['loc_in_ga_ng_ponda', 'loc_in_ga_sg_ponda'],
  ['loc_in_ga_sg_quepem', 'loc_in_ga_kv_quepem'],
  ['loc_in_ga_sg_sanguem', 'loc_in_ga_kv_sanguem'],
  ['loc_in_ga_sg_canacona', 'loc_in_ga_kv_canacona'],
  ['loc_in_ga_sg_dharbandora', 'loc_in_ga_kv_dharbandora'],
];

export function resolveCanonicalLocalityId(localityId: string): string {
  for (const [legacyPrefix, canonicalPrefix] of LEGACY_LOCALITY_ID_PREFIX_ALIASES) {
    if (localityId === legacyPrefix || localityId.startsWith(`${legacyPrefix}_`)) {
      return `${canonicalPrefix}${localityId.slice(legacyPrefix.length)}`;
    }
  }
  return localityId;
}

export function expandLocalityIdsWithLegacy(localityIds: readonly string[]): string[] {
  const result = new Set<string>();
  for (const rawId of localityIds) {
    const canonical = resolveCanonicalLocalityId(rawId);
    result.add(rawId);
    result.add(canonical);
    for (const [legacyPrefix, canonicalPrefix] of LEGACY_LOCALITY_ID_PREFIX_ALIASES) {
      if (canonical === canonicalPrefix || canonical.startsWith(`${canonicalPrefix}_`)) {
        result.add(`${legacyPrefix}${canonical.slice(canonicalPrefix.length)}`);
      }
    }
  }
  return [...result];
}
