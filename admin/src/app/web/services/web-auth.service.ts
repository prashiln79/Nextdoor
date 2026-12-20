import { Injectable, computed, inject, signal } from '@angular/core';
import { Store } from '@ngrx/store';
import { WebCacheActions } from '../store/web-cache.actions';
import {
  EmailAuthProvider,
  GoogleAuthProvider,
  createUserWithEmailAndPassword,
  linkWithCredential,
  linkWithPopup,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInAnonymously,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import { FirebaseService } from '../../core/firebase/firebase.service';

@Injectable({ providedIn: 'root' })
export class WebAuthService {
  private readonly firebase = inject(FirebaseService);
  private readonly store = inject(Store);

  private readonly _user = signal<User | null>(this.firebase.auth.currentUser);
  private readonly _loading = signal<boolean>(true);
  private readonly _isStaff = signal<boolean>(false);

  readonly user = this._user.asReadonly();
  readonly loading = this._loading.asReadonly();
  readonly isStaff = this._isStaff.asReadonly();
  readonly isGuest = computed(() => Boolean(this._user()?.isAnonymous));
  readonly isAuthenticated = computed(() => Boolean(this._user()));
  readonly isRegistered = computed(() => Boolean(this._user() && !this._user()?.isAnonymous));
  readonly displayName = computed(() => {
    const u = this._user();
    if (!u) return 'Visitor';
    if (u.isAnonymous) return 'Guest';
    return u.displayName || u.email?.split('@')[0] || 'Neighbour';
  });

  constructor() {
    onAuthStateChanged(this.firebase.auth, async (u) => {
      this._user.set(u);
      if (u && !u.isAnonymous) {
        try {
          const role = await this.firebase.getCurrentStaffRole(false);
          this._isStaff.set(role === 'admin' || role === 'moderator');
        } catch {
          this._isStaff.set(false);
        }
      } else {
        this._isStaff.set(false);
      }
      this._loading.set(false);
    });
  }

  private guestInitPromise: Promise<User | null> | null = null;

  async ensureSignedInOrGuest(): Promise<User | null> {
    if (this.firebase.auth.currentUser) {
      return this.firebase.auth.currentUser;
    }
    const existing = await this.firebase.waitForAuthState();
    if (existing) {
      this._user.set(existing);
      return existing;
    }
    if (!this.guestInitPromise) {
      this.guestInitPromise = signInAnonymously(this.firebase.auth)
        .then((cred) => {
          this._user.set(cred.user);
          return cred.user;
        })
        .catch(() => null)
        .finally(() => {
          this.guestInitPromise = null;
        });
    }
    return this.guestInitPromise;
  }

  async continueAsGuest(): Promise<User> {
    const cred = await signInAnonymously(this.firebase.auth);
    this._user.set(cred.user);
    return cred.user;
  }

  async signInWithEmail(email: string, password: string): Promise<User> {
    const cred = await signInWithEmailAndPassword(
      this.firebase.auth,
      email.trim(),
      password
    );
    this._user.set(cred.user);
    return cred.user;
  }

  async registerWithEmail(
    email: string,
    password: string,
    displayName: string
  ): Promise<User> {
    const cleanEmail = email.trim();
    const cleanName = displayName.trim();
    const current = this.firebase.auth.currentUser;

    // Upgrade anonymous guest in place to preserve UID and data
    if (current && current.isAnonymous) {
      const credential = EmailAuthProvider.credential(cleanEmail, password);
      const linked = await linkWithCredential(current, credential);
      if (cleanName) {
        await updateProfile(linked.user, { displayName: cleanName });
      }
      this._user.set(linked.user);
      return linked.user;
    }

    const cred = await createUserWithEmailAndPassword(
      this.firebase.auth,
      cleanEmail,
      password
    );
    if (cleanName) {
      await updateProfile(cred.user, { displayName: cleanName });
    }
    this._user.set(cred.user);
    return cred.user;
  }

  async signInWithGoogle(): Promise<User> {
    const provider = new GoogleAuthProvider();
    const current = this.firebase.auth.currentUser;

    // Upgrade anonymous guest in place if applicable
    if (current && current.isAnonymous) {
      const linked = await linkWithPopup(current, provider);
      this._user.set(linked.user);
      return linked.user;
    }

    const cred = await signInWithPopup(this.firebase.auth, provider);
    this._user.set(cred.user);
    return cred.user;
  }

  async resetPassword(email: string): Promise<void> {
    await sendPasswordResetEmail(this.firebase.auth, email.trim());
  }

  async logout(): Promise<void> {
    await signOut(this.firebase.auth);
    this._user.set(null);
    this._isStaff.set(false);
    this.store.dispatch(WebCacheActions.clearUserCache());
  }
}
