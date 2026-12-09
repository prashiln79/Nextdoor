import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { onCall, HttpsError } from 'firebase-functions/v2/https';

initializeApp();
export const db = getFirestore();

/**
 * Health check callable for Step 0/1 verification (Step 3 adds full triggers & callables).
 */
export const healthCheck = onCall({ region: 'asia-south1' }, async (request) => {
  if (!request.auth) {
    throw new HttpsError('unauthenticated', 'Authentication required.');
  }
  return {
    ok: true,
    uid: request.auth.uid,
    role: (request.auth.token['role'] as string | undefined) ?? 'user',
    timestamp: Date.now(),
  };
});
