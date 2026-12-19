import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  DEFAULT_GUEST_ACCESS_CONFIG,
  checkAccountActionPermission,
  resolveAuthAccountState,
  resolveUserCapabilities,
  type AccountCapabilityMap,
  type AuthAccountState,
  type GuestAccessConfig,
  type RestrictedActionKind,
  type UserPrivate,
  type UserPublic,
} from '../../../shared';
import {
  getApp,
  getCrashlytics,
  onAuthStateChanged,
  setCrashlyticsUserId,
  type FirebaseAuthUser,
} from '../../../config/authClient';
import { getFirebaseAuth } from '../../../config/firebase';
import { fetchFollowedLocalities } from '../../localities/services/localityService';
import { useLocalityStore } from '../../../store/localityStore';
import { useUiPrefsStore } from '../../../store/uiPrefsStore';
import {
  ensureUserDocuments,
  readUserClaims,
  signOutAll,
  type UserClaimsState,
} from '../services/authService';
import {
  fetchDynamicGuestAccessConfig,
  getCachedGuestAccessConfig,
  trackAuthAnalyticsEvent,
} from '../services/guestAccessService';

export type AuthSessionStatus =
  | 'initializing'
  | 'unauthenticated'
  | 'needs_onboarding'
  | 'suspended'
  | 'authenticated';

export interface UpgradePromptState {
  visible: boolean;
  action: RestrictedActionKind;
  sourceScreen: string;
  title: string;
  message: string;
}

interface AuthContextValue {
  status: AuthSessionStatus;
  firebaseUser: FirebaseAuthUser | null;
  profile: UserPublic | null;
  privateProfile: UserPrivate | null;
  claims: UserClaimsState | null;
  accountState: AuthAccountState;
  isGuest: boolean;
  emailVerified: boolean;
  linkedProviders: string[];
  guestConfig: GuestAccessConfig;
  capabilities: AccountCapabilityMap;
  upgradePrompt: UpgradePromptState | null;
  guardAction: (action: RestrictedActionKind, sourceScreen: string) => boolean;
  dismissUpgradePrompt: () => void;
  prepareForAccountSwitch: (previousUid: string | null) => Promise<void>;
  refreshGuestConfig: () => Promise<void>;
  refreshProfile: () => Promise<void>;
  logout: () => Promise<void>;
}

const DEFAULT_CAPABILITIES = resolveUserCapabilities('GUEST', DEFAULT_GUEST_ACCESS_CONFIG);
const AUTH_SESSION_CACHE_KEY = '@goa-connect/auth-session-cache';

interface CachedAuthSession {
  uid: string;
  publicProfile: UserPublic;
  privateProfile: UserPrivate;
  savedAt: number;
}

