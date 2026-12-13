import assert from 'node:assert/strict';
import {
  GOA_ANNUAL_FESTIVALS_SEED,
  buildAiEditorialSuggestion,
  buildStoryClusters,
  computeDistributionScore,
  requiresSensitiveEscalation,
} from '../src/lib/cmsPhase3to6';

function runTests(): void {
  console.log('--- RUNNING @goa-connect/worker CMS PHASES 3-6 TESTS ---');

  // 1. Story clustering deduplication
  {
    const clusters = buildStoryClusters([
      {
        id: 'a1',
        title: 'Water pipeline repair disrupts supply in Ponda Curti',
        localityIds: ['loc_in_ga_sg_ponda_curti'],
        publishedAt: 1000,
      },
      {
        id: 'a2',
        title: 'Ponda Curti water supply disrupted due to pipeline repair',
        localityIds: ['loc_in_ga_sg_ponda_curti'],
        publishedAt: 2000,
      },
      {
        id: 'a3',
        title: 'Panaji Carnival float parade schedule announced',
        localityIds: ['loc_in_ga_ng_tiswadi_panaji'],
        publishedAt: 1500,
      },
    ]);
    assert.equal(clusters.length, 2);
    assert.equal(clusters[0]?.sourceCount, 2);
    assert.equal(clusters[0]?.primaryArticleId, 'a2');
    console.log('PASS 1: Multi-source story clustering verified');
  }

  // 2. Goa annual festivals seed & distribution ranking safeguards
  {
    assert.ok(GOA_ANNUAL_FESTIVALS_SEED.some((e) => e.id === 'evt_goa_shigmo'));
    assert.ok(GOA_ANNUAL_FESTIVALS_SEED.some((e) => e.id === 'evt_chikhal_kalo'));

    const now = 1700000000000;
    const alertScore = computeDistributionScore({
      contentType: 'public_alert',
      publishedAt: now - 3600_000,
      matchesUserLocality: true,
      engagementCount: 0,
      nowMs: now,
    });
    const viralCommunityScore = computeDistributionScore({
      contentType: 'community_update',
      publishedAt: now,
      matchesUserLocality: true,
      engagementCount: 5000,
      nowMs: now,
    });
    assert.ok(
      alertScore > viralCommunityScore,
      'Public alerts must never be buried by viral community posts'
    );
    console.log('PASS 2: Goa festival seed & alert-priority distribution ranking verified');
  }

  // 3. Sensitive escalation & advisory AI triage
  {
    const esc = requiresSensitiveEscalation('Urgent flood landslide warning near Ponda');
    assert.equal(esc.escalate, true);
    assert.ok(esc.matchedKeywords.includes('flood'));

    const ai = buildAiEditorialSuggestion({
      title: 'Electricity feeder shutdown in Ponda tomorrow',
      body: 'Scheduled maintenance by Electricity Department Goa.',
    });
    assert.equal(ai.isAiDraft, true);
    assert.equal(ai.requiresHumanReview, true);
    assert.equal(ai.suggestedCategory, 'infrastructure');
    assert.equal(ai.suggestedLocalityId, 'loc_in_ga_sg_ponda_ponda_town');
    console.log('PASS 3: Sensitive escalation & advisory AI triage verified');
  }
}

runTests();
