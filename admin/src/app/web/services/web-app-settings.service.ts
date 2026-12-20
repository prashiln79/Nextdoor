import { Injectable, OnDestroy, computed, inject } from '@angular/core';
import { Store } from '@ngrx/store';
import { getDoc, onSnapshot } from 'firebase/firestore';
import {
  DEFAULT_GUEST_ACCESS_CONFIG,
  REMOTE_CONFIG_DEFAULTS,
  checkAccountActionPermission,
  normalizeGuestAccessConfig,
  resolveAuthAccountState,
  type AppSettings,
  type AuthAccountState,
  type GuestAccessConfig,
  type RestrictedActionKind,
} from '../../shared';
import { FirebaseService } from '../../core/firebase/firebase.service';
import { adminDoc } from '../../core/firebase/firestore-paths';
import { WebCacheActions } from '../store/web-cache.actions';
import { selectAppSettings } from '../store/web-cache.selectors';
import { WebAuthService } from './web-auth.service';

@Injectable({ providedIn: 'root' })
export class WebAppSettingsService implements OnDestroy {
  private readonly firebase = inject(FirebaseService);
  private readonly auth = inject(WebAuthService);
  private readonly store = inject(Store);

  private unsubscribeSnapshot: (() => void) | null = null;
  private started = false;

  readonly settings = this.store.selectSignal(selectAppSettings);
  readonly appDisplayName = computed(
    () => this.settings().appDisplayName || REMOTE_CONFIG_DEFAULTS.app_display_name
  );
  readonly featureFlags = computed(() => this.settings().featureFlags);
  readonly guestAccess = computed<GuestAccessConfig>(() =>
    normalizeGuestAccessConfig(this.settings().guestAccess ?? DEFAULT_GUEST_ACCESS_CONFIG)
  );

  readonly accountState = computed<AuthAccountState>(() => {
    const u = this.auth.user();
    const providerIds = (u?.providerData ?? [])
      .map((p) => p?.providerId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
    return resolveAuthAccountState({
      isAuthenticated: Boolean(u),
      isAnonymous: Boolean(u?.isAnonymous),
      emailVerified: Boolean(u?.emailVerified),
      providerIds,
      verifiedResident: false,
      accountStatus: 'active',
    });
  });

  startSync(): void {
    if (this.started) return;
    this.started = true;
    void this.initListener();
  }

  async syncIfAuthenticated(): Promise<void> {
    if (this.unsubscribeSnapshot) return;
    const existing = this.firebase.auth.currentUser ?? (await this.firebase.waitForAuthState());
    if (!existing) return;
    await this.fetchAndSubscribe();
  }

  private async initListener(): Promise<void> {
    const user = await this.auth.ensureSignedInOrGuest();
    if (!user) return;
    await this.fetchAndSubscribe();
  }

  private async fetchAndSubscribe(): Promise<void> {
    if (this.unsubscribeSnapshot) return;
    try {
      const ref = adminDoc(this.firebase.db, 'appSettings', 'global');
      const snap = await getDoc(ref);
      if (snap.exists()) {
        this.commitNormalized(snap.data() as Partial<AppSettings>);
      }
      this.unsubscribeSnapshot = onSnapshot(
        ref,
        (nextSnap) => {
          if (nextSnap.exists()) {
            this.commitNormalized(nextSnap.data() as Partial<AppSettings>);
          }
        },
        () => undefined
      );
    } catch {
      // Retain cached/default settings when offline
    }
  }

  async refresh(): Promise<void> {
    try {
      await this.auth.ensureSignedInOrGuest();
      const snap = await getDoc(adminDoc(this.firebase.db, 'appSettings', 'global'));
      if (snap.exists()) {
        this.commitNormalized(snap.data() as Partial<AppSettings>);
      }
    } catch {
      // Offline fallback keeps cached settings
    }
  }

  private commitNormalized(raw: Partial<AppSettings>): void {
    const normalized: AppSettings = {
      id: 'global',
      appDisplayName:
        (typeof raw.appDisplayName === 'string' && raw.appDisplayName.trim()) ||
        REMOTE_CONFIG_DEFAULTS.app_display_name,
      featureFlags: {
        marketplaceEnabled:
          raw.featureFlags?.marketplaceEnabled ?? REMOTE_CONFIG_DEFAULTS.marketplace_enabled,
        groupsEnabled:
          raw.featureFlags?.groupsEnabled ?? REMOTE_CONFIG_DEFAULTS.groups_enabled,
        eventsEnabled:
          raw.featureFlags?.eventsEnabled ?? REMOTE_CONFIG_DEFAULTS.events_enabled,
        businessesEnabled:
          raw.featureFlags?.businessesEnabled ?? REMOTE_CONFIG_DEFAULTS.businesses_enabled,
      },
      guestAccess: normalizeGuestAccessConfig(raw.guestAccess),
      updatedAt: raw.updatedAt ?? Date.now(),
    };
    this.store.dispatch(WebCacheActions.setAppSettings({ appSettings: normalized }));
  }

  checkPermission(action: RestrictedActionKind) {
    return checkAccountActionPermission(action, this.accountState(), this.guestAccess());
  }

  assertPermission(action: RestrictedActionKind): void {
    const decision = this.checkPermission(action);
    if (!decision.allowed) {
      throw new Error(decision.promptMessage);
    }
  }

  ngOnDestroy(): void {
    this.unsubscribeSnapshot?.();
    this.unsubscribeSnapshot = null;
  }
}
