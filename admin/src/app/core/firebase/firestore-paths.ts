import {
  collection,
  doc,
  type CollectionReference,
  type DocumentData,
  type DocumentReference,
  type Firestore,
} from 'firebase/firestore';
import { firestoreCollectionSegments } from '../../shared';

export function adminCollection(
  db: Firestore,
  collectionName: string,
  ...segments: string[]
): CollectionReference<DocumentData> {
  return collection(db, ...firestoreCollectionSegments(collectionName, ...segments));
}

export function adminDoc(
  db: Firestore,
  collectionName: string,
  docId: string,
  ...segments: string[]
): DocumentReference<DocumentData> {
  return doc(db, ...firestoreCollectionSegments(collectionName, docId, ...segments));
}
