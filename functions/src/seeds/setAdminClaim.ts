import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { FIRESTORE_NAMESPACE_PREFIX } from '@goa-connect/shared';

/**
 * Local privilege bootstrapper (runs via CLI with service-account credentials or Auth Emulator).
 * Works on the Firebase Spark (Basic) plan without deploying Cloud Functions.
 *
 * Usage:
 *   TARGET_UID=<uid> TARGET_ROLE=admin npx tsx functions/src/seeds/setAdminClaim.ts
 */
async function main(): Promise<void> {
  const uid = process.env.TARGET_UID;
  const role = (process.env.TARGET_ROLE || 'admin') as 'user' | 'moderator' | 'admin';

  if (!uid) {
    throw new Error('TARGET_UID environment variable is required.');
  }
  if (!['user', 'moderator', 'admin'].includes(role)) {
    throw new Error(`Invalid TARGET_ROLE "${role}". Use user | moderator | admin.`);
  }

  if (getApps().length === 0) {
    initializeApp({
      projectId: process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'goa-connect-dev',
    });
  }

  const auth = getAuth();
  const db = getFirestore();

  const existing = await auth.getUser(uid);
  const currentClaims = existing.customClaims ?? {};
  await auth.setCustomUserClaims(uid, {
    ...currentClaims,
    role,
    accountStatus: 'active',
  });

  await db
    .collection(`${FIRESTORE_NAMESPACE_PREFIX}/users`)
    .doc(uid)
    .set(
      {
        role,
        accountStatus: 'active',
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );

  console.log(`Updated custom claims for ${uid} -> role=${role}`);
}

main().catch((err) => {
  console.error('Failed to set custom claim:', err);
  process.exit(1);
});