async function readCachedAuthSession(uid: string): Promise<CachedAuthSession | null> {
  try {
    const raw = await AsyncStorage.getItem(AUTH_SESSION_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CachedAuthSession>;
    if (
      parsed &&
      parsed.uid === uid &&
      parsed.publicProfile &&
      parsed.privateProfile
    ) {
      return parsed as CachedAuthSession;
    }
    return null;
  } catch {
    return null;
  }
}

async function writeCachedAuthSession(
  uid: string,
  publicProfile: UserPublic,
  privateProfile: UserPrivate
): Promise<void> {
  try {
    const payload: CachedAuthSession = {
      uid,
      publicProfile,
      privateProfile,
      savedAt: Date.now(),
    };
    await AsyncStorage.setItem(AUTH_SESSION_CACHE_KEY, JSON.stringify(payload));
  } catch {
    // Non-fatal cache write failure
  }
}

async function clearCachedAuthSession(): Promise<void> {
  try {
    await AsyncStorage.removeItem(AUTH_SESSION_CACHE_KEY);
  } catch {
    // Non-fatal
  }
}

const AuthContext = createContext<AuthContextValue>({
  status: 'initializing',
  firebaseUser: null,
  profile: null,
  privateProfile: null,
  claims: null,
  accountState: 'GUEST',
  isGuest: true,
  emailVerified: false,
  linkedProviders: [],
  guestConfig: DEFAULT_GUEST_ACCESS_CONFIG,
  capabilities: DEFAULT_CAPABILITIES,
  upgradePrompt: null,
  guardAction: () => false,
  dismissUpgradePrompt: () => undefined,
  prepareForAccountSwitch: async () => undefined,
  refreshGuestConfig: async () => undefined,
  refreshProfile: async () => undefined,
  logout: async () => undefined,
});

export function AuthProvider({
  children,
  onBeforeLogout,
}: {
  children: React.ReactNode;
  onBeforeLogout?: (uid: string | null) => Promise<void>;
}): React.JSX.Element {
  const [status, setStatus] = useState<AuthSessionStatus>('initializing');
  const [firebaseUser, setFirebaseUser] = useState<FirebaseAuthUser | null>(null);
  const [profile, setProfile] = useState<UserPublic | null>(null);
  const [privateProfile, setPrivateProfile] = useState<UserPrivate | null>(null);
  const [claims, setClaims] = useState<UserClaimsState | null>(null);
  const [guestConfig, setGuestConfig] = useState<GuestAccessConfig>(() =>
    getCachedGuestAccessConfig()
  );
  const [upgradePrompt, setUpgradePrompt] = useState<UpgradePromptState | null>(null);

  const setHomeLocality = useLocalityStore((s) => s.setHomeLocality);
  const setActiveLocality = useLocalityStore((s) => s.setActiveLocality);
  const setFollowedLocalities = useLocalityStore((s) => s.setFollowedLocalities);
  const resetLocalityState = useLocalityStore((s) => s.resetLocalityState);
  const setLanguage = useUiPrefsStore((s) => s.setLanguage);

  const refreshGuestConfig = useCallback(async () => {
    const next = await fetchDynamicGuestAccessConfig();
    setGuestConfig(next);
  }, []);

  const loadSession = useCallback(
    async (user: FirebaseAuthUser) => {
      const cachedSession = await readCachedAuthSession(user.uid);
      if (cachedSession) {
        setProfile((prev) => prev ?? cachedSession.publicProfile);
        setPrivateProfile((prev) => prev ?? cachedSession.privateProfile);
        setLanguage(cachedSession.privateProfile.preferredLanguage);
        if (cachedSession.publicProfile.homeLocalitySnapshot) {
          setHomeLocality(cachedSession.publicProfile.homeLocalitySnapshot);
          setActiveLocality(cachedSession.publicProfile.homeLocalitySnapshot);
        }
      }

      try {
        const [{ publicProfile, privateProfile: priv }, userClaims, followed, dynGuestConfig] =
          await Promise.all([
            ensureUserDocuments(user),
            readUserClaims(user).catch(() => null),
            fetchFollowedLocalities(user.uid).catch(() => []),
            fetchDynamicGuestAccessConfig().catch(() => getCachedGuestAccessConfig()),
          ]);

        setProfile(publicProfile);
        setPrivateProfile(priv);
        if (userClaims) {
          setClaims(userClaims);
        }
        setGuestConfig(dynGuestConfig);
        setLanguage(priv.preferredLanguage);
        void writeCachedAuthSession(user.uid, publicProfile, priv);

        if (publicProfile.homeLocalitySnapshot) {
          setHomeLocality(publicProfile.homeLocalitySnapshot);
          setActiveLocality(publicProfile.homeLocalitySnapshot);
        }
        if (followed.length > 0) {
          setFollowedLocalities(followed.map((item) => item.localitySnapshot));
        }

        try {
          await setCrashlyticsUserId(getCrashlytics(getApp()), user.uid);
        } catch {
          // Ignore non-native environments
        }

        if (
          userClaims?.accountStatus === 'suspended' ||
          publicProfile.accountStatus === 'suspended'
        ) {
          setStatus('suspended');
          return;
        }

        // Anonymous guests browse immediately with default Goa locality and optional switching
        if (!user.isAnonymous && (!publicProfile.homeLocalityId || !publicProfile.homeLocalitySnapshot)) {
          setStatus('needs_onboarding');
          return;
        }

        setStatus('authenticated');
      } catch (err) {
        console.warn('[AuthProvider] loadSession notice:', err);
        if (user.isAnonymous) {
          setStatus('authenticated');
          return;
        }
        const fallback = cachedSession ?? (await readCachedAuthSession(user.uid));
        if (fallback) {
          setProfile(fallback.publicProfile);
          setPrivateProfile(fallback.privateProfile);
          setLanguage(fallback.privateProfile.preferredLanguage);
          if (fallback.publicProfile.homeLocalitySnapshot) {
            setHomeLocality(fallback.publicProfile.homeLocalitySnapshot);
            setActiveLocality(fallback.publicProfile.homeLocalitySnapshot);
          }
          if (fallback.publicProfile.accountStatus === 'suspended') {
            setStatus('suspended');
            return;
          }
          if (
            fallback.publicProfile.homeLocalityId &&
            fallback.publicProfile.homeLocalitySnapshot
          ) {
            setStatus('authenticated');
            return;
          }
          setStatus('needs_onboarding');
          return;
        }
        // Without a cached profile snapshot on an offline launch, stay authenticated
        // instead of incorrectly forcing returning users back to "Introduce yourself".
        setStatus('authenticated');
      }
    },
    [setActiveLocality, setFollowedLocalities, setHomeLocality, setLanguage]
  );

  useEffect(() => {
    let unsubscribe: (() => void) | undefined;
    try {
      const auth = getFirebaseAuth();
      unsubscribe = onAuthStateChanged(auth, async (user) => {
        setFirebaseUser(user);
        setUpgradePrompt(null);
        if (!user) {
          setProfile(null);
          setPrivateProfile(null);
          setClaims(null);
          void clearCachedAuthSession();
          resetLocalityState();
          setStatus('unauthenticated');
          return;
        }
        await loadSession(user);
      });
    } catch {
      setStatus('unauthenticated');
    }
    return () => unsubscribe?.();
  }, [loadSession, resetLocalityState]);

  const linkedProviders = useMemo(() => {
    return (firebaseUser?.providerData ?? [])
      .map((p) => p?.providerId)
      .filter((id): id is string => typeof id === 'string' && id.length > 0);
  }, [firebaseUser]);

  const accountState = useMemo<AuthAccountState>(() => {
    const accountStatus = claims?.accountStatus ?? profile?.accountStatus ?? 'active';
    return resolveAuthAccountState({
      isAuthenticated: Boolean(firebaseUser),
      isAnonymous: Boolean(firebaseUser?.isAnonymous),
      emailVerified: Boolean(firebaseUser?.emailVerified),
      providerIds: linkedProviders,
      verifiedResident: Boolean(claims?.badges.verifiedResident),
      accountStatus,
    });
  }, [
    claims?.accountStatus,
    claims?.badges.verifiedResident,
    firebaseUser,
    linkedProviders,
    profile?.accountStatus,
  ]);

  const isGuest = accountState === 'GUEST';
  const emailVerified = Boolean(firebaseUser?.emailVerified);

  const capabilities = useMemo(
    () => resolveUserCapabilities(accountState, guestConfig),
    [accountState, guestConfig]
  );

  const guardAction = useCallback(
    (action: RestrictedActionKind, sourceScreen: string): boolean => {
      const decision = checkAccountActionPermission(action, accountState, guestConfig);
      if (decision.allowed) {
        return true;
      }

      trackAuthAnalyticsEvent('registration_prompt_shown', {
        action,
        source_screen: sourceScreen,
        account_state: accountState,
      });

      setUpgradePrompt({
        visible: true,
        action,
        sourceScreen,
        title: decision.promptTitle,
        message: decision.promptMessage,
      });
      return false;
    },
    [accountState, guestConfig]
  );

  const dismissUpgradePrompt = useCallback(() => {
    setUpgradePrompt(null);
  }, []);

  const refreshProfile = useCallback(async () => {
    const current = getFirebaseAuth().currentUser ?? firebaseUser;
    if (current) {
      setFirebaseUser(current);
      await loadSession(current);
    }
  }, [firebaseUser, loadSession]);

  const prepareForAccountSwitch = useCallback(
    async (previousUid: string | null) => {
      await onBeforeLogout?.(previousUid);
    },
    [onBeforeLogout]
  );

  const logout = useCallback(async () => {
    const prevUid = firebaseUser?.uid ?? null;
    try {
      await onBeforeLogout?.(prevUid);
    } finally {
      await signOutAll();
    }
  }, [firebaseUser?.uid, onBeforeLogout]);

  return (
    <AuthContext.Provider
      value={{
        status,
        firebaseUser,
        profile,
        privateProfile,
        claims,
        accountState,
        isGuest,
        emailVerified,
        linkedProviders,
        guestConfig,
        capabilities,
        upgradePrompt,
        guardAction,
        dismissUpgradePrompt,
        prepareForAccountSwitch,
        refreshGuestConfig,
        refreshProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  return useContext(AuthContext);
}
