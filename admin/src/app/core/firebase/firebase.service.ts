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
  resolveEffectiveCmsRole,
  type CmsRole,
  type UserRole,
} from '../../shared';
import { environment } from '../../../environments/environment';

@Injectable({ providedIn: 'root' })
export class FirebaseService {
  readonly app: FirebaseApp;
  readonly auth: Auth;
  readonly db: Firestore;

  private emulatorsConnected = false;

  constructor() {
    this.app =
      getApps().length === 0 ? initializeApp(environment.firebase) : getApp();
    this.auth = getAuth(this.app);
    this.db = getFirestore(this.app);

    if (environment.useEmulators && !this.emulatorsConnected) {
      connectAuthEmulator(this.auth, 'http://127.0.0.1:9099', {
        disableWarnings: true,
      });
      connectFirestoreEmulator(this.db, '127.0.0.1', 8080);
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

  async getCurrentStaffRole(
    forceRefresh = false
  ): Promise<'admin' | 'moderator' | null> {
    const user = this.auth.currentUser ?? (await this.waitForAuthState());
    if (!user) return null;
    const token = await user.getIdTokenResult(forceRefresh);
    const role = token.claims['role'];
    const cmsRole = token.claims['cmsRole'];
    const accountStatus = token.claims['accountStatus'];
    if (accountStatus === 'suspended' || accountStatus === 'deleted') {
      return null;
    }
    if (role === 'admin' || role === 'moderator') {
      return role;
    }
    if (typeof cmsRole === 'string' && cmsRole.length > 0) {
      return cmsRole === 'super_admin' || cmsRole === 'admin' ? 'admin' : 'moderator';
    }
    return null;
  }

  async getCurrentCmsRole(forceRefresh = false): Promise<CmsRole | null> {
    const user = this.auth.currentUser ?? (await this.waitForAuthState());
    if (!user) return null;
    const token = await user.getIdTokenResult(forceRefresh);
    const accountStatus = token.claims['accountStatus'];
    if (accountStatus === 'suspended' || accountStatus === 'deleted') {
      return null;
    }
    const rawRole = token.claims['role'];
    const legacyRole: UserRole =
      rawRole === 'admin' || rawRole === 'moderator' ? rawRole : 'user';
    const rawCms = token.claims['cmsRole'];
    return resolveEffectiveCmsRole(
      legacyRole,
      typeof rawCms === 'string' ? (rawCms as CmsRole) : null
    );
  }

  async getCurrentUserRole(): Promise<UserRole> {
    return (await this.getCurrentStaffRole(false)) ?? 'user';
  }

  async callWorker<T>(
    path: string,
    body?: unknown,
    method: 'GET' | 'POST' | 'PATCH' | 'DELETE' = 'POST'
  ): Promise<T> {
    const baseUrl = environment.r2WorkerUrl.replace(/\/+$/, '');
    if (!baseUrl) {
      throw new Error('Cloudflare Worker URL is not configured in Admin environment.');
    }
    const user = this.auth.currentUser ?? (await this.waitForAuthState());
    if (!user) {
      throw new Error('Authentication required.');
    }
    const idToken = await user.getIdToken();
    const res = await fetch(`${baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${idToken}`,
        ...(method !== 'GET' ? { 'Content-Type': 'application/json' } : {}),
      },
      ...(method !== 'GET' && body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const json = (await res.json().catch(() => ({}))) as { error?: string } & T;
    if (!res.ok) {
      throw new Error(json.error || `Worker request failed (${res.status}).`);
    }
    return json;
  }

  async getPrivateMediaSignedUrl(objectKey: string): Promise<string> {
    const res = await this.callWorker<{ url: string }>('/v1/media/presign-read', {
      objectKey,
    });
    return res.url;
  }

  async setUserClaimsViaWorker(payload: {
    targetUid: string;
    role?: UserRole;
    accountStatus?: 'active' | 'suspended' | 'deleted';
    verifiedResident?: boolean;
    verifiedLocalityId?: string | null;
    verifiedPublisher?: boolean;
    verifiedBusiness?: boolean;
  }): Promise<void> {
    await this.callWorker('/v1/admin/set-claims', payload);
  }
}
