import { initializeApp, getApps } from 'firebase-admin/app';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import {
  FIRESTORE_NAMESPACE_PREFIX,
  GOA_LOCALITIES_SEED,
} from '@goa-connect/shared';

/**
 * Seeds the structured Goa geographical hierarchy into Firestore (`nextdoor/data/localities/{localityId}`).
 * Targets FIRESTORE_EMULATOR_HOST automatically when running against the local emulator.
 */
async function seedLocalities(): Promise<void> {
  if (getApps().length === 0) {
    initializeApp({
      projectId: process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID || 'goa-connect-dev',
    });
  }

  const db = getFirestore();
  const batch = db.batch();

  for (const node of GOA_LOCALITIES_SEED) {
    const ref = db.collection(`${FIRESTORE_NAMESPACE_PREFIX}/localities`).doc(node.id);
    batch.set(
      ref,
      {
        ...node,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true }
    );
  }

  await batch.commit();
  console.log(`Seeded ${GOA_LOCALITIES_SEED.length} Goa locality records.`);
}

seedLocalities().catch((err) => {
  console.error('Locality seed failed:', err);
  process.exit(1);
});
