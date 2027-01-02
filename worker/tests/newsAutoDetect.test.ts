import assert from 'node:assert/strict';
import {
  detectGoaLocalities,
  detectNewsCategory,
  type LocationAliasHint,
} from '../src/lib/newsAutoDetect';

interface LocalityRegressionCase {
  name: string;
  title: string;
  description: string;
  url?: string;
  categoryRaw?: string;
  allowedLocalities?: string[];
  customAliases?: LocationAliasHint[];
  expectedPrimaryId: string;
  forbiddenIds?: string[];
}

interface CategoryRegressionCase {
  name: string;
  title: string;
  description: string;
  url?: string;
  categoryRaw?: string;
  expectedCategoryId: string;
}

/**
 * Baseline regression cases + placeholder list for real moderator corrections.
 * Append real moderator corrections here before tuning thresholds.
 */
const LOCALITY_REGRESSION_CASES: LocalityRegressionCase[] = [
  {
    name: 'Title + dateline specificity: Panaji beats Tiswadi/North Goa',
    title: 'Water supply disrupted in Panaji tomorrow',
    description: 'PANAJI: PWD announced maintenance affecting several wards.',
    expectedPrimaryId: 'loc_in_ga_ng_tiswadi_panaji',
    forbiddenIds: ['loc_in_ga_ng_tiswadi', 'loc_in_ga_ng'],
  },
  {
    name: 'False-positive guard: Nerul Navi Mumbai is NOT Goa Nerul',
    title: 'Metro line expansion announced in Nerul',
    description: 'Navi Mumbai and Thane commuters will benefit from the new Maharashtra project.',
    expectedPrimaryId: 'loc_in_ga',
    forbiddenIds: ['loc_in_ga_ng_bardez_nerul'],
  },
  {
    name: 'Positive guard: Nerul with Goa anchor DOES match Goa Nerul',
    title: 'Beach cleanup drive held in Nerul, Goa',
    description: 'Volunteers from Bardez gathered near Candolim and Nerul.',
    expectedPrimaryId: 'loc_in_ga_ng_bardez_nerul',
  },
  {
    name: 'False-positive guard: GMC truck is NOT Goa Medical College Bambolim',
    title: 'New GMC Sierra pickup truck launched globally',
    description: 'The SUV and truck lineup competes directly with Chevrolet.',
    expectedPrimaryId: 'loc_in_ga',
    forbiddenIds: ['loc_in_ga_ng_tiswadi_bambolim'],
  },
  {
    name: 'Positive guard: GMC hospital context matches Bambolim',
    title: 'Doctors at GMC announce expanded cardiology OPD',
    description: 'Patients visiting the Goa medical hospital in Bambolim will see shorter waits.',
    expectedPrimaryId: 'loc_in_ga_ng_tiswadi_bambolim',
  },
  {
    name: 'Goa-wide story defaults to loc_in_ga',
    title: 'State assembly session to begin next week',
    description: 'Lawmakers across the state will review annual budget proposals.',
    expectedPrimaryId: 'loc_in_ga',
  },
  {
    name: 'Custom alias resolves to configured locality',
    title: 'Traffic advisory near Shastri Hall Plaza',
    description: 'Diversions in place around the main junction this evening.',
    customAliases: [
      { locationId: 'loc_in_ga_sg_ponda', alias: 'shastri hall plaza' },
    ],
    expectedPrimaryId: 'loc_in_ga_sg_ponda',
  },
  {
    name: 'Allowed localities scopes detection when publisher has a single area',
    title: 'Local market sees weekend rush',
    description: 'Shoppers turned out early on Sunday morning.',
    allowedLocalities: ['loc_in_ga_sg_salcete_margao'],
    expectedPrimaryId: 'loc_in_ga_sg_salcete_margao',
  },
];

const CATEGORY_REGRESSION_CASES: CategoryRegressionCase[] = [
  {
    name: 'Explicit non-generic RSS category gives strong signal',
    title: 'Weekend schedule announced',
    description: 'Details inside.',
    categoryRaw: 'Weather',
    expectedCategoryId: 'environment',
  },
  {
    name: 'Title match beats generic state news fallback',
    title: 'Heavy rainfall warning issued across Goa',
    description: 'IMD predicts thunderstorms and gusty winds over the weekend.',
    expectedCategoryId: 'environment',
  },
  {
    name: 'No matching keywords falls back to goa_news',
    title: 'Annual general body meeting concludes',
    description: 'Members met on Saturday morning to review minutes.',
    expectedCategoryId: 'goa_news',
  },
];

/**
 * Append verified moderator corrections here before adjusting scoring weights
 * or minimum confidence thresholds.
 */
const MODERATOR_CORRECTION_CASES: LocalityRegressionCase[] = [
  // Example:
  // {
  //   name: 'MOD-001: <short description>',
  //   title: '...',
  //   description: '...',
  //   expectedPrimaryId: 'loc_in_ga_...',
  //   forbiddenIds: ['loc_in_ga_...'],
  // },
];

function runSuite() {
  for (const tc of [...LOCALITY_REGRESSION_CASES, ...MODERATOR_CORRECTION_CASES]) {
    const res = detectGoaLocalities({
      title: tc.title,
      description: tc.description,
      url: tc.url ?? null,
      categoryRaw: tc.categoryRaw ?? null,
      allowedLocalities: tc.allowedLocalities,
      customAliases: tc.customAliases,
      maxLocalities: 3,
    });
    assert.equal(
      res.primary.id,
      tc.expectedPrimaryId,
      `[${tc.name}] expected primary=${tc.expectedPrimaryId}, got ${res.primary.id} (matched=${res.matchedNames.join(', ')})`
    );
    for (const forbidden of tc.forbiddenIds ?? []) {
      assert.ok(
        !res.localityIds.includes(forbidden),
        `[${tc.name}] forbidden locality ${forbidden} appeared in ${res.localityIds.join(', ')}`
      );
    }
    console.log(`PASS: ${tc.name}`);
  }

  for (const tc of CATEGORY_REGRESSION_CASES) {
    const res = detectNewsCategory({
      title: tc.title,
      description: tc.description,
      url: tc.url ?? null,
      categoryRaw: tc.categoryRaw ?? null,
    });
    assert.equal(
      res.categoryId,
      tc.expectedCategoryId,
      `[${tc.name}] expected category=${tc.expectedCategoryId}, got ${res.categoryId}`
    );
    console.log(`PASS: ${tc.name}`);
  }

  console.log(
    `\nnewsAutoDetect.test.ts: ALL ${
      LOCALITY_REGRESSION_CASES.length +
      MODERATOR_CORRECTION_CASES.length +
      CATEGORY_REGRESSION_CASES.length
    } CHECKS PASSED`
  );
}

runSuite();
