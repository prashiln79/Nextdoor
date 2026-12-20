import assert from 'node:assert/strict';
import {
  buildMobileAlertProjection,
  buildMobileNewsProjection,
  sanitizeCmsContentInput,
  validateContentTransition,
} from '../src/lib/cmsContentEngine';
import type { VerifiedFirebaseUser } from '../src/lib/firebaseAuth';

function makeStaff(cmsRole: VerifiedFirebaseUser['cmsRole']): VerifiedFirebaseUser {
  return {
    uid: `uid_${cmsRole}`,
    email: `${cmsRole}@goaconnect.in`,
    phoneNumber: null,
    role: cmsRole === 'admin' || cmsRole === 'super_admin' ? 'admin' : 'moderator',
    cmsRole,
    accountStatus: 'active',
    verifiedResident: true,
    verifiedLocalityId: 'loc_in_ga_sg_ponda',
    verifiedPublisher: false,
    verifiedBusiness: false,
    isAnonymous: false,
  };
}

function runTests(): void {
  console.log('--- RUNNING @goa-connect/worker CMS PHASE 2 CONTENT STUDIO TESTS ---');

  // 1. Draft creation, version increment & multi-location sanitization
  const draft = sanitizeCmsContentInput({
    input: {
      contentType: 'official_notice',
      title: 'Ponda Feeder 2 Scheduled Power Maintenance',
      summary: 'Power supply will remain suspended in Curti and Bandora from 9 AM to 2 PM.',
      body: 'Official shutdown notice for maintenance.',
      localityIds: ['loc_in_ga_sg_ponda_curti', 'loc_in_ga_sg_ponda_bandora'],
      sourceUrl: 'https://goaelectricity.gov.in/notices/ponda-1',
      templateFields: {
        department: 'Electricity Department Goa',
        referenceNumber: 'EDG/PND/2026/44',
      },
    },
    uid: 'uid_content_editor',
    nowMs: 1700000000000,
  });

  assert.equal(draft.currentVersion, 1);
  assert.equal(draft.workflowState, 'draft');
  assert.equal(draft.requiresHumanVerification, true);
  assert.equal(draft.localityIds.length, 2);
  console.log('PASS 1: Content Studio draft creation & multi-location sanitization verified');

  // 2. RBAC & human verification gate on official_notice / public_alert
  const modUser = makeStaff('moderator');
  assert.throws(
    () =>
      validateContentTransition({
        user: modUser,
        doc: draft,
        targetState: 'published',
        verifyNow: true,
      }),
    /lacks required CMS permission/
  );

  const editorInChief = makeStaff('editor_in_chief');
  // Unverified official notice cannot publish without verifyNow=true
  assert.throws(
    () =>
      validateContentTransition({
        user: editorInChief,
        doc: draft,
        targetState: 'published',
        verifyNow: false,
      }),
    /require human verification/
  );

  const verifiedResult = validateContentTransition({
    user: editorInChief,
    doc: draft,
    targetState: 'published',
    verifyNow: true,
  });
  assert.equal(verifiedResult.effectiveRole, 'editor_in_chief');
  assert.ok(verifiedResult.verifiedBy);
  console.log('PASS 2: RBAC & human verification gate for official notices verified');

  // 3. Mobile backward-compatible projections (news & localityAlerts)
  const publishedNotice = {
    ...draft,
    workflowState: 'published' as const,
    publishedAt: 1700000001000,
  };
  const newsProj = buildMobileNewsProjection(publishedNotice);
  assert.equal(newsProj['status'], 'published');
  assert.equal(newsProj['label'], 'official_update');

  const alertDraft = sanitizeCmsContentInput({
    input: {
      contentType: 'public_alert',
      title: 'Heavy Rainfall Warning in Ponda & Dharbandora',
      summary: 'IMD advisory for low-lying areas.',
      body: 'Avoid crossing flooded causeways.',
      localityIds: ['loc_in_ga_sg_ponda', 'loc_in_ga_kv_dharbandora'],
      templateFields: { severity: 'emergency' },
    },
    uid: 'uid_editor_in_chief',
  });
  const alertProj = buildMobileAlertProjection({
    ...alertDraft,
    workflowState: 'published',
    publishedAt: 1700000002000,
  });
  assert.equal(alertProj['active'], true);
  assert.equal(alertProj['severity'], 'emergency');
  console.log('PASS 3: Mobile news & localityAlerts projections verified');

  // 4. Event template featuredImageUrl sanitization & rejection of unsafe URLs
  const eventDraft = sanitizeCmsContentInput({
    input: {
      contentType: 'event',
      title: 'Ponda Heritage Walk',
      summary: 'Guided walk through historic Ponda sites.',
      body: 'Starts at Ponda Municipal Garden.',
      localityIds: ['loc_in_ga_sg_ponda_ponda_town'],
      templateFields: {
        organizerName: 'Ponda Heritage Circle',
        venueName: 'Ponda Municipal Garden',
        featuredImageUrl: 'https://pub-example.r2.dev/events/ponda-walk.jpg',
      },
    },
    uid: 'uid_content_editor',
  });
  const eventNewsProj = buildMobileNewsProjection({
    ...eventDraft,
    workflowState: 'published',
    publishedAt: 1700000003000,
  });
  assert.equal(eventNewsProj['thumbnailUrl'], 'https://pub-example.r2.dev/events/ponda-walk.jpg');
  assert.throws(
    () =>
      sanitizeCmsContentInput({
        input: {
          contentType: 'event',
          title: 'Unsafe Event Cover',
          templateFields: { featuredImageUrl: 'javascript:alert(1)' },
        },
        uid: 'uid_content_editor',
      }),
    /HTTP|URL|protocol/i
  );
  console.log('PASS 4: Event featuredImageUrl validation & projection verified');
}

runTests();
