import {
  collection,
  doc,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type Firestore,
} from './firestoreClient';
import {
  FIRESTORE_NAMESPACE_COLLECTION,
  FIRESTORE_NAMESPACE_DOC,
} from '@goa-connect/shared';

/**
 * Returns a Firestore CollectionReference scoped under `nextdoor/data/<collectionName>/...`.
 */
export function appCollection(
  db: Firestore,
  collectionName: string,
  ...segments: string[]
): CollectionReference<DocumentData> {
  return collection(
    db,
    FIRESTORE_NAMESPACE_COLLECTION,
    FIRESTORE_NAMESPACE_DOC,
    collectionName,
    ...segments
  );
}

/**
 * Returns a Firestore DocumentReference scoped under `nextdoor/data/<segments...>`.
 */
export function appDoc(
  db: Firestore,
  collectionName: string,
  docId: string,
  ...segments: string[]
): DocumentReference<DocumentData> {
  return doc(
    db,
    FIRESTORE_NAMESPACE_COLLECTION,
    FIRESTORE_NAMESPACE_DOC,
    collectionName,
    docId,
    ...segments
  );
}
