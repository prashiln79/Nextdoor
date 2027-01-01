import assert from 'node:assert/strict';
import {
  computeLocalityGapSummary,
  formatUserDemandBandForAi,
  sortLocalityGaps,
} from '../src/lib/localityGaps';
import { normalizeLocalFavesCategory } from '../src/lib/geminiDiscovery';
import { assertSafeExternalUrl } from '../src/lib/urlSecurity';

// 1. Empty locality shows all 7 category gaps
const emptyLoc = computeLocalityGapSummary({
  localityId: 'loc_in_ga_sg_canacona_agonda',
  userCount: 0,
  counts: {
    businesses: 0,
    healthcare: 0,
    events: 0,
    publicInfo: 0,
    heritage: 0,
    news: 0,
    marketplace: 0,
  },
});
assert.equal(emptyLoc.userCountBand, 'none');
assert.equal(emptyLoc.missingCount, 7);
assert.equal(emptyLoc.gaps.length, 7);

// 2. Small locality (< 5 users) uses privacy-safe 'low' band
const smallLoc = computeLocalityGapSummary({
  localityId: 'loc_in_ga_sg_ponda',
  userCount: 3,
  counts: {
    businesses: 2,
    healthcare: 0,
    events: 1,
    publicInfo: 2,
    heritage: 1,
    news: 2,
    marketplace: 2,
  },
});
assert.equal(smallLoc.userCountBand, 'low');
assert.deepEqual(
  smallLoc.gaps.map((g) => g.key),
  ['healthcare', 'businesses', 'events']
);
assert.equal(
  formatUserDemandBandForAi(3),
  'Emerging locality with a small group of registered app users.'
);
assert.ok(!String(formatUserDemandBandForAi(3)).includes('3'));

// 3. Well-covered locality has 0 gaps and 'normal' band
const coveredLoc = computeLocalityGapSummary({
  localityId: 'loc_in_ga_ng_panaji',
  userCount: 50,
  counts: {
    businesses: 12,
    healthcare: 4,
    events: 3,
    publicInfo: 5,
    heritage: 3,
    news: 10,
    marketplace: 6,
  },
});
assert.equal(coveredLoc.userCountBand, 'normal');
assert.equal(coveredLoc.missingCount, 0);

// 4. Priority sort puts higher user count + gaps ahead
const sorted = sortLocalityGaps([emptyLoc, smallLoc, coveredLoc]);
assert.deepEqual(
  sorted.map((s) => s.localityId),
  ['loc_in_ga_ng_panaji', 'loc_in_ga_sg_ponda', 'loc_in_ga_sg_canacona_agonda']
);

// 5. Category normalization fixes invalid aliases
assert.equal(normalizeLocalFavesCategory('cafe'), 'restaurants');
assert.equal(normalizeLocalFavesCategory('bakery'), 'restaurants');
assert.equal(normalizeLocalFavesCategory('fort'), 'heritage_landmarks');
assert.equal(normalizeLocalFavesCategory('church'), 'heritage_landmarks');
assert.equal(normalizeLocalFavesCategory('museum'), 'museums_culture');
assert.equal(normalizeLocalFavesCategory('healthcare'), 'healthcare');
assert.equal(normalizeLocalFavesCategory('unknown_cat'), 'parks_zoos');

// 6. SSRF guard blocks loopback, private, metadata, and IPv6 loopback
for (const bad of [
  'http://localhost/test',
  'http://127.0.0.1/admin',
  'http://[::1]/secret',
  'http://169.254.169.254/latest/meta-data',
  'http://10.0.0.5/internal',
]) {
  assert.throws(() => assertSafeExternalUrl(bad), `Expected SSRF block for ${bad}`);
}
assert.doesNotThrow(() => assertSafeExternalUrl('https://www.goa.gov.in/'));

console.log('localityGaps.test.ts: 6/6 PASS');
