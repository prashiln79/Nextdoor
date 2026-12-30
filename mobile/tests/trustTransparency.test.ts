import assert from 'node:assert/strict';
import {
  canAssignTrustStatus,
  extractSourceProvenance,
  resolveAlertLifecycleStatus,
  resolveCitizenReportTrustStatus,
  resolveNewsTrustStatus,
  resolvePostTrustStatus,
} from '../src/shared/utils/trustTransparency';

const NOW = 1_760_000_000_000;

console.log('--- RUNNING TRUST & SOURCE TRANSPARENCY TESTS ---');

// 1. Verified publisher with unverified / under_review article must NOT become official or cross-checked
const pubVerifiedUnverifiedArt = resolveNewsTrustStatus({
  sourceType: 'publisher',
  label: 'under_review',
  sourceUrl: 'https://heraldgoa.in/story/1',
  publisherSnapshot: { name: 'Herald Goa', isVerified: true },
});
assert.equal(pubVerifiedUnverifiedArt.isPublisherVerified, true);
assert.equal(pubVerifiedUnverifiedArt.articleStatus, 'unverified');

// 2. Official government notice with official sourceType & label
const officialNotice = resolveNewsTrustStatus({
  sourceType: 'official',
  label: 'official_update',
  sourceUrl: 'https://goa.gov.in/notice/123',
  publisherSnapshot: { name: 'Govt of Goa', isVerified: true },
});
assert.equal(officialNotice.articleStatus, 'official_source');
assert.equal(officialNotice.meta.tone, 'green');

// Publisher named "Govt of Goa" WITHOUT official sourceType must NOT auto-become official
const spoofedName = resolveNewsTrustStatus({
  sourceType: 'publisher',
  label: 'verified_news',
  sourceUrl: 'https://example.com/fake-official',
  publisherSnapshot: { name: 'Govt of Goa', isVerified: false },
});
assert.equal(spoofedName.articleStatus, 'sourced');

// 3. Article with multiple independent sources -> cross_checked (blue)
const crossChecked = resolveNewsTrustStatus({
  sourceType: 'publisher',
  label: 'verified_news',
  sourceUrl: 'https://a.example/story',
  corroboratingSources: [{ name: 'Source B', url: 'https://b.example/story' }],
});
assert.equal(crossChecked.articleStatus, 'cross_checked');
assert.equal(crossChecked.meta.tone, 'blue');
assert.equal(crossChecked.corroboratingCount, 1);

// 4. Community report without confirmation
const reportUnconfirmed = resolveCitizenReportTrustStatus({ status: 'submitted' });
assert.equal(reportUnconfirmed.label, 'Resident reported');
assert.equal(reportUnconfirmed.tone, 'amber');
assert.equal(reportUnconfirmed.hasOfficialEvidence, false);

// Confirmed WITHOUT evidence stays amber / does not claim official confirmation
const reportNoEvidence = resolveCitizenReportTrustStatus({ status: 'confirmed' });
assert.notEqual(reportNoEvidence.label, 'Officially confirmed');

// Confirmed WITH evidence -> Officially confirmed
const reportWithEvidence = resolveCitizenReportTrustStatus({
  status: 'confirmed',
  officialReference: 'PWD/2026/99',
});
assert.equal(reportWithEvidence.label, 'Officially confirmed');
assert.equal(reportWithEvidence.tone, 'green');

// 5. Corrected article retains corrected flag
const corrected = resolveNewsTrustStatus({
  sourceType: 'publisher',
  status: 'corrected',
  sourceUrl: 'https://a.example/corrected',
  correctedAt: NOW - 1000,
});
assert.equal(corrected.isCorrected, true);

// 6. Expired alert
assert.equal(resolveAlertLifecycleStatus({ status: 'active', expiresAt: NOW - 5000 }, NOW), 'expired');
assert.equal(resolveAlertLifecycleStatus({ status: 'active', expiresAt: NOW + 5000 }, NOW), 'active');
assert.equal(resolveAlertLifecycleStatus({ status: 'resolved', expiresAt: NOW + 5000 }, NOW), 'resolved');

// 7. Missing source URL -> unverified, no broken link
const missingUrl = resolveNewsTrustStatus({ sourceType: 'publisher', label: 'verified_news', sourceUrl: '' });
assert.equal(missingUrl.articleStatus, 'unverified');
assert.equal(missingUrl.hasSourceLink, false);
assert.equal(extractSourceProvenance({ sourceUrl: '' }).sourceUrl, null);

// 8. Authorization: ordinary user cannot assign official or cross-checked status
assert.equal(canAssignTrustStatus('user', 'official_source'), false);
assert.equal(canAssignTrustStatus('user', 'cross_checked'), false);
assert.equal(canAssignTrustStatus('user', 'community_reported'), true);
assert.equal(canAssignTrustStatus('admin', 'official_source'), true);
assert.equal(canAssignTrustStatus('news_editor', 'cross_checked'), true);

// Community post stays community_reported regardless of verified resident badge
const postTrust = resolvePostTrustStatus({
  authorSnapshot: { badges: { verifiedResident: true } },
});
assert.equal(postTrust.status, 'community_reported');
assert.equal(postTrust.isResidentVerified, true);

console.log('ALL 8 TRUST & SOURCE TRANSPARENCY TESTS PASSED!');
