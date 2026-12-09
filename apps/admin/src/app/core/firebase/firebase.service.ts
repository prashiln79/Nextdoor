import { Injectable } from '@angular/core';
import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  connectAuthEmulator,
  getAuth,
  onAuthStateChanged,
  type Auth,
  type User,
} from 'firebase/auth';
import {
  connectFirestoreEmulator,
  getFirestore,
  type Firestore,
} from 'firebase/firestore';
import {
  connectFunctionsEmulator,
  getFunctions,
  type Functions,
} from 'firebase/functions';
import {
  connectStorageEmulator,
  getStorage,
  type FirebaseStorage,
} from 'firebase/storage';
import type { UserRole } from '@goa-connect/shared';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class FirebaseService {
  readonly app: FirebaseApp;
  readonly auth: Auth;
  readonly db: Firestore;
  readonly storage: FirebaseStorage;
  readonly functions: Functions;

  private emulatorsConnected = false;

  constructor() {
    this.app =
      getApps().length === 0 ? initializeApp(environment.firebase) : getApp();
    this.auth = getAuth(this.app);
    this.db = getFirestore(this.app);
    this.storage = getStorage(this.app);
    this.functions = getFunctions(this.app, 'asia-south1');

    if (environment.useEmulators && !this.emulatorsConnected) {
      connectAuthEmulator(this.auth, 'http://127.0.0.1:9099', {
        disableWarnings: true,
      });
      connectFirestoreEmulator(this.db, '127.0.0.1', 8080);
      connectStorageEmulator(this.storage, '127.0.0.1', 9199);
      connectFunctionsEmulator(this.functions, '127.0.0.1', 5001);
      this.emulatorsConnected = true;
    }
  }

  waitForAuthState(): Promise<User | null> {
    return new Promise((resolve) => {
      const unsubscribe = onAuthStateChanged(this.auth, (user) => {
        unsubscribe();
        resolve(user);
      });
    });
  }

  async getCurrentStaffRole(forceRefresh = false): Promise<UserRole | null> {
    const user = this.auth.currentUser ?? (await this.waitForAuthState());
    if (!user) return null;
    const tokenResult = await user.getIdTokenResult(forceRefresh);
    const role = tokenResult.claims['role'];
    if (role === 'admin' || role === 'moderator') {
      return role;
    }
    return null;
  }
}
