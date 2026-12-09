import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
  type RulesTestEnvironment,
} from '@firebase/rules-unit-testing';
import {
  type Firestore,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { getBytes, ref, uploadBytes } from 'firebase/storage';

type TestFirestore = ReturnType<
  ReturnType<RulesTestEnvironment['authenticatedContext']>['firestore']
>;

function ndDoc(db: TestFirestore, ...segments: string[]) {
  return doc(db as unknown as Firestore, 'nextdoor', 'data', ...segments);
}

function ndCol(db: TestFirestore, ...segments: string[]) {
  return collection(db as unknown as Firestore, 'nextdoor', 'data', ...segments);
}

const ROOT_DIR = path.resolve(__dirname, '../..');
const FIRESTORE_RULES_PATH = path.join(ROOT_DIR, 'firebase/firestore.production.rules');
const STORAGE_RULES_PATH = path.join(ROOT_DIR, 'firebase/storage.production.rules');

const PROJECT_ID = 'goa-connect-rules-test';
const LOC_GOA = 'loc_in_ga';
const LOC_NG = 'loc_in_ga_ng';
const LOC_TISWADI = 'loc_in_ga_ng_tiswadi';
const LOC_PANAJI = 'loc_in_ga_ng_tiswadi_panaji';
const PANAJI_ANCESTORS = ['loc_in', LOC_GOA, LOC_NG, LOC_TISWADI, LOC_PANAJI];
const PANAJI_SNAPSHOT = {
  id: LOC_PANAJI,
  name: 'Panaji',
  level: 'city_village',
  talukaName: 'Tiswadi',
  districtName: 'North Goa',
  stateName: 'Goa',
};

const ZERO_BADGES = {
  verifiedResident: false,
  verifiedLocalityId: null,
  verifiedPublisher: false,
  verifiedBusiness: false,
};

const ZERO_ENGAGEMENT = {
  likeCount: 0,
  commentCount: 0,
  shareCount: 0,
  bookmarkCount: 0,
};

function makePublicUser(uid: string, now: number) {
  return {
    id: uid,
    displayName: `User ${uid}`,
    handle: `handle_${uid}`,
    avatarUrl: null,
    bio: 'Resident in Panaji',
    homeLocalityId: LOC_PANAJI,
    homeLocalitySnapshot: PANAJI_SNAPSHOT,
    role: 'user',
    badges: ZERO_BADGES,
    followerCount: 0,
    followingCount: 0,
    postCount: 0,
    accountStatus: 'active',
    createdAt: now,
    updatedAt: now,
  };
}

function makePrivateProfile(now: number) {
  return {
    email: 'resident@example.com',
    phone: '+919822000000',
    preferredLanguage: 'en',
    verificationStatus: 'unverified',
    notificationPrefs: {
      postLikes: true,
      postComments: true,
      commentReplies: true,
      newFollowers: true,
      localityPosts: true,
      localNews: true,
      citizenReportUpdates: true,
      emergencyAlerts: true,
      eventReminders: true,
      groupActivity: true,
      pushEnabled: true,
    },
    updatedAt: now,
  };
}

function makeValidPost(postId: string, authorId: string, now: number) {
  return {
    id: postId,
    authorId,
    authorSnapshot: {
      displayName: `User ${authorId}`,
      avatarUrl: null,
      badges: ZERO_BADGES,
    },
    type: 'text',
    body: 'Water supply maintenance scheduled near Fontainhas tomorrow morning.',
    media: [],
    localityId: LOC_PANAJI,
    localityAncestors: PANAJI_ANCESTORS,
    localitySnapshot: PANAJI_SNAPSHOT,
    visibility: 'locality',
    groupId: null,
    groupVisibility: null,
    categoryTag: 'neighbourhood',
    moderationStatus: 'active',
    engagement: ZERO_ENGAGEMENT,
    isEdited: false,
    editedAt: null,
    createdAt: now,
    updatedAt: now,
  };
}

async function run(): Promise<void> {
  const testEnv: RulesTestEnvironment = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    firestore: {
      rules: fs.readFileSync(FIRESTORE_RULES_PATH, 'utf8'),
      host: '127.0.0.1',
      port: 8080,
    },
    storage: {
      rules: fs.readFileSync(STORAGE_RULES_PATH, 'utf8'),
      host: '127.0.0.1',
      port: 9199,
    },
  });

  try {
    const now = Date.now();

    // Seed baseline data using privileged security-rules-disabled context
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      const db = ctx.firestore();
      await setDoc(ndDoc(db, 'localities', LOC_PANAJI), {
        id: LOC_PANAJI,
        name: 'Panaji',
        slug: 'panaji',
        level: 'city_village',
        parentId: LOC_TISWADI,
        ancestors: PANAJI_ANCESTORS,
        isActive: true,
        createdAt: now,
        updatedAt: now,
      });

      await setDoc(ndDoc(db, 'publishers', 'pub_goa_herald'), {
        id: 'pub_goa_herald',
        name: 'Goa Chronicle Demo',
        type: 'organization',
        logoUrl: null,
        bio: 'Local news publisher',
        websiteUrl: 'https://example.com',
        approvedLocalityIds: [LOC_GOA],
        ownerUserIds: ['pubUser'],
        rssFeedUrl: null,
        rssApproved: false,
        isVerified: true,
        status: 'active',
        createdAt: now,
        updatedAt: now,
      });

      await setDoc(ndDoc(db, 'groups', 'grp_private_1'), {
        id: 'grp_private_1',
        name: 'Altinho Residents Association',
        description: 'Private building & lane updates',
        coverUrl: null,
        localityId: LOC_PANAJI,
        localityAncestors: PANAJI_ANCESTORS,
        localitySnapshot: PANAJI_SNAPSHOT,
        visibility: 'private',
        category: 'apartment',
        memberCount: 1,
        status: 'active',
        createdBy: 'alice',
        createdAt: now,
        updatedAt: now,
      });

      await setDoc(ndDoc(db, 'groups', 'grp_private_1', 'groupMembers', 'alice'), {
        userId: 'alice',
        role: 'group_admin',
        status: 'active',
        joinedAt: now,
      });

      await setDoc(ndDoc(db, 'posts', 'private_post_1'), {
        ...makeValidPost('private_post_1', 'alice', now),
        visibility: 'group',
        groupId: 'grp_private_1',
        groupVisibility: 'private',
      });
    });

    const unauthDb = testEnv.unauthenticatedContext().firestore();
    const aliceCtx = testEnv.authenticatedContext('alice');
    const aliceDb = aliceCtx.firestore();
    const bobDb = testEnv.authenticatedContext('bob').firestore();
    const modDb = testEnv.authenticatedContext('modUser', { role: 'moderator' }).firestore();
    const adminDb = testEnv.authenticatedContext('adminUser', { role: 'admin' }).firestore();
    const pubDb = testEnv
      .authenticatedContext('pubUser', { verifiedPublisher: true })
      .firestore();

    console.log('--- RUNNING FIREBASE EMULATOR RULES TESTS ---');

    // 1. Default deny for unauthenticated requests
    await assertFails(getDoc(ndDoc(unauthDb, 'localities', LOC_PANAJI)));
    await assertFails(getDoc(ndDoc(unauthDb, 'posts', 'private_post_1')));
    await assertFails(setDoc(ndDoc(unauthDb, 'users', 'anon'), makePublicUser('anon', now)));
    console.log('PASS 1: Unauthenticated access denied');

    // 2. User public & private PII separation + RBAC self-escalation block
    await assertSucceeds(setDoc(ndDoc(aliceDb, 'users', 'alice'), makePublicUser('alice', now)));
    await assertSucceeds(
      setDoc(ndDoc(aliceDb, 'users', 'alice', 'private', 'profile'), makePrivateProfile(now))
    );
    await assertSucceeds(getDoc(ndDoc(bobDb, 'users', 'alice'))); // Public profile readable
    await assertFails(getDoc(ndDoc(bobDb, 'users', 'alice', 'private', 'profile'))); // PII blocked
    await assertFails(
      setDoc(ndDoc(bobDb, 'users', 'bob'), {
        ...makePublicUser('bob', now),
        role: 'admin',
      })
    );
    await assertFails(
      updateDoc(ndDoc(aliceDb, 'users', 'alice'), {
        badges: { ...ZERO_BADGES, verifiedResident: true, verifiedLocalityId: LOC_PANAJI },
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(aliceDb, 'users', 'alice'), {
        followerCount: 99,
        updatedAt: Date.now(),
      })
    );
    console.log('PASS 2: PII isolation & user role/badge/counter lock enforced');

    // 3. Localities RBAC
    await assertSucceeds(
      getDocs(
        query(
          ndCol(aliceDb, 'localities'),
          where('parentId', '==', LOC_TISWADI),
          where('isActive', '==', true),
          orderBy('name', 'asc')
        )
      )
    );
    await assertFails(
      setDoc(ndDoc(aliceDb, 'localities', 'loc_fake'), {
        id: 'loc_fake',
        name: 'Fake',
        slug: 'fake',
        level: 'city_village',
        parentId: LOC_TISWADI,
        ancestors: [...PANAJI_ANCESTORS.slice(0, 4), 'loc_fake'],
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
    );
    await assertSucceeds(
      setDoc(ndDoc(adminDb, 'localities', 'loc_in_ga_ng_tiswadi_miramar'), {
        id: 'loc_in_ga_ng_tiswadi_miramar',
        name: 'Miramar',
        slug: 'miramar',
        level: 'city_village',
        parentId: LOC_TISWADI,
        ancestors: ['loc_in', LOC_GOA, LOC_NG, LOC_TISWADI, 'loc_in_ga_ng_tiswadi_miramar'],
        isActive: true,
        createdAt: now,
        updatedAt: now,
      })
    );
    console.log('PASS 3: Locality hierarchy read/query & admin-only write enforced');

    // 4. Posts, Feed Query, Private Groups, Comments & Reactions
    await assertSucceeds(setDoc(ndDoc(aliceDb, 'posts', 'post_1'), makeValidPost('post_1', 'alice', now)));
    await assertSucceeds(
      updateDoc(ndDoc(aliceDb, 'posts', 'post_1'), {
        body: 'Updated water timing: 8am to 11am.',
        isEdited: true,
        editedAt: Date.now(),
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(aliceDb, 'posts', 'post_1'), {
        engagement: { ...ZERO_ENGAGEMENT, likeCount: 50 },
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      setDoc(ndDoc(bobDb, 'posts', 'spoof_post'), {
        ...makeValidPost('spoof_post', 'alice', now),
      })
    );
    await assertFails(
      setDoc(ndDoc(bobDb, 'posts', 'oversized_post'), {
        ...makeValidPost('oversized_post', 'bob', now),
        body: 'a'.repeat(3001),
      })
    );
    await assertSucceeds(
      getDocs(
        query(
          ndCol(bobDb, 'posts'),
          where('moderationStatus', '==', 'active'),
          where('groupVisibility', '==', null),
          where('localityAncestors', 'array-contains', LOC_NG),
          orderBy('createdAt', 'desc'),
          limit(15)
        )
      )
    );
    // Private group isolation
    await assertFails(getDoc(ndDoc(bobDb, 'posts', 'private_post_1')));
    await assertSucceeds(getDoc(ndDoc(aliceDb, 'posts', 'private_post_1')));
    // Reactions & comments
    await assertSucceeds(
      setDoc(ndDoc(bobDb, 'posts', 'post_1', 'reactions', 'bob'), {
        userId: 'bob',
        type: 'like',
        createdAt: Date.now(),
      })
    );
    await assertFails(
      setDoc(ndDoc(bobDb, 'posts', 'post_1', 'reactions', 'alice'), {
        userId: 'alice',
        type: 'like',
        createdAt: Date.now(),
      })
    );
    await assertSucceeds(deleteDoc(ndDoc(bobDb, 'posts', 'post_1', 'reactions', 'bob')));
    console.log('PASS 4: Posts, queries, private groups, reactions & limits enforced');

    // 5. News & Publishers
    const baseNews = {
      id: 'news_1',
      headline: 'Mandovi Bridge lane maintenance scheduled for Sunday',
      excerpt: 'Traffic police issued an advisory for morning commuters crossing Panaji.',
      category: 'roads',
      label: 'verified_news',
      sourceType: 'publisher',
      publisherId: 'pub_goa_herald',
      publisherSnapshot: {
        name: 'Goa Chronicle Demo',
        logoUrl: null,
        isVerified: true,
      },
      authorId: 'bob',
      sourceName: 'Goa Chronicle Demo',
      sourceUrl: 'https://example.com/news/1',
      thumbnailUrl: null,
      localityId: LOC_PANAJI,
      localityAncestors: PANAJI_ANCESTORS,
      localitySnapshot: PANAJI_SNAPSHOT,
      sourcePublishedAt: now - 3600_000,
      ingestedAt: now,
      status: 'published',
      engagement: ZERO_ENGAGEMENT,
      createdAt: now,
      updatedAt: now,
    };
    await assertFails(setDoc(ndDoc(bobDb, 'news', 'news_1'), baseNews));
    await assertSucceeds(
      setDoc(ndDoc(pubDb, 'news', 'news_pub_1'), {
        ...baseNews,
        id: 'news_pub_1',
        authorId: 'pubUser',
      })
    );
    await assertFails(
      setDoc(ndDoc(pubDb, 'news', 'news_pub_long'), {
        ...baseNews,
        id: 'news_pub_long',
        authorId: 'pubUser',
        excerpt: 'e'.repeat(501),
      })
    );
    console.log('PASS 5: Publisher-only verified news & excerpt limits enforced');

    // 6. Citizen Reports Lifecycle
    const baseReport = {
      id: 'rep_1',
      reporterId: 'alice',
      reporterDisplay: {
        displayName: 'Alice',
        avatarUrl: null,
        isVerifiedResident: false,
      },
      title: 'Streetlight out near Municipal Garden',
      description: 'Three poles along the footpath have been dark for four nights.',
      category: 'streetlight',
      media: [],
      localityId: LOC_PANAJI,
      localityAncestors: PANAJI_ANCESTORS,
      localitySnapshot: PANAJI_SNAPSHOT,
      incidentCoords: null,
      incidentAt: now - 1000,
      status: 'submitted',
      disclaimerAccepted: true,
      subscriberCount: 0,
      commentCount: 0,
      createdAt: now,
      updatedAt: now,
    };
    await assertSucceeds(setDoc(ndDoc(aliceDb, 'citizenReports', 'rep_1'), baseReport));
    await assertFails(
      setDoc(ndDoc(aliceDb, 'citizenReports', 'rep_bad_1'), {
        ...baseReport,
        id: 'rep_bad_1',
        status: 'verified',
      })
    );
    await assertFails(
      setDoc(ndDoc(aliceDb, 'citizenReports', 'rep_bad_2'), {
        ...baseReport,
        id: 'rep_bad_2',
        disclaimerAccepted: false,
      })
    );
    await assertFails(
      updateDoc(ndDoc(aliceDb, 'citizenReports', 'rep_1'), {
        status: 'resolved',
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      setDoc(ndDoc(aliceDb, 'citizenReports', 'rep_1', 'statusHistory', 'evt_1'), {
        id: 'evt_1',
        fromStatus: 'submitted',
        toStatus: 'verified',
        note: 'Spoofed',
        actorId: 'alice',
        actorRole: 'user',
        createdAt: now,
      })
    );
    console.log('PASS 6: Citizen report submission & server-only status lock enforced');

    // 7. Verification Requests, Content Reports & Staff Logs
    await assertSucceeds(
      setDoc(ndDoc(aliceDb, 'verificationRequests', 'ver_1'), {
        id: 'ver_1',
        userId: 'alice',
        type: 'resident',
        localityId: LOC_PANAJI,
        proofStoragePaths: ['nextdoor/private/verifications/alice/ver_1/bill.pdf'],
        notes: 'Electricity bill',
        status: 'pending',
        reviewedBy: null,
        rejectionReason: null,
        createdAt: now,
        reviewedAt: null,
      })
    );
    await assertFails(getDoc(ndDoc(bobDb, 'verificationRequests', 'ver_1')));
    await assertSucceeds(getDoc(ndDoc(adminDb, 'verificationRequests', 'ver_1')));

    await assertSucceeds(
      setDoc(ndDoc(aliceDb, 'contentReports', 'crep_1'), {
        id: 'crep_1',
        reporterId: 'alice',
        targetType: 'post',
        targetId: 'post_1',
        targetPath: 'nextdoor/data/posts/post_1',
        reason: 'spam',
        details: 'Duplicate promotional text',
        status: 'pending',
        reviewedBy: null,
        resolutionNote: null,
        createdAt: now,
        resolvedAt: null,
      })
    );
    await assertFails(getDoc(ndDoc(bobDb, 'contentReports', 'crep_1')));
    await assertSucceeds(getDoc(ndDoc(modDb, 'contentReports', 'crep_1')));
    await assertFails(getDoc(ndDoc(aliceDb, 'moderationLogs', 'log_1')));
    await assertSucceeds(getDoc(ndDoc(modDb, 'moderationLogs', 'log_1')));
    console.log('PASS 7: Verification privacy, content reports & moderation logs enforced');

    // 8. Storage Rules (Paths, MIME types, Private Verifications)
    const aliceStorage = aliceCtx.storage();
    const bobStorage = testEnv.authenticatedContext('bob').storage();
    const jpegBytes = new Uint8Array([0xff, 0xd8, 0xff, 0xe0]);
    const pdfBytes = new Uint8Array([0x25, 0x50, 0x44, 0x46]);

    await assertSucceeds(
      uploadBytes(ref(aliceStorage, 'nextdoor/public/posts/alice/post_1/photo.jpg'), jpegBytes, {
        contentType: 'image/jpeg',
      })
    );
    await assertFails(
      uploadBytes(ref(bobStorage, 'nextdoor/public/posts/alice/post_1/hijack.jpg'), jpegBytes, {
        contentType: 'image/jpeg',
      })
    );
    await assertFails(
      uploadBytes(ref(aliceStorage, 'nextdoor/public/posts/alice/post_1/bad.exe'), jpegBytes, {
        contentType: 'application/x-msdownload',
      })
    );
    await assertSucceeds(
      uploadBytes(ref(aliceStorage, 'nextdoor/private/verifications/alice/ver_1/proof.pdf'), pdfBytes, {
        contentType: 'application/pdf',
      })
    );
    await assertFails(getBytes(ref(bobStorage, 'nextdoor/private/verifications/alice/ver_1/proof.pdf')));
    console.log('PASS 8: Storage path scoping, MIME checks, and private verification files enforced');

    // 9. Atomic Engagement Counters on Posts & News (getAfter)
    await assertSucceeds(setDoc(ndDoc(bobDb, 'users', 'bob'), makePublicUser('bob', now)));
    await assertSucceeds(
      setDoc(ndDoc(bobDb, 'users', 'bob', 'private', 'profile'), makePrivateProfile(now))
    );

    // Post like +1 / -1
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'posts', 'post_1', 'reactions', 'bob'), {
        userId: 'bob',
        type: 'like',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'posts', 'post_1'), { 'engagement.likeCount': 1 });
      await assertSucceeds(batch.commit());
    }
    {
      const batch = writeBatch(bobDb);
      batch.delete(ndDoc(bobDb, 'posts', 'post_1', 'reactions', 'bob'));
      batch.update(ndDoc(bobDb, 'posts', 'post_1'), { 'engagement.likeCount': 0 });
      await assertSucceeds(batch.commit());
    }
    // Forged counter updates without tracking doc or invalid fields must fail
    await assertFails(updateDoc(ndDoc(bobDb, 'posts', 'post_1'), { 'engagement.likeCount': 1 }));
    await assertFails(updateDoc(ndDoc(bobDb, 'posts', 'post_1'), { 'engagement.commentCount': 1 }));
    await assertFails(updateDoc(ndDoc(bobDb, 'posts', 'post_1'), { 'engagement.shareCount': 1 }));
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'posts', 'post_1', 'reactions', 'bob'), {
        userId: 'bob',
        type: 'like',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'posts', 'post_1'), { 'engagement.likeCount': 2 });
      await assertFails(batch.commit());
    }
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'posts', 'post_1', 'reactions', 'bob'), {
        userId: 'bob',
        type: 'like',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'posts', 'post_1'), {
        'engagement.likeCount': 1,
        body: 'Tampered body',
      });
      await assertFails(batch.commit());
    }
    // Post bookmark +1 / -1
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'users', 'bob', 'bookmarks', 'post_post_1'), {
        id: 'post_post_1',
        targetType: 'post',
        targetId: 'post_1',
        titleSnapshot: 'Updated water timing',
        localityName: 'Panaji',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'posts', 'post_1'), { 'engagement.bookmarkCount': 1 });
      await assertSucceeds(batch.commit());
    }
    {
      const batch = writeBatch(bobDb);
      batch.delete(ndDoc(bobDb, 'users', 'bob', 'bookmarks', 'post_post_1'));
      batch.update(ndDoc(bobDb, 'posts', 'post_1'), { 'engagement.bookmarkCount': 0 });
      await assertSucceeds(batch.commit());
    }
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'users', 'bob', 'bookmarks', 'post_post_1'), {
        id: 'post_post_1',
        targetType: 'news',
        targetId: 'post_1',
        titleSnapshot: 'Mismatched target type',
        localityName: 'Panaji',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'posts', 'post_1'), { 'engagement.bookmarkCount': 1 });
      await assertFails(batch.commit());
    }
    // Private group non-member cannot engage with private_post_1
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'users', 'bob', 'bookmarks', 'post_private_post_1'), {
        id: 'post_private_post_1',
        targetType: 'post',
        targetId: 'private_post_1',
        titleSnapshot: 'Private',
        localityName: 'Panaji',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'posts', 'private_post_1'), { 'engagement.bookmarkCount': 1 });
      await assertFails(batch.commit());
    }
    // 10-media private-group post engagement regression (must stay below 1000 expressions)
    const media10 = Array.from({ length: 10 }, (_, idx) => ({
      storagePath: `nextdoor/public/posts/alice/pg_10/photo_${idx}.jpg`,
      url: `https://example.com/photo_${idx}.jpg`,
      thumbUrl: `https://example.com/thumb_${idx}.jpg`,
      type: 'image' as const,
      width: 800,
      height: 600,
    }));
    await assertSucceeds(
      setDoc(ndDoc(aliceDb, 'posts', 'pg_10'), {
        ...makeValidPost('pg_10', 'alice', now),
        type: 'multi_photo',
        media: media10,
        visibility: 'group',
        groupId: 'grp_private_1',
        groupVisibility: 'private',
      })
    );
    {
      const batch = writeBatch(aliceDb);
      batch.set(ndDoc(aliceDb, 'users', 'alice', 'bookmarks', 'post_pg_10'), {
        id: 'post_pg_10',
        targetType: 'post',
        targetId: 'pg_10',
        titleSnapshot: '10-media private post',
        localityName: 'Panaji',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(aliceDb, 'posts', 'pg_10'), { 'engagement.bookmarkCount': 1 });
      await assertSucceeds(batch.commit());
    }
    // Verified resident creating 10-media private-group post must also pass under expression limit
    const verifiedAliceDb = testEnv
      .authenticatedContext('alice', {
        verifiedResident: true,
        verifiedLocalityId: LOC_PANAJI,
      })
      .firestore();
    await assertSucceeds(
      setDoc(ndDoc(verifiedAliceDb, 'posts', 'pg_10_verified'), {
        ...makeValidPost('pg_10_verified', 'alice', now),
        authorSnapshot: {
          displayName: 'User alice',
          avatarUrl: null,
          badges: {
            ...ZERO_BADGES,
            verifiedResident: true,
            verifiedLocalityId: LOC_PANAJI,
          },
        },
        type: 'multi_photo',
        media: media10,
        visibility: 'group',
        groupId: 'grp_private_1',
        groupVisibility: 'private',
      })
    );
    // Suspended account blocked from updating engagement counters
    const suspendedDb = testEnv
      .authenticatedContext('suspendedUser', { accountStatus: 'suspended' })
      .firestore();
    {
      const batch = writeBatch(suspendedDb);
      batch.set(ndDoc(suspendedDb, 'posts', 'post_1', 'reactions', 'suspendedUser'), {
        userId: 'suspendedUser',
        type: 'like',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(suspendedDb, 'posts', 'post_1'), { 'engagement.likeCount': 1 });
      await assertFails(batch.commit());
    }
    // News like & bookmark +1 / -1
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'news', 'news_pub_1', 'reactions', 'bob'), {
        userId: 'bob',
        type: 'like',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'news', 'news_pub_1'), { 'engagement.likeCount': 1 });
      await assertSucceeds(batch.commit());
    }
    {
      const batch = writeBatch(bobDb);
      batch.delete(ndDoc(bobDb, 'news', 'news_pub_1', 'reactions', 'bob'));
      batch.update(ndDoc(bobDb, 'news', 'news_pub_1'), { 'engagement.likeCount': 0 });
      await assertSucceeds(batch.commit());
    }
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'users', 'bob', 'bookmarks', 'news_news_pub_1'), {
        id: 'news_news_pub_1',
        targetType: 'news',
        targetId: 'news_pub_1',
        titleSnapshot: 'Mandovi Bridge',
        localityName: 'Panaji',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'news', 'news_pub_1'), { 'engagement.bookmarkCount': 1 });
      await assertSucceeds(batch.commit());
    }
    {
      const batch = writeBatch(bobDb);
      batch.delete(ndDoc(bobDb, 'users', 'bob', 'bookmarks', 'news_news_pub_1'));
      batch.update(ndDoc(bobDb, 'news', 'news_pub_1'), { 'engagement.bookmarkCount': 0 });
      await assertSucceeds(batch.commit());
    }
    await assertFails(updateDoc(ndDoc(bobDb, 'news', 'news_pub_1'), { 'engagement.commentCount': 1 }));
    console.log('PASS 9: Post & News atomic getAfter() engagement counters enforced');

    // 10. Atomic Follow / Unfollow Batch
    await assertFails(
      setDoc(ndDoc(bobDb, 'users', 'alice', 'followers', 'bob'), {
        userId: 'bob',
        displayName: 'User bob',
        avatarUrl: null,
        createdAt: Date.now(),
      })
    );
    await assertFails(
      setDoc(ndDoc(bobDb, 'users', 'bob', 'following', 'bob'), {
        userId: 'bob',
        displayName: 'User bob',
        avatarUrl: null,
        createdAt: Date.now(),
      })
    );
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'users', 'bob', 'following', 'alice'), {
        userId: 'alice',
        displayName: 'User alice',
        avatarUrl: null,
        createdAt: Date.now(),
      });
      batch.set(ndDoc(bobDb, 'users', 'alice', 'followers', 'bob'), {
        userId: 'bob',
        displayName: 'User bob',
        avatarUrl: null,
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'users', 'alice'), { followerCount: 1 });
      await assertSucceeds(batch.commit());
    }
    // Replay follow increment blocked while follower edge already exists
    await assertFails(updateDoc(ndDoc(bobDb, 'users', 'alice'), { followerCount: 2 }));
    await assertFails(updateDoc(ndDoc(bobDb, 'users', 'bob'), { followingCount: 1 }));
    // Standalone follower delete without deleting following blocked
    await assertFails(deleteDoc(ndDoc(bobDb, 'users', 'alice', 'followers', 'bob')));
    {
      const batch = writeBatch(bobDb);
      batch.delete(ndDoc(bobDb, 'users', 'bob', 'following', 'alice'));
      batch.delete(ndDoc(bobDb, 'users', 'alice', 'followers', 'bob'));
      batch.update(ndDoc(bobDb, 'users', 'alice'), { followerCount: 0 });
      await assertSucceeds(batch.commit());
    }
    console.log('PASS 10: Atomic Follow/Unfollow & followerCount getAfter() enforced');

    // 11. Admin Direct User & Verification Updates + Self-Lockout Guard
    await assertSucceeds(setDoc(ndDoc(adminDb, 'users', 'adminUser'), makePublicUser('adminUser', now)));
    await assertSucceeds(
      updateDoc(ndDoc(adminDb, 'users', 'alice'), {
        badges: { ...ZERO_BADGES, verifiedResident: true, verifiedLocalityId: LOC_PANAJI },
        role: 'moderator',
        accountStatus: 'active',
        updatedAt: Date.now(),
      })
    );
    await assertSucceeds(
      updateDoc(ndDoc(adminDb, 'users', 'alice'), {
        role: 'user',
        updatedAt: Date.now(),
      })
    );
    // Admin cannot self-promote, self-demote, self-suspend, or self-badge
    await assertFails(
      updateDoc(ndDoc(adminDb, 'users', 'adminUser'), {
        role: 'moderator',
        updatedAt: Date.now(),
      })
    );
    await testEnv.withSecurityRulesDisabled(async (ctx) => {
      await updateDoc(ndDoc(ctx.firestore(), 'users', 'adminUser'), { role: 'admin' });
    });
    await assertFails(
      updateDoc(ndDoc(adminDb, 'users', 'adminUser'), {
        role: 'user',
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(adminDb, 'users', 'adminUser'), {
        accountStatus: 'suspended',
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(adminDb, 'users', 'adminUser'), {
        badges: { ...ZERO_BADGES, verifiedResident: true, verifiedLocalityId: LOC_PANAJI },
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(adminDb, 'users', 'alice'), {
        displayName: 'Admin Override',
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(modDb, 'users', 'alice'), {
        badges: { ...ZERO_BADGES, verifiedResident: true, verifiedLocalityId: LOC_PANAJI },
        updatedAt: Date.now(),
      })
    );
    await assertSucceeds(
      updateDoc(ndDoc(adminDb, 'users', 'alice', 'private', 'profile'), {
        verificationStatus: 'approved',
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(modDb, 'users', 'alice', 'private', 'profile'), {
        verificationStatus: 'rejected',
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(adminDb, 'users', 'alice', 'private', 'profile'), {
        email: 'hijacked@example.com',
        updatedAt: Date.now(),
      })
    );
    console.log('PASS 11: Admin user/private verification updates & self-lockout guard enforced');

    // 12. Citizen Reports 7-stage Lifecycle, StatusHistory, Subscribers & ModerationLogs
    await assertFails(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_1'), {
        status: 'resolved',
        updatedAt: Date.now(),
      })
    );
    {
      const batch = writeBatch(modDb);
      batch.update(ndDoc(modDb, 'citizenReports', 'rep_1'), {
        status: 'under_review',
        updatedAt: Date.now(),
      });
      batch.set(ndDoc(modDb, 'citizenReports', 'rep_1', 'statusHistory', 'evt_mod_1'), {
        id: 'evt_mod_1',
        fromStatus: 'submitted',
        toStatus: 'under_review',
        note: 'Verified streetlight outage photo',
        actorId: 'modUser',
        actorRole: 'moderator',
        createdAt: Date.now(),
      });
      batch.set(ndDoc(modDb, 'moderationLogs', 'log_mod_1'), {
        id: 'log_mod_1',
        actorId: 'modUser',
        actorRole: 'moderator',
        action: 'citizen_report_transition',
        targetType: 'citizenReport',
        targetId: 'rep_1',
        note: 'Moved to under_review',
        createdAt: Date.now(),
      });
      await assertSucceeds(batch.commit());
    }
    await assertSucceeds(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_1'), {
        status: 'verified',
        updatedAt: Date.now(),
      })
    );
    await assertSucceeds(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_1'), {
        status: 'forwarded_to_authority',
        updatedAt: Date.now(),
      })
    );
    await assertSucceeds(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_1'), {
        status: 'action_taken',
        updatedAt: Date.now(),
      })
    );
    await assertSucceeds(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_1'), {
        status: 'resolved',
        updatedAt: Date.now(),
      })
    );
    // Terminal state cannot re-open from resolved
    await assertFails(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_1'), {
        status: 'under_review',
        updatedAt: Date.now(),
      })
    );
    // Rejected report can re-open via rejected -> under_review
    await assertSucceeds(
      setDoc(ndDoc(aliceDb, 'citizenReports', 'rep_rej_1'), {
        ...baseReport,
        id: 'rep_rej_1',
      })
    );
    await assertSucceeds(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_rej_1'), {
        status: 'rejected',
        updatedAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_rej_1'), {
        status: 'verified',
        updatedAt: Date.now(),
      })
    );
    await assertSucceeds(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_rej_1'), {
        status: 'under_review',
        updatedAt: Date.now(),
      })
    );
    // Immutable logs & statusHistory cannot be edited or deleted or spoofed
    await assertFails(
      updateDoc(ndDoc(modDb, 'citizenReports', 'rep_1', 'statusHistory', 'evt_mod_1'), {
        note: 'Tampered',
      })
    );
    await assertFails(deleteDoc(ndDoc(adminDb, 'moderationLogs', 'log_mod_1')));
    await assertFails(
      setDoc(ndDoc(aliceDb, 'moderationLogs', 'log_spoof'), {
        id: 'log_spoof',
        actorId: 'alice',
        actorRole: 'moderator',
        action: 'spoof',
        targetType: 'post',
        targetId: 'post_1',
        note: '',
        createdAt: Date.now(),
      })
    );
    await assertFails(
      setDoc(ndDoc(modDb, 'moderationLogs', 'log_role_spoof'), {
        id: 'log_role_spoof',
        actorId: 'modUser',
        actorRole: 'admin',
        action: 'spoof_admin',
        targetType: 'verificationRequest',
        targetId: 'ver_1',
        note: '',
        createdAt: Date.now(),
      })
    );
    await assertSucceeds(
      setDoc(ndDoc(adminDb, 'moderationLogs', 'log_ver_1'), {
        id: 'log_ver_1',
        actorId: 'adminUser',
        actorRole: 'admin',
        action: 'approve_verification',
        targetType: 'verificationRequest',
        targetId: 'ver_1',
        note: 'Approved resident bill proof',
        createdAt: Date.now(),
      })
    );
    // Subscriber count ±1 atomic batch
    {
      const batch = writeBatch(bobDb);
      batch.set(ndDoc(bobDb, 'citizenReports', 'rep_1', 'subscribers', 'bob'), {
        userId: 'bob',
        createdAt: Date.now(),
      });
      batch.update(ndDoc(bobDb, 'citizenReports', 'rep_1'), { subscriberCount: 1 });
      await assertSucceeds(batch.commit());
    }
    await assertFails(updateDoc(ndDoc(bobDb, 'citizenReports', 'rep_1'), { subscriberCount: 2 }));
    {
      const batch = writeBatch(bobDb);
      batch.delete(ndDoc(bobDb, 'citizenReports', 'rep_1', 'subscribers', 'bob'));
      batch.update(ndDoc(bobDb, 'citizenReports', 'rep_1'), { subscriberCount: 0 });
      await assertSucceeds(batch.commit());
    }
    console.log('PASS 12: 7-stage citizen report transitions, statusHistory, subscribers & logs enforced');

    // 13. Notifications Creation & Read-only Owner Update
    await assertSucceeds(
      setDoc(ndDoc(bobDb, 'users', 'alice', 'notifications', 'notif_1'), {
        id: 'notif_1',
        type: 'post_like',
        actorId: 'bob',
        actorName: 'Bob',
        actorAvatarUrl: null,
        targetType: 'post',
        targetId: 'post_1',
        deepLink: '/posts/post_1',
        title: 'New like on your post',
        body: 'Bob liked your post in Panaji.',
        readAt: null,
        createdAt: Date.now(),
      })
    );
    await assertSucceeds(
      setDoc(ndDoc(bobDb, 'users', 'alice', 'notifications', 'notif_deep'), {
        id: 'notif_deep',
        type: 'new_follower',
        actorId: 'bob',
        actorName: 'Bob',
        actorAvatarUrl: null,
        targetType: 'user',
        targetId: 'bob',
        deepLink: 'goaconnect://users/bob',
        title: 'New follower',
        body: 'Bob started following you.',
        readAt: null,
        createdAt: Date.now(),
      })
    );
    // Self-notification, unsafe deepLinks, pre-read, and staff-type spoofing must fail
    await assertFails(
      setDoc(ndDoc(bobDb, 'users', 'bob', 'notifications', 'notif_self'), {
        id: 'notif_self',
        type: 'post_like',
        actorId: 'bob',
        actorName: 'Bob',
        actorAvatarUrl: null,
        targetType: 'post',
        targetId: 'post_1',
        deepLink: '/posts/post_1',
        title: 'Self',
        body: 'Self notify',
        readAt: null,
        createdAt: Date.now(),
      })
    );
    await assertFails(
      setDoc(ndDoc(bobDb, 'users', 'alice', 'notifications', 'notif_bad_link'), {
        id: 'notif_bad_link',
        type: 'post_like',
        actorId: 'bob',
        actorName: 'Bob',
        actorAvatarUrl: null,
        targetType: 'post',
        targetId: 'post_1',
        deepLink: '//evil.com/phish',
        title: 'Phish',
        body: 'Unsafe protocol-relative link',
        readAt: null,
        createdAt: Date.now(),
      })
    );
    await assertFails(
      setDoc(ndDoc(bobDb, 'users', 'alice', 'notifications', 'notif_bad_type'), {
        id: 'notif_bad_type',
        type: 'verification_update',
        actorId: 'bob',
        actorName: 'Bob',
        actorAvatarUrl: null,
        targetType: 'verification',
        targetId: 'ver_1',
        deepLink: '/profile',
        title: 'Fake verification',
        body: 'Spoofed official alert',
        readAt: null,
        createdAt: Date.now(),
      })
    );
    await assertSucceeds(
      setDoc(ndDoc(adminDb, 'users', 'alice', 'notifications', 'notif_staff_1'), {
        id: 'notif_staff_1',
        type: 'verification_update',
        actorId: 'adminUser',
        actorName: 'Goa Connect Admin',
        actorAvatarUrl: null,
        targetType: 'verification',
        targetId: 'ver_1',
        deepLink: '/profile/verification',
        title: 'Verification approved',
        body: 'Your Panaji resident badge is active.',
        readAt: null,
        createdAt: Date.now(),
      })
    );
    await assertSucceeds(
      updateDoc(ndDoc(aliceDb, 'users', 'alice', 'notifications', 'notif_1'), {
        readAt: Date.now(),
      })
    );
    await assertFails(
      updateDoc(ndDoc(aliceDb, 'users', 'alice', 'notifications', 'notif_1'), {
        title: 'Tampered',
        readAt: Date.now(),
      })
    );
    console.log('PASS 13: Notifications scoping, deepLink safety & readAt-only update enforced');

    // 14. Group Membership & Event Group Existence Regression
    await assertSucceeds(
      setDoc(ndDoc(aliceDb, 'groups', 'grp_private_1', 'groupMembers', 'bob'), {
        userId: 'bob',
        role: 'member',
        status: 'active',
        joinedAt: Date.now(),
      })
    );
    await assertSucceeds(
      setDoc(ndDoc(aliceDb, 'events', 'evt_grp_1'), {
        id: 'evt_grp_1',
        title: 'Altinho Clean-up Drive',
        description: 'Weekend neighbourhood lane clean-up morning.',
        category: 'community_meetings',
        startAt: now + 86_400_000,
        endAt: null,
        venue: 'Altinho Park',
        localityId: LOC_PANAJI,
        localityAncestors: PANAJI_ANCESTORS,
        localitySnapshot: PANAJI_SNAPSHOT,
        coverUrl: null,
        organizerId: 'alice',
        organizerName: 'Alice',
        groupId: 'grp_private_1',
        status: 'upcoming',
        rsvpCount: 0,
        createdAt: now,
        updatedAt: now,
      })
    );
    console.log('PASS 14: Group membership & event groupExists helper enforced');

    // 15. Shared Firebase Project Namespace Isolation (root paths outside nextdoor/data & nextdoor/ DENIED)
    await assertFails(getDoc(doc(aliceDb, 'users', 'alice')));
    await assertFails(setDoc(doc(aliceDb, 'users', 'alice'), makePublicUser('alice', now)));
    await assertFails(setDoc(doc(adminDb, 'users', 'alice'), makePublicUser('alice', now)));
    await assertFails(getDoc(doc(aliceDb, 'posts', 'post_1')));
    await assertFails(setDoc(doc(aliceDb, 'posts', 'post_1'), makeValidPost('post_1', 'alice', now)));
    await assertFails(getDoc(doc(adminDb, 'nextdoor', 'data')));
    await assertFails(setDoc(doc(adminDb, 'nextdoor', 'data'), { reserved: true }));
    await assertFails(
      uploadBytes(ref(aliceStorage, 'public/posts/alice/post_1/photo.jpg'), jpegBytes, {
        contentType: 'image/jpeg',
      })
    );
    await assertFails(
      uploadBytes(ref(aliceStorage, 'private/verifications/alice/ver_1/proof.pdf'), pdfBytes, {
        contentType: 'application/pdf',
      })
    );
    console.log('PASS 15: Root Firestore & Storage paths outside nextdoor namespace denied');
  } finally {
    await testEnv.cleanup();
  }
}

run().catch((err) => {
  console.error('Rules test suite failed:', err);
  process.exit(1);
});
